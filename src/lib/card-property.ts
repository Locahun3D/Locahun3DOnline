import type { Property } from "@/lib/schemas";

/**
 * 公開ページで client component（CatalogClient / CatalogMap / PropertyCardLite）へ
 * 渡す物件は、カード表示と絞り込みに要る項目だけにする。
 *
 * 2026-12-16 監査 X2/X3: Property を丸ごと渡していたため、RSC ペイロードに
 * ownerId・publishFlow（運営メール）・contactEmail・dataSaleConsent・
 * 販売ZIPのR2キー・編集版URL・内部メモ・限定公開シーンまで載っていた。
 * ここに無い項目はクライアントに出ない（許可リスト方式）。
 */
const CARD_KEYS = [
  "id",
  "status",
  "visibility",
  "title",
  "category",
  "area",
  "prefecture",
  "city",
  "hourlyPrice",
  "dailyPrice",
  "priceType",
  "priceFrom",
  "permitType",
  "summary",
  "studioType",
  "coords",
  "capacity",
  "floorAreaSqm",
  "ceilingHeightM",
  "powerVoltage",
  "hasNaturalLight",
  "parking",
  "customHoursStart",
  "customHoursEnd",
  "tags",
  "cover",
  "gallery",
  "tokenCost",
  "createdAt",
  "updatedAt",
  "publishedAt",
] as const satisfies readonly (keyof Property)[];

export function toCardProperty(p: Property): Property {
  const out: Record<string, unknown> = {};
  for (const k of CARD_KEYS) out[k] = p[k];
  const hasLegacy3d = !!p.splatUrl?.trim();
  // 3D の有無と販売の有無だけ分かればよい。URL・ファイル・メモは渡さない。
  out.splatUrl = hasLegacy3d ? "1" : "";
  out.splatItems = (p.splatItems ?? [])
    .filter((it) => (it.accessLevel ?? "public") === "public")
    .map((it) => ({
      id: it.id,
      splatUrl: it.splatUrl?.trim() ? "1" : "",
      forSale: !!it.forSale,
      accessLevel: "public",
    }));
  return out as unknown as Property;
}
