import type React from "react";
import Link from "next/link";
import { getPublishedProperties } from "@/lib/properties";
import { getLocale } from "@/lib/i18n/server";
import { localizedHref } from "@/lib/i18n/dictionaries";
import { listDataSales, summarizeDataSales, type DataSaleEntry } from "@/lib/data-catalog";
import { categoryLabel, dataLicenseLabel } from "@/lib/schemas";
import TitleText from "@/components/title-text";
import Jp from "@/components/jp";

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
      title: { absolute: en ? "VFX Line｜Digital twin data for VFX｜Locahun 3D" : "VFX Line｜VFX・デジタルツイン用3Dデータ｜ロケハン3D" },
      description: en
        ? "VFX Line: wide-area mesh models built across 3D Gaussian Splatting and photogrammetry, with ACES and night-scene support, distributed free. Blender, 3ds Max, Unreal Engine, Unity and Omniverse."
        : "VFX Line は、3DGSとフォトグラメトリを横断したVFX・高精度デジタルツイン用の3Dデータです。ACES対応・夜景対応の広域メッシュモデルを永久無料で配布します。Blender・3ds Max・UE・Unity・Omniverse に対応予定。",
      alternates: { canonical: `${SITE_URL}${en ? "/en" : ""}/data?line=vfx` },
    };
  }
  return {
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

/** 2026-12-21 本人指示: /data を「3DGS Line」と「VFX Line」の2本立てにし、ページ上で切り替える。?line=vfx で VFX Line。 */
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
        <LineTabs line={line} en={en} lh={lh} />
        <VfxLine en={en} lh={lh} />
        <section className="mt-16 sm:mt-24">
          <Eyebrow>NEXT / 3DGS LINE</Eyebrow>
          <h2 className="font-bold text-[32px] sm:text-[52px] lg:text-[64px] leading-[1.25] mt-5 text-ink">
            3DGS Line
            <span className="block sm:inline font-semibold text-[18px] sm:text-[30px] lg:text-[36px] sm:ml-4">
              {en ? "— scan data of real studios and streets" : "— 実在のスタジオ・街並みのスキャンデータ"}
            </span>
          </h2>
          <p className="font-medium text-[14px] sm:text-[18px] text-ink mt-3 mb-6 leading-[1.8]">
            {en ? (
              <>Real studios and streets, scanned with 3DGS.<br />PLY / OBJ files under the license you choose.</>
            ) : (
              <><Jp>実在のスタジオや街並みを3DGSでスキャンしたデータです。</Jp><br /><Jp>PLY・OBJ形式で、用途に合わせたライセンスでお使いいただけます。</Jp></>
            )}
          </p>
          <DataGrid entries={entries.slice(0, 3)} en={en} lh={lh} locale={locale} />
          <div className="mt-6">
            <Link href={lh("/data")} className="mono text-[12px] tracking-[0.18em] uppercase text-accent underline underline-offset-4">
              {en ? "See all 3DGS Line data →" : "3DGS Line をすべて見る →"}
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

      <LineTabs line={line} en={en} lh={lh} />

      <header className="text-center mb-10 sm:mb-14">
        <Eyebrow center>LOCAHUN 3D / 3DGS LINE</Eyebrow>
        <h1 className="serif font-bold text-[52px] sm:text-[96px] leading-[1.05] mt-6 tracking-[-0.01em]">3DGS Line</h1>
        <p className="text-[14px] sm:text-[16px] leading-[1.9] mt-5 mx-auto max-w-[44em]">
          {en ? (
            <>
              Studios, streets and locations in Japan, captured on site with 3D Gaussian Splatting.
              <br />
              Buy the data as PLY / OBJ files and use it in your own productions.
              <br />
              {summary.count > 0 &&
                `${summary.count} scene${summary.count > 1 ? "s" : ""} available${summary.freeCount > 0 ? `, ${summary.freeCount} free` : ""}.`}
            </>
          ) : (
            <>
              <Jp>スタジオ・街・ロケ地を現地で3Dスキャンしたデータを販売しています。</Jp>
              <br />
              <Jp>PLY・OBJ 形式でダウンロードし、映像・ゲーム・VFX の制作にそのままお使いいただけます。</Jp>
              <br />
              {summary.count > 0 &&
                `現在 ${summary.count}シーン${summary.freeCount > 0 ? `（うち ${summary.freeCount}シーンは無料配布）` : ""}。`}
              {summary.minPrice > 0 && `価格は ${yen(summary.minPrice)}（税込）から。`}
            </>
          )}
        </p>
      </header>

      {entries.length === 0 ? (
        <p className="text-[14px] text-muted">
          {en
            ? "No scenes are on sale right now."
            : "現在、販売中のシーンはありません。"}
        </p>
      ) : (
        <DataGrid entries={entries} en={en} lh={lh} locale={locale} />
      )}

      <Link href={lh("/data") + "?line=vfx"} className="group mt-14 sm:mt-20 block bg-black text-white px-6 sm:px-12 py-8 sm:py-12">
        <div className="mono text-[11px] tracking-[0.28em] text-[#ffb454]">NEXT / VFX LINE — {en ? "COMING SOON" : "近日公開"}</div>
        <div className="serif font-bold text-[34px] sm:text-[56px] leading-[1.1] mt-3">VFX Line</div>
        <p className="text-[14px] text-white/75 mt-3">
          {en ? "Wide-area mesh models with ACES and night-scene support, distributed free — forever." : <Jp>ACES対応・夜景対応の広域メッシュモデルを、永久無料で配布します。</Jp>}
        </p>
        <span className="inline-block mt-5 mono text-[12px] tracking-[0.18em] uppercase text-[#ffb454] group-hover:underline underline-offset-4">
          {en ? "See VFX Line →" : "VFX Line を見る →"}
        </span>
      </Link>

      <section className="mt-12 border-t border-line pt-8 max-w-[56em] space-y-4 text-[14px] leading-[1.9]">
        <h2 className="ui-section-title">{en ? "How it works" : "購入の流れと使い道"}</h2>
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
        <p className="text-[13px] text-muted">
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
 * 3DGS Line / VFX Line の切り替え（2026-12-21 本人選定のデザイン案 A05「中央トグル」）。
 * リンクなので JS なしで動き、それぞれ URL を持てる（共有・検索用）。
 */
function LineTabs({ line, en, lh }: { line: DataLine; en: boolean; lh: (href: string) => string }) {
  const tabs: { id: DataLine; href: string; name: string; sub?: string }[] = [
    { id: "3dgs", href: lh("/data"), name: "3DGS Line" },
    { id: "vfx", href: lh("/data") + "?line=vfx", name: "VFX Line", sub: en ? "Coming soon" : "近日公開 / Coming soon" },
  ];
  return (
    <nav aria-label={en ? "Data lines" : "データのシリーズ"} className="flex justify-center mt-2 mb-10 sm:mb-12">
      <div className="grid grid-cols-2 w-full max-w-[770px] rounded-full border-[1.5px] border-ink bg-[#f3f0ea] p-[3px]">
        {tabs.map((t) => {
          const on = t.id === line;
          return (
            <Link
              key={t.id}
              href={t.href}
              aria-current={on ? "page" : undefined}
              className={`rounded-full text-center px-3 transition flex flex-col justify-center min-h-[60px] sm:min-h-[90px] text-ink ${
                on ? "bg-[#f7b04c]" : "hover:bg-ink/[0.05]"
              }`}
            >
              <span className="font-bold text-[20px] sm:text-[31px] leading-none whitespace-nowrap">{t.name}</span>
              {t.sub && <span className="font-medium text-[10px] sm:text-[15px] mt-1.5 whitespace-nowrap">{t.sub}</span>}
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

/* 機能の線アイコン（アクセント色・線だけ）。 */
const ICONS: Record<string, React.ReactNode> = {
  aces: <path d="M16 5 3 11l13 6 13-6-13-6Zm-13 11 13 6 13-6M3 21l13 6 13-6" />,
  night: <path d="M24 21.5A11 11 0 0 1 12.5 6 11 11 0 1 0 24 21.5Z" />,
  mesh: <path d="M4 10V4h6M22 4h6v6M28 22v6h-6M10 28H4v-6" />,
  free: <path d="M16 16c-3-4-5-6-8-6a6 6 0 0 0 0 12c3 0 5-2 8-6Zm0 0c3 4 5 6 8 6a6 6 0 0 0 0-12c-3 0-5 2-8 6Z" />,
};
function FeatureIcon({ id }: { id: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className="w-9 h-9 sm:w-[58px] sm:h-[58px] lg:w-[66px] lg:h-[66px] shrink-0 fill-none stroke-[#ffb454] [stroke-width:2] [stroke-linejoin:round] [stroke-linecap:round]">
      {ICONS[id]}
    </svg>
  );
}

/**
 * VFX Line（2026-12-21 本人の告知文・X 投稿より。見た目はデザイン案 A05 に合わせる＝本人指示「あわせてくれ」）。
 * まだ商品が無いので、シリーズの紹介と対応ソフトだけ。商品が出たらここに一覧を足す。
 * 写真: A05 の生成画像（看板は架空）を「画像はイメージです」付きで仮に置く。架空看板のレンダーができたら VFX_HERO を差し替える。
 */
const VFX_HERO = { src: "/vfx-line-hero.webp", altJa: "VFX Line のイメージ（昼の交差点）", altEn: "VFX Line image (a crossing by day)" };

function VfxLine({ en }: { en: boolean; lh: (href: string) => string }) {
  const features: [string, string][] = en
    ? [["aces", "ACES ready"], ["night", "Night scenes"], ["mesh", "Wide-area mesh"], ["free", "Free, forever"]]
    : [["aces", "ACES対応"], ["night", "夜景対応"], ["mesh", "広域メッシュ"], ["free", "永久無料"]];
  const tools = ["Blender", "3ds Max", "Unreal Engine", "Unity", "Omniverse"];
  return (
    <>
      <header className="text-center text-ink">
        <Eyebrow center>LOCAHUN 3D　/　VFX LINE</Eyebrow>
        <div className="relative mt-6 sm:mt-8">
          <div className="hidden lg:flex absolute inset-x-0 top-1/2 -translate-y-1/2 justify-between mono text-[15px] tracking-[0.18em] pointer-events-none">
            <span className="flex items-center gap-4">
              <svg viewBox="0 0 28 20" aria-hidden className="w-7 h-5 fill-none stroke-ink [stroke-width:1.5]"><rect x="1" y="2" width="26" height="16" /><path d="M5 2v16M23 2v16" /></svg>
              SCENE 01 <span className="inline-block w-14 border-t border-ink/50" />
            </span>
            <span className="flex items-center gap-4">
              <span className="inline-block w-20 border-t border-ink/50" /> 00:00:00:00 <span aria-hidden>▶</span>
            </span>
          </div>
          <h1 className="font-bold text-[64px] sm:text-[110px] lg:text-[166px] leading-none tracking-[-0.02em]">VFX Line</h1>
        </div>
        <p className="font-medium text-[15px] sm:text-[22px] lg:text-[31px] leading-[1.7] mt-5 sm:mt-6 mx-auto">
          {en ? (
            <>
              VFX Line is a new series from Locahun 3D.
              <br />
              It brings our research across 3D Gaussian Splatting and photogrammetry together as data for VFX and high-precision digital twins.
              <br />
              Wide-area mesh models with ACES and night-scene support, distributed free — forever.
            </>
          ) : (
            <>
              <Jp>VFX Line は、Locahun 3D の新しいシリーズです。</Jp>
              <br />
              <Jp>これまで研究してきた3DGSとフォトグラメトリを横断し、</Jp>
              <br className="pc" />
              <Jp>VFXと高精度デジタルツインに使えるデータにまとめました。</Jp>
              <br />
              <Jp>ACES対応・夜景対応の広域メッシュモデルを、永久無料で配布します。</Jp>
            </>
          )}
        </p>
      </header>

      {/* 画面幅いっぱいの写真。html に zoom が掛かるので vw は --z で割り戻す（globals.css の zoom ルール）。はみ出すスクロールバー分はページ側の overflow-x-clip で切る */}
      <div className="mx-[calc(50%_-_50vw/var(--z,1))] mt-8 sm:mt-10 relative">
        {/* eslint-disable-next-line @next/next/no-img-element -- next/image は使わない（CLAUDE.md） */}
        <img src={VFX_HERO.src} alt={en ? VFX_HERO.altEn : VFX_HERO.altJa} className="w-full aspect-[1440/542] max-sm:aspect-[4/3] object-cover" />
        <span className="absolute bottom-2 right-3 text-[10px] text-white/80 [text-shadow:0_1px_2px_rgba(0,0,0,.6)]">{en ? "Image for illustration" : "画像はイメージです"}</span>
      </div>

      <section className="grid lg:grid-cols-[1fr_1fr] gap-10 lg:gap-0 mt-10 sm:mt-12 text-ink">
        <div className="lg:pr-14 lg:border-r border-ink/25">
          <h2 className="font-semibold text-[20px] sm:text-[28px] lg:text-[33px] leading-[1.6]">
            {en ? (
              <>From VFX production to high-precision digital twins:<br />wide-area scene data for real productions.</>
            ) : (
              <><Jp>VFX制作から高精度デジタルツインまで、</Jp><br /><Jp>実制作で使える広域シーンデータ。</Jp></>
            )}
          </h2>
          <div className="w-[70px] border-t-[3px] border-[#f7b04c] mt-4 mb-6" />
          <p className="font-medium text-[15px] sm:text-[21px] lg:text-[26px] leading-[1.65]">
            {en ? (
              <>HDR ready, exposure matched to the real photography,<br />built as assets that anticipate AI-driven control.</>
            ) : (
              <><Jp>HDR対応、露出を実写と完全整合、</Jp><br /><Jp>AI制御も見越したアセット群です。</Jp></>
            )}
          </p>
          <p className="font-medium text-[15px] sm:text-[21px] lg:text-[26px] leading-[1.65] mt-3">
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
              className={`flex items-center justify-center gap-4 sm:gap-6 py-6 sm:py-9 px-2 ${i < 2 ? "border-b border-ink/20" : ""} ${i % 2 === 0 ? "border-r border-ink/20" : ""}`}
            >
              <FeatureIcon id={id} />
              <span className="font-semibold text-[16px] sm:text-[25px] lg:text-[27px] whitespace-nowrap">{label}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-10 sm:mt-12 bg-[#efeeec] rounded-2xl px-6 sm:px-10 py-6 sm:py-9 flex flex-col lg:flex-row lg:items-center gap-4 lg:gap-0 text-ink">
        <h2 className="font-semibold text-[17px] sm:text-[25px] lg:text-[28px] lg:pr-10 lg:border-r border-ink/20 border-l-[3px] border-l-[#f7b04c] pl-4 whitespace-nowrap">
          {en ? "Supported software (first release)" : "第一弾の対応ソフト"}
        </h2>
        <ul className="flex flex-wrap lg:flex-nowrap lg:flex-1 gap-x-6 gap-y-2 lg:gap-0">
          {tools.map((t, i) => (
            <li key={t} className={`font-medium text-[15px] sm:text-[21px] lg:text-[23px] whitespace-nowrap lg:flex-1 lg:text-center ${i > 0 ? "lg:border-l border-ink/20" : ""}`}>
              {t}
            </li>
          ))}
        </ul>
      </section>
    </>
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
