/**
 * /assets/** で認証なしに配ってよいのは旧マーケサイトの静的メディアだけ。
 * 直下のファイル（Digiloke_OG_Cover.jpg 等）と logo/ 直下の画像。
 * 本体アップロード（assets/image|splat|zip|document/…）は必ず弾く。
 */
const MEDIA_EXT = /\.(jpe?g|png|webp|gif|avif|svg|ico|mp4|webm|css|woff2?)$/i;

export function isLegacyMarketingAssetPath(path: string[]): boolean {
  if (path.length === 1) return MEDIA_EXT.test(path[0]);
  if (path.length === 2 && path[0] === "logo") return MEDIA_EXT.test(path[1]);
  return false;
}
