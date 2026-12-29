import Link from "next/link";
import { userRepo } from "@/lib/users";
import { contactRequestRepo } from "@/lib/contact-requests";
import { getLocale } from "@/lib/i18n/server";
import { localizedHref } from "@/lib/i18n/dictionaries";
import TitleText from "@/components/title-text";

export async function generateMetadata() {
  const locale = await getLocale();
  return { title: locale === "en" ? "Unsubscribe" : "配信停止", robots: { index: false, follow: false } };
}

/**
 * ログイン不要のワンクリック配信停止。メール本文のリンクから直接ここへ来る前提
 * （サインインを挟むと「面倒だから放置」でオプトアウトできない苦情の元になる）。
 * u=userId, t=unsubscribeToken の完全一致でのみ解除する（総当たり防止に十分な
 * 長さのランダムトークンであることが前提 — crypto.randomUUID() 由来）。
 * アカウントの無いサンプル申請者は r=申請ID, t=申請ごとのトークン（2026-12-30）。
 * どちらから来ても、同じアドレスの会員の同意と申請の同意を両方止める。
 */
export default async function UnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<{ u?: string; r?: string; t?: string }>;
}) {
  const { u, r, t } = await searchParams;
  const locale = await getLocale();
  const en = locale === "en";
  const lh = (href: string) => localizedHref(href, locale);

  let result: "done" | "already" | "invalid" = "invalid";
  if (u && t) {
    const user = await userRepo.get(u);
    if (user && user.unsubscribeToken && user.unsubscribeToken === t) {
      if (user.marketingConsent) {
        await userRepo.patch(user.id, (cur) => ({ ...cur, marketingConsent: false, marketingConsentAt: null }));
        result = "done";
      } else {
        result = "already";
      }
      if ((await contactRequestRepo.stopMail(user.email)) > 0) result = "done";
    }
  } else if (r && t) {
    const request = await contactRequestRepo.get(r);
    if (request?.mailConsent?.token && request.mailConsent.token === t) {
      const email = request.email.trim().toLowerCase();
      const stopped = await contactRequestRepo.stopMail(email);
      const members = (await userRepo.list()).filter((m) => m.marketingConsent && m.email.toLowerCase() === email);
      for (const m of members) {
        await userRepo.patch(m.id, (cur) => ({ ...cur, marketingConsent: false, marketingConsentAt: null }));
      }
      result = stopped + members.length > 0 ? "done" : "already";
    }
  }

  return (
    <div className="theme-online frame ui-page-shell min-h-[calc(60vh/var(--z))] flex items-start justify-center pb-16">
      <div className="max-w-md text-center px-6">
        <header className="ui-page-header">
        <h1 className="ui-page-title">
          <TitleText text={en ? "Email preferences" : "配信設定"} />
        </h1>
        {result === "done" && (
          <p className="ui-page-lead text-[14px] text-muted">
            {r
              ? en
                ? "We've stopped the emails about new data and services."
                : <TitleText text="ご案内メールの配信を停止しました。" />
              : en
              ? "You've been unsubscribed from marketing emails. You won't receive any more unless you opt back in from your account page."
            : "お知らせメールの配信を停止しました。再度受け取りたい場合はマイページから設定を変更してください。"}
          </p>
        )}
        {result === "already" && (
          <p className="ui-page-lead text-[14px] text-muted">
            {en ? "You're already unsubscribed." : "既に配信停止済みです。"}
          </p>
        )}
        {result === "invalid" && (
          <p className="ui-page-lead text-[14px] text-muted">
            {en
              ? "This link is invalid or has expired."
              : "このリンクは無効です。"}
          </p>
        )}
        </header>
        <Link
          href={lh("/")}
          className="inline-block mono text-[11px] tracking-[0.22em] uppercase border border-line px-5 py-2.5 hover:border-accent hover:text-accent transition"
        >
          {en ? "← Back to top" : "← トップに戻る"}
        </Link>
      </div>
    </div>
  );
}
