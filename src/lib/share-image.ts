import type { Metadata } from "next";

/**
 * SNS・チャットに URL を貼ったときのサムネイル（og:image / twitter:image）。
 * 2026-12-28 本人指示「固有の画像がきちんとそれぞれ割り当てられて欲しい」。
 *
 * 画像は public/og/<key>-<ja|en>.jpg（1200×630）。scripts/build-og-cards.mjs で作る。
 * ページを足したら、そこにも1件足して画像を作り、generateMetadata で ...shareImage(key, en) を広げる。
 * SNS 側は画像を URL 単位で覚えるので、絵を差し替えたら VERSION を上げる。
 */
const VERSION = "1228";

export type ShareCard =
  | "vfx" | "locahun" | "pricing" | "properties" | "sign-up" | "sign-in"
  | "contact" | "contact-request" | "contact-listing" | "contact-license" | "contact-vfx" | "contact-scan" | "contact-sample"
  | "terms-service" | "terms-listing" | "terms-revenue" | "terms-data" | "terms-submission" | "privacy" | "tokushoho"
  | "board";

function build(image: { url: string; width?: number; height?: number }, en: boolean): Pick<Metadata, "openGraph" | "twitter"> {
  return {
    // openGraph はページ側で書くとルート layout の分が丸ごと置き換わる。type・siteName・locale もここで入れる。
    openGraph: { type: "website", siteName: en ? "Locahun 3D" : "ロケハン3D", locale: en ? "en_US" : "ja_JP", images: [image] },
    twitter: { card: "summary_large_image", images: [image.url] },
  };
}

/** 固定ページ用（ページごとの専用画像）。 */
export function shareImage(card: ShareCard, en: boolean) {
  return build({ url: `/og/${card}-${en ? "en" : "ja"}.jpg?v=${VERSION}`, width: 1200, height: 630 }, en);
}

/** 物件用（カバー写真）。写真が無ければ空を返し、共通画像のままにする。 */
export function sharePhoto(src: string | undefined, en: boolean) {
  if (!src) return {};
  const site = process.env.NEXT_PUBLIC_APP_URL ?? "https://locahun3d.com";
  // クローラーは外部から取りに来るので絶対URLにする。
  return build({ url: src.startsWith("http") ? src : `${site}${src.startsWith("/") ? "" : "/"}${src}` }, en);
}
