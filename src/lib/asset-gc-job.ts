/**
 * 未使用アセットの自動削除（2026-12-02 本人「自動で消える仕組みにして」）。
 *
 * 管理画面「未使用アセットを削除」と同じ判定を定期実行で行う:
 *  - どの物件からも参照されていない（computeAssetUsage）
 *  - オンライン編集の履歴・復旧からも参照されていない（historyOnly）
 *  - シーン編集の保存途中（wf_… の予約が期限＋24時間以内）ではない
 * 加えて、アップロードから 7 日たったものだけ（上げたばかりで物件に付ける前の素材を守る）。
 * 1 回 30 件まで。R2 の実体を消してから D1 の行を消す。
 *
 * custom-worker.ts の scheduled から 1 時間に 1 回呼ぶ（server-only を使わない純粋なモジュール）。
 */
import { computeAssetUsage } from "./asset-usage";
import type { Asset, Property } from "./schemas";

export const ASSET_GC_MIN_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const GRACE_MS = 24 * 60 * 60 * 1000;
const MAX_PER_RUN = 30;

type Stmt = { bind(...v: unknown[]): Stmt; all(): Promise<{ results: Record<string, unknown>[] }>; first(): Promise<Record<string, unknown> | null>; run(): Promise<unknown> };
export type AssetGcDb = { prepare(sql: string): Stmt };
export type AssetGcBucket = { delete(key: string): Promise<void> };

const parse = <T,>(s: unknown): T | null => {
  try { return JSON.parse(String(s)) as T; } catch { return null; }
};

export async function runAssetGc(db: AssetGcDb, bucket: AssetGcBucket | null, now = Date.now()) {
  const rows = (await db.prepare("SELECT data FROM properties").all()).results;
  const props = rows.map((r) => parse<Property>(r.data)).filter((p): p is Property => !!p);
  // 1件でも読めない物件があれば、その参照を見落とすので何も消さない（監査 B1）。
  if (props.length !== rows.length) return { deleted: [] as string[], skipped: 0 };
  const assets = (await db.prepare("SELECT id, data FROM assets").all()).results
    .map((r) => parse<Asset>(r.data)).filter((a): a is Asset => !!a && !!a.id);
  if (!props.length || !assets.length) return { deleted: [] as string[], skipped: 0 };   // 読めない時は何も消さない
  const usage = computeAssetUsage(props, assets);
  const history = computeAssetUsage(props, assets, { historyOnly: true });
  const cand = assets.filter((a) => {
    if ((usage[a.url]?.length ?? 0) > 0 || (history[a.url]?.length ?? 0) > 0) return false;
    const t = Date.parse(a.uploadedAt ?? "");
    return Number.isFinite(t) && now - t >= ASSET_GC_MIN_AGE_MS;
  });
  const deleted: string[] = [];
  let skipped = 0;
  for (const a of cand) {
    if (deleted.length >= MAX_PER_RUN) break;
    if (/^wf_[a-f0-9]{64}$/.test(a.id)) {
      const row = await db.prepare("SELECT binding FROM workflow_uploads WHERE asset_id = ?").bind(a.id).first();
      const binding = row ? parse<{ purpose?: string; target?: { expiresAt?: string } }>(row.binding) : null;
      if (binding?.purpose === "scene-edit-v1") {
        const exp = Date.parse(binding.target?.expiresAt ?? "");
        if (!Number.isFinite(exp) || now < exp + GRACE_MS) { skipped++; continue; }
      }
    }
    if (a.r2Key && bucket) {
      try { await bucket.delete(a.r2Key); } catch { /* 実体の削除失敗は行の削除を止めない（ボタンと同じ） */ }
    }
    await db.prepare("DELETE FROM assets WHERE id = ?").bind(a.id).run();
    deleted.push(a.id);
  }
  return { deleted, skipped, candidates: cand.length };
}
