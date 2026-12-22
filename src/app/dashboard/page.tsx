import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/dal";
import { getLocale } from "@/lib/i18n/server";
import { localizedHref } from "@/lib/i18n/dictionaries";
import { purchaseRepo } from "@/lib/purchases";
import { viewUnlockRepo } from "@/lib/view-unlocks";
import TitleText from "@/components/title-text";

export async function generateMetadata() {
  const locale = await getLocale();
  return { title: locale === "en" ? "Dashboard" : "ダッシュボード" };
}

export default async function DashboardPage() {
  const locale = await getLocale();
  const en = locale === "en";
  const lh = (href: string) => localizedHref(href, locale);

  const user = await getCurrentUser();
  // ⚠ 2026-09-21: サインイン画面も戻り先も今の言語のまま保つ（EN が日本語に落ちていた）。
  if (!user) redirect(lh(`/sign-in?redirect_url=${encodeURIComponent(lh("/dashboard"))}`));

  const purchaseCount = (
    await purchaseRepo.list({ userId: user.id })
  ).filter((p) => p.status === "completed").length;

  const now = new Date().toISOString();
  const unlockedCount = (
    await viewUnlockRepo.list({ userId: user.id })
  ).filter((u) => u.expiresAt > now).length;

  const planLabel = user.plan === "free"
    ? (en ? "Free" : "無料")
    : user.plan.toUpperCase();

  return (
    <div className="theme-online frame ui-page-shell pb-12 sm:pb-32">

      <header className="ui-page-header">
        <h1 className="ui-page-title">
          <TitleText text={en ? `Welcome, ${user.name}` : `ようこそ、${user.name}`} />
        </h1>
        <p className="ui-page-lead text-[14px] text-muted">
          {en ? "Your account overview." : "アカウントの概要です。"}
        </p>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <section className="border border-line p-6 flex flex-col items-start">
          <div className="mono text-[10px] tracking-[0.28em] uppercase opacity-50 mb-3">Plan</div>
          <div className="serif text-2xl">{planLabel}</div>
          <p className="text-[12px] text-muted mt-2 mb-4 leading-[1.7]">
            {en
              ? "Manage your plan and point balance."
              : "プランとポイント残高はこちら。"}
          </p>
          <Link
            href={lh(user.plan === "free" ? "/pricing" : "/account")}
            className="mt-auto inline-block mono text-[11px] tracking-[0.22em] uppercase border border-accent text-accent px-4 py-2 hover:bg-accent hover:text-bg transition"
          >
            {user.plan === "free"
              ? en ? "Upgrade" : "アップグレード"
              : en ? "Manage account" : "アカウント管理"}
          </Link>
        </section>

        <section className="border border-line p-6 flex flex-col items-start">
          <div className="mono text-[10px] tracking-[0.28em] uppercase opacity-50 mb-3">Unlocked scenes</div>
          <div className="serif text-2xl">{unlockedCount}</div>
          <p className="text-[12px] text-muted mt-2 mb-4 leading-[1.7]">
            {en ? "3DGS scenes you can re-view free (1 year)." : "無償で再視聴できる3DGSシーン(1年間)。"}
          </p>
          <Link
            href={lh("/dashboard/unlocked")}
            className="mt-auto inline-block mono text-[11px] tracking-[0.22em] uppercase border border-line px-4 py-2 hover:border-ink transition"
          >
            {en ? "Viewing history →" : "閲覧履歴 →"}
          </Link>
        </section>

        <section className="border border-line p-6 flex flex-col items-start">
          <div className="mono text-[10px] tracking-[0.28em] uppercase opacity-50 mb-3">Bookmarks</div>
          <div className="serif text-2xl">{user.bookmarks?.length ?? 0}</div>
          <p className="text-[12px] text-muted mt-2 mb-4 leading-[1.7]">
            {en ? "Save locations you like with ★." : "気になる物件は ★ で保存できます。"}
          </p>
          <Link
            href={lh("/dashboard/bookmarks")}
            className="mt-auto inline-block mono text-[11px] tracking-[0.22em] uppercase border border-line px-4 py-2 hover:border-ink transition"
          >
            {en ? "Saved locations →" : "保存した物件 →"}
          </Link>
        </section>

        <section className="border border-line p-6 flex flex-col items-start">
          <div className="mono text-[10px] tracking-[0.28em] uppercase opacity-50 mb-3">Purchases</div>
          <div className="serif text-2xl">{purchaseCount}</div>
          <p className="text-[12px] text-muted mt-2 mb-4 leading-[1.7]">
            {en ? "Your 3DGS data purchases & receipts." : "3DGSデータの購入履歴・領収書はこちら。"}
          </p>
          <Link
            href={lh("/dashboard/purchases")}
            className="mt-auto inline-block mono text-[11px] tracking-[0.22em] uppercase border border-line px-4 py-2 hover:border-ink transition"
          >
            {en ? "Purchase history →" : "購入履歴 →"}
          </Link>
        </section>
      </div>
    </div>
  );
}
