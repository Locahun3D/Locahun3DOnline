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
          <h2 className="serif font-bold text-[28px] sm:text-[40px] leading-[1.25] mt-3">
            3DGS Line
            <span className="block sm:inline text-[17px] sm:text-[22px] sm:ml-4 text-muted">
              {en ? "— scan data of real studios and streets" : "— 実在のスタジオ・街並みのスキャンデータ"}
            </span>
          </h2>
          <p className="text-[14px] text-muted mt-3 mb-6">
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
      <span className="mono text-[11px] sm:text-[12px] tracking-[0.28em] uppercase border-b border-ink/40 pb-1.5">{children}</span>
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
    <nav aria-label={en ? "Data lines" : "データのシリーズ"} className="flex justify-center mb-10 sm:mb-12">
      <div className="grid grid-cols-2 w-full max-w-[560px] rounded-full border border-ink/70 bg-bg p-1">
        {tabs.map((t) => {
          const on = t.id === line;
          return (
            <Link
              key={t.id}
              href={t.href}
              aria-current={on ? "page" : undefined}
              className={`rounded-full text-center px-3 py-2.5 sm:py-3 transition flex flex-col justify-center min-h-[56px] sm:min-h-[64px] ${
                on ? "bg-[#ffb454] text-black" : "text-ink/80 hover:bg-ink/[0.05]"
              }`}
            >
              <span className="serif font-bold text-[18px] sm:text-[24px] leading-none whitespace-nowrap">{t.name}</span>
              {t.sub && <span className="text-[10px] sm:text-[12px] mt-1 whitespace-nowrap">{t.sub}</span>}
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
    <svg viewBox="0 0 32 32" aria-hidden className="w-8 h-8 sm:w-10 sm:h-10 shrink-0 fill-none stroke-[#ffb454] [stroke-width:2] [stroke-linejoin:round] [stroke-linecap:round]">
      {ICONS[id]}
    </svg>
  );
}

/**
 * VFX Line（2026-12-21 本人の告知文・X 投稿より。レイアウトはデザイン案 A05）。
 * まだ商品が無いので、シリーズの紹介と対応ソフトだけを出す。商品が出たらここに一覧を足す。
 * 大きな画像: 実在の看板・ブランドが写らない（架空に置き換えた）レンダーを VFX_HERO に置く。
 * 未設定のあいだは映画のフレーム風の帯にする（実写の看板入り画像・生成画像は使わない）。
 */
const VFX_HERO: { src: string; alt: string } | null = null;

function VfxLine({ en, lh }: { en: boolean; lh: (href: string) => string }) {
  const features: [string, string][] = en
    ? [["aces", "ACES ready"], ["night", "Night scenes"], ["mesh", "Wide-area mesh"], ["free", "Free, forever"]]
    : [["aces", "ACES対応"], ["night", "夜景対応"], ["mesh", "広域メッシュ"], ["free", "永久無料"]];
  const tools = ["Blender", "3ds Max", "Unreal Engine", "Unity", "Omniverse"];
  return (
    <>
      <header className="text-center">
        <Eyebrow center>LOCAHUN 3D / VFX LINE</Eyebrow>
        <div className="relative mt-6">
          <div className="hidden lg:flex absolute inset-x-0 top-1/2 -translate-y-1/2 justify-between mono text-[12px] tracking-[0.2em] text-ink/70 pointer-events-none">
            <span className="flex items-center gap-3">
              <span className="inline-block w-5 h-3.5 border border-ink/70" /> SCENE 01 <span className="inline-block w-14 border-t border-ink/40" />
            </span>
            <span className="flex items-center gap-3">
              <span className="inline-block w-14 border-t border-ink/40" /> 00:00:00:00 ▶
            </span>
          </div>
          <h1 className="serif font-bold text-[56px] sm:text-[104px] leading-[1.02] tracking-[-0.01em]">VFX Line</h1>
        </div>
        <p className="serif text-[15px] sm:text-[19px] leading-[1.9] mt-5 mx-auto max-w-[40em]">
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
              <Jp>これまで研究してきた3DGSとフォトグラメトリを横断し、VFXと高精度デジタルツインに使えるデータにまとめました。</Jp>
              <br />
              <Jp>ACES対応・夜景対応の広域メッシュモデルを、永久無料で配布します。</Jp>
            </>
          )}
        </p>
      </header>

      {/* 画面幅いっぱいの帯。html に zoom が掛かるので vw は --z で割り戻す（globals.css の zoom ルール）。はみ出すスクロールバー分はページ側の overflow-x-clip で切る */}
      <div className="mx-[calc(50%_-_50vw/var(--z,1))] mt-8 sm:mt-10">
        {VFX_HERO ? (
          // eslint-disable-next-line @next/next/no-img-element -- next/image は使わない（CLAUDE.md）
          <img src={VFX_HERO.src} alt={VFX_HERO.alt} className="w-full aspect-[21/9] max-sm:aspect-[4/3] object-cover" />
        ) : (
          <div className="bg-black text-white aspect-[21/9] max-sm:aspect-[4/3] flex flex-col items-center justify-center gap-4 px-6 relative overflow-hidden">
            <div className="absolute inset-4 sm:inset-8 border border-white/15 pointer-events-none" />
            <div className="absolute top-6 left-7 sm:top-10 sm:left-12 mono text-[10px] sm:text-[11px] tracking-[0.24em] text-white/50">REC ● VFX LINE</div>
            <div className="absolute bottom-6 right-7 sm:bottom-10 sm:right-12 mono text-[10px] sm:text-[11px] tracking-[0.24em] text-white/50">TC 00:00:00:00</div>
            <div className="mono text-[11px] sm:text-[13px] tracking-[0.32em] text-[#ffb454]">COMING SOON</div>
            <div className="serif text-[22px] sm:text-[40px] text-center leading-[1.4]">
              {en ? "Day and night, the whole street." : <>昼も夜も、<br className="sm:hidden" />街ごと。</>}
            </div>
          </div>
        )}
      </div>

      <section className="grid lg:grid-cols-2 gap-8 lg:gap-0 mt-10 sm:mt-14">
        <div className="lg:pr-12 lg:border-r border-line">
          <h2 className="serif font-medium text-[20px] sm:text-[26px] leading-[1.6]">
            {en ? (
              <>From VFX production to high-precision digital twins:<br />wide-area scene data you can use in real work.</>
            ) : (
              <><Jp>VFX制作から高精度デジタルツインまで、</Jp><br /><Jp>実制作で使える広域シーンデータ。</Jp></>
            )}
          </h2>
          <div className="w-12 border-t-2 border-[#ffb454] my-5" />
          <p className="text-[14px] sm:text-[15px] leading-[1.9]">
            {en ? (
              <>
                HDR ready, with exposure matched exactly to the real photography.
                <br />
                Built as assets that anticipate AI-driven control.
                <br />
                Real advertising and brands are replaced with fictional ones.
                <br />
                The real signage is included as separate assets, so you can choose per use.
              </>
            ) : (
              <>
                <Jp>HDR対応で、露出を実写と完全に合わせています。</Jp>
                <br />
                <Jp>AIでの制御も見越したアセット群です。</Jp>
                <br />
                <Jp>広告・既存ブランドは架空のものに置き換えています。</Jp>
                <br />
                <Jp>実在の広告物のアセットも同梱しているので、用途に応じて使い分けられます。</Jp>
              </>
            )}
          </p>
        </div>
        <ul className="grid grid-cols-2 lg:pl-12 self-center">
          {features.map(([id, label], i) => (
            <li
              key={id}
              className={`flex items-center gap-3 sm:gap-4 py-5 sm:py-7 px-2 sm:px-6 ${i < 2 ? "border-b border-line" : ""} ${i % 2 === 0 ? "border-r border-line" : ""}`}
            >
              <FeatureIcon id={id} />
              <span className="text-[15px] sm:text-[19px] whitespace-nowrap">{label}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-10 sm:mt-14 bg-ink/[0.04] rounded-xl px-5 sm:px-8 py-5 flex flex-col lg:flex-row lg:items-center gap-4 lg:gap-0">
        <h2 className="text-[16px] sm:text-[18px] lg:pr-8 lg:border-r border-line border-l-[3px] border-l-[#ffb454] pl-3 whitespace-nowrap">
          {en ? "Supported software (first release)" : "第一弾の対応ソフト"}
        </h2>
        <ul className="flex flex-wrap lg:flex-nowrap lg:flex-1 lg:justify-around gap-x-6 gap-y-2">
          {tools.map((t) => (
            <li key={t} className="text-[14px] sm:text-[16px] whitespace-nowrap">
              {t}
            </li>
          ))}
        </ul>
      </section>

      <p className="text-[13px] text-muted mt-6">
        {en ? (
          <>
            The first release is being prepared now. For productions that need a location early,{" "}
            <Link href={lh("/contact/license")} className="text-accent underline underline-offset-2">contact us</Link>.
          </>
        ) : (
          <>
            第一弾は現在準備中です。先に使いたいロケ地がある制作は、
            <Link href={lh("/contact/license")} className="text-accent underline underline-offset-2 whitespace-nowrap">データ利用のご相談</Link>
            からお問い合わせください。
          </>
        )}
      </p>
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
