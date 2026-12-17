/**
 * Proxy (Next.js 16's renamed middleware) composed with Clerk.
 * Protects authenticated routes optimistically; role checks (admin) are
 * enforced again in the DAL/layouts. Clerk validates the session token at the
 * edge against its JWKS — no DB call here.
 */
import { clerkMiddleware } from "@clerk/nextjs/server";
import { type NextRequest, NextResponse } from "next/server";
import { embedTokenFromPath } from "@/lib/embed-domains";
import { frameAncestorsForEmbed } from "@/lib/embed-policy-edge";

// 保護対象は locale を剥がした素のパスで判定する（/en/admin も守る）。
// ⚠ /works/** は入れない（実績＆技術ブログは公開ページ。記事単位の非公開は
//    KV ゲーティング側で行う → src/lib/works-gating.ts）。
const PROTECTED = /^\/(account|dashboard|admin|onboarding)(?:\/|$)/;

/* ══════════════════════════════════════════════════════════════════════
 * ホスト振り分け（2026-09-03 works 統合）
 *
 * works（実績＆技術ブログ）は URL を1文字も変えられない（本人指示 2026-08-16。
 * X で共有済みのリンクを全部生かすため）。そこで **web.locahun3d.com の
 * カスタムドメインをこの Worker へ付け替え**、旧マーケサイト Worker
 * (`locahun3dwebsite`) を退役させる。
 *
 *   web.locahun3d.com  … /works/** ・ /en/works/** ・ /assets/** だけを配る。
 *                        それ以外は locahun3d.com へ 301（旧 worker.js の
 *                        RETIRE 表をそのまま移植）。
 *   locahun3d.com      … /works/** ・ /en/works/** は web.locahun3d.com へ 301。
 *                        正典URLを1つに保つ（重複コンテンツを作らない）。
 *   その他(workers.dev / localhost) … 素通し（検証用）。
 * ══════════════════════════════════════════════════════════════════════ */
const WORKS_HOST = "web.locahun3d.com";
const ONLINE_HOST = "locahun3d.com";
const ONLINE_ORIGIN = `https://${ONLINE_HOST}`;

/** 旧マーケサイトのページ → オンライン版の着地先（digiroke3d_Web/worker.js より移植）。 */
const RETIRE: Record<string, string> = {
  "/": "/",
  "/index.html": "/",
  "/locahun3d_manifesto.html": "/",
  "/locahun3d_demo.html": "/pricing", // 料金・デモ統合先（#estimate にシミュレーター）
  "/locahun3d_contact.html": "/contact",
  "/locahun3d_data.html": "/#service", // データ活用 → トップのサービス紹介
  "/locahun3d_pitch_hub.html": "/",
  "/locahun3d_privacy.html": "/privacy",
  "/locahun3d_online.html": "/",
  "/en": "/en",
  "/en/": "/en",
  "/en/index.html": "/en",
  "/en/locahun3d_manifesto.html": "/en",
  "/en/locahun3d_demo.html": "/en/pricing",
  "/en/locahun3d_contact.html": "/en/contact",
  "/en/locahun3d_data.html": "/en#service",
  "/en/locahun3d_pitch_hub.html": "/en",
  "/en/locahun3d_privacy.html": "/en/privacy",
  "/en/locahun3d_online.html": "/en",
};

/** 旧マーケサイト Worker だけが持っていた API。退役を明示する。 */
const GONE = /^\/api\/(contact|works)(?:\/|$)/;

/** works として web.locahun3d.com で配り続けるパス。 */
const WORKS_PATH = /^\/(?:en\/)?works(?:\/|$)/;

/**
 * works の目次。/works・/works/（EN も）にはページが無く 404 だったので、目次の正典URL
 * /works/index.html へ送る。記事URL（/works/<slug>.html）には一致しない。
 */
const WORKS_ROOT = /^\/(en\/)?works\/?$/;

/**
 * web.locahun3d.com でも素通しが要るパス（Next のランタイム資産・Clerk・クローラ向け）。
 * /api/csp-report: CSP の report-uri は相対（next.config.ts）なので works ホストのページの
 * 違反報告はそのホストへ POST される。301 にすると報告が捨てられるため素通しする
 * （受け口はホストを見ない）。
 */
const PASSTHROUGH = /^\/(?:_next|__clerk)(?:\/|$)|^\/vendor\/budoux-[\w.-]+\.mjs$|^\/(?:robots\.txt|sitemap\.xml|api\/csp-report)$/;

function hostOf(req: NextRequest): string {
  return (req.headers.get("host") ?? "").split(":")[0].toLowerCase();
}

/**
 * ホストに応じた 301/410 を返す。素通しでよければ null。
 * Clerk より前に評価する（認証を通す必要がないリダイレクトのため）。
 */
