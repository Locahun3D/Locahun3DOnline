import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/dal";
import { assetRepo, repo } from "@/lib/store";
import { computeAssetUsage } from "@/lib/asset-usage";
import {sceneEditAssetProtection} from '@/lib/scene-edit-asset-protection';

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  // assetRepo は R2 永続化対応済み（Workers でも書き込める）。
  await requireAdmin();

  let body: { action?: string; id?: string; [k: string]: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "bad_json" }, { status: 400 });
  }

  const { action, id } = body;

  // 未使用アセットの一括削除（2026-12-02）。以前は 1 件 1 リクエストを全件同時に投げ、
  // しかも 1 件ごとに全物件・全アセットを読み直していたため、343 件で全件失敗した。
  // 物件・アセット一覧は 1 回だけ読み、順に消して 1 件ずつの結果を返す。
  if (action === "deleteUnusedMany") {
    const ids = (Array.isArray(body.ids) ? body.ids : []).filter((x): x is string => typeof x === "string").slice(0, 50);
    const [properties, assets] = await Promise.all([repo.list(), assetRepo.list()]);
    const usage = computeAssetUsage(properties, assets);
    const byId = new Map(assets.map((a) => [a.id, a]));
    const results: { id: string; ok: boolean; reason?: string }[] = [];
    for (const aid of ids) {
      const a = byId.get(aid);
      if (!a) { results.push({ id: aid, ok: true, reason: "not_found" }); continue; }
      if ((usage[a.url]?.length ?? 0) > 0) { results.push({ id: aid, ok: false, reason: "asset_in_use" }); continue; }
      const protection = await sceneEditAssetProtection(a, () => Promise.resolve(properties));
      if (protection) { results.push({ id: aid, ok: false, reason: protection }); continue; }
      try {
        await assetRepo.remove(aid, { properties });
        results.push({ id: aid, ok: true });
      } catch (e) {
        results.push({ id: aid, ok: false, reason: e instanceof Error ? e.message : "error" });
      }
    }
    return NextResponse.json({ ok: true, results });
  }

  if (!id || typeof id !== "string") {
    return NextResponse.json({ error: "missing_id" }, { status: 400 });
  }

  if (action === "rename") {
    const label = String(body.label ?? "").slice(0, 120);
    const a = await assetRepo.get(id);
    if (!a) return NextResponse.json({ ok: false, reason: "not_found" });
    await assetRepo.upsert({ ...a, label });
    return NextResponse.json({ ok: true });
  }

  if (action === "tags") {
    const tags = (Array.isArray(body.tags) ? body.tags : [])
      .map((t: unknown) => String(t).trim().slice(0, 40))
      .filter(Boolean);
    const a = await assetRepo.get(id);
    if (!a) return NextResponse.json({ ok: false, reason: "not_found" });
    await assetRepo.upsert({ ...a, tags: [...new Set(tags)] });
    return NextResponse.json({ ok: true });
  }

  if (action === "thumbnail") {
    const thumbnailUrl = String(body.thumbnailUrl ?? "");
    const a = await assetRepo.get(id);
    if (!a) return NextResponse.json({ ok: false, reason: "not_found" });
    await assetRepo.upsert({ ...a, thumbnailUrl });
    return NextResponse.json({ ok: true });
  }

  if (action === "delete") {
    const a = await assetRepo.get(id);
    if (!a) return NextResponse.json({ ok: false, reason: "not_found" });
    const protection=await sceneEditAssetProtection(a,()=>repo.list());
    if(protection)return NextResponse.json({ok:false,reason:protection,message:'オンライン編集の保存・復旧用アセットのため削除できません。'},{status:protection==='reservation_check_unavailable'?503:409});
    const [properties, assets] = await Promise.all([repo.list(), assetRepo.list()]);
    if (body.unusedOnly === true) {
      const usage = computeAssetUsage(properties, assets);
      if ((usage[a.url]?.length ?? 0) > 0) {
        return NextResponse.json({ ok: false, reason: "asset_in_use" }, { status: 409 });
      }
    }
    await assetRepo.remove(id);
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "unknown_action" }, { status: 400 });
}
