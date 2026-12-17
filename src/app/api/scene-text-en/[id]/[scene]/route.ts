import { NextResponse } from "next/server";
import { repo as propertyRepo } from "@/lib/store";

export const runtime = "nodejs";

/**
 * ビューアー注釈の英訳を ?lang=en のビューアーへ渡す（2026-10-16）。
 * 中身は定期処理 media-english-job が作った splatItems[scene].sceneTextEn（写真ピンの案内文・区画ラベル・
 * 写真内の文字の英訳）。公開中の物件の「公開」シーンだけ返す（NDA限定・制限ありのシーンの注釈は出さない）。
 * scene は splatItem の id（無ければ位置の番号）。
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; scene: string }> }) {
  const { id, scene } = await params;
  const property = await propertyRepo.get(id);
  // 機密物件の注釈は出さない（12/17 認可監査 R2-4）。
  if (!property || property.status !== "published" || property.visibility === "confidential") return NextResponse.json({ texts: {}, images: {} }, { status: 404 });
  const item = property.splatItems.find((s) => s.id === scene) ?? property.splatItems[Number(scene)];
  if (!item || item.accessLevel !== "public" || !item.sceneTextEn) {
    return NextResponse.json({ texts: {}, images: {}, imagesEn: {} });
  }
  // 文字の訳は今のシーンから作ったものだけ。英語版の画像（imagesEn）は画像の中身で引くので、シーンを保存し直しても使える。
  const fresh = item.sceneTextEn.source === item.splatUrl;
  return NextResponse.json(
    { texts: fresh ? item.sceneTextEn.texts : {}, images: fresh ? item.sceneTextEn.images : {}, imagesEn: item.sceneTextEn.imagesEn ?? {} },
    { headers: { "Cache-Control": "public, max-age=300" } },
  );
}
