import { shareImage } from "@/lib/share-image";
import type React from "react";
import Link from "next/link";
import { getPublishedProperties } from "@/lib/properties";
import { getLocale } from "@/lib/i18n/server";
import { localizedHref } from "@/lib/i18n/dictionaries";
import { listDataSales, summarizeDataSales, type DataSaleEntry } from "@/lib/data-catalog";
import { categoryLabel, dataLicenseLabel } from "@/lib/schemas";
import TitleText from "@/components/title-text";
import Jp from "@/components/jp";
import CompareDiagonal from "@/components/compare-diagonal";

export const dynamic = "force-dynamic";

const SITE_URL = process.env.NEXT_PUBLIC_APP_URL ?? "https://locahun3d.com";

/**
 * /data — 3Dスキャンデータの販売一覧（2026-09-26 本人指示「販売一覧ページ /data を新設」）。
 *
 * なぜ要るか: 販売しているのに、それが物件ページの奥にしか書かれておらず、
 * 検索でも人でも「3Dデータを売っている場所」だと分からなかった
 * （本人「渋谷3Dデータと打っても出てこないのはなぜか」「3D販売サイトとしても認知されるには」）。
 * タイトル・説明・見出し・構造化データに、買う人が実際に打つ言葉
 * （3Dデータ / 3Dスキャン / PLY / OBJ / ダウンロード / 販売）を置く。
 *
 * 一覧の中身は lib/data-catalog.ts（純関数・テストあり）。ここは表示だけ。
 */
export async function generateMetadata({ searchParams }: { searchParams: Promise<{ line?: string }> }) {
  const locale = await getLocale();
  const en = locale === "en";
  if ((await searchParams).line === "vfx") {
    return {
      ...shareImage("vfx", en),
      title: { absolute: en ? "VFX LINE｜Film & VFX assets built from scans, on commission｜Locahun 3D" : "VFX LINE｜映画・VFX向けアセットをスキャンから受託制作｜ロケハン3D" },
      description: en
        ? "VFX LINE builds high-quality film and VFX assets from scans, on commission: real locations captured with our own system built on 3D Gaussian Splatting and photogrammetry and finished as production-ready assets."
        : "VFX LINE は、映画・VFX向けの高品質アセットをスキャンから制作する受託ラインです。3DGSとフォトグラメトリを応用した独自システムで実在のロケーションを取り込み、本番の撮影・合成に使えるアセットに仕上げます。",
      alternates: { canonical: `${SITE_URL}${en ? "/en" : ""}/data?line=vfx` },
    };
  }
  return {
    ...shareImage("locahun", en),
    // ルート layout の template（"%s｜ロケハン3D オンライン"）を当てない。
    // 検索結果で「ロケハン3D」が二重になるのを避ける。
    title: {
      absolute: en
        ? "3D Scan Data for Sale｜PLY & OBJ of real locations｜Locahun 3D"
        : "3Dスキャンデータ販売｜実写ロケ地のPLY・OBJダウンロード｜ロケハン3D",
    },
    description: en
      ? "Buy 3D scan data (PLY / OBJ) of real studios, streets and locations in Japan, captured with 3D Gaussian Splatting. Licensed for commercial productions, downloaded as files you keep."
      : "実写のスタジオ・街・ロケ地を3Dスキャンしたデータ（PLY・OBJ）のダウンロード販売。3D Gaussian Splatting で撮影した実空間を、商用制作に使えるライセンス付きで購入できます。",
    alternates: { canonical: `${SITE_URL}${en ? "/en" : ""}/data` },
  };
}

/** 2026-12-21 本人指示: /data を「LOCAHUN LINE」（ロケハン・3DGS）と「VFX LINE」（映画・VFX向け高品質アセットをスキャンから作る受託ラインが主、自社データの無料配布は副。本人指示 2026-12-21）の2本立てにし、ページ上で切り替える。?line=vfx で VFX Line。 */
type DataLine = "3dgs" | "vfx";

