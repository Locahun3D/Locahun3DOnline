/**
 * Data Access Layer — bridges Clerk identity to the app's user record.
 * `getCurrentUser` reads the Clerk session, lazily creates the app record on
 * first sign-in (bootstrapping admins by email), and is memoized per request.
 */
import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { auth, currentUser } from "@clerk/nextjs/server";
import { userRepo, isBootstrapAdminEmail } from "./users";
import {
  GUEST_BONUS_TOKENS,
  oneYearFrom,
  type PublicUser,
  type AccountRole,
} from "./account-schema";
import { SIGNUP_BONUS_TOKENS } from "./schemas";
import { deviceLimitForPlan, enforceDeviceLimit } from "./device-limit";
import { localizedHref } from "./i18n/dictionaries";
import { adoptDevKeyRecords } from "./dev-key-recovery";
import { deletedAccountRepo } from "./deleted-accounts";
import { getLocale } from "./i18n/server";

/**
 * ここからの redirect は必ずこれを通す（2026-09-21）。
 *
 * ⚠ 素の `redirect("/onboarding")` だと `/en/account` から飛んだ人が
 *   **日本語の** /onboarding に着地していた（EN 側は 31 件まるごと日本語）。
 *   リダイレクト先で `/en` が落ちる＝そのページ全部が未翻訳に見える、という
 *   最も目立つ形の翻訳漏れになる。行き先は今いる言語に合わせること。
 */
async function localeRedirect(path: string): Promise<never> {
  redirect(localizedHref(path, await getLocale()));
}

/** 端末数上限の再チェック間隔。毎リクエストでClerk APIを叩かないためのスロットル。 */
const DEVICE_LIMIT_RECHECK_MS = 10 * 60 * 1000;

export const getCurrentUser = cache(async (): Promise<PublicUser | null> => {
  /* ⚠ middleware の matcher が除外するパス（/favicon.ico や存在しない *.svg 等）で
     404 ページを描くと、ルート layout の SiteHeader → ここ → auth() が
     「clerkMiddleware() を検出できない」と投げて **500** になっていた
     （本番実測 2026-09-04: /favicon.ico・/nonexistent.svg が 500。ブラウザは
     /favicon.ico を毎ページ自動要求する）。そのケースは未ログイン扱いにして
     404 を正しく返す。保護ルートは middleware が先に auth.protect() するので、
     ここで握りつぶしても認可は緩まない。 */
  let userId: string | null = null;
  try {
    ({ userId } = await auth());
  } catch (err) {
    if (err instanceof Error && /clerkMiddleware/.test(err.message)) return null;
    throw err;
  }
  if (!userId) return null;

  const existing = await userRepo.get(userId);
  if (existing) {
    // Break-glass: ブートストラップ管理者メールのアカウントが（誤操作等で）降格/
    // 停止されても、再サインインで admin/active に自動回復させる。これが自己
    // ロックアウトからの唯一の復旧経路（停止中は通常 getCurrentUser が null）。
    // ただし他に有効な管理者がいるときは戻さない: そうしないと乗っ取られた
    // ブートストラップアカウントを /admin/accounts で停止・降格できない（監査 B6/A8）。
    if (
      isBootstrapAdminEmail(existing.email) &&
      (existing.role !== "admin" || existing.status !== "active") &&
      !(await userRepo.list()).some(
        (u) => u.id !== existing.id && u.role === "admin" && u.status === "active",
      )
    ) {
      return userRepo.upsert({
        ...existing,
        role: "admin",
        status: "active",
        updatedAt: new Date().toISOString(),
      });
    }
    if (existing.status === "suspended") return null;

    // ログイン端末数の上限強制。free プランは対象外(deviceLimitForPlanがnull)
    // なので即スキップし、有料プランのみスロットル付きで Clerk のアクティブ
    // セッション数を確認・超過分を失効させる。毎リクエストでは呼ばない。
    if (deviceLimitForPlan(existing.plan) !== null) {
      const lastChecked = existing.deviceLimitCheckedAt
        ? new Date(existing.deviceLimitCheckedAt).getTime()
        : 0;
      if (Date.now() - lastChecked > DEVICE_LIMIT_RECHECK_MS) {
        try {
          await enforceDeviceLimit(existing.id, existing.plan);
        } catch {
          // Clerk API 障害でログイン自体をブロックしない。
        }
        // Clerk への問い合わせ中に webhook・管理者がプランや状態を変えていても、
        // 古い existing で上書きしない（この項目だけを最新行に当てる。監査 A3/B3）。
        const checkedAt = new Date().toISOString();
        const fresh = await userRepo.patch(existing.id, (cur) => ({ ...cur, deviceLimitCheckedAt: checkedAt }));
        if (fresh && fresh.status === "suspended") return null;
        return fresh ?? existing;
      }
    }

    return existing;
  }

  // 管理者が削除したアカウントは作り直さない（監査 A4）。
  if (await deletedAccountRepo.has(userId)) return null;

  // First authenticated visit — create the app record from the Clerk profile.
  const cu = await currentUser();
  const email = (cu?.primaryEmailAddress?.emailAddress ?? "").toLowerCase();
  const isAdmin = !!email && isBootstrapAdminEmail(email);
  // Role can be pre-seeded by a Clerk invitation (publicMetadata.role).
  // "guest" = invite-only 貢献特別枠 with non-expiring bonus tokens.
  const invitedRole =
    typeof cu?.publicMetadata?.role === "string"
      ? (cu.publicMetadata.role as string)
      : "";
  const isGuest = invitedRole === "guest";
  const name =
    cu?.fullName || cu?.firstName || (email ? email.split("@")[0] : "ユーザー");
  const now = new Date().toISOString();

  const role: AccountRole = isAdmin ? "admin" : isGuest ? "guest" : "individual";
  const created = await userRepo.upsert({
    id: userId,
    email: email || `${userId}@clerk.local`,
    name,
    displayName: "",
    role,
    status: "active",
    onboarded: isAdmin || isGuest, // admins and invited guests skip onboarding
    company: "",
    phone: "",
    plan: isAdmin ? "team" : "free",
    tokenBalance: isAdmin ? 9999 : isGuest ? 0 : SIGNUP_BONUS_TOKENS,
    // 登録時の無料トークンは付与から1年で失効。admin/guest は対象外。
    tokenExpiresAt: !isAdmin && !isGuest ? oneYearFrom(now) : null,
    // 登録時ボーナスは一回きり（月次補充の対象外）。有料プラン加入時に
    // applyPlan/webhook 側で改めてセットされる。
    tokenRefillAt: null,
    stripeCustomerId: null,
    bonusTokens: isGuest ? GUEST_BONUS_TOKENS : 0,
    // 購入トークンは新規登録時は当然ゼロ。単発購入(token-pack-actions)でのみ増える。
    purchasedTokens: 0,
    purchasedTokensExpiresAt: null,
    tokenPackSessions: [],
    ndaAcceptedAt: null,
    linkedPropertyIds: [],
    bookmarks: [],
    bookmarkFolders: [],
    bookmarkFolderAssignments: {},
    bookmarkTags: {},
    marketingConsent: false,
    marketingConsentAt: null,
    unsubscribeToken: "",
    deviceLimitCheckedAt: null,
    createdAt: now,
    updatedAt: now,
  });
  // 開発キー事故（11/27〜11/30）の期間に別 userId で記録された購入を引き継ぐ。
  try {
    await adoptDevKeyRecords(userId, email);
  } catch {
    // 引き継ぎの失敗でログイン自体は止めない。
  }
  return created;
});

