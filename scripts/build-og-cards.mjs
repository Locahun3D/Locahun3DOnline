// URL を貼ったときのサムネイル（public/og/*.jpg・1200×630）を作る。node scripts/build-og-cards.mjs [key...]（key を書くとその分だけ）
// 対応表は src/lib/share-image.ts。絵を変えたらそちらの VERSION も上げる。
import { chromium } from "playwright";
import { readFileSync, mkdirSync } from "node:fs";
const data = (f) => `data:image/${f.endsWith("jpg") ? "jpeg" : "webp"};base64,${readFileSync(`public/${f}`).toString("base64")}`;
const R2 = "https://locahun3d.com/api/r2/assets/image/";
const COLLAGE = ["O1PCaL3gek-IMG_0252-1500x1125-fhd.webp", "QYZltE6EE--cv-cat-street.webp", "VDF0IMfCJX-studio-meal_official_c00-fhd.webp", "5E8oayoD0N-studio-please-green_official_r00.webp", "jkX8vXUMrt-akihabara-c3.webp", "gMRkCjLAjK-balus_01-fhd.webp"].map((f) => R2 + f);
// [key, 画像（null=文字だけ）, 日本語の題, 英語の題, 日本語の副題, 英語の副題]
const CARDS = [
  ["vfx", "../scripts/og-src/vfx.webp", "VFX LINE", "VFX LINE", "映画・VFX向けアセットを、スキャンから受託制作", "Film and VFX assets, built from scans"],
  ["locahun", "demo-pcloud.webp", "LOCAHUN LINE", "LOCAHUN LINE", "実在のスタジオ・街の3Dスキャンデータ", "3D scan data of real studios and streets"],
  ["pricing", "about/walkthrough.webp", "料金・デモ", "Pricing & Demo", "ロケ地は、ログインだけで無料で歩ける", "Walk every location free once signed in"],
  ["properties", COLLAGE, "物件を探す", "Browse Locations", "スタジオ・街を、3Dで歩いて下見", "Studios and streets you can walk in 3D"],
  ["contact-vfx", "vfx-flow-delivery-1228.webp", "VFXアセット制作のご相談", "VFX asset production", "ロケ地のスキャンから制作します", "Built from scans of real locations"],
  ["contact-sample", "vfx-free-data-1228.webp", "サンプル提供", "Sample data", "渋谷スクランブル交差点のCGデータ（会社の方向け）", "Shibuya Scramble Crossing, for companies"],
  ["contact-listing", "about/portalcam.webp", "掲載依頼", "List your space", "スタジオ・ロケ地を3Dスキャンして掲載", "We scan your space in 3D and list it"],
  ["contact-scan", "about/measure.webp", "制作側スキャン依頼", "Scan request", "撮影・映像制作のためのロケ地スキャン", "Location scans for your production"],
  ["contact", null, "お問い合わせ", "Contact", "ロケハン3D", "Locahun 3D"],
  ["contact-request", null, "ほしい物件追加", "Request a location", "3Dで見たい場所をお知らせください", "Tell us where you want scanned"],
  ["contact-license", null, "データ利用・提携", "Data & partnership", "データの利用・連携のご相談", "Data use and partnership inquiries"],
  ["sign-up", null, "新規登録", "Sign up", "ロケハンを、机の上から。", "Scout locations from your desk"],
  ["sign-in", null, "ログイン", "Sign in", "ロケハン3D オンライン", "Locahun 3D Online"],
  ["board", null, "共有ボード", "Shared board", "ロケ地の候補が共有されました", "A shortlist shared with you"],
  ["terms-service", null, "利用規約", "Terms of Service", "ロケハン3D", "Locahun 3D"],
  ["terms-listing", null, "スキャン・<br>掲載規約", "Scan and<br>Listing Terms", "ロケハン3D", "Locahun 3D"],
  ["terms-revenue", null, "掲載データ<br>販売分配規約", "Revenue<br>Share Terms", "ロケハン3D", "Locahun 3D"],
  ["terms-data", null, "3Dデータ<br>購入規約", "3D Data Purchase<br>Agreement", "ロケハン3D", "Locahun 3D"],
  ["terms-submission", null, "持ち込み<br>スキャン規約", "Scan Submission<br>Agreement", "ロケハン3D", "Locahun 3D"],
  ["privacy", null, "プライバシー<br>ポリシー", "Privacy Policy", "ロケハン3D", "Locahun 3D"],
  ["tokushoho", null, "特定商取引法に<br>基づく表記", "Legal Notice", "ロケハン3D", "Locahun 3D"],
].filter(([k]) => process.argv.length < 3 || process.argv.includes(k));
const mark = (c, s) => `<svg viewBox="12 12 40 40" width="${s}" height="${s}"><g fill="none" stroke="${c}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"><path d="M14 23V14H23M41 14H50V23M14 41V50H23M50 41V50H41"/></g><circle cx="32" cy="32" r="7" fill="none" stroke="#1ea0c4" stroke-width="3"/><circle cx="32" cy="32" r="2.4" fill="#1ea0c4"/></svg>`;
const html = ([, img, ja, e, sja, sen], en) => {
  const title = en ? e : ja, sub = en ? sen : sja;
  const n = Math.max(...title.split("<br>").map((t) => [...t].reduce((a, c) => a + (c.charCodeAt(0) > 255 ? 1 : 0.6), 0)));
  const room = img ? 1070 : 610, size = Math.min(img ? 118 : 92, Math.floor(room / n));
  const base = `<style>*{margin:0;box-sizing:border-box}body{width:1200px;height:630px;overflow:hidden;font-family:"Noto Sans JP",sans-serif;position:relative}
  .logo{display:flex;align-items:center;gap:16px;font-weight:700;font-size:34px}h1{font-weight:800;font-size:${size}px;line-height:1.25;white-space:nowrap}p{font-weight:600;font-size:33px;margin-top:14px;white-space:nowrap}</style><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@600;700;800&display=block">`;
  if (!img) return `${base}<body style="background:#f7f8fa;color:#0f1419"><div style="position:absolute;inset:0 0 0 730px;background:#10151c;display:grid;place-items:center">${mark("#f4f1ea", 220)}</div>
    <div class="logo" style="position:absolute;left:64px;top:60px">${mark("#0f1419", 40)}Locahun 3D</div><div style="position:absolute;left:64px;bottom:64px"><h1>${title}</h1><p style="color:#1786a6;font-size:28px">${sub}</p></div></body>`;
  const bg = Array.isArray(img)
    ? `<div style="position:absolute;inset:0;display:grid;grid-template:1fr 1fr/1fr 1fr 1fr;gap:4px;background:#000">${img.map((s) => `<img src="${s}" style="width:100%;height:313px;object-fit:cover">`).join("")}</div>`
    : `<img src="${data(img)}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover">`;
  return `${base}<body style="color:#fff;background:#000">${bg}<div style="position:absolute;inset:0;background:linear-gradient(180deg,rgba(5,10,16,.6) 0,rgba(5,10,16,.06) 26%,rgba(5,10,16,.12) 42%,rgba(5,10,16,.9) 100%)"></div>
    <div class="logo" style="position:absolute;left:60px;top:48px">${mark("#fff", 42)}Locahun 3D</div><div style="position:absolute;left:60px;bottom:50px"><h1>${title}</h1><p>${sub}</p></div></body>`;
};
mkdirSync("public/og", { recursive: true });
const b = await chromium.launch({ channel: "chrome" });
await Promise.all([0, 1, 2, 3].map(async (w) => {
  const p = await b.newPage({ viewport: { width: 1200, height: 630 } });
  for (const [i, j] of CARDS.flatMap((_, k) => [[k, 0], [k, 1]]).filter((_, k) => k % 4 === w)) {
    await p.setContent(html(CARDS[i], !!j), { waitUntil: "load" });
    await p.evaluate(() => document.fonts.ready);
    const bad = await p.evaluate(() => [...document.images].some((x) => !x.naturalWidth) || !document.fonts.check('800 40px "Noto Sans JP"') || [...document.querySelectorAll("h1,p")].some((e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().right > (document.images.length ? 1160 : 710); }));
    if (bad) { console.error("NG", CARDS[i][0], j ? "en" : "ja"); process.exitCode = 1; }
    await p.screenshot({ path: `public/og/${CARDS[i][0]}-${j ? "en" : "ja"}.jpg`, type: "jpeg", quality: 84 });
  }
}));
await b.close();
