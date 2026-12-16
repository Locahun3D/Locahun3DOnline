import type { NextConfig } from "next";

const r2Host = (() => {
  try {
    return process.env.R2_PUBLIC_URL
      ? new URL(process.env.R2_PUBLIC_URL).hostname
      : null;
  } catch {
    return null;
  }
})();

// 2026-12-09 L2: CSP はまず Report-Only（違反はブラウザのコンソールに出るだけで、何も止めない）。
// Clerk・Stripe・Turnstile・Mapbox・ビューアー（blob/wasm worker）で違反が出ないのを見てから本適用する。
const cspReportOnly = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: https://clerk.locahun3d.com https://*.clerk.accounts.dev https://js.stripe.com https://challenges.cloudflare.com https://api.mapbox.com https://www.googletagmanager.com https://static.cloudflareinsights.com",
  "style-src 'self' 'unsafe-inline' https:",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https:",
  "connect-src 'self' data: blob: https: wss:",
  "media-src 'self' blob: https:",
  "worker-src 'self' blob:",
  "frame-src 'self' https://js.stripe.com https://hooks.stripe.com https://challenges.cloudflare.com https://www.youtube.com https://www.youtube-nocookie.com https://www.google.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://checkout.stripe.com https://clerk.locahun3d.com",
  // 2026-12-16 ISMS T6: 違反を集めて（/admin/audit に表示）、0件を確かめてから本適用する
  "report-uri /api/csp-report",
].join("; ");

const nextConfig: NextConfig = {
  // 2026-12-09 L4: x-powered-by: Next.js を出さない。
  poweredByHeader: false,
  experimental: {
    proxyClientMaxBodySize: '2gb',
    serverActions: {
      // バグ報告の画像添付（最大3枚×8MB）を Server Action で受けるため、
      // 既定1MBから引き上げる。
      bodySizeLimit: "30mb",
    },
  },
  images: {
    remotePatterns: [
      ...(r2Host ? [{ protocol: "https" as const, hostname: r2Host }] : []),
    ],
  },
  async rewrites() {
    return [
      {
        source: "/uploads/:path*",
        destination: "/api/r2/uploads/:path*",
      },
    ];
  },
  async headers() {
    // X-Frame-Options は本番のみ DENY。dev ではレスポンシブ検証用に
    // 同一オリジン iframe プレビューを許可する（本番のクリックジャッキング対策は維持）。
    const frameGuard =
      process.env.NODE_ENV === "production"
        ? [{ key: "X-Frame-Options", value: "DENY" }]
        : [];
    return [
      // 2026-12-17 検証環境（staging.locahun3d.com）は検索に出さない。
      { source: "/:path*", has: [{ type: "host", value: "staging.locahun3d.com" }], headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] },
      // ⚠ /embed/* だけは frameGuard を付けない。掲載者が自社サイトへ 3D ツアーを
      // iframe で貼るための商品（DECISION_LOG D-008）であり、X-Frame-Options: DENY
      // が付くと全ての埋め込みが本番でのみ無言で壊れる（dev では再現しない）。
      // X-Frame-Options は後から緩められないヘッダなので、ここで除外するしかない。
      // headers が空配列のルートは Next.js が起動時に弾くため、本番(frameGuard
      // が非空)のときだけこのエントリを足す。
      ...(frameGuard.length
        ? [{ source: "/((?!embed/).*)", headers: frameGuard }]
        : []),
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-DNS-Prefetch-Control", value: "off" },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(self)",
          },
          { key: "Content-Security-Policy-Report-Only", value: cspReportOnly },
        ],
      },
    ];
  },
};

export default nextConfig;
