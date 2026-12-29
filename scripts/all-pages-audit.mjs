/**
 * 本番の全公開ページ（サイトマップ＋規約・問い合わせ等）を端末サイズごとに検査する（2026-12-24 本人指示）。
 *   node scripts/all-pages-audit.mjs --shard 0/4 [--base https://locahun3d.com] [--engine webkit] [--only /pricing]
 * 1ページにつきスマホ・PCで1回ずつ読み、幅を変えて測る。閲覧数の記録と3Dデータの取得は止める。
 * サインイン後の画面: 開発用 Clerk と手元のデータだけで見る（本番には触れない。手順は admin-shots.mjs と同じ）。
 *   ADMIN_BOOTSTRAP_EMAILS=locahun.admincheck@example.com npx next dev -p 3007
 *   node scripts/all-pages-audit.mjs --signedin --base http://localhost:3007
 *   x-scroll 横に動く / outside 文字やボタンが画面外 / clipped 文字が欠ける / overlap 文字どうしが重なる / image 画像が出ない / http / js
 */
import { chromium, webkit } from "playwright";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg("--base", "https://locahun3d.com"), [si, sn] = arg("--shard", "0/1").split("/").map(Number), engine = arg("--engine", "chromium");
const OUT = "_log/all-pages"; mkdirSync(OUT, { recursive: true });
const map = [...(await (await fetch("https://locahun3d.com/sitemap.xml")).text()).matchAll(/<loc>([^<]+)/g)].map((m) => new URL(m[1]).pathname);
const extra = ["/cart", "/contact", "/contact/scan", "/contact/request", "/contact/listing", "/contact/license", "/contact/vfx", "/contact/sample", "/data?line=vfx", "/privacy", "/terms/service", "/terms/data-download", "/terms/listing", "/terms/listing-revenue-share", "/terms/submission", "/terms/tokushoho", "/sign-in", "/sign-up", "/unsubscribe", "/works/index.html", "/this-page-does-not-exist"];
let urls = [...new Set([...map, ...extra, ...extra.map((p) => "/en" + p)])];
const signedin = process.argv.includes("--signedin");
if (signedin) { if (!/^http:\/\/localhost/.test(BASE)) throw new Error("--signedin は localhost だけ");
  const id = arg("--property", JSON.parse(readFileSync("data/properties.json", "utf8")).properties[0]?.id);
  urls = ["accounts", "analytics", "assets", "audit", "contact-requests", "inquiries", "marketing", "notifications", "payouts", "properties", "purchases", "subscriptions", "terms", "works", `properties/${id}/edit`, `properties/${id}/page`].map((p) => "/admin/" + p).concat(["/account", "/account/upgrade", "/dashboard", "/dashboard/bookmarks", "/dashboard/purchases", "/dashboard/unlocked", "/cart"].flatMap((p) => [p, "/en" + p])); }