export default async function DataSalesPage({ searchParams }: { searchParams: Promise<{ line?: string }> }) {
  const locale = await getLocale();
  const en = locale === "en";
  const lh = (href: string) => localizedHref(href, locale);
  const line: DataLine = (await searchParams).line === "vfx" ? "vfx" : "3dgs";
  const entries = listDataSales(await getPublishedProperties(), new Date().toISOString(), locale);
  if (line === "vfx") {
    return (
      <div className="theme-online frame ui-page-shell pb-12 sm:pb-32 overflow-x-clip">
        <VfxLine en={en} lh={lh} />
        <section className="mt-16 sm:mt-24">
          <Eyebrow>NEXT / LOCAHUN LINE</Eyebrow>
          <h2 className="font-bold text-[20px] sm:text-[24px] leading-[1.5] mt-5 text-ink">
            LOCAHUN LINE
            <span className="block sm:inline font-medium text-[14px] sm:text-[16px] sm:ml-3">
              {en ? "— scan data of real studios and streets" : "— 実在のスタジオ・街並みのスキャンデータ"}
            </span>
          </h2>
          <p className="text-[14px] leading-[1.9] text-ink mt-3 mb-6">
            {en ? (
              <>Real studios and streets, scanned with 3DGS.<br />PLY / OBJ files under the license you choose.</>
            ) : (
              <><Jp>実在のスタジオや街並みを3DGSでスキャンしたデータです。</Jp><br /><Jp>PLY・OBJ形式で、用途に合わせたライセンスでお使いいただけます。</Jp></>
            )}
          </p>
          <DataGrid entries={entries.slice(0, 3)} en={en} lh={lh} locale={locale} />
          <div className="mt-6">
            <Link href={lh("/data")} className="mono text-[12px] tracking-[0.18em] uppercase text-accent underline underline-offset-4">
              {en ? "See all LOCAHUN LINE data →" : "LOCAHUN LINE をすべて見る →"}
            </Link>
          </div>
        </section>
      </div>
    );
  }
  const summary = summarizeDataSales(entries);
  const yen = (n: number) => `¥${n.toLocaleString("ja-JP")}`;

  return (
    <div className="theme-online frame ui-page-shell pb-12 sm:pb-32">
      {/* 検索エンジンに「商品の一覧」と伝える。価格・在庫はページの表示と同じ値を入れる。 */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(itemListJsonLd(entries, en)).replace(/</g, "\\u003c") }}
      />

      <LineHero
        line="3dgs"
        en={en}
        lh={lh}
        title="LOCAHUN LINE"
        lead={en ? "We scan real studios, streets and locations in Japan and sell the 3D data. We also shoot data for camera tracking." : "実在のスタジオ・街・ロケ地を3Dスキャンで撮影し、データを販売しています。カメラトラッキング用のデータ撮影も承ります。"}
        primary={{ href: "#data-list", label: en ? "Browse the data ↓" : "販売データを見る ↓" }}
        secondary={{ href: "#how", label: en ? "How it works ↓" : "購入の流れ ↓" }}
        media={
          // eslint-disable-next-line @next/next/no-img-element -- next/image は使わない（CLAUDE.md）
          <img src="/demo-pcloud.webp" alt={en ? "A street captured as 3D scan data" : "3Dスキャンで取り込んだ街並み"} className="absolute inset-0 w-full h-full object-cover" />
        }
      />

      <p id="data-list" className="scroll-mt-24 text-[14px] sm:text-[16px] leading-[1.9] text-ink mt-10 sm:mt-14 mb-8 sm:mb-10">
        {en ? (
          <>
            Captured on site with 3D Gaussian Splatting. Buy the data as PLY / OBJ files and use it in your own productions.
            <br />
            {summary.count > 0 &&
              `${summary.count} scene${summary.count > 1 ? "s" : ""} available${summary.freeCount > 0 ? `, ${summary.freeCount} free` : ""}.`}
          </>
        ) : (
          <>
            <Jp>PLY・OBJ 形式でダウンロードし、映像・ゲーム・VFX の制作にそのままお使いいただけます。</Jp>
            <br />
            {summary.count > 0 &&
              `現在 ${summary.count}シーン${summary.freeCount > 0 ? `（うち ${summary.freeCount}シーンは無料配布）` : ""}。`}
            {summary.minPrice > 0 && `価格は ${yen(summary.minPrice)}（税込）から。`}
          </>
        )}
      </p>

      {entries.length === 0 ? (
        <p className="text-[14px] leading-[1.9] text-muted">
          {en
            ? "No scenes are on sale right now."
            : "現在、販売中のシーンはありません。"}
        </p>
      ) : (
        <DataGrid entries={entries} en={en} lh={lh} locale={locale} />
      )}


      <section id="how" className="scroll-mt-24 mt-12 border-t border-line pt-8 max-w-[56em] space-y-4 text-[14px] leading-[1.9]">
        <h2 className="font-bold text-[20px] sm:text-[24px] leading-[1.5] text-ink">{en ? "How it works" : "購入の流れと使い道"}</h2>
        <p className="text-muted">
          {en ? (
            <>
              Each scene is scanned on location, not modelled by hand.
              <br />
              The data is 3D Gaussian Splatting (3DGS), which records a place as millions of soft, coloured points, so it keeps the look of the real space.
              <br />
              You can walk it in the browser first, then buy the data and download it as files.
              <br />
              What you may do with it is set by the license you choose.
            </>
          ) : (
            <>
              <Jp>どのシーンも現地で撮影した実写の3Dスキャンで、手作業のCGモデルではありません。</Jp>
              <br />
              <Jp>データは3DGS（3D Gaussian Splatting）です。</Jp>
              <br />
              <Jp>色のついた数百万個の小さな粒で空間を記録するので、実写の見た目のまま立体で扱えます。</Jp>
              <br />
              <Jp>購入前にブラウザで歩いて確認でき、購入後はファイルとしてダウンロードできます。</Jp>
              <br />
              <Jp>使える範囲は選んだライセンスで決まります。</Jp>
            </>
          )}
        </p>
        <p className="text-muted">
          {en ? (
            <>
              Need a location that is not listed, or the data of a scene we do not sell yet?
              <br />
              <Link href={lh("/contact/license")} className="text-accent underline underline-offset-2">
                Ask us about data licensing
              </Link>
              .
            </>
          ) : (
            <>
              一覧に無いロケ地や、まだ販売していないシーンのデータが必要な場合は、
              <Link href={lh("/contact/license")} className="text-accent underline underline-offset-2">
                データ利用のご相談
              </Link>
              からお問い合わせください。
            </>
          )}
        </p>
        <p className="text-[12px] sm:text-[13px] text-muted">
          {en ? (
            <>
              Terms:{" "}
              <Link href={lh("/terms/data-download")} className="text-accent underline underline-offset-2">
                3D Data Purchase Agreement
              </Link>
            </>
          ) : (
            <>
              購入条件は
              <Link href={lh("/terms/data-download")} className="text-accent underline underline-offset-2">
                3Dデータ購入規約
              </Link>
              のとおりです。
            </>
          )}
        </p>
      </section>

      <ShootCta
        en={en}
        lh={lh}
        eyebrow={en ? "SHOOT / SCANS · TRACKING DATA" : "SHOOT / スキャン撮影・トラッキング用データ"}
        title={en ? ["Need a location scanned,", "or data for camera tracking?"] : ["ロケ地のスキャンも、", "トラッキング用データの撮影も。"]}
        body={en ? ["Tell us the location and how you'll use it — we'll come back with a plan and an estimate."] : ["ロケ地と用途をお知らせください。", "撮影の進め方とお見積りをご案内します。"]}
      />
    </div>
  );
}

