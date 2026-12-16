import { NextResponse } from "next/server";
import { repo as propertyRepo } from "@/lib/store";
import { resolveDownloadFiles } from "@/lib/downloads";
import { resolveLicenseOptions } from "@/lib/license-options";
import { isDataSaleFree, isDataSaleDisabled } from "@/lib/settings-schema";
import { getCurrentUser } from "@/lib/dal";
import { purchaseRepo } from "@/lib/purchases";
import { resolvePurchaseContents } from "@/lib/purchase-contents";
import { canViewBackyard, canViewConfidential, canViewNdaOnly } from "@/lib/account-schema";
import type { DataLicense } from "@/lib/schemas";

export const runtime = "nodejs";

interface CartLine {
  propertyId: string;
  splatItemIndex: number;
  license?: string;
}

/**
 * カート内アイテムの最新価格・購入可否を返す（決済は行わない照会専用）。
 * カートの価格はブラウザの localStorage に追加時点でスナップショット保存
 * されるため、管理側の価格変更・無料期間の開始/終了・販売停止と表示がズレる
 * ことがあった。/cart マウント時にこれを叩いて `reconcileCart` に渡す。
 * ログイン不要（購入済み判定のみサインイン時に行う）。
 */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  // 2026-12-16: 1回の照会は50件まで（無制限だと1リクエストで数千回の DB 読み出しになる）。
  const rawItems: CartLine[] = Array.isArray(body?.items) ? body.items.slice(0, 50) : [];
  if (rawItems.length === 0) {
    return NextResponse.json({ items: [] });
  }

  const nowIso = new Date().toISOString();
  const user = await getCurrentUser().catch(() => null);

  const results = await Promise.all(
    rawItems.map(async (line) => {
      const propertyId = String(line.propertyId ?? "");
      const idx = typeof line.splatItemIndex === "number" ? line.splatItemIndex : 0;
      const property = propertyId ? await propertyRepo.get(propertyId) : null;
      const item = property?.splatItems[idx];

      // This is a link to the existing page gate, not a viewer unlock or a storage URL.
      // Custom pages render scenes only when they contain a splat block.
      const canReachViewer = !!property && !!item &&
        property.status === "published" && !!item.splatUrl?.trim() &&
        (property.visibility !== "confidential" || canViewConfidential(user)) &&
        (item.accessLevel !== "restricted" || canViewBackyard(user)) &&
        (item.accessLevel !== "nda_only" || canViewNdaOnly(user)) &&
        (!property.pageBlocks.length || property.pageBlocks.some((block) => block.kind === "splat"));
      const viewerHref = canReachViewer
        ? `/properties/${encodeURIComponent(property!.id)}?scene=${encodeURIComponent(item!.id)}#walkthrough`
        : null;

      // 限定無料期間/販売停止はアイテム単位(item.freePeriod)で判定する。
      // 公開中・閲覧範囲内の物件だけ価格と中身を返す（下書きや制限付きの販売内容が見えないように）。
      let available =
        !!property && !!item && item.forSale && property.status === "published" &&
        (property.visibility !== "confidential" || canViewConfidential(user)) &&
        (item.accessLevel !== "restricted" || canViewBackyard(user)) &&
        (item.accessLevel !== "nda_only" || canViewNdaOnly(user)) &&
        !isDataSaleDisabled(item.freePeriod, nowIso) &&
        resolveDownloadFiles(item).length > 0;

      if (available && user && item) {
        const already = await purchaseRepo.hasPurchased(user.id, propertyId, item.id, idx);
        if (already) available = false;
      }

      let price = 0;
      let license: DataLicense | undefined;
      if (available && item) {
        const licenseOptions = resolveLicenseOptions(item);
        const matched =
          licenseOptions.find((o) => o.license === line.license) ?? licenseOptions[0];
        price = isDataSaleFree(item.freePeriod, nowIso) ? 0 : matched.price;
        license = matched.license;
      }

      return {
        propertyId,
        splatItemIndex: idx,
        price,
        available,
        license,
        viewerHref,
        purchaseContents: available && item ? resolvePurchaseContents(item) : [],
      };
    }),
  );

  return NextResponse.json({ items: results });
}
