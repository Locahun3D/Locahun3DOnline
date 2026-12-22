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
      title: { absolute: en ? "VFX LINE｜Film & VFX assets built from scans, on commission｜Locahun 3D" : "VFX LINE｜映画・VFX向けアセットをスキャンから受託制作｜ロケハン3D" },
      description: en
        ? "VFX LINE builds high-quality film and VFX assets from scans, on commission: real locations captured with 3D Gaussian Splatting and photogrammetry and finished as production-ready assets. Our own wide-area mesh models (ACES and night-scene ready) are distributed free."
        : "VFX LINE は、映画・VFX向けの高品質アセットをスキャンから制作する受託ラインです。3DGSとフォトグラメトリで実在のロケーションを取り込み、本番の撮影・合成に使えるアセットに仕上げます。自社制作の広域メッシュモデル（ACES・夜景対応）は永久無料で配布します。",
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
        <LineTabs line={line} en={en} lh={lh} />
        <VfxLine en={en} lh={lh} />
        <section className="mt-16 sm:mt-24">
          <Eyebrow>NEXT / LOCAHUN LINE</Eyebrow>
          <h2 className="font-bold text-[24px] sm:text-[32px] lg:text-[38px] leading-[1.4] mt-5 text-ink">
            LOCAHUN LINE
            <span className="block sm:inline font-semibold text-[16px] sm:text-[22px] lg:text-[24px] sm:ml-4">
              {en ? "— scan data of real studios and streets" : "— 実在のスタジオ・街並みのスキャンデータ"}
            </span>
          </h2>
          <p className="font-medium text-[14px] sm:text-[16px] lg:text-[17px] leading-[1.8] text-ink mt-3 mb-6">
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

      <LineTabs line={line} en={en} lh={lh} />

      <header className="text-center mb-10 sm:mb-14">
        <Eyebrow center>LOCAHUN 3D / LOCAHUN LINE</Eyebrow>
        <h1 className="font-bold text-[44px] sm:text-[92px] lg:text-[128px] leading-none tracking-[-0.02em] mt-6 sm:mt-8">LOCAHUN LINE</h1>
        <p className="font-medium text-[15px] sm:text-[19px] lg:text-[22px] leading-[1.8] mt-5 sm:mt-6 mx-auto">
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
        <p className="font-medium text-[14px] sm:text-[16px] lg:text-[17px] leading-[1.8] text-muted">
          {en
            ? "No scenes are on sale right now."
            : "現在、販売中のシーンはありません。"}
        </p>
      ) : (
        <DataGrid entries={entries} en={en} lh={lh} locale={locale} />
      )}

      <Link href={lh("/data") + "?line=vfx"} className="group mt-14 sm:mt-20 block bg-black text-white px-6 sm:px-12 py-8 sm:py-12">
        <div className="mono text-[11px] tracking-[0.28em] text-[#5ec8e8]">NEXT / VFX LINE — {en ? "COMMISSIONED ASSETS" : "受託制作"}</div>
        <div className="font-bold text-[24px] sm:text-[32px] lg:text-[38px] leading-[1.4] mt-3">VFX LINE</div>
        <p className="font-medium text-[14px] sm:text-[16px] lg:text-[17px] leading-[1.8] text-white/75 mt-3">
          {en ? "High-quality film and VFX assets, built from scans of real locations on commission." : <Jp>映画・VFX向けの高品質アセットを、スキャンから受託制作しています。</Jp>}
        </p>
        <span className="inline-block mt-5 mono text-[12px] tracking-[0.18em] uppercase text-[#5ec8e8] group-hover:underline underline-offset-4">
          {en ? "See VFX LINE →" : "VFX LINE を見る →"}
        </span>
      </Link>

      <section className="mt-12 border-t border-line pt-8 max-w-[56em] space-y-4 font-medium text-[14px] sm:text-[16px] lg:text-[17px] leading-[1.8]">
        <h2 className="font-bold text-[24px] sm:text-[32px] lg:text-[38px] leading-[1.4] text-ink">{en ? "How it works" : "購入の流れと使い道"}</h2>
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
    { id: "3dgs", href: lh("/data"), name: "LOCAHUN LINE", sub: en ? "Location scan data" : "ロケハン・3DGSデータ" },
    { id: "vfx", href: lh("/data") + "?line=vfx", name: "VFX LINE", sub: en ? "Film & VFX assets, commissioned" : "映画・VFXアセット受託" },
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
              className={`rounded-full text-center px-3 transition flex flex-col justify-center min-h-[60px] sm:min-h-[90px] ${
                on ? "bg-accent text-white" : "text-ink hover:bg-ink/[0.05]"
              }`}
            >
              <span className="font-bold text-[16px] sm:text-[28px] leading-none whitespace-nowrap">{t.name}</span>
              {t.sub && <span className="font-medium text-[10px] sm:text-[14px] mt-1.5 whitespace-nowrap">{t.sub}</span>}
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
    <svg viewBox="0 0 32 32" aria-hidden className="w-8 h-8 sm:w-10 sm:h-10 shrink-0 fill-none stroke-[var(--color-accent)] [stroke-width:2] [stroke-linejoin:round] [stroke-linecap:round]">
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
const VFX_COMPARE: { photo: string; cg: string } | null = { photo: "/vfx-line-photo.webp", cg: "/vfx-line-cg.webp" }; // 2026-12-21 仮版（本人「一旦仮で」）。CG は仕上げ途中。仕上げ版が来たら差し替え
const VFX_HERO = { src: "/vfx-line-hero.webp", altJa: "VFX LINE のイメージ（昼の交差点）", altEn: "VFX LINE image (a crossing by day)" };

