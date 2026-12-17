import { getCloudflareContext } from "@opennextjs/cloudflare";
import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/dal";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyBucket = any;

function toR2Range(header: string): { offset: number; length: number } | { suffix: number } | null {
  const m1 = header.match(/^bytes=(\d+)-(\d+)$/);
  if (m1) return { offset: parseInt(m1[1], 10), length: parseInt(m1[2], 10) - parseInt(m1[1], 10) + 1 };
  const m2 = header.match(/^bytes=(\d+)-$/);
  if (m2) return { offset: parseInt(m2[1], 10), length: 1024 * 1024 * 16 };
  const m3 = header.match(/^bytes=-(\d+)$/);
  if (m3) return { suffix: parseInt(m3[1], 10) };
  return null;
}

async function getBucket(): Promise<AnyBucket> {
  const { env } = await getCloudflareContext();
  return (env as Record<string, unknown>).R2_ASSETS;
}

// この route は GET に認証チェックが一切無い（画像等の公開アセット配信用）。
// 3DGS データ形式は /api/viewer-stream （Clerk 認証 + 閲覧権限チェック済み）
// 経由でのみ配信すること。以前は .zip 等が抜けており、URL さえ知っていれば
// 誰でも購読/トークン消費なしに 3DGS スキャンを丸ごと取得できてしまう欠陥が
// あった（実測で確認・修正済み）。オフラインビューアーの対応形式一覧
// （.splat/.ply/.spz/.ksplat/.rad/.sog/.pcsogs/.pcsogszip/.obj/.gltf/.glb/.fbx/.zip）
// を漏れなくブロックする。
const BLOCKED_3DGS_RE =
  /\.(splat|ply|spz|ksplat|rad|sog|pcsogs|pcsogszip|obj|gltf|glb|fbx|zip)$/i;

/**
 * 隔離中のファイル（スタジオから届いてまだ採用していない写真）は、この無認証の
 * 配信口から絶対に出さない（2026-09-26）。見られるのは管理画面用の
 * /api/studio-photos/<id>/file（requireAdmin）だけ。
 */
const QUARANTINE_RE = /^quarantine\//i;

/**
 * 2026-11-01 セキュリティ監査: この無認証の口は「拒否リスト」だけだったため、同じバケットに残っていた
 * D1 移行前の旧データ（users/<id>.json の会員情報、inquiries/、_properties/、_assets/、
 * site-settings.json 等）が誰でも読めた。配ってよい接頭辞と種類だけを通す「許可リスト」にする。
 * 物件・素材の画像／動画／図面は assets/ と uploads/、持ち込みスキャンの見本画像は scan-submissions/。
 */
const PUBLIC_PREFIX_RE = /^(assets|uploads|scan-submissions)\//;
const PUBLIC_EXT_RE = /\.(jpe?g|png|webp|gif|avif|svg|mp4|webm|mov|m4v|pdf)$/i;
function isPublicKey(key: string): boolean {
  return PUBLIC_PREFIX_RE.test(key) && PUBLIC_EXT_RE.test(key) && !key.split("/").some((seg) => seg === ".." || seg === ".");
}

/**
 * 大きいボディは Cache-Control: public を付けない。
 * Workers 経由の大容量ストリームは途中切断されることがあり（実測: 116MB zip が
 * 56MB/40KB で truncate）、切れた本体が public キャッシュに保存されると、その URL は
 * TTL が切れるまで「壊れた ZIP」を返し続ける（invalid zip data が固定化する事故の元）。
 * 小さいファイル（画像等）は従来どおりキャッシュしてよい。
 */
const NO_CACHE_BYTES = 8 * 1024 * 1024;
function cacheControlFor(totalSize: number): string {
  return totalSize > NO_CACHE_BYTES
    ? "no-store"
    : "public, max-age=3600, stale-while-revalidate=86400";
}

/**
 * Serve files from R2 bucket at /api/r2/<key>.
 * 3DGS data files (.splat/.ply/.ksplat/.rad) are blocked — use /api/viewer-asset instead.
 * Single R2 call per Range request — avoids head()+get() double-call
 * that caused 503s under Spark's 12-parallel-fetcher load.
 */
