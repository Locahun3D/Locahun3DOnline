"use client";

import Link from "next/link";
import { permitRequiredJa } from "@/lib/property-presentation";
import { VIEWING_IS_FREE } from "@/lib/view-pricing";
import { categoryLabel, tokenCostLabel, isNewProperty, type Property } from "@/lib/schemas";
import { formatKm } from "@/lib/distance";
import BookmarkButton from "@/components/bookmark-button";
import TitleText from "@/components/title-text";
import { useLocale } from "@/components/locale-provider";
import { useRef, useState } from "react";

/**
 * 物件カード（カタログ /properties の一覧と同じ見た目）。
 *
 * 2026-09-26 本人指示「類似スタジオ、この並びになるようにして」で、物件ページ末尾の
 * 類似スタジオもこのカードで並べることにした。以前は catalog-client.tsx の中の
 * ローカル関数だったので、同じ見た目を2か所で持たないよう部品として切り出した。
 * ⚠ 中身は切り出し前と1文字も変えていない（カタログの見た目は不変）。
 *   変わったのは export と、★の再検証パスを引数にしたことだけ。
 */

export default function PropertyCardLite({
  property, distanceKm, referenceLabel, highlighted = false, bookmarked = false, signedIn = false,
  revalidate = "/properties",
}: {
  property: Property; distanceKm: number | null;
  referenceLabel: string; highlighted?: boolean;
  bookmarked?: boolean; signedIn?: boolean;
  /** ★ を押したあとに再検証するパス（置き場所ごとに違う）。 */
  revalidate?: string;
}) {
  const en = useLocale() === "en";
  const lc = en ? "en" : "ja";
  const yen = property.hourlyPrice.toLocaleString(en ? "en-US" : "ja-JP") + (property.priceFrom ? "〜" : "");
  // 3Dデータの有無（property-card.tsx と同一判定）。写真のみ掲載枠があるため、
  // バッジは実際に3Dがある物件にだけ出す。
  const hasSplat =
    !!property.splatUrl?.trim() ||
    (property.splatItems ?? []).some((s) => !!s.splatUrl?.trim());
  return (
    <Link
      href={en ? `/en/properties/${property.id}` : `/properties/${property.id}`}
      className={`flex flex-col h-full border bg-bg overflow-hidden transition ${
        highlighted ? "border-accent" : "border-line hover:border-ink"
      }`}
    >
      <div className="relative aspect-[16/10] bg-[#141414] overflow-hidden">
        {property.cover.src ? (
          <CardPhotos property={property} en={en} />
        ) : (
          <div className="w-full h-full flex items-center justify-center mono text-[10px] opacity-40">no cover</div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/0 to-black/0 pointer-events-none" />
        {/* 右上の 3DGS / 写真のみ バッジと重ならないよう右端を空けて、長い種類名は省略する
            （「住宅 · マンション / レジデンス」が 3DGS に重なっていた。2026-10-17） */}
        <div className="absolute top-2 left-2 right-[5.25rem] flex items-center gap-1.5 min-w-0">
          {isNewProperty(property) && (
            <div className="mono text-[10px] tracking-[0.24em] uppercase bg-[#e8443a] text-white px-2 py-1 font-bold">
              New
            </div>
          )}
          <div
            className="mono text-[10px] tracking-[0.24em] uppercase bg-bg/70 backdrop-blur px-2 py-1 border border-line min-w-0 truncate"
            title={categoryLabel(property.category, lc) + (property.studioType ? ` · ${property.studioType}` : "")}
          >
            {categoryLabel(property.category, lc)}
            {/* EN変換でカテゴリと同語になる場合（Warehouse · Warehouse）は重複表示しない */}
            {property.studioType && property.studioType.toLowerCase() !== categoryLabel(property.category, lc).toLowerCase()
              ? ` · ${property.studioType}`
              : ""}
          </div>
        </div>
        {hasSplat ? (
          <div className="absolute top-2 right-2 flex flex-col items-end gap-1">
            <div className="mono text-[10px] tracking-[0.24em] uppercase bg-accent text-bg px-2 py-1">3DGS</div>
            {/* 閲覧が無料の間（VIEWING_IS_FREE）はポイントの目印を出さない（2026-11-11） */}
            {!VIEWING_IS_FREE && <div
              className="mono text-[9px] tracking-[0.2em] uppercase bg-bg/85 backdrop-blur border border-line px-1.5 py-0.5"
              title={
                en
                  ? `${property.tokenCost} point(s) per view — ${tokenCostLabel(property.tokenCost, "en")}`
                  : `1 回視聴で ${property.tokenCost} ポイント消費 — ${tokenCostLabel(property.tokenCost, "ja")}`
              }
            >
              {property.tokenCost}pt ·{" "}
              {en
                ? property.tokenCost === 1 ? "House" : property.tokenCost === 2 ? "Mid" : "Large"
                : property.tokenCost === 1 ? "ハウス" : property.tokenCost === 2 ? "中規模" : "大規模"}
            </div>}
          </div>
        ) : (
          /* 写真のみ掲載。3Dを探している利用者が一覧で判別できるよう明示する
             （バッジを単に消すと「まだ読み込み中」と誤解されるため）。 */
          <div className="absolute top-2 right-2 mono text-[10px] tracking-[0.24em] uppercase bg-bg/70 backdrop-blur px-2 py-1 border border-line text-muted">
            {en ? "Photos" : "写真のみ"}
          </div>
        )}
        {distanceKm !== null && (
          <div className="absolute bottom-2 right-2 mono text-[10px] tracking-[0.2em] uppercase bg-bg/80 backdrop-blur px-2 py-1 border border-line">
            {en ? `${formatKm(distanceKm)} from ${referenceLabel}` : `${referenceLabel} から ${formatKm(distanceKm)}`}
          </div>
        )}
        <div className="absolute bottom-2 left-2">
          <BookmarkButton
            propertyId={property.id}
            initialBookmarked={bookmarked}
            signedIn={signedIn}
            revalidate={revalidate}
            variant="overlay"
          />
        </div>
      </div>

      <div className="p-4 gap-3 flex flex-col flex-1">
        <div className="mono text-[10px] tracking-[0.24em] uppercase text-muted">
          {property.prefecture} / {property.city}
        </div>
        <h3 className="ui-card-title serif min-h-[3em] [overflow-wrap:anywhere]">
          <TitleText text={property.title} />
        </h3>
        <div className="grid grid-cols-2 gap-1.5 text-[10px] mono text-muted">
          <Stat label={en ? "Ceiling" : "天井"} value={property.category === "outdoor" ? (en ? "Outdoor" : "屋外") : property.ceilingHeightM ? `${property.ceilingHeightM}m` : "—"} />
          <Stat label={en ? "Park" : "駐車"} value={property.parking ? (en ? "Yes" : "可") : "—"} accent={property.parking} />
        </div>
        {property.powerVoltage && (
          <div className="mono text-[10px] text-muted truncate">⚡ {property.powerVoltage}</div>
        )}
        <div className="flex items-baseline justify-between pt-2 border-t border-line mt-auto">
          {property.priceType === "free" ? (
            <span className="serif text-xl text-accent">{en ? "Free" : "無料"}</span>
          ) : property.priceType === "flat" ? (
            property.hourlyPrice > 0 ? (
              <div>
                <span className="serif text-xl text-accent">¥{yen}</span>
                <span className="mono text-[10px] tracking-[0.18em] opacity-50 ml-1">
                  {en ? "(permit fee)" : "（撮影許可）"}
                </span>
              </div>
            ) : (
              <span className="serif text-[13px] text-accent">
                {en
                  ? "Filming permit required"
                  : permitRequiredJa(property.permitType)}
              </span>
            )
          ) : property.hourlyPrice > 0 ? (
            <div>
              <span className="serif text-xl text-accent">¥{yen}</span>
              <span className="mono text-[10px] tracking-[0.18em] opacity-50 ml-1">/hr</span>
            </div>
          ) : (
            <span className="serif text-[13px] text-accent">
              {en ? "Contact for pricing" : "お問い合わせください"}
            </span>
          )}
          <span className="mono text-[10px] tracking-[0.2em] uppercase opacity-60">{en ? "Details →" : "詳細 →"}</span>
        </div>
      </div>
    </Link>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="border-l border-line pl-2">
      <div className="opacity-50 text-[9px] uppercase tracking-[0.2em]">{label}</div>
      <div className={accent ? "text-accent" : "text-ink"}>{value}</div>
    </div>
  );
}

/**
 * カードの写真送り（2026-11-29 本人「この画面内で次に送れるように」「全物件に追加」）。
 * カバー＋ギャラリーを左右の矢印（PC はカードに乗せたとき、タッチ端末は常に表示）と横スワイプで送る。
 * カードはリンクなので、矢印とスワイプは遷移を止める。読み込むのは表示中の 1 枚だけ（次の 1 枚は矢印に乗せたら先読み）。
 */
function CardPhotos({ property, en }: { property: Property; en: boolean }) {
  const photos = [property.cover, ...(property.gallery ?? [])].filter((x, i, a) => !!x?.src && a.findIndex((y) => y.src === x.src) === i);
  const [i, setI] = useState(0);
  const [warm, setWarm] = useState(false);
  const touch = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const n = photos.length;
  const go = (d: number, e?: React.SyntheticEvent) => { e?.preventDefault(); e?.stopPropagation(); setI((v) => (v + d + n) % n); };
  const cur = photos[i] ?? photos[0];
  return (
    <div
      className="group/ph absolute inset-0"
      onMouseEnter={() => setWarm(true)}
      onTouchStart={(e) => { const t = e.touches[0]; touch.current = { x: t.clientX, y: t.clientY, moved: false }; setWarm(true); }}
      onTouchMove={(e) => { const s = touch.current; if (!s) return; const t = e.touches[0]; if (Math.abs(t.clientX - s.x) > 12 && Math.abs(t.clientX - s.x) > Math.abs(t.clientY - s.y)) s.moved = true; }}
      onTouchEnd={(e) => { const s = touch.current; touch.current = null; if (!s || !s.moved || n < 2) return; const dx = e.changedTouches[0].clientX - s.x; if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1); }}
      onClickCapture={(e) => { if (touch.current?.moved) { e.preventDefault(); e.stopPropagation(); } }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img key={cur.src} src={cur.src} alt={cur.alt} loading="lazy" className="w-full h-full object-cover" />
      {n > 1 && warm && (
        // 次と前の 1 枚を先読み（表示はしない）
        <div className="hidden" aria-hidden>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photos[(i + 1) % n].src} alt="" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photos[(i - 1 + n) % n].src} alt="" />
        </div>
      )}
      {n > 1 && (
        <>
          {(["prev", "next"] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={(e) => go(k === "next" ? 1 : -1, e)}
              aria-label={k === "next" ? (en ? "Next photo" : "次の写真") : (en ? "Previous photo" : "前の写真")}
              className={`absolute top-1/2 -translate-y-1/2 ${k === "next" ? "right-1.5" : "left-1.5"} z-[2] w-8 h-8 grid place-items-center rounded-full bg-black/45 text-white text-[18px] leading-none opacity-100 [@media(hover:hover)]:opacity-0 group-hover/ph:opacity-100 focus-visible:opacity-100 hover:bg-black/70 transition-opacity`}
            >
              <span aria-hidden className="-mt-[2px]">{k === "next" ? "›" : "‹"}</span>
            </button>
          ))}
          <div className="absolute bottom-[3.1rem] left-1/2 -translate-x-1/2 z-[2] flex gap-1 pointer-events-none" aria-hidden>
            {photos.slice(0, 9).map((p, j) => (
              <span key={p.src} className={`block w-1.5 h-1.5 rounded-full ${j === Math.min(i, 8) ? "bg-white" : "bg-white/45"}`} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
