interface PurchaseFilterRecord {
  status: string;
  propertyId: string;
  propertyTitle: string;
  userEmail: string;
  itemLabel: string;
}
export interface AdminPurchaseFilters {
  q?: string;
  property?: string;
  status?: string;
  showPending?: boolean;
}
export function filterAdminPurchases<T extends PurchaseFilterRecord>(purchases: T[], filters: AdminPurchaseFilters): T[] {
  const query = (filters.q ?? "").trim().toLowerCase();
  const status = filters.status ?? "completed";
  return purchases.filter(p =>
    (!query || `${p.propertyTitle} ${p.userEmail} ${p.itemLabel}`.toLowerCase().includes(query)) &&
    (!filters.property || p.propertyId === filters.property) &&
    (p.status === "pending" ? !!filters.showPending : !status || p.status === status),
  );
}

/** Stripe の Checkout セッションの有効期限（作成から24時間）。 */
const CHECKOUT_OPEN_MS = 24 * 60 * 60 * 1000;

/**
 * 削除可能か: 実入金が残り得る (Stripe紐付き completed) と、決済中の可能性がある
 * Stripe紐付き pending（作成から24時間以内）以外は掃除対象。後者を消すと、その後に
 * 支払いが完了しても購入行が無く、払ったのに何も届かない（監査 MONEY-11）。
 */
export function isDeletablePurchase(p: { status: string; stripeSessionId?: string; createdAt?: string }): boolean {
  if (p.status === "completed" && !!p.stripeSessionId) return false;
  if (p.status === "pending" && !!p.stripeSessionId) {
    const created = Date.parse(p.createdAt ?? "");
    if (!Number.isFinite(created) || Date.now() - created < CHECKOUT_OPEN_MS) return false;
  }
  return true;
}

/** 購入履歴の1回分の表示件数。 */
export const PURCHASE_PAGE_SIZE = 50;

/** ?show= の値を表示件数にする（不正・50未満は50）。 */
export function purchaseShowCount(raw?: string): number {
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > PURCHASE_PAGE_SIZE ? n : PURCHASE_PAGE_SIZE;
}