function VfxLine({ en, lh }: { en: boolean; lh: (href: string) => string }) {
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
          <h1 className="font-bold text-[44px] sm:text-[92px] lg:text-[128px] leading-none tracking-[-0.02em]">VFX LINE</h1>
        </div>
        <p className="font-medium text-[15px] sm:text-[19px] lg:text-[22px] leading-[1.8] mt-5 sm:mt-6 mx-auto">
          {en ? (
            <>
              VFX LINE builds high-quality assets for film and VFX from scans, on commission.
              <br />
              We capture real locations with 3D Gaussian Splatting and photogrammetry and finish them as assets that hold up in the shoot and the comp.
              <br />
              Our own wide-area mesh models are distributed free — forever, ACES and night-scene ready.
            </>
          ) : (
            <>
              <Jp>VFX LINE は、映画・VFX向けの高品質アセットを</Jp>
              <br className="pc" />
              <Jp>スキャンから制作する受託ラインです。</Jp>
              <br />
              <Jp>3DGSとフォトグラメトリで実在のロケーションを取り込み、</Jp>
              <br className="pc" />
              <Jp>本番の撮影・合成に使えるアセットに仕上げます。</Jp>
              <br />
              <Jp>自社制作の広域メッシュモデルは、</Jp><span className="inline-block">ACES・夜景対応</span><Jp>のまま永久無料で配布します。</Jp>
            </>
          )}
        </p>
        <div className="mt-7 sm:mt-9 flex flex-wrap justify-center gap-3 sm:gap-4">
          <Link href={lh("/contact/scan")} className="rounded-full bg-accent text-white font-bold text-[15px] sm:text-[17px] px-7 sm:px-10 py-3.5 sm:py-4 hover:brightness-95">
            {en ? "Commission assets" : "アセット制作を相談する"}
          </Link>
          <a href="#vfx-data" className="rounded-full border-[1.5px] border-ink text-ink font-semibold text-[15px] sm:text-[17px] px-7 sm:px-10 py-3.5 sm:py-4 hover:bg-ink/[0.05]">
            {en ? "Free data ↓" : "無料配布データ ↓"}
          </a>
        </div>
      </header>

      {/* 画面幅いっぱいの写真。html に zoom が掛かるので vw は --z で割り戻す（globals.css の zoom ルール）。はみ出すスクロールバー分はページ側の overflow-x-clip で切る */}
      <div className="mx-[calc(50%_-_50vw/var(--z,1))] mt-8 sm:mt-10 relative">
        {VFX_COMPARE ? (
          <CompareDiagonal
            className="w-full aspect-[1440/542] max-sm:aspect-[4/3]"
            photo={{ src: VFX_COMPARE.photo, alt: en ? "Photo of the crossing" : "交差点の実写" }}
            cg={{ src: VFX_COMPARE.cg, alt: en ? "CG asset of the same crossing, same camera" : "同じカメラで描いた交差点のCGアセット" }}
            photoLabel={en ? "PHOTO" : "実写"}
            cgLabel="CG"
            handleLabel={en ? "Drag to compare photo and CG" : "ドラッグして実写とCGを見比べる"}
          />
        ) : null}
        {VFX_COMPARE ? (
          <p className="frame mt-2 text-[11px] sm:text-[12px] text-ink/70 text-right">
            {en ? "Shibuya Scramble Crossing. Same camera for photo and CG; the CG is a work in progress." : <Jp>渋谷スクランブル交差点。実写とCGは同じカメラ位置です（CGは制作途中の版）。</Jp>}
          </p>
        ) : (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- next/image は使わない（CLAUDE.md） */}
            <img src={VFX_HERO.src} alt={en ? VFX_HERO.altEn : VFX_HERO.altJa} className="w-full aspect-[1440/542] max-sm:aspect-[4/3] object-cover" />
            <span className="absolute bottom-2 right-3 text-[10px] text-white/80 [text-shadow:0_1px_2px_rgba(0,0,0,.6)]">{en ? "Image for illustration" : "画像はイメージです"}</span>
          </>
        )}
      </div>

      <section className="mt-12 sm:mt-16 text-ink">
        <Eyebrow>{en ? "WHAT WE DO / COMMISSIONED ASSETS" : "WHAT WE DO / 受託制作の流れ"}</Eyebrow>
        <ol className="grid md:grid-cols-3 gap-px bg-ink/20 border border-ink/20 mt-6">
          {(en ? [["01","Scan","Studios to whole city blocks, captured with 3D Gaussian Splatting and photogrammetry."],["02","Asset build","Finished as high-quality HDR meshes with exposure matched to the plate. Ads and brands swapped for fictional ones, with the real versions kept."],["03","Delivery","Delivered ready to shoot and comp in Blender, 3ds Max, Unreal Engine, Unity or Omniverse."]] : [["01","スキャン","3DGSとフォトグラメトリで、スタジオから街区まで実在の場所を取り込みます。"],["02","アセット制作","実写と露出を合わせたHDRの高品質メッシュに仕上げます。広告・ブランドは架空に差し替え、実在版も残します。"],["03","納品","Blender・3ds Max・Unreal Engine・Unity・Omniverse 向けに、そのまま撮影・合成に使える形で納品します。"]]).map(([n, t, d]) => (
            <li key={n} className="bg-bg px-6 sm:px-8 py-7 sm:py-9">
              <div className="mono text-[13px] sm:text-[15px] tracking-[0.2em] text-accent">{n}</div>
              <h3 className="font-bold text-[19px] sm:text-[22px] mt-2">{t}</h3>
              <p className="font-medium text-[14px] sm:text-[16px] lg:text-[17px] leading-[1.8] mt-3">{en ? d : <Jp>{d}</Jp>}</p>
            </li>
          ))}
        </ol>
      </section>

      <div id="vfx-data" className="mt-14 sm:mt-20 scroll-mt-24">
        <Eyebrow>{en ? "FREE DATA / OUR OWN SCANS" : "FREE DATA / 自社制作アセットの無料配布（第一弾準備中）"}</Eyebrow>
      </div>
      <section className="grid lg:grid-cols-[1fr_1fr] gap-10 lg:gap-0 mt-8 sm:mt-10 text-ink">
        <div className="lg:pr-14 lg:border-r border-ink/25">
          <h2 className="font-bold text-[24px] sm:text-[32px] lg:text-[38px] leading-[1.4]">
            {en ? (
              <>From VFX production to high-precision digital twins:<br />wide-area scene data for real productions.</>
            ) : (
              <><Jp>VFX制作から高精度デジタルツインまで、</Jp><br /><Jp>実制作で使える広域シーンデータ。</Jp></>
            )}
          </h2>
          <div className="w-[70px] border-t-[3px] border-accent mt-4 mb-6" />
          <p className="font-medium text-[14px] sm:text-[16px] lg:text-[17px] leading-[1.8]">
            {en ? (
              <>HDR ready, exposure matched to the real photography,<br />built as assets that anticipate AI-driven control.</>
            ) : (
              <><Jp>HDR対応、露出を実写と完全整合、</Jp><br /><Jp>AI制御も見越したアセット群です。</Jp></>
            )}
          </p>
          <p className="font-medium text-[14px] sm:text-[16px] lg:text-[17px] leading-[1.8] mt-3">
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
              className={`flex items-center justify-center gap-4 sm:gap-6 py-5 sm:py-7 px-2 ${i < 2 ? "border-b border-ink/20" : ""} ${i % 2 === 0 ? "border-r border-ink/20" : ""}`}
            >
              <FeatureIcon id={id} />
              <span className="font-semibold text-[15px] sm:text-[19px] whitespace-nowrap">{label}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-10 sm:mt-12 bg-[#efeeec] rounded-2xl px-6 sm:px-10 py-6 sm:py-9 flex flex-col lg:flex-row lg:items-center gap-4 lg:gap-0 text-ink">
        <h2 className="font-semibold text-[15px] sm:text-[19px] lg:pr-10 lg:border-r border-ink/20 border-l-[3px] border-l-accent pl-4 whitespace-nowrap">
          {en ? "Supported software (first release)" : "第一弾の対応ソフト"}
        </h2>
        <ul className="flex flex-wrap lg:flex-nowrap lg:flex-1 gap-x-6 gap-y-2 lg:gap-0">
          {tools.map((t, i) => (
            <li key={t} className={`font-medium text-[15px] sm:text-[17px] whitespace-nowrap lg:flex-1 lg:text-center ${i > 0 ? "lg:border-l border-ink/20" : ""}`}>
              {t}
            </li>
          ))}
        </ul>
      </section>
      <section className="mt-12 sm:mt-16 bg-black text-white px-6 sm:px-12 py-10 sm:py-14 text-center">
        <div className="mono text-[12px] tracking-[0.28em] text-[#5ec8e8]">CONTACT / COMMISSION</div>
        <h2 className="font-bold text-[24px] sm:text-[32px] lg:text-[38px] leading-[1.4] mt-3">
          {en ? "Need assets of a real location?" : <Jp>スキャンからのアセット制作、ご相談ください。</Jp>}
        </h2>
        <p className="font-medium text-[14px] sm:text-[16px] lg:text-[17px] leading-[1.8] text-white/80 mt-3">
          {en ? "Tell us the location and how you'll use it — we'll come back with a plan and an estimate." : <Jp>ロケ地と用途をお知らせいただければ、進め方とお見積りをご案内します。</Jp>}
        </p>
        <Link href={lh("/contact/scan")} className="inline-block mt-6 rounded-full bg-accent text-white font-bold text-[15px] sm:text-[17px] px-8 sm:px-12 py-3.5 sm:py-4 hover:brightness-95">
          {en ? "Commission assets" : "アセット制作を相談する"}
        </Link>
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