function hostRouting(req: NextRequest): NextResponse | null {
  const host = hostOf(req);
  const { pathname } = req.nextUrl;

  // 両ホスト共通（どちらも works を配る）。同じホストの目次へ。
  const worksRoot = pathname.match(WORKS_ROOT);
  if (worksRoot && (host === WORKS_HOST || host === ONLINE_HOST || host === `www.${ONLINE_HOST}`)) {
    return NextResponse.redirect(new URL(`/${worksRoot[1] ?? ""}works/index.html`, req.url), 301);
  }

  if (host === WORKS_HOST) {
    if (WORKS_PATH.test(pathname) || pathname.startsWith("/assets/") || PASSTHROUGH.test(pathname)) {
      return null;
    }
    if (GONE.test(pathname)) {
      return new NextResponse("Gone", {
        status: 410,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }
    const mapped = Object.prototype.hasOwnProperty.call(RETIRE, pathname)
      ? RETIRE[pathname]
      : "/";
    return NextResponse.redirect(new URL(mapped, ONLINE_ORIGIN), 301);
  }

  // 2026-09-26 本人指示「サイトマップのURLに works をコピーして移動／旧ページのURLは
  // そのままにしつつ、移行する」。本体ホストでも同じ記事を配り、正典URL(canonical)を
  // locahun3d.com 側に置いて検索の評価を1つのドメインへ寄せる。
  // web.locahun3d.com の従来URLは今までどおり生きている（301にしない＝共有済みリンクを壊さない）。
  if (host === ONLINE_HOST || host === `www.${ONLINE_HOST}`) {
    if (WORKS_PATH.test(pathname)) return null;
  }

  return null;
}

const clerkHandler = clerkMiddleware(async (auth, req) => {
  const url = req.nextUrl;
  const isEn = url.pathname === "/en" || url.pathname.startsWith("/en/");
  const basePath = isEn ? url.pathname.replace(/^\/en/, "") || "/" : url.pathname;

  if (PROTECTED.test(basePath)) {
    // EN のページから来た未ログインの人は EN のログイン画面へ（2026-10-16: /en/onboarding 等が
    // 既定の日本語 /sign-in に飛んでいた）。戻り先は元の EN の URL のまま。
    // 戻り先は req.url（Cloudflare が決めるホスト）から作る。Clerk 既定の転送先は
    // X-Forwarded-Host を信じるので、ヘッダーを差し込まれると他ホストの /sign-in へ飛ばせた
    // （監査 BB-4）。Server Action だけは従来どおり Clerk に任せる（401 を返す）。
    const isAction = req.headers.has("next-action");
    await auth.protect(
      isEn
        ? { unauthenticatedUrl: `${url.origin}/en/sign-in?redirect_url=${encodeURIComponent(url.href)}` }
        : isAction
          ? undefined
          : { unauthenticatedUrl: `${new URL(req.url).origin}/sign-in?redirect_url=${encodeURIComponent(req.url)}` },
    );
  }

  // /en は素のルートへ rewrite し、x-locale=en を上流(RSC)へ渡す。
  if (isEn) {
    const rewriteUrl = url.clone();
    rewriteUrl.pathname = basePath;
    const requestHeaders = new Headers(req.headers);
    requestHeaders.set("x-locale", "en");
    if (basePath.startsWith("/embed/")) requestHeaders.set("x-embed", "1");
    return withEmbedFramePolicy(
      basePath,
      NextResponse.rewrite(rewriteUrl, {
        request: { headers: requestHeaders },
      }),
    );
  }

  /* 埋め込みページ(/embed/*)であることを RSC へ渡す。App Router の layout は
   * 自分の pathname を知る手段が無いため、ルート layout でサイトのヘッダー/
   * フッターを外す判定に使う（iframe 内で当社のナビが二重に出ると掲載者の
   * サイトデザインを壊す。DECISION_LOG D-008）。
   *
   * パス文字列そのものではなく固定値 "1" を送るのは意図的:
   * ヘッダー値に非ASCII（日本語スラッグ等）が入ると Node が
   * "Invalid header found" で落ちるため、値を持たせない。
   * 埋め込み以外のリクエストでは何も返さず Clerk の応答をそのまま通す
   * （NextResponse.next() を毎回返すと Clerk の認証ヘッダー装飾を壊しうる）。 */
  // 3DGS編集の別ウィンドウ(/scene-edit/*)もサイトのヘッダー/フッターを外し、画面全体を編集に使う。
  if (basePath.startsWith("/embed/") || basePath.startsWith("/scene-edit/")) {
    const requestHeaders = new Headers(req.headers);
    requestHeaders.set("x-embed", "1");
    return withEmbedFramePolicy(
      basePath,
      NextResponse.next({ request: { headers: requestHeaders } }),
    );
  }
});

/**
 * 埋め込みごとの「貼ってよいサイト」を CSP frame-ancestors で強制する（2026-10-08・利用規約 第7条）。
 * 許可リストが未設定（既存の埋め込みすべて）ならヘッダーを付けない＝従来どおり。
 * 取得に失敗・時間切れでも付けないだけで、応答そのものは止めない（embed-policy-edge.ts）。
 */
async function withEmbedFramePolicy(basePath: string, res: NextResponse): Promise<NextResponse> {
  const token = embedTokenFromPath(basePath);
  if (!token) return res;
  const csp = await frameAncestorsForEmbed(token);
  if (csp) res.headers.set("Content-Security-Policy", csp);
  return res;
}

/**
 * Guard against malformed / garbage Clerk session cookies on PUBLIC routes.
 *
 * Clerk's `authenticateRequest()` can throw a raw SyntaxError (via
 * `JSON.parse` inside `decodeJwt`) when the `__session` cookie value is
 * not a valid base64url-encoded JWT — for example when a browser sends a
 * stale or corrupted token.  Because the middleware throws before it can
 * decorate the response with `x-clerk-auth-status`, RSC's `auth()` helper
 * never sees the Clerk header and throws its own "middleware not running"
 * error, which surfaces as HTTP 500.
 *
 * Fix: catch any unhandled error from `clerkHandler`.
 * - Public route → return NextResponse.next() pre-seeded with
 *   `x-clerk-auth-status: signed-out` so RSC sees a valid (signed-out)
 *   auth state.  The user is treated as unauthenticated, exactly as if
 *   they had no cookie at all.  We ALSO expire the offending Clerk cookies
 *   so the browser stops resending them — otherwise a returning visitor
 *   keeps hitting the same broken-cookie path on every request. Server-side
 *   degradation alone is not enough: Clerk's own client-side JS
 *   (clerk.browser.js) reads these cookies directly and can itself hang
 *   mid-init on a stale/duplicate one, leaving the sign-in widget blank and
 *   forcing an unexplained redirect away from /sign-in — independent of
 *   whatever the server returned. Clearing lets the browser self-heal.
 *
 *   Clerk suffixes its cookie names per-instance (e.g. `__session_MgkJwgE_`
 *   alongside plain `__session`) — this shows up in the wild whenever a
 *   browser has cookies from more than one Clerk instance (dev vs. prod,
 *   or after a Clerk instance was recreated). A fixed name list would miss
 *   the suffixed variants, so we scan the request's actual cookie jar and
 *   clear anything matching a known Clerk prefix instead of a fixed list.
 * - Protected route → rethrow so the request is not silently admitted;
 *   in practice Clerk's handshake mechanism handles expired-but-validly-
 *   formed tokens before this fallback is reached.
 */
// Clerk cookie name prefixes (prod + suffixed instance variants, e.g.
// `__session_MgkJwgE_`). Any cookie starting with one of these is cleared
// on a broken-token error so it can't wedge the client-side sign-in flow.
const CLERK_COOKIE_PREFIXES = ["__session", "__client", "clerk_active_context"];
export default async function middleware(
  req: NextRequest,
  event: Parameters<typeof clerkHandler>[1],
) {
  // 2026-12-16 ISMS: http:// で来たら https:// へ（HSTS は2回目以降にしか効かず、初回は平文でページが返っていた）。
  // 本番ホストだけ。手元（localhost）は対象外。静的ファイルは Cloudflare の「Always Use HTTPS」で塞ぐ。
  // 判定は Cloudflare が付ける cf-visitor（{"scheme":"http"}）だけで行う。無い・読めない時は何もしない（ループ防止）。
  // 2026-12-17 検証環境（staging.locahun3d.com）は検索に出さない。
  if (/^staging\./i.test(req.nextUrl.hostname)) {
    if (req.nextUrl.pathname === "/robots.txt") {
      return new NextResponse("User-agent: *\nDisallow: /\n", { headers: { "content-type": "text/plain", "x-robots-tag": "noindex, nofollow" } });
    }
    // 2026-12-17 検証環境の入口（Cloudflare Access の代わり）。合言葉は Worker シークレット
    // STAGING_GATE_TOKEN。/__staging-gate?k=<合言葉> で 30 日の Cookie を置き、無ければ 404。
    // シークレット未設定なら全部閉じる（fail-closed）。
    const gate = process.env.STAGING_GATE_TOKEN || "";
    const noindex = { "x-robots-tag": "noindex, nofollow", "cache-control": "no-store" };
    if (req.nextUrl.pathname === "/__staging-gate") {
      const k = req.nextUrl.searchParams.get("k") || "";
      if (!gate || k !== gate) return new NextResponse("Not found", { status: 404, headers: noindex });
      const res = NextResponse.redirect(new URL("/", req.url), 303);
      res.cookies.set("l3d_stg", gate, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 30 });
      return res;
    }
    if (!gate || req.cookies.get("l3d_stg")?.value !== gate) {
      return new NextResponse("Not found", { status: 404, headers: noindex });
    }
  }
  const visitor = req.headers.get("cf-visitor") ?? "";
  if (/"scheme"\s*:\s*"http"/.test(visitor) && /(^|\.)locahun3d\.com$/i.test(req.nextUrl.hostname)) {
    const u = req.nextUrl.clone();
    u.protocol = "https:";
    u.port = "";
    return NextResponse.redirect(u, 308);
  }
  // ホスト振り分けは Clerk より前。web.locahun3d.com の退役ページや
  // 正典URL統一の 301 は認証と無関係で、Clerk を通す必要がない。
  const routed = hostRouting(req);
  if (routed) return routed;

  try {
    return await clerkHandler(req, event);
  } catch (err) {
    const url = req.nextUrl;
    const isEn = url.pathname === "/en" || url.pathname.startsWith("/en/");
    const basePath = isEn
      ? url.pathname.replace(/^\/en/, "") || "/"
      : url.pathname;

    // Rethrow on protected routes — we must never silently admit a broken
    // token to an authenticated area.
    if (PROTECTED.test(basePath)) throw err;

    // Public route: degrade to "signed-out".
    // Inject `x-clerk-auth-status: signed-out` via the Next.js
    // x-middleware-override-headers mechanism so that RSC's auth() call
    // reads a valid (signed-out) state instead of throwing.
    const res = NextResponse.next();
    const OVERRIDE = "x-middleware-override-headers";
    const PREFIX = "x-middleware-request";
    const STATUS_HEADER = "x-clerk-auth-status";

    // Copy existing request headers into the override set (required by Next.js).
    const existingKeys = [...req.headers.keys()];
    res.headers.set(OVERRIDE, [...existingKeys, STATUS_HEADER].join(","));
    req.headers.forEach((val, key) => {
      res.headers.set(`${PREFIX}-${key}`, val);
    });
    res.headers.set(`${PREFIX}-${STATUS_HEADER}`, "signed-out");

    // Self-heal: expire every Clerk cookie actually present on the request
    // (matched by prefix, so suffixed instance variants are caught too), so
    // the browser drops them and stops resending stale/duplicate state.
    const clerkCookieNames = req.cookies
      .getAll()
      .map((c) => c.name)
      .filter((name) =>
        CLERK_COOKIE_PREFIXES.some((prefix) => name.startsWith(prefix)),
      );
    for (const name of clerkCookieNames) {
      // Clear both the host-only and the apex-domain (.locahun3d.com)
      // variants — Clerk's production instance sets cookies on the apex so
      // they are shared with sub-domains, and we can't know which form the
      // browser holds. Two Set-Cookie headers cover both.
      res.headers.append(
        "set-cookie",
        `${name}=; Path=/; Max-Age=0; Secure; SameSite=Lax`,
      );
      res.headers.append(
        "set-cookie",
        `${name}=; Path=/; Max-Age=0; Domain=.locahun3d.com; Secure; SameSite=Lax`,
      );
    }

    return res;
  }
}

export const config = {
  matcher: [
    // Skip Next internals and static files unless found in search params
    // ⚠ 拡張子の除外リストから **html を外してある**（2026-09-03 works 統合）。
    //    works の正典URLは /works/<slug>.html・/en/works/<slug>.html で、
    //    ・/en/** → 素パスへの rewrite（x-locale=en）
    //    ・web.locahun3d.com / locahun3d.com のホスト振り分け 301
    //    のどちらも middleware でしか行えない。html を除外したままだと
    //    EN 記事が日本語で出て、旧マーケサイトのページも 301 されない。
    // ⚠ 2026-09-04: 拡張子による除外そのものをやめた。除外パスで **存在しない**
    //    ファイル（/favicon.ico・/foo.svg 等）を要求されると、404 ページのルート
    //    layout が SiteHeader → Clerk の auth() を呼び「clerkMiddleware() を検出
    //    できない」で **500** になっていた（本番実測。ブラウザは /favicon.ico を
    //    毎ページ自動要求する）。middleware を全パスで動かせば 404 が正しく返る。
    //    コストは public/ の実ファイルや R2 配信ルートにも Clerk の軽い検証が
    //    走る程度（DB は叩かない）。_next の内部資産だけは除外。
    "/((?!_next/static|_next/image).*)",
    // Always run for API/clerk routes
    "/(api|trpc)(.*)",
    "/__clerk/:path*",
  ],
};