/** 小さな等幅の見出し（デザイン案 A05 の「LOCAHUN 3D / VFX LINE」）。 */
function Eyebrow({ children, center }: { children: React.ReactNode; center?: boolean }) {
  return (
    <div className={center ? "flex justify-center" : ""}>
      <span className="mono text-[12px] sm:text-[15px] tracking-[0.25em] uppercase text-ink border-b border-ink/40 pb-2">{children}</span>
    </div>
  );
}

/**
 * 2ラインで共通の1画面ヒーロー（2026-12-22 本人「見出し1Pでデザインまとめて」）。
 * 画面幅いっぱいの画像の上に、切り替えトグル（上）と見出し・一言・ボタン（左下）を重ねる。
 * 高さはヘッダー(56px)を除いた1画面。html の zoom（--z）で vh も縮むので割り戻す。
 * 重ねた文字は pointer-events-none（比較スライダーのドラッグを邪魔しない）、リンクだけ有効にする。
 */
function LineHero({
  line, en, lh, title, lead, primary, secondary, media, caption,
}: {
  line: DataLine; en: boolean; lh: (href: string) => string; title: string; lead: string;
  primary: { href: string; label: string }; secondary: { href: string; label: string };
  media: React.ReactNode; caption?: string;
}) {
  const btn = "pointer-events-auto rounded-full font-bold text-[14px] sm:text-[15px] px-6 sm:px-9 py-3 sm:py-3.5";
  return (
    <>
      <section className="relative mx-[calc(50%_-_50vw/var(--z,1))] -mt-6 sm:-mt-8 h-[calc(100svh/var(--z,1)-62px)] min-h-[520px] overflow-hidden bg-black text-white">
        {media}
        <div aria-hidden className="absolute inset-x-0 bottom-0 h-[62%] bg-gradient-to-t from-black/85 via-black/45 to-transparent pointer-events-none" />
        <div className="absolute inset-x-0 top-4 sm:top-6 px-4 pointer-events-none [&_a]:pointer-events-auto">
          <LineTabs line={line} en={en} lh={lh} />
        </div>
        <div className="absolute inset-x-0 bottom-0 pointer-events-none">
          <div className="frame pb-10 sm:pb-14">
            <div className="mono text-[11px] sm:text-[13px] tracking-[0.28em] uppercase text-white/80">LOCAHUN 3D / {title}</div>
            <h1 className="font-bold text-[48px] sm:text-[88px] lg:text-[112px] leading-[0.95] tracking-[-0.02em] mt-3 sm:mt-4">{title}</h1>
            <p className="text-[15px] sm:text-[19px] font-medium leading-[1.7] mt-4 sm:mt-5 max-w-[40em]">{en ? lead : lead.split(/(?<=。)/).filter(Boolean).map((t, i) => <span key={i} className="block"><Jp>{t}</Jp></span>)}</p>
            <div className="mt-6 sm:mt-8 flex flex-wrap gap-3">
              {primary.href.startsWith("#") ? (
                <a href={primary.href} className={`${btn} bg-accent text-white hover:brightness-95`}>{primary.label}</a>
              ) : (
                <Link href={primary.href} className={`${btn} bg-accent text-white hover:brightness-95`}>{primary.label}</Link>
              )}
              <a href={secondary.href} className={`${btn} border-[1.5px] border-white/80 text-white hover:bg-white/10`}>{secondary.label}</a>
            </div>
          </div>
        </div>
      </section>
      {caption && (
        <p className="mt-2 text-[11px] sm:text-[12px] text-ink/70 text-right">{en ? caption : <Jp>{caption}</Jp>}</p>
      )}
    </>
  );
}

/**
 * 3DGS Line / VFX Line の切り替え（2026-12-21 本人選定のデザイン案 A05「中央トグル」）。
 * リンクなので JS なしで動き、それぞれ URL を持てる（共有・検索用）。
 */