export async function requireUser(): Promise<PublicUser> {
  const user = await getCurrentUser();
  // `return` で抜ける（`await localeRedirect(...)` だけだと TS が分岐の終端と
  // 見なさず、この後の user が null 込みのままになる）。
  if (!user) return localeRedirect("/sign-in");
  return user;
}

/** Signed in AND completed onboarding (role chosen). */
export async function requireOnboarded(): Promise<PublicUser> {
  const user = await requireUser();
  if (!user.onboarded && user.role !== "admin") return localeRedirect("/onboarding");
  return user;
}

export async function requireRole(roles: AccountRole[]): Promise<PublicUser> {
  const user = await getCurrentUser();
  if (!user) return localeRedirect("/sign-in");
  if (!roles.includes(user.role)) return localeRedirect("/");
  return user;
}

export async function requireAdmin(): Promise<PublicUser> {
  return requireRole(["admin"]);
}

/**
 * Admin OR studio owner with at least one linked property.
 * Studio owners only see/edit their own properties — the caller must
 * further check `user.linkedPropertyIds.includes(propertyId)`.
 */
export async function requireAdminOrStudioOwner(): Promise<PublicUser> {
  return requireRole(["admin", "studio"]);
}

/**
 * 物件へのアクセス権を確認（admin、または所有/リンク済みの studio オーナーのみ）。
 * 編集ページ・編集アクションの両方で使い、studio オーナーが他社物件を
 * URL 直打ちで閲覧/編集できる IDOR を防ぐ。失敗時は throw。
 */
export async function assertPropertyAccess(propertyId: string): Promise<PublicUser> {
  const { repo } = await import("./store");
  const user = await getCurrentUser();
  if (!user) throw new Error("unauthorized");
  if (user.role === "admin") return user;
  // 編集権はスタジオ・有効なアカウントだけ。所有/紐付けが残ったまま production 等へ
  // 役割が変わった・承認待ちになったアカウントは、/admin 画面（requireAdminOrStudioOwner）
  // と同じく編集アクションも使えない（監査 S8）。
  if (user.role !== "studio" || user.status !== "active") throw new Error("forbidden");
  const linked = user.linkedPropertyIds ?? [];
  const prop = await repo.get(propertyId);
  if (prop && (prop.ownerId === user.id || linked.includes(propertyId))) {
    return user;
  }
  throw new Error("forbidden");
}
