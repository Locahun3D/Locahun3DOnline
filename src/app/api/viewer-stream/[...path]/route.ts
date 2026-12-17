import { getCloudflareContext } from "@opennextjs/cloudflare";
import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/dal";
import { repo as propertyRepo } from "@/lib/store";
import { canViewBackyard, canViewConfidential, canViewNdaOnly } from "@/lib/account-schema";
import { getSettings } from "@/lib/site-settings";
import { isFreePeriodActive } from "@/lib/settings-schema";
import { viewerStreamTokenGrant } from "@/lib/viewer-stream-grant";
import { readStoredRadEntry, mapRangeIntoEntry, type StoredEntry } from "@/lib/zip-stored-entry";
import { streamContentEtag } from "@/lib/stream-content-etag";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyBucket = any;

/** 保存済みURL（絶対URL / 相対 /api/r2/... ...）から R2 オブジェクトキーを導く。
 *  /api/viewer-asset の toR2Key と同一ロジック（キー突合のため揃える必要がある）。 */
function toR2Key(url: string): string | null {
  if (!url) return null;
  let path = url;
  if (/^https?:\/\//.test(url)) {
    try {
      path = new URL(url).pathname;
    } catch {
      return null;
    }
  }
  path = path.replace(/^\/+/, "").replace(/^api\/r2\//, "");
  return path || null;
}

// Formats the offline viewer can actually load (mirrors the dropzone accept list:
// .splat,.ply,.spz,.ksplat,.rad,.sog,.pcsogs,.pcsogszip,.obj,.gltf,.glb,.fbx,.zip,.json).
// The original list omitted .zip et al, so every ZIP-packaged scene 403'd here and the
// viewer fell back to the blank dropzone. This route is already gated by auth + viewer
// access, so widening the extension allowlist to the viewer's real set is safe.
const ALLOWED_RE =
  /\.(splat|ply|spz|ksplat|rad|sog|pcsogs|pcsogszip|obj|gltf|glb|fbx|zip|json)$/i;

function toR2Range(header: string): { offset: number; length: number } | { suffix: number } | null {
  const m1 = header.match(/^bytes=(\d+)-(\d+)$/);
  if (m1) return { offset: parseInt(m1[1], 10), length: parseInt(m1[2], 10) - parseInt(m1[1], 10) + 1 };
  const m2 = header.match(/^bytes=(\d+)-$/);
  if (m2) return { offset: parseInt(m2[1], 10), length: 1024 * 1024 * 16 };
  const m3 = header.match(/^bytes=-(\d+)$/);
  if (m3) return { suffix: parseInt(m3[1], 10) };
  return null;
}

// ── 断片リクエストごとのやり直しを減らすキャッシュ（2026-10-17 本人「データの読み込み遅くない？」）
// ビューアー（Spark）は RAD を細かい Range で何十〜何百回も取りに来る。1回ごとに
// 全物件の読み込み＋検証（D1）と、ZIP 内の RAD 位置の割り出し（R2 を数回読む）をやり直していて、
// 本番実測で 1回あたり約 0.12 秒が上乗せされていた（R2 直読 0.13s に対し 0.25s）。
// どちらも同じ Worker の中で短時間だけ覚えておく。
// ・物件一覧: 30秒。公開範囲の変更が最大30秒遅れて効くだけで、認証・権限の判定は毎回行う。
// ・ZIP 内の位置: R2 のキーは上書きしない運用（差し替えは毎回新しいキー）なので 10分。ETag も一緒に覚える。
const PROPS_TTL_MS = 30_000;
const ENTRY_TTL_MS = 10 * 60_000;
// ⚠ 結果ではなく「実行中の Promise」を覚える。取り始めの十数本は同時に届くので、結果を覚えるだけだと
//   全員が未登録を見て一斉に読み込み・検証し、CPU を取り合って 1本あたり 1秒以上待たされていた
//   （本番 Server-Timing 実測 2026-10-17）。1本目の Promise を残りが待って使い回す。
type PropList = Awaited<ReturnType<typeof propertyRepo.list>>;
let propsCache: { at: number; list: Promise<PropList> } | null = null;
async function listPropertiesCached() {
  // テストは同じモジュールのまま公開範囲を切り替えて判定を見るので、キャッシュを使わない。
  if (process.env.VITEST) return propertyRepo.list();
  const now = Date.now();
  if (propsCache && now - propsCache.at < PROPS_TTL_MS) return propsCache.list;
  const list = propertyRepo.list();
  propsCache = { at: now, list };
  list.catch(() => { if (propsCache?.list === list) propsCache = null; });
  return list;
}
const entryCache = new Map<string, { at: number; entry: StoredEntry; etag: string }>();
const entryInflight = new Map<string, Promise<{ entry: StoredEntry | null; etag: string }>>();
// サイト設定（無料期間）と、埋め込み・共有・限定プレビューのトークン判定も 30秒覚える。
// 取り始めに十数本が同時に来ると、そのたびに D1 を読みに行っていた。
let settingsCache: { at: number; value: ReturnType<typeof getSettings> } | null = null;
async function getSettingsCached() {
  if (process.env.VITEST) return getSettings();
  if (settingsCache && Date.now() - settingsCache.at < PROPS_TTL_MS) return settingsCache.value;
  const value = getSettings();
  settingsCache = { at: Date.now(), value };
  value.catch(() => { if (settingsCache?.value === value) settingsCache = null; });
  return value;
}
const grantCache = new Map<string, { at: number; value: ReturnType<typeof viewerStreamTokenGrant> }>();
async function grantCached(tokens: { preview: string; embed: string; share: string }) {
  if (process.env.VITEST || (!tokens.preview && !tokens.embed && !tokens.share)) return viewerStreamTokenGrant(tokens);
  const k = `${tokens.preview}|${tokens.embed}|${tokens.share}`;
  const hit = grantCache.get(k);
  if (hit && Date.now() - hit.at < PROPS_TTL_MS) return hit.value;
  const value = viewerStreamTokenGrant(tokens);
  if (grantCache.size > 500) grantCache.clear();
  grantCache.set(k, { at: Date.now(), value });
  value.catch(() => { if (grantCache.get(k)?.value === value) grantCache.delete(k); });
  return value;
}
// 3Dデータは本人のブラウザにだけ1日保存させる（2026-10-17。同じ物件を開き直すたびに 158MB を取り直していた）。
// private なので Cloudflare などの共有キャッシュには載らない。R2 のキーは差し替えのたびに新しくなる
// （assets/splat/<乱数>-… や wf_<sha256>-…）ので、古い中身を見せ続けることはない。
// Chrome は強い ETag 付きの 206 を部分ごとに保存し、同じ Range は通信せずに返す。
const STREAM_CACHE = "private, max-age=86400";

async function getBucket(): Promise<AnyBucket> {
  const { env } = await getCloudflareContext();
  return (env as Record<string, unknown>).R2_ASSETS;
}

/**
 * Authenticated R2 streaming proxy for 3DGS assets.
 * Same-origin Range requests — avoids cross-origin presigned URL issues with Spark paged loader.
 * Auth: Clerk → viewer access check (admin / paid / free period).
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
) {
  // 計測（2026-10-17）: 各段階の所要時間を Server-Timing で返し、ブラウザの開発ツールや計測スクリプトで見られるようにする。
  const t0 = Date.now();
  let tLast = t0;
  const timing: string[] = [];
  const mark = (name: string) => { const now = Date.now(); timing.push(`${name};dur=${now - tLast}`); tLast = now; };
  const { path } = await params;
  let key = path.join("/");
  // ?ref=stream: 参照保存のアーカイブ（編集後の .zip）が指す「元のRAD」を返す（2026-09-21）。
  // どのファイルを返すかはサーバーが物件データから決める。クライアントからキーは受け取らない。
  const wantsStream = req.nextUrl.searchParams.get("ref") === "stream";

  if (!ALLOWED_RE.test(key)) {
    return NextResponse.json({ error: "Not a 3DGS asset" }, { status: 403 });
  }

  const [user, settings] = await Promise.all([getCurrentUser(), getSettingsCached()]);
  mark("auth");
  const freeAccess = isFreePeriodActive(settings.freePeriod, new Date().toISOString());

  // 共有・埋め込み・限定プレビューのトークンで許された視聴（2026-09-21）。
  // これらは /api/viewer-asset で既に「ログイン不要で見せてよい」と判断している経路。
  // 参照保存のシーンは本体を ?ref=stream から読むので、同じ根拠でここも通さないと、
  // 埋め込み先や共有リンクで 3D が出ない（本番で発生）。物件の一致は下の照合で必ず見る。
  const q = req.nextUrl.searchParams;
  const grant = await grantCached({
    preview: q.get("preview") || "",
    embed: q.get("embed") || "",
    share: q.get("share") || "",
  });
  mark("grant");

  // 2026-12-09 M1: 無料期間でも未ログインには配らない（viewer-asset は無料期間もログイン必須。
  // ここだけ素通しだったため、物件ページの HTML に出ているキーで元 ZIP を誰でも一括取得できた）。
  // 例外: 未ログインの HEAD（中身なし・ETag と長さだけ）は無料期間なら通す。物件ページのカードが
  // 開始位置の 360° 画像を探すのに使う（pano-preview.tsx）。公開中・一般公開のシーンかどうかは
  // 下の照合で GET と同じく確かめる（2026-12-17 未ログインで全物件 401・360°プレビューが出なかった）。
  const anonHead = !user && !grant && req.method === "HEAD" && freeAccess;
  if (!user && !grant && !anonHead) {
    return NextResponse.json({ error: "認証が必要です" }, { status: 401 });
  }
  const hasAccess = !!grant || freeAccess
    || (!!user && (user.role === "admin" || (!!user.plan && user.plan !== "free")));
  if (!hasAccess) {
    return NextResponse.json({ error: "閲覧権限がありません" }, { status: 403 });
  }

  // サブスクプラン単位のチェックだけでは、物件ごとの制限あり/NDA限定
  // splatItem まで防げない（/api/viewer-asset は元々ここまでチェックしている）。
  // この route は管理画面のキャプチャ/差し替えフローからも使われるため、admin は
  // canViewBackyard/canViewNdaOnly で常に通る（下の関数を参照）。
  const props = await listPropertiesCached();
  mark("props");
  let matchedItem: (typeof props)[number]["splatItems"][number] | null = null;
  let matchedProperty: (typeof props)[number] | null = null;
  for (const p of props) {
    for (const item of p.splatItems) {
      // 参照元の RAD を直接指された場合も、同じシーンの公開範囲（制限あり／NDA限定）を当てる。
      if (
        (item.splatUrl && toR2Key(item.splatUrl) === key) ||
        (!wantsStream && item.streamUrl && toR2Key(item.streamUrl) === key) ||
        (!wantsStream && item.sceneTextEn?.source && toR2Key(item.sceneTextEn.source) === key)
      ) {
        matchedItem = item;
        matchedProperty = p;
        break;
      }
    }
    if (matchedItem) break;
  }
  // 2026-11-01 セキュリティ監査: 以前は物件のシーンに一致しないキーも、そのまま配っていた。
  // 有料会員なら販売用 ZIP（downloadFiles）や R2 の任意の .json まで、購入なしで取れた。
  // 一致しないキーは、管理者（キャプチャ・差し替え）か、編集履歴（editVersions）を開く物件の担当者だけに限る。
  if (!matchedItem) {
    const isAdmin = user?.role === "admin";
    let editOwner = false;
    if (!isAdmin && user && !wantsStream) {
      for (const p of props) {
        const hit = p.splatItems.some((it) => (it.editVersions ?? []).some((v) => toR2Key(v.url) === key));
        if (hit) {
          editOwner = p.ownerId === user.id || (user.linkedPropertyIds ?? []).includes(p.id);
          break;
        }
      }
    }
    if (!isAdmin && !editOwner) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
  }
  if (wantsStream) {
    const streamKey = matchedItem?.streamUrl ? toR2Key(matchedItem.streamUrl) : null;
    if (!streamKey || !ALLOWED_RE.test(streamKey)) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    key = streamKey;
  }
  // トークンで来た場合は、そのトークンが指す物件のファイルに限る（他物件は読ませない）。
  if (grant && matchedProperty?.id !== grant.propertyId) {
    return NextResponse.json({ error: "閲覧権限がありません" }, { status: 403 });
  }
  // 2026-12-09 M2: 共有リンクは発行した1シーンだけ、埋め込みは公開中の物件だけ。
  if (grant?.assetKey && (!matchedItem?.splatUrl || toR2Key(matchedItem.splatUrl) !== grant.assetKey)) {
    return NextResponse.json({ error: "閲覧権限がありません" }, { status: 403 });
  }
  if (grant?.requirePublished && matchedProperty?.status !== "published") {
    return NextResponse.json({ error: "閲覧権限がありません" }, { status: 403 });
  }
  // 2026-12-16: トークン無しで来た人は、公開中でない物件（下書き・アーカイブ）を管理者と持ち主しか読めない。
  // （プレビュー・共有・埋め込みはトークン側で物件と公開状態を確かめている）
  if (!grant && matchedProperty && matchedProperty.status !== "published" && user?.role !== "admin" &&
      !(user && (matchedProperty.ownerId === user.id || (user.linkedPropertyIds ?? []).includes(matchedProperty.id)))) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  // 機密物件（visibility=confidential）: 確認用プレビュー以外のトークン（共有・埋め込み）と、資格の無い人には出さない（12/17 認可監査 R2-3）。
  if (matchedProperty?.visibility === "confidential" && !(grant && !grant.requirePublished) && user?.role !== "admin" &&
      !canViewConfidential(user) &&
      !(user && (matchedProperty.ownerId === user.id || (user.linkedPropertyIds ?? []).includes(matchedProperty.id)))) {
    return NextResponse.json({ error: "閲覧権限がありません" }, { status: 403 });
  }
  if (matchedItem) {
    if (matchedItem.accessLevel === "restricted" && !canViewBackyard(user)) {
      return NextResponse.json({ error: "制限付きデータです" }, { status: 403 });
    }
    if (matchedItem.accessLevel === "nda_only" && !canViewNdaOnly(user)) {
      return NextResponse.json({ error: "NDA限定データです" }, { status: 403 });
    }
  }

  try {
    const bucket = await getBucket();
    if (!bucket) {
      return NextResponse.json({ error: "R2 not configured" }, { status: 503 });
    }

    const rangeHeader = req.headers.get("range");

    // ?ref=stream で行き着いた先が ZIP のときは、**中に無圧縮で入っている .rad の部分だけ**を返す。
    // ⚠ 2026-09-21 本番で確認: ここでキーを差し替えるだけだと ZIP 全体が流れ、
    //    ビューアーが「Invalid RAD magic: 0x04034b50」（＝ZIPの先頭）で止まる。
    //    位置の割り出しは scene-edit の配信と同じ手順（lib/zip-stored-entry.ts）。
    if (wantsStream && /\.zip$/i.test(key)) {
      // 当たり判定キャッシュの識別用に、中身だけで決まる ETag を返す（lib/stream-content-etag.ts）。
      let objectEtag = "";
      let entry: StoredEntry | null = null;
      const hit = entryCache.get(key);
      if (hit && Date.now() - hit.at < ENTRY_TTL_MS) {
        entry = hit.entry;
        objectEtag = hit.etag;
      } else {
        let pending = entryInflight.get(key);
        if (!pending) {
          pending = (async () => {
            let etag = "";
            const found = await readStoredRadEntry(async (offset, length) => {
              const head = await bucket.get(key, { range: { offset, length } });
              if (!head?.body) return null;
              if (head.httpEtag) etag = head.httpEtag;
              return new Uint8Array(await new Response(head.body as ReadableStream).arrayBuffer());
            });
            if (found) {
              if (entryCache.size > 200) entryCache.clear();
              entryCache.set(key, { at: Date.now(), entry: found, etag });
            }
            return { entry: found, etag };
          })();
          entryInflight.set(key, pending);
          pending.finally(() => entryInflight.delete(key)).catch(() => {});
        }
        ({ entry, etag: objectEtag } = await pending);
      }
      if (!entry) return NextResponse.json({ error: "Not found" }, { status: 404 });
      mark("entry");
      const asked = rangeHeader ? toR2Range(rangeHeader) : undefined;
      if (rangeHeader && !asked) return new NextResponse("Bad Range", { status: 400 });
      const window = mapRangeIntoEntry(entry, asked ?? undefined);
      if (window.length < 1) return new NextResponse("Bad Range", { status: 416 });
      const headers = new Headers({
        "Content-Type": "application/octet-stream",
        "Accept-Ranges": "bytes",
        "Cache-Control": STREAM_CACHE,
        "Content-Length": String(rangeHeader ? window.length : entry.size),
        // Next 16.4.6 から HEAD の Content-Length が消える（2026-11-25 本番で写真ツアーの鍵が作れず 2D が全物件で出なくなった）。同じ値を別名でも付ける
        "X-Content-Length": String(rangeHeader ? window.length : entry.size),
        "X-Stream-Name": entry.name,
      });
      if (objectEtag) headers.set("ETag", streamContentEtag(objectEtag, entry.offset));
      headers.set("Server-Timing", timing.join(", "));
      // ビューアーの分割読み込み（Spark）は cache:'no-cache' で毎回確認に来る。ブラウザに同じ中身が
      // 残っていれば 304 で本体を送らない（2回目以降に 158MB を取り直さない。2026-10-17）。
      const inm = req.headers.get("if-none-match");
      if (objectEtag && inm && inm.split(",").map((v) => v.trim().replace(/^W\//, "")).includes(streamContentEtag(objectEtag, entry.offset))) {
        headers.delete("Content-Length");
        return new NextResponse(null, { status: 304, headers });
      }
      if (req.method === "HEAD") return new NextResponse(null, { headers });
      const part = await bucket.get(key, { range: window });
      if (!part) return new NextResponse("Not found", { status: 404 });
      mark("r2");
      headers.set("Server-Timing", `${timing.join(", ")}, total;dur=${Date.now() - t0}`);
      if (rangeHeader) {
        const from = window.offset - entry.offset;
        headers.set("Content-Range", `bytes ${from}-${from + window.length - 1}/${entry.size}`);
        return new NextResponse(part.body as ReadableStream, { status: 206, headers });
      }
      return new NextResponse(part.body as ReadableStream, { headers });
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
      headers.set("Content-Type", "application/octet-stream");
      headers.set("Content-Length", String(length));
      headers.set("X-Content-Length", String(length));
      headers.set("Content-Range", `bytes ${offset}-${end}/${total}`);
      headers.set("Accept-Ranges", "bytes");
      headers.set("Cache-Control", STREAM_CACHE);
      headers.set("ETag", wantsStream ? streamContentEtag(obj.httpEtag, 0) : obj.httpEtag);
      headers.set("Last-Modified", obj.uploaded.toUTCString());

      return new NextResponse(obj.body as ReadableStream, { status: 206, headers });
    }

    const obj = await (req.method === "HEAD" ? bucket.head(key) : bucket.get(key));
    if (!obj) return new NextResponse("Not found", { status: 404 });

    const headers = new Headers();
    headers.set("Content-Type", "application/octet-stream");
    headers.set("Content-Length", String(obj.size));
    headers.set("X-Content-Length", String(obj.size));   // HEAD で Content-Length が消える対策（上と同じ）
    headers.set("Accept-Ranges", "bytes");
    headers.set("Cache-Control", STREAM_CACHE);
    headers.set("ETag", wantsStream ? streamContentEtag(obj.httpEtag, 0) : obj.httpEtag);
    headers.set("Last-Modified", obj.uploaded.toUTCString());

    return new NextResponse(req.method === "HEAD" ? null : obj.body as ReadableStream, { headers });
  } catch (e) {
    console.error("viewer-stream error:", e);
    return NextResponse.json({ error: "stream failed" }, { status: 500 });
  }
}

export async function HEAD(req: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  // HEAD must pass the same user/plan/restricted/NDA checks as GET.
  const response = await GET(req, context);
  await response.body?.cancel();
  return new NextResponse(null, { status: response.status, headers: response.headers });
}
