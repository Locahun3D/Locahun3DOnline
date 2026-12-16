/**
 * 管理操作の記録（2026-12-16 ISMS T7 / 附属書A 8.15）。
 *
 * リポジトリ層（物件・アセット・会員・購入の書き込み）から呼び、「誰が・いつ・何を」を
 * D1 の audit_log に追記する。操作した人は今のリクエストのログイン者（Clerk）。
 * ログイン者が取れない経路（定期実行・Webhook）は actor が空＝システム。
 *
 * - 記録の失敗で本来の処理を止めない（例外は握りつぶしてログだけ出す）。
 * - 表が無ければ migrations/0021_audit_log.sql と同じ定義で作る（デプロイとマイグレの順序に依存しない）。
 * - 個人情報は最小限: 会員は id と変わった欄の名前・値（role/status/plan 等）だけ。メール本文やカード情報は入れない。
 */
import "server-only";
import { getD1 } from "./d1";

let ensured: Promise<unknown> | null = null;

const DDL = [
  `CREATE TABLE IF NOT EXISTS audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor_id TEXT, actor_email TEXT, actor_role TEXT, action TEXT NOT NULL, target TEXT, detail TEXT NOT NULL DEFAULT '{}')`,
  `CREATE INDEX IF NOT EXISTS idx_audit_log_at ON audit_log(at)`,
  `CREATE INDEX IF NOT EXISTS idx_audit_log_target ON audit_log(target)`,
];

async function currentActor(): Promise<{ id: string; email: string; role: string } | null> {
  try {
    // getCurrentUser は使わない: 初回ログインで記録を作る upsert の中から呼ばれると、React cache() の
    // 未完了の Promise を自分で待って止まる（2026-12-17 初回サインインが固まる不具合）。読み取りだけで引く。
    const { auth } = await import("@clerk/nextjs/server");
    const { userId } = await auth();
    if (!userId) return null;
    const { userRepo } = await import("./users");
    const u = await userRepo.get(userId).catch(() => null);
    return { id: userId, email: u?.email ?? "", role: u?.role ?? "" };
  } catch {
    return null;
  }
}

export type AuditEntry = {
  at: string;
  actorId: string | null;
  actorEmail: string | null;
  actorRole: string | null;
  action: string;
  target: string | null;
  detail: Record<string, unknown>;
};

export async function recordAudit(action: string, target: string | null, detail: Record<string, unknown> = {}): Promise<void> {
  try {
    const db = await getD1();
    if (!db) return;
    ensured ??= (async () => { for (const s of DDL) await db.prepare(s).run(); })().catch((e) => { ensured = null; throw e; });
    await ensured;
    const a = await currentActor();
    await db
      .prepare("INSERT INTO audit_log (at, actor_id, actor_email, actor_role, action, target, detail) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(new Date().toISOString(), a?.id ?? null, a?.email ?? null, a?.role ?? null, action, target, JSON.stringify(detail).slice(0, 4000))
      .run();
  } catch (e) {
    console.log("[audit] record failed", action, target, String(e).slice(0, 200));
  }
}

export async function listAudit(opts: { limit?: number; target?: string } = {}): Promise<AuditEntry[]> {
  const db = await getD1();
  if (!db) return [];
  const limit = Math.min(Math.max(opts.limit ?? 300, 1), 1000);
  try {
    const sql = opts.target
      ? "SELECT * FROM audit_log WHERE target = ? ORDER BY id DESC LIMIT ?"
      : "SELECT * FROM audit_log ORDER BY id DESC LIMIT ?";
    const st = opts.target ? db.prepare(sql).bind(opts.target, limit) : db.prepare(sql).bind(limit);
    const { results } = await st.all();
    return (results as Record<string, unknown>[]).map((r) => ({
      at: String(r.at),
      actorId: (r.actor_id as string) ?? null,
      actorEmail: (r.actor_email as string) ?? null,
      actorRole: (r.actor_role as string) ?? null,
      action: String(r.action),
      target: (r.target as string) ?? null,
      detail: (() => { try { return JSON.parse(String(r.detail)); } catch { return {}; } })(),
    }));
  } catch {
    return [];   // 表がまだ無い（記録が1件も無い）
  }
}

/** 2つのレコードで変わった欄（監視対象だけ）を {欄: [前, 後]} で返す。 */
export function changedFields<T extends Record<string, unknown>>(before: T | null | undefined, after: T, keys: (keyof T)[]): Record<string, [unknown, unknown]> {
  const out: Record<string, [unknown, unknown]> = {};
  for (const k of keys) {
    const b = before?.[k] ?? null, a = after[k] ?? null;
    if (JSON.stringify(b) !== JSON.stringify(a)) out[String(k)] = [b, a];
  }
  return out;
}
