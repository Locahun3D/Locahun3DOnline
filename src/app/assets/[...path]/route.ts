import { safeAssetKey, serveWorksAsset } from "@/lib/works-assets";
import { isLegacyMarketingAssetPath } from "@/lib/legacy-assets";

/**
 * GET /assets/**  → R2 `assets/**`
 *
 * 旧マーケサイト（web.locahun3d.com）の共有アセット置き場。works 記事の OGP 画像
 * （/assets/Digiloke_OG_Cover.jpg 等）が絶対URLで参照しているため、統合後も
 * 同じ URL で配り続ける必要がある（X で共有済みのカード画像が壊れる）。
 *
 * ⚠ 同じ R2 接頭辞 `assets/{image,splat,zip,document}/` に本体のアップロード
 * （販売ZIP・3DGSシーン）が入っている。ここは認証なしで配るので、旧マーケの
 * 直下ファイルと logo/ の静的メディアだけに絞る（2026-12-16 監査 X1）。
 */
export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const { path } = await params;
  if (!isLegacyMarketingAssetPath(path)) return new Response("Not found", { status: 404 });
  const key = safeAssetKey("assets", path);
  if (!key) return new Response("Not found", { status: 404 });
  return serveWorksAsset(key, req);
}
