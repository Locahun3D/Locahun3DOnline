import { shareImage } from "@/lib/share-image";
import { getPublishedProperties } from "@/lib/properties";
import { getCurrentUser } from "@/lib/dal";
import { localizeProperty } from "@/lib/schemas";
import { toCardProperty } from "@/lib/card-property";
import { getLocale } from "@/lib/i18n/server";
import CatalogClient from "@/components/properties/catalog-client";
import SimilarPropertySearch from "@/components/properties/similar-property-search";

export async function generateMetadata() {
  const locale = await getLocale();
  return locale === "en"
    ? {
        ...shareImage("properties", true),
        title: "Browse Locations",
        description:
          "Search studios, warehouses, houses, shops and outdoor locations — each with a 3D Gaussian Splatting scan you can walk before the shoot.",
      }
    : {
        ...shareImage("properties", false),
        title: "物件を探す",
        description:
          "スタジオ・倉庫・住宅・店舗・屋外ロケ地を 3D Gaussian Splatting 付きで横断検索。撮影前に空間ごと持ち帰れます。",
      };
}

export default async function PropertiesPage() {
  const locale = await getLocale();
  const items = (await getPublishedProperties()).map((p) => {
    const card = toCardProperty(localizeProperty(p, locale));
    // 英語版でも設備チップ（日本語の語）で絞れるよう、日本語の元文を検索用に添える（12/17 動作確認: EN で常に0件）。
    return locale === "en"
      ? (Object.assign(card, { _searchJa: `${p.title} ${p.summary} ${p.studioType} ${p.tags.join(" ")}` }) as typeof card)
      : card;
  });
  const areas = Array.from(new Set(items.map((p) => p.area))).sort();
  const studioTypes = Array.from(
    new Set(items.map((p) => p.studioType).filter((s) => s)),
  ).sort();

  let bookmarkedIds: string[] = [];
  let signedIn = false;
  try {
    const user = await getCurrentUser();
    signedIn = !!user;
    bookmarkedIds = user?.bookmarks ?? [];
  } catch {
    // ビルド時など認証コンテキストなし
  }


  return (
    <div className="theme-online">
      {/* 見出しは画面には出さず、読み上げ・検索向けに1つだけ置く（12/17 動作確認: h1 が無かった） */}
      <h1 className="sr-only">{locale === "en" ? "Browse locations" : "物件を探す"}</h1>
      <div className="frame-wide pt-2">
        <SimilarPropertySearch />
      </div>
      <CatalogClient
        items={items}
        areas={areas}
        studioTypes={studioTypes}
        bookmarkedIds={bookmarkedIds}
        signedIn={signedIn}
      />
    </div>
  );
}