if (arg("--only")) urls = arg("--only").split(",");
urls = urls.filter((_, i) => i % sn === si);
const PHONE = [[360, 740], [390, 844], [430, 932], [844, 390]], WIDE = [[744, 1133], [820, 1180], [1024, 768], [1180, 820], [1440, 900], [1920, 1080]];
const measure = () => {
  const out = []; const vw = document.documentElement.clientWidth, z = parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
  scrollTo(9999, 0); if (scrollX > 1) out.push(["x-scroll", scrollX]); scrollTo(0, 0);
  const vis = (e) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const name = (e) => `${e.tagName.toLowerCase()} "${(e.innerText || e.getAttribute("aria-label") || "").replace(/\s+/g, " ").slice(0, 40)}"`;
  const clipBox = (e) => { let l = -1e9, r = 1e9, t = -1e9, b = 1e9, scroll = false, fixed = false; for (let p = e; p && p !== document.body; p = p.parentElement) { const c = getComputedStyle(p); if (c.position === "fixed" || c.position === "sticky") fixed = true; if (p !== e && c.overflowX !== "visible") { const q = p.getBoundingClientRect(); l = Math.max(l, q.left); r = Math.min(r, q.right); if (c.overflowY !== "visible") { t = Math.max(t, q.top); b = Math.min(b, q.bottom); } if (/auto|scroll/.test(c.overflowX) && p.scrollWidth > p.clientWidth + 1) scroll = true; } } return { l, r, t, b, scroll, fixed }; };
  const texts = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) { const n = w.currentNode, e = n.parentElement; if (!n.data.trim() || !e || /^(SCRIPT|STYLE|NOSCRIPT|OPTION|TITLE)$/.test(e.tagName) || !vis(e)) continue; if (e.closest("[aria-hidden=true],.sr-only")) continue;
    const g = document.createRange(); g.selectNodeContents(n); const cb = clipBox(e); const cs = getComputedStyle(e);
    for (const q of g.getClientRects()) { if (q.width < 3 || q.height < 3) continue; if (q.bottom < cb.t || q.top > cb.b || q.right < cb.l || q.left > cb.r) continue;
      let el = false; for (let p = e, i = 0; p && i < 4; p = p.parentElement, i++) { const c = getComputedStyle(p); if (c.textOverflow === "ellipsis" || c.webkitLineClamp !== "none") el = true; }
      if (!el && !cb.scroll && (q.right > vw + 2 || q.left < -2)) { out.push(["outside", name(e), Math.round(q.left), Math.round(q.right)]); break; }
      if (!el && !cb.scroll && (q.right > cb.r + 3 || q.left < cb.l - 3)) { out.push(["clipped", name(e), Math.round(q.right - cb.r)]); break; }
      if (!cb.fixed && !el) texts.push({ e, l: q.left, r: q.right, t: q.top + q.height * .18, b: q.bottom - q.height * .18, fs: parseFloat(cs.fontSize) }); } }
  texts.sort((a, b) => a.t - b.t); let c = 0;
  for (let i = 0; i < texts.length && c < 8; i++) for (let j = i + 1; j < texts.length && texts[j].t < texts[i].b; j++) { const a = texts[i], b = texts[j]; if (a.e === b.e || a.e.contains(b.e) || b.e.contains(a.e)) continue; const x = Math.min(a.r, b.r) - Math.max(a.l, b.l), y = Math.min(a.b, b.b) - Math.max(a.t, b.t); if (x > 4 && y > 3) { out.push(["overlap", name(a.e), name(b.e), Math.round(a.t)]); c++; break; } }
  for (const im of document.images) if (vis(im) && im.complete && !im.naturalWidth && im.getAttribute("src") && im.getBoundingClientRect().width > 8) out.push(["image", im.currentSrc.slice(-90)]);
  return out;
};
const login = async (ctx) => { const key = /^CLERK_SECRET_KEY=(.*)$/m.exec(readFileSync(".env.local", "utf8"))?.[1].trim() ?? ""; if (!key.startsWith("sk_test")) throw new Error("開発用の鍵だけで実行する");
  const api = async (path, init) => (await fetch("https://api.clerk.com/v1" + path, { headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" }, ...init })).json();
  const [u] = await api("/users?email_address=" + encodeURIComponent("locahun.admincheck@example.com")); if (!u) throw new Error("検証ユーザーが無い。先に admin-shots.mjs を1回流す");
  const t = await api("/sign_in_tokens", { method: "POST", body: JSON.stringify({ user_id: u.id, expires_in_seconds: 900 }) });
  const p = await ctx.newPage(); await p.goto(`${BASE}/sign-in?__clerk_ticket=${t.token}`, { waitUntil: "domcontentloaded" }); await p.waitForFunction(() => window.Clerk?.user, null, { timeout: 40000 }); await p.close(); };
const b = await (engine === "webkit" ? webkit : chromium).launch(); const res = []; let loads = 0; const q = [...urls]; const t0 = Date.now();
let state; if (signedin) { const c = await b.newContext(); await login(c); state = await c.storageState(); await c.close(); }
const work = async () => { while (q.length) { const u = q.shift();
  for (const [kind, sizes] of [["phone", PHONE], ["wide", WIDE]]) { const ctx = await b.newContext({ storageState: state, viewport: { width: sizes[0][0], height: sizes[0][1] }, ...(kind === "phone" ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
    await ctx.route(/\/api\/(track|viewer-stream|csp-report)|\.rad(\?|$)|googletagmanager|cloudflareinsights/, (r) => r.abort());
    const p = await ctx.newPage(); const js = []; p.on("pageerror", (e) => js.push(e.message.slice(0, 120)));
    try { const r = await p.goto(BASE + u, { waitUntil: "load", timeout: 40000 }); loads++; const want = /does-not-exist/.test(u) ? 404 : 200; if (signedin && /sign-in/.test(p.url())) res.push([u, kind, "http", "signed out"]); if (r.status() !== want) res.push([u, kind, "http", r.status()]);
      await p.evaluate(async () => { for (const i of document.images) i.loading = "eager"; await document.fonts.ready; }); await p.waitForTimeout(700);
      for (const [w, h] of sizes) { await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(220); for (const f of await p.evaluate(measure)) res.push([u, `${w}x${h}`, ...f]); }
    } catch (e) { res.push([u, kind, "load", e.message.slice(0, 80)]); } for (const e of new Set(js)) res.push([u, kind, "js", e]); await ctx.close(); } } };
await Promise.all([work(), work(), work()]); await b.close();
writeFileSync(`${OUT}/${signedin ? "signedin" : engine}-${si}of${sn}.json`, JSON.stringify(res)); console.log(`shard ${si}/${sn}: ${urls.length} pages ${loads} loads ${res.length} hits ${Math.round((Date.now() - t0) / 1000)}s`);