function LineTabs({ line, en, lh }: { line: DataLine; en: boolean; lh: (href: string) => string }) {
  const tabs: { id: DataLine; href: string; name: string; sub?: string }[] = [
    { id: "3dgs", href: lh("/data"), name: "LOCAHUN LINE", sub: en ? "Location scan data" : "ロケハン・3DGSデータ" },
    { id: "vfx", href: lh("/data") + "?line=vfx", name: "VFX LINE", sub: en ? "Film & VFX assets" : "映画・VFXアセット受託" },
  ];
  return (
    <nav aria-label={en ? "Data lines" : "データのシリーズ"} className="flex justify-center">
      <div className="grid grid-cols-2 w-full max-w-[520px] rounded-full bg-white/90 backdrop-blur p-1 shadow-[0_2px_16px_rgba(0,0,0,.25)]">
        {tabs.map((t) => {
          const on = t.id === line;
          return (
            <Link
              key={t.id}
              href={t.href}
              aria-current={on ? "page" : undefined}
              className={`rounded-full text-center px-3 transition flex flex-col justify-center min-h-[52px] sm:min-h-[64px] ${
                on ? "bg-accent text-white" : "text-ink hover:bg-ink/[0.05]"
              }`}
            >
              <span className="font-bold text-[15px] sm:text-[20px] leading-none whitespace-nowrap">{t.name}</span>
              {t.sub && <span className="font-medium text-[10px] sm:text-[12px] mt-1 whitespace-nowrap">{t.sub}</span>}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

/** 商品カードの並び（カタログ /properties と同じ並び）。 */
function DataGrid({ entries, en, lh, locale }: { entries: DataSaleEntry[]; en: boolean; lh: (href: string) => string; locale: "ja" | "en" }) {
  return (
    <ul data-property-grid className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] max-[639px]:grid-cols-1 min-[640px]:max-[719px]:grid-cols-2 gap-5 min-[720px]:max-[1024px]:grid-cols-3 min-[720px]:max-[1024px]:gap-3">
      {entries.map((e) => (
        <li key={`${e.propertyId}-${e.sceneId}`}>
          <DataSaleCard entry={e} en={en} href={lh(e.href)} locale={locale} />
        </li>
      ))}
    </ul>
  );
}

/* 機能の線アイコン（アクセント色・線だけ）。24 マスの格子に左右対称で描く（2026-12-28 本人「アイコンがゆがんでる」で描き直し）。 */
const ICONS: Record<string, React.ReactNode> = {
  aces: <path d="M12 3 2.5 7.75 12 12.5l9.5-4.75L12 3ZM2.5 12.25 12 17l9.5-4.75M2.5 16.75 12 21.5l9.5-4.75" />,
  night: <path d="M20.5 13.5A8.5 8.5 0 1 1 10.5 3.5a6.75 6.75 0 0 0 10 10Z" />,
  mesh: <path d="M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5" />,
  package: <path d="M12 2.5 3.5 7v10l8.5 4.5 8.5-4.5V7L12 2.5ZM3.5 7l8.5 4.5L20.5 7M12 11.5v10" />,
  company: <path d="M5 21.5v-19h14v19M2.5 21.5h19M9 7h1.5M13.5 7H15M9 11.5h1.5M13.5 11.5H15M10 21.5V16h4v5.5" />,
  mail: <path d="M2.5 5h19v14h-19V5ZM2.5 5.5 12 13l9.5-7.5" />,
  commission: <path d="M3 4h18v16H3V4ZM3 9.5h18M8.5 4l-2 5.5M13.5 4l-2 5.5M18.5 4l-2 5.5" />,
};
function FeatureIcon({ id }: { id: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="w-7 h-7 sm:w-8 sm:h-8 shrink-0 fill-none stroke-[var(--color-accent)] [stroke-width:1.5] [stroke-linejoin:round] [stroke-linecap:round]">
      {ICONS[id]}
    </svg>
  );
}

/**
 * VFX Line（2026-12-21 本人の告知文・X 投稿より。見た目はデザイン案 A05 に合わせる＝本人指示「あわせてくれ」）。
 * まだ商品が無いので、シリーズの紹介と対応ソフトだけ。商品が出たらここに一覧を足す。
 * 写真: A05 の生成画像（看板は架空）を「画像はイメージです」付きで仮に置く。架空看板のレンダーができたら VFX_HERO を差し替える。
 */
/** 実写とCGの比較（同じカメラで合わせたペア）。スクランブル交差点シーンのレンダー待ち。揃ったら src を入れる。null の間は VFX_HERO 1枚。 */
const VFX_COMPARE: { photo: string; cg: string } | null = { photo: "/vfx-line-photo-1223c.webp", cg: "/vfx-line-cg-1223c.webp" }; // 2026-12-23 ハチ公口側の a7 視点（MNK09128）。実写はナンバーと顔をぼかし済み。差し替え時はファイル名を変える（キャッシュ対策）
const VFX_HERO = { src: "/vfx-line-hero.webp", altJa: "VFX LINE のイメージ（昼の交差点）", altEn: "VFX LINE image (a crossing by day)" };

/** 受託制作の流れ 01〜03 の画像（2026-12-28 本人指示）。紹介映像と同じ渋谷シーンの点群・ワイヤー・描画パスと現場写真だけで作成（生成AIなし・看板は架空版）。 */
const VFX_FLOW: Record<string, { src: string; altJa: string; altEn: string }> = {
  "01": { src: "/vfx-flow-scan-1228b.webp", altJa: "左がスキャナーで取った渋谷スクランブル交差点の点群、右が現場で撮ったカラーチェッカー", altEn: "Left: scanned point cloud of Shibuya Scramble Crossing. Right: the color checker photographed on location" },
  "02": { src: "/vfx-flow-asset-1228.webp", altJa: "左が建物ごとに色分けしたメッシュ、右が仕上げたCG", altEn: "Left: meshes coloured per building. Right: the finished CG" },
  "03": { src: "/vfx-flow-delivery-1228.webp", altJa: "左から深度、アセットごとのマスク、合成後の夜景", altEn: "From left: depth, per-asset masks, and the composited night shot" },
};
/** サンプルデータの枠に出す3点（中身・申請できる人・渡し方）。利用条件の全文は申請ページ（lib/sample-request.ts）。 */
const SAMPLE_FACTS: Record<"ja" | "en", [string, string, string[]][]> = {
  ja: [
    ["package", "お渡しするもの", ["Blenderのシーン、テクスチャ、専用アドオン。"]],
    ["company", "申請できる方", ["会社にお勤めの方。", "社内での試用と検証に限ります。"]],
    ["mail", "お渡しの方法", ["申請を1件ずつ確認します。", "お渡しできる方に、メールでご案内します。"]],
  ],
  en: [
    ["package", "What you get", ["Blender scene, textures and a custom add-on."]],
    ["company", "Who can apply", ["People working at a company, for in-house trials and testing only."]],
    ["mail", "How it works", ["We review each application, then email download details to those we can accept."]],
  ],
};
const VFX_FILM = { src: "/works/videos/vfx-line-film-1228e.mp4", poster: "/vfx-line-film-1228e.webp" };

function VfxLine({ en, lh }: { en: boolean; lh: (href: string) => string }) {
  const features: [string, string][] = en
    ? [["aces", "ACES ready"], ["night", "Night scenes"], ["mesh", "Wide-area mesh"], ["commission", "On commission"]]
    : [["aces", "ACES対応"], ["night", "夜景対応"], ["mesh", "広域メッシュ"], ["commission", "受託制作"]];
  return (
    <>
      <LineHero
        line="vfx"
        en={en}
        lh={lh}
        title="VFX LINE"
        lead={en ? "Film and VFX assets, built from scans — on commission." : "映画・VFX向けの高品質アセットを、スキャンから受託制作します。"}
        primary={{ href: lh("/contact/vfx"), label: en ? "Book a scan shoot" : "撮影はこちらから" }}
        secondary={{ href: "#vfx-data", label: en ? "Free data ↓" : "無料配布データ ↓" }}
        caption={VFX_COMPARE ? (en ? "Shibuya Scramble Crossing. Photo and CG from the same camera; the CG is a work in progress." : "渋谷スクランブル交差点。実写とCGは同じカメラ位置です（CGは制作途中の版）。") : undefined}
        media={
          VFX_COMPARE ? (
            <div className="absolute inset-0">
            <CompareDiagonal
              className="w-full h-full"
              photo={{ src: VFX_COMPARE.photo, alt: en ? "Photo of the crossing" : "交差点の実写" }}
              cg={{ src: VFX_COMPARE.cg, alt: en ? "CG asset of the same crossing, same camera" : "同じカメラで描いた交差点のCGアセット" }}
              photoLabel={en ? "PHOTO" : "実写"}
              cgLabel="CG"
              cgChart={{ src: "/vfx-line-chart-1223c.webp", alt: en ? "Color chart and 18% gray ball, rendered in the same scene light" : "同じシーンの光で描いたカラーチャートとグレーボール" }}
              handleLabel={en ? "Drag to compare photo and CG" : "ドラッグして実写とCGを見比べる"}
            />
            </div>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element -- next/image は使わない（CLAUDE.md）
            <img src={VFX_HERO.src} alt={en ? VFX_HERO.altEn : VFX_HERO.altJa} className="absolute inset-0 w-full h-full object-cover" />
          )
        }
      />

      {/* 2026-12-22 本人「3DGSとフォトグラメトリを応用した独自システム」に書き換え。 */}
      <p className="text-[14px] sm:text-[16px] leading-[1.9] text-ink mt-10 sm:mt-14">
        {en ? (
          <>
            With our own system built on 3D Gaussian Splatting and photogrammetry, we capture real locations and finish them as assets that hold up in the shoot and the comp.
            <br />
            Our own wide-area mesh models are distributed free, ACES and night-scene ready.
          </>
        ) : (
          <>
            <Jp>3DGSとフォトグラメトリを応用した独自システムで実在のロケーションを取り込み、本番の撮影・合成に使えるアセットに仕上げます。</Jp>
            <br />
            <Jp>自社制作の広域メッシュモデルは、</Jp><span className="inline-block">ACES・夜景対応</span><Jp>のまま無料で配布します。</Jp>
          </>
        )}
      </p>

      <section className="mt-12 sm:mt-16 text-ink">
        <Eyebrow>{en ? "WHAT WE DO / COMMISSIONED ASSETS" : "WHAT WE DO / 受託制作の流れ"}</Eyebrow>
        <ol className="grid md:grid-cols-3 gap-px bg-ink/20 border border-ink/20 mt-6">
          {(en ? [["01","Scan","Studios to whole city blocks, captured with 3D Gaussian Splatting and photogrammetry."],["02","Asset build","Finished as high-quality HDR meshes with exposure matched to the plate."],["03","Delivery","Delivered ready to shoot and comp in Blender, 3ds Max, Unreal Engine, Unity or Omniverse."]] : [["01","スキャン","3DGSとフォトグラメトリで、スタジオから街区まで実在の場所を取り込みます。"],["02","アセット制作","実写と露出を合わせたHDRの高品質メッシュに仕上げます。"],["03","納品","Blender・3ds Max・Unreal Engine・Unity・Omniverse 向けに、そのまま撮影・合成に使える形で納品します。"]]).map(([n, t, d]) => (
            <li key={n} className="bg-bg flex flex-col">
              <div className="px-6 sm:px-8 pt-7 sm:pt-9 pb-6 sm:pb-7">
                <div className="mono text-[13px] sm:text-[15px] tracking-[0.2em] text-accent">{n}</div>
                <h3 className="font-bold text-[16px] sm:text-[18px] mt-2">{t}</h3>
                <p className="text-[14px] leading-[1.9] mt-3">{en ? d : <Jp>{d}</Jp>}</p>
              </div>
              {/* eslint-disable-next-line @next/next/no-img-element -- next/image は使わない（CLAUDE.md） */}
              <img src={VFX_FLOW[n].src} alt={en ? VFX_FLOW[n].altEn : VFX_FLOW[n].altJa} width={1344} height={756} loading="lazy" className="mt-auto block w-full aspect-video object-cover" />
            </li>
          ))}
        </ol>
      </section>

      <section className="grid lg:grid-cols-[1fr_1fr] gap-10 lg:gap-0 mt-14 sm:mt-20 text-ink">
        <div className="lg:pr-14 lg:border-r border-ink/25">
          <h2 className="font-bold text-[20px] sm:text-[24px] leading-[1.5]">
            {en ? (
              <>From VFX production to high-precision digital twins:<br />wide-area scene data for real productions.</>
            ) : (
              <><Jp>VFX制作から高精度デジタルツインまで、</Jp><br /><Jp>実制作で使える広域シーンデータ。</Jp></>
            )}
          </h2>
          <div className="w-[70px] border-t-[3px] border-accent mt-4 mb-6" />
          <p className="text-[14px] leading-[1.9]">
            {en ? (
              <>HDR ready, exposure matched to the real photography,<br />built as assets that anticipate AI-driven control.</>
            ) : (
              <><Jp>HDR対応、露出を実写と完全整合、</Jp><br /><Jp>AI制御も見越したアセット群です。</Jp></>
            )}
          </p>
          <p className="text-[14px] leading-[1.9] mt-3">
            {en ? (
              <>Real ads and brands are replaced with fictional ones.<br />The real signage is included too, so you can choose per use.</>
            ) : (
              <><Jp>広告・既存ブランドは架空に置き換え済み。</Jp><br /><Jp>実在の広告物アセットも同梱して使い分け可能。</Jp></>
            )}
          </p>
        </div>
        <ul className="grid grid-cols-2 lg:pl-10 self-center">
          {features.map(([id, label], i) => (
            <li
              key={id}
              className={`flex justify-center py-5 sm:py-7 px-2 ${i < 2 ? "border-b border-ink/20" : ""} ${i % 2 === 0 ? "border-r border-ink/20" : ""}`}
            >
              {/* 幅を固定して、上下の行でアイコンと文字の左端をそろえる */}
              <span className={`flex items-center sm:gap-5 ${en ? "gap-2 w-[144px] sm:w-[176px]" : "gap-3 w-[124px] sm:w-[156px]"}`}>
                <FeatureIcon id={id} />
                <span className="font-medium text-[14px] sm:text-[16px] whitespace-nowrap">{label}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      {/* 2026-12-28 本人指示: 特長は上に分け、ここは渋谷データ専用の枠にする。
          2026-12-30 本人決定: 公開では配らず、会社の方の申請を1件ずつ確認してメールで渡す。ここにダウンロードのリンクは置かない。 */}
      <div id="vfx-data" className="mt-14 sm:mt-20 scroll-mt-24">
        <Eyebrow>{en ? "SAMPLE DATA / FOR COMPANIES" : "SAMPLE DATA / 会社の方向け"}</Eyebrow>
      </div>
      <section className="grid lg:grid-cols-2 border border-ink/20 mt-6 text-ink">
        <div className="px-6 sm:px-8 lg:px-12 py-8 sm:py-10 self-center">
          <div className="mono text-[13px] sm:text-[15px] tracking-[0.1em] text-accent">{en ? "FROM 1 JANUARY 2027" : "2027年1月1日から提供"}</div>
          <h2 className="font-bold text-[24px] sm:text-[34px] leading-[1.45] mt-3">
            {en ? "Shibuya Scramble Crossing" : <TitleText text="渋谷スクランブル交差点" />}
          </h2>
          <p className="text-[14px] leading-[1.9] mt-4">
            {en ? (
              <>A Blender scene of the crossing and the streets around it, built in-house.<br />We offer it as a free sample.</>
            ) : (
              <><Jp>交差点と周辺の通りを収めた、自社制作のBlenderシーンです。</Jp><br /><Jp>無料のサンプルとしてお渡しします。</Jp></>
            )}
          </p>
          <dl className="mt-6 border-t border-ink/20">
            {SAMPLE_FACTS[en ? "en" : "ja"].map(([id, label, lines]) => (
              <div key={id} className="flex gap-4 py-3.5 border-b border-ink/20">
                <FeatureIcon id={id} />
                <div className="min-w-0">
                  <dt className="font-bold text-[14px] leading-[1.7]">{label}</dt>
                  <dd className="text-[14px] leading-[1.8]">
                    {lines.map((l) => <span key={l} className="block">{en ? l : <Jp>{l}</Jp>}</span>)}
                  </dd>
                </div>
              </div>
            ))}
          </dl>
          <Link href={lh("/contact/sample")} className="block sm:inline-block text-center mt-7 rounded-full bg-accent text-white font-bold text-[14px] sm:text-[15px] px-8 sm:px-12 py-3.5 sm:py-4 hover:brightness-95">
            {en ? "Apply for the download" : "ダウンロードを申請する"}
          </Link>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element -- next/image は使わない（CLAUDE.md） */}
        <img src="/vfx-free-data-1228.webp" alt={en ? "CG of Shibuya Center-gai, rendered from our Shibuya data" : "渋谷のデータで描いたセンター街のCG"} width={1344} height={756} loading="lazy" className="block w-full h-full aspect-video object-cover" />
      </section>

      {/* 2026-12-28 本人指示「ここに動画のスペース作ってアップして」。無料データの紹介と相談の黒枠の間。
          本体は R2 `works/videos/`（Range 対応の配信口）。44MB あるので再生を押すまで読み込まない。
          差し替え時はファイル名を変える（1年キャッシュ）。 */}
      <section className="mt-14 sm:mt-20 text-ink">
        <Eyebrow>{en ? "FILM / CAPTIONS IN JAPANESE" : "FILM / VFX LINE 紹介映像"}</Eyebrow>
        <video
          controls
          playsInline
          preload="none"
          poster={VFX_FILM.poster}
          aria-label={en ? "VFX LINE introduction film (1 min 49 s, with music, captions in Japanese)" : "VFX LINE 紹介映像（1分49秒・音楽あり）"}
          className="block w-full aspect-video bg-black mt-6"
        >
          <source src={VFX_FILM.src} type="video/mp4" />
        </video>
      </section>

      <ShootCta
        en={en}
        lh={lh}
        eyebrow={en ? "HEARING / FILM ASSETS · DIGITAL TWINS" : "HEARING / 映画アセット・デジタルツイン"}
        title={en ? ["Film assets or a digital twin —", "it starts with a hearing."] : ["映画アセットも、デジタルツインも。", "まずはヒアリングから。"]}
        body={en ? ["We ask about the location, the use, the accuracy and the schedule, then come back with how we'll scan it and an estimate."] : ["ロケ地・用途・必要な精度と範囲・時期をうかがいます。", "そのうえで、スキャンの進め方とお見積りをご案内します。"]}
      />
    </>
  );
}

/**
 * 両ラインのページ末尾に置く撮影相談の黒い枠（2026-12-22 本人「UIに統一性がない」）。
 * LOCAHUN LINE 側だけボタン単体が浮いていたので、両ラインとも同じ枠・同じボタンにする。
 * 題名・本文は配列1要素＝1行（句点ごとの改行）。
 */
function ShootCta({ en, lh, eyebrow, title, body }: {
  en: boolean; lh: (href: string) => string; eyebrow: string; title: string[]; body: string[];
}) {
  return (
    <section className="mt-12 sm:mt-16 bg-black text-white px-6 sm:px-12 py-8 sm:py-12">
      <div className="mono text-[12px] tracking-[0.28em] text-[#5ec8e8]">{eyebrow}</div>
      <h2 className="font-bold text-[24px] sm:text-[34px] leading-[1.45] mt-3">
        {title.map((t, i) => <span key={i} className="block">{en ? t : <TitleText text={t} />}</span>)}
      </h2>
      <p className="text-[14px] sm:text-[16px] leading-[1.9] text-white/80 mt-4">
        {body.map((t, i) => <span key={i} className="block">{en ? t : <Jp>{t}</Jp>}</span>)}
      </p>
      <Link href={lh("/contact/vfx")} className="inline-block mt-6 sm:mt-8 rounded-full bg-accent text-white font-bold text-[14px] sm:text-[15px] px-8 sm:px-12 py-3.5 sm:py-4 hover:brightness-95">
        {en ? "Book a scan shoot" : "撮影はこちらから"}
      </Link>
    </section>
  );
}

/**
 * 販売シーンのカード。見た目はカタログの PropertyCardLite に合わせる
 * （16:10 の写真＋左上のカテゴリ、右上の 3DGS、下に所在地・名前・項目・価格）。
 */
function DataSaleCard({
  entry: e,
  en,
  href,
  locale,
}: {
  entry: DataSaleEntry;
  en: boolean;
  href: string;
  locale: "ja" | "en";
}) {
  const name = e.propertyTitle;
  // シーン名が物件名と同じ（1シーンだけの物件）なら出さない。
  const showScene = e.sceneLabel && !name.replace(/\s/g, "").startsWith(e.sceneLabel.replace(/\s/g, ""));
  return (
    <Link href={href} className="group flex flex-col h-full border border-line bg-bg overflow-hidden transition hover:border-ink">
      <div className="relative aspect-[16/10] bg-[#141414] overflow-hidden">
        {e.cover.src ? (
          // eslint-disable-next-line @next/next/no-img-element -- next/image は使わない（CLAUDE.md）
          <img src={e.cover.src} alt={e.cover.alt} loading="lazy" className="w-full h-full object-cover" />
        ) : null}
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/0 to-black/0 pointer-events-none" />
        <div className="absolute top-2 left-2 flex items-center gap-1.5">
          {e.free && (
            <div className="mono text-[10px] tracking-[0.24em] uppercase bg-[#e8443a] text-white px-2 py-1 font-bold">
              {en ? "Free" : "無料"}
            </div>
          )}
          <div className="mono text-[10px] tracking-[0.24em] uppercase bg-bg/70 backdrop-blur px-2 py-1 border border-line">
            {categoryLabel(e.category, locale)}
          </div>
        </div>
        <div className="absolute top-2 right-2 flex flex-col items-end gap-1">
          <div className="mono text-[10px] tracking-[0.24em] uppercase bg-accent text-bg px-2 py-1">3DGS</div>
        </div>
        {e.sizeMb > 0 && (
          <div className="absolute bottom-2 right-2 mono text-[10px] tracking-[0.2em] uppercase bg-bg/80 backdrop-blur px-2 py-1 border border-line">
            {e.sizeMb} MB
          </div>
        )}
      </div>
      <div className="p-4 gap-3 flex flex-col flex-1">
        <div className="mono text-[10px] tracking-[0.24em] uppercase text-muted">
          {e.prefecture} / {e.city}
        </div>
        <h2 className="ui-card-title serif min-h-[3em] [overflow-wrap:anywhere] group-hover:text-accent transition">
          <TitleText text={name} />
        </h2>
        {showScene && <div className="mono text-[10px] tracking-[0.18em] text-muted -mt-1">{e.sceneLabel}</div>}
        <div className="grid grid-cols-2 gap-1.5 text-[10px] mono text-muted">
          <Stat label={en ? "License" : "ライセンス"} value={e.licenses.map((l) => dataLicenseLabel(l as never, locale)).join(" / ") || "—"} />
          <Stat label={en ? "Scan" : "撮影"} value={e.scannedAt ? e.scannedAt.slice(0, 10).replaceAll("-", ".") : "—"} />
        </div>
        <div className="flex items-baseline justify-between pt-2 border-t border-line mt-auto">
          {e.free ? (
            <span className="serif text-xl text-accent">{en ? "Free download" : "無料配布"}</span>
          ) : (
            <div>
              <span className="serif text-xl text-accent">¥{e.price.toLocaleString("ja-JP")}</span>
              <span className="mono text-[10px] tracking-[0.18em] opacity-50 ml-1">{en ? "incl. tax ~" : "税込〜"}</span>
            </div>
          )}
          <span className="mono text-[10px] tracking-[0.2em] uppercase opacity-60">{en ? "Details →" : "詳細 →"}</span>
        </div>
      </div>
    </Link>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-l border-line pl-2 min-w-0">
      <div className="opacity-50 text-[9px] uppercase tracking-[0.2em]">{label}</div>
      <div className="text-ink truncate">{value}</div>
    </div>
  );
}

/** 検索エンジン向けの商品一覧（価格は表示と同じ値。無料は 0 として出す）。 */
function itemListJsonLd(entries: DataSaleEntry[], en: boolean) {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: en ? "3D scan data for sale" : "3Dスキャンデータ販売",
    numberOfItems: entries.length,
    itemListElement: entries.map((e, i) => ({
      "@type": "ListItem",
      position: i + 1,
      item: {
        "@type": "Product",
        name: en
          ? `3D scan data of ${e.propertyTitle} (${e.sceneLabel})`
          : `${e.propertyTitle}（${e.sceneLabel}）の3Dスキャンデータ`,
        category: en ? "3D model" : "3Dデータ",
        image: e.cover.src.startsWith("http") ? e.cover.src : `${SITE_URL}${e.cover.src}`,
        url: `${SITE_URL}${en ? "/en" : ""}${e.href}`,
        offers: {
          "@type": "Offer",
          price: e.price,
          priceCurrency: "JPY",
          availability: "https://schema.org/InStock",
          url: `${SITE_URL}${en ? "/en" : ""}${e.href}`,
        },
      },
    })),
  };
}
