import type { Property } from "./schemas";
import type { AccountRole } from "./account-schema";
import { EMPTY_PUBLISH_FLOW } from "./publish-flow";

/**
 * studio ロールが保存できない「運営管理フィールド」を、既存値へ強制的に戻す。
 *
 * なぜサーバー側で必要か:
 * エディタUIで3DGSステップを読み取り専用にしても、Server Action へ細工した
 * ペイロードを直接投げれば splatUrl 等を書き換えられてしまう。UIのロックは
 * 防御にならないので、保存経路の必ず通る場所でサーバーが落とす。
 *
 * 対象:
 *  - 3DGS 一式（運営がスキャン後に差し込む）
 *  - status / publishRequestedAt / publishFlow（公開は admin 限定、申請は専用アクション経由）
 */
export function protectStudioManagedFields<T extends Property>(
  incoming: T,
  existing: Property | null,
  role: AccountRole,
): T {
  if (role === "admin") return incoming;
  return {
    ...incoming,
    splatUrl: existing?.splatUrl ?? "",
    zipUrl: existing?.zipUrl ?? "",
    zipSizeMb: existing?.zipSizeMb ?? 0,
    splatSizeMb: existing?.splatSizeMb ?? 0,
    splatItems: existing?.splatItems ?? [],
    status: existing?.status ?? "draft",
    publishRequestedAt: existing?.publishRequestedAt ?? null,
    // 公開ワークフローの監査記録（2026-09-20）も運営管理。studio に「確認済み」等を書かせない。
    publishFlow: existing?.publishFlow ?? EMPTY_PUBLISH_FLOW,
    // 2026-12-16 監査: 閲覧のポイント単価・データ販売の同意記録・掲載日・持ち主・空間の難度も運営管理。
    // （同意記録を studio が「承諾済み・運営経由」に書き換えられた／持ち主の無い物件で ownerId を好きな会員にできた）
    tokenCost: existing ? existing.tokenCost : incoming.tokenCost,
    dataSaleConsent: existing ? existing.dataSaleConsent : incoming.dataSaleConsent,
    publishedAt: existing?.publishedAt,
    ownerId: existing?.ownerId ?? "",
    spatialComplexity: existing ? existing.spatialComplexity : incoming.spatialComplexity,
    // 問い合わせの転送先。メールの形でないものは保存しない（前の値に戻す）
    contactEmail: !incoming.contactEmail || /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[A-Za-z]{2,}$/.test(incoming.contactEmail.trim())
      ? incoming.contactEmail
      : existing?.contactEmail ?? "",
  };
}

/**
 * 公開中・審査中の物件をスタジオが保存するとき、画像・図面などの URL は
 * 同じサイトの置き場（/api/r2/…・/uploads/…）か、既に登録済みの値だけを許す
 * （2026-12-16 監査 S4/B7: 審査後に外部サイトの画像・追跡用URLへ差し替えられた）。
 * 許されない値は空にする。admin・下書きは対象外。
 */
export function restrictStudioUrlsWhenLive<T extends Property>(
  incoming: T,
  existing: Property | null,
  role: AccountRole,
): T {
  if (role === "admin" || !existing) return incoming;
  const live = existing.status === "published" || !!existing.publishFlow?.studioNotifiedAt || !!existing.publishRequestedAt;
  if (!live) return incoming;
  const known = JSON.stringify(existing);
  const ok = (v: string) =>
    !v || ((v.startsWith("/api/r2/") || v.startsWith("/uploads/")) && !v.includes("..")) || known.includes(JSON.stringify(v));
  const walk = (o: unknown): unknown => {
    if (Array.isArray(o)) return o.map(walk);
    if (!o || typeof o !== "object") return o;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
      if (typeof v === "string" && /url|src|photoBase|^base$/i.test(k) && !/website|contact/i.test(k)) out[k] = ok(v) ? v : "";
      else out[k] = walk(v);
    }
    return out;
  };
  return walk(incoming) as T;
}