/**
 * 2026-10-23 セキュリティ監査: 保存された Content-Type をそのまま返していたため、将来 HTML や SVG が
 * 置かれると locahun3d.com 上で実行される（保存型XSS）。文書として開かれたときに何も実行できないよう
 * CSP の sandbox を付け、スクリプトを含み得る種類はダウンロード扱いにする。<img>/<video> での表示には
 * 影響しない。PDF だけはブラウザの表示が sandbox で止まるので CSP を付けない。
 */
const ACTIVE_CONTENT = /^(text\/html|application\/xhtml\+xml|image\/svg\+xml|text\/xml|application\/xml|text\/javascript|application\/javascript|application\/ecmascript)/i;
function hardenServedFile(headers: Headers, contentType: string): void {
  headers.set("X-Content-Type-Options", "nosniff");
  if (!/^application\/pdf/i.test(contentType)) {
    headers.set("Content-Security-Policy", "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; sandbox");
  }
  if (ACTIVE_CONTENT.test(contentType)) headers.set("Content-Disposition", "attachment");
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const { path } = await params;
  const key = path.join("/");

  if (QUARANTINE_RE.test(key)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  if (BLOCKED_3DGS_RE.test(key)) {
    return NextResponse.json({ error: "Use /api/viewer-asset for 3DGS data" }, { status: 403 });
  }

  if (!isPublicKey(key)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }


  const rangeHeader = req.headers.get("range");

  // Next.js/OpenNext は既定で全レスポンスに RSC 用の Vary（next-router-state-tree
  // 等）を付与し、ヘッダーで上書きしても消えず追記される。これだと Cloudflare の
  // エッジキャッシュが Vary 起因で実質効かない（実測: CF-Cache-Status が付かない。
  // Cache Rule をダッシュボード側で作っても同様に無反応だった＝この Workers Route
  // 構成では zone 側のキャッシュ評価自体が素通りしている可能性が高い）。
  // 画像等の小容量・非 Range リクエストは Workers の Cache API で明示的に
  // キャッシュする。
  //
  // ⚠ 過去に一度この方式で本番 500 エラーを起こした（ctx.waitUntil に渡した
  // 非同期 cache.put() の失敗が同一 Worker 内の他リクエストへ波及したと推定）。
  // 今回は cache 読み書きを丸ごと try/catch で包み、失敗しても必ず通常の R2
  // レスポンスを返す（キャッシュはあくまで副次的な高速化で、失敗しても機能に
  // 影響させない）。put も待ち受けずに投げっぱなしにしない（await して例外を
  // このリクエストのスコープ内で確実に握り潰す）。
  let cache: Cache | undefined;
  try {
    cache = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
  } catch {
    cache = undefined;
  }
  // キャッシュのキーは素の Request（URL だけ）。NextRequest をそのまま渡すと Workers の Cache API が
  // "Invalid URL: [object Request]" で毎回失敗し、全画像が R2 直読みになっていた（2026-12-17 本番ログ）。
  const cacheKey = new Request(req.url, { method: "GET" });
  if (cache && !rangeHeader && req.method !== "HEAD") {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) {
        const h = new Headers(hit.headers);
        h.set("X-L3D-Cache", "hit");
        return new Response(hit.body, { status: hit.status, headers: h });
      }
    } catch (e) {
      console.warn("[r2] cache match failed, falling through to R2:", e);
    }
  }

  try {
    const bucket = await getBucket();
    if (!bucket) {
      return NextResponse.json({ error: "R2 not configured" }, { status: 503 });
    }

    if (rangeHeader) {
      const r2range = toR2Range(rangeHeader);
      if (!r2range) {
        return new NextResponse("Bad Range", { status: 400 });
      }

      const obj = await bucket.get(key, { range: r2range });
      if (!obj) return new NextResponse("Not found", { status: 404 });

      const total = obj.size;
      const offset = obj.range?.offset ?? 0;
      const length = obj.range?.length ?? (await obj.arrayBuffer()).byteLength;
      const end = offset + length - 1;

      const headers = new Headers();
      headers.set("Content-Type", obj.httpMetadata?.contentType || "application/octet-stream");
      hardenServedFile(headers, obj.httpMetadata?.contentType || "application/octet-stream");
      headers.set("Content-Length", String(length));
      headers.set("Content-Range", `bytes ${offset}-${end}/${total}`);
      headers.set("Accept-Ranges", "bytes");
      headers.set("Cache-Control", cacheControlFor(total));
      headers.set("ETag", obj.httpEtag);
      headers.set("Last-Modified", obj.uploaded.toUTCString());
      // Next.js/OpenNext は既定で全レスポンスに RSC 用の
      // "Vary: rsc, next-router-state-tree, ..." を付与するが、これは生バイナリ
      // 配信には無関係かつリクエストごとに変わり得るヘッダーのため、Cloudflare
      // のエッジキャッシュがほぼ効かなくなる（実測: CF-Cache-Status が付かない）。
      // 明示的に上書きして純粋なバイナリ配信として正しくキャッシュさせる。
      headers.set("Vary", "Accept-Encoding");

      return new NextResponse(obj.body as ReadableStream, { status: 206, headers });
    }

    // Full response
    const obj = await (req.method === "HEAD" ? bucket.head(key) : bucket.get(key));
    if (!obj) return new NextResponse("Not found", { status: 404 });

    const size = obj.size ?? 0;
    const cacheable = !!cache && size > 0 && size <= NO_CACHE_BYTES;

    const headers = new Headers();
    headers.set("Content-Type", obj.httpMetadata?.contentType || "application/octet-stream");
      hardenServedFile(headers, obj.httpMetadata?.contentType || "application/octet-stream");
    headers.set("Content-Length", String(obj.size));
    headers.set("Accept-Ranges", "bytes");
    headers.set("Cache-Control", cacheControlFor(size));
    headers.set("Vary", "Accept-Encoding");
    headers.set("ETag", obj.httpEtag);
    headers.set("Last-Modified", obj.uploaded.toUTCString());
    if (req.method === "HEAD") return new NextResponse(null, { headers });

    // 小容量ファイル（画像等）は body をバッファ化して Cache API にも保存する
    // （ReadableStream は 1 回しか消費できないため、バッファ化するなら
    // obj.body を後から使うフォールバックは書かない — 既に消費済みで空になる
    // 事故になる。バッファ化に失敗したら素直にエラーとして扱う）。
    if (cacheable) {
      const buf = await obj.arrayBuffer();
      const res = new NextResponse(buf, { headers });
      // キャッシュ保存は完全に副次的な処理。プレーンな Response（NextResponse
      // ではない）に対して行い、失敗してもこのリクエストの応答には影響しない。
      try {
        const cacheEntry = new Response(buf, { status: 200, headers: new Headers(headers) });
        await cache!.put(cacheKey, cacheEntry);
      } catch (e) {
        console.warn("[r2] cache put failed (non-fatal):", e);
      }
      return res;
    }

    return new NextResponse(obj.body as ReadableStream, { headers });
  } catch (e) {
    console.error("R2 fetch error:", e);
    return NextResponse.json({ error: "R2 fetch failed" }, { status: 500 });
  }
}

export async function HEAD(req: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  // Keep geometry blocking ahead of metadata access; do not populate GET cache.
  const response = await GET(req, context);
  await response.body?.cancel();
  return new NextResponse(null, { status: response.status, headers: response.headers });
}

/**
 * Upload file to R2 (admin only).
 */
export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
) {
  await requireAdmin();
  const { path } = await params;
  const key = path.join("/");

  try {
    const bucket = await getBucket();
    if (!bucket) {
      return NextResponse.json({ error: "R2 not configured" }, { status: 503 });
    }

    const body = req.body;
    if (!body) {
      return NextResponse.json({ error: "No body" }, { status: 400 });
    }

    await bucket.put(key, body, {
      httpMetadata: { contentType: req.headers.get("content-type") || "application/octet-stream" },
    });

    return NextResponse.json({ ok: true, key });
  } catch (e) {
    console.error("R2 upload error:", e);
    return NextResponse.json({ error: "R2 upload failed" }, { status: 500 });
  }
}
