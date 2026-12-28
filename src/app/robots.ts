import type { MetadataRoute } from "next";

const SITE_URL = process.env.NEXT_PUBLIC_APP_URL ?? "https://locahun3d.com";

/**
 * 会員専用・管理系・APIはクロール対象外にする。公開マーケティングページ
 * (/, /properties, /properties/[id], /pricing とその /en 版) のみ許可。
 * ⚠ 2026-08-16: /about は / の #service へ、/demo は /pricing へ統合（redirect のみ）。
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      // 2026-12-28: 物件の写真は /api/r2/assets/image/ から配る。/api/ を一律に禁じると、robots.txt を守る
      // X などが物件URLのサムネイルを取りに行けないので、写真の場所だけ許可する（長いほうの指定が勝つ）。
      allow: ["/", "/api/r2/assets/image/", "/api/r2/uploads/viewstudio-suidoubashi/"], // 後ろの1件だけ旧アップロード先に写真がある
      disallow: [
        "/admin",
        "/admin/",
        "/dashboard",
        "/dashboard/",
        "/account",
        "/account/",
        "/api/",
        "/onboarding",
        "/cart",
        "/sign-in",
        "/sign-up",
        // 2026-09-26: works（実績＆技術ブログ）はクロール可にした（本人指示）。
        // 記事ごとの非公開は KV ゲーティング＋各ページの robots で制御する。
      ],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
