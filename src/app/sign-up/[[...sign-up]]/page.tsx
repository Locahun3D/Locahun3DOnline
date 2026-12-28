import { shareImage } from "@/lib/share-image";
import Link from "next/link";
import { SignUp } from "@clerk/nextjs";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/dal";
import { getLocale } from "@/lib/i18n/server";
import { localizedHref } from "@/lib/i18n/dictionaries";
import InAppBrowserWarning from "@/components/in-app-browser-warning";
import { isStudioIntent, STUDIO_INTENT } from "@/lib/listing-funnel";

export async function generateMetadata() {
  const locale = await getLocale();
  return { ...shareImage("sign-up", locale === "en"), title: locale === "en" ? "Sign up" : "新規登録" };
}

/** Clerk ウィジェットのマウント前に同じ大きさの箱を置いて高さを予約する
 *  （/sign-in と同じ理由・同じ実装。片方だけ直さないこと）。 */
function CardSkeleton({ h }: { h: number }) {
  return (
    <div
      aria-hidden
      style={{ minHeight: h }}
      className="w-[400px] max-w-full rounded-lg border border-line bg-white/[0.03] animate-pulse"
    />
  );
}

export default async function SignUpPage({
  searchParams,
}: {
  searchParams: Promise<{ intent?: string }>;
}) {
  // 「掲載する側として登録しに来た」意図をオンボーディングへ引き継ぐ。
  // 引き継がないと種別の既定が個人のままで、スタジオを作りに来た人が
  // 個人アカウントを作って終わる（ユーザー報告 2026-07-30）。
  const { intent } = await searchParams;
  const onboardingUrl = isStudioIntent(intent)
    ? `/onboarding?intent=${STUDIO_INTENT}`
    : "/onboarding";
  // Already signed in (e.g. via the browser Back button)? Don't show the form —
  // leave via a server redirect so the history stack can't get trapped.
  if (await getCurrentUser()) redirect("/account");

  const locale = await getLocale();
  const en = locale === "en";
  const lh = (href: string) => localizedHref(href, locale);

  return (
    // ログイン側と同じ2カラム。カードだけを中央に浮かせると、広い画面で
    // 真っ黒な余白に小さなカードが1枚あるだけの画面になり、登録する理由が
    // 何も伝わらない（実機で確認して作り直した）。
    <div className="frame ui-page-shell pb-10 sm:pb-20 min-h-[calc((100dvh-var(--header-h)-160px)/var(--z,1))]">
      <InAppBrowserWarning locale={locale} />
      {/* 2カラムは 1200px 以上のみ（理由は /sign-in と同じ。両ページ同時に変更すること） */}
      {/* Let the single column shrink below Clerk's 400px intrinsic width. */}
      <div className="mx-auto grid w-full max-w-[1040px] grid-cols-[minmax(0,1fr)] items-center gap-10 min-[1200px]:grid-cols-[minmax(0,1fr)_400px] min-[1200px]:gap-16">
        <div className="order-2 mx-auto min-w-0 w-full max-w-[400px] min-[1200px]:order-1 min-[1200px]:mx-0 min-[1200px]:max-w-none">
          {/* 左列の上限は見出しの字の大きさに合わせる（34ch は本文基準で、拡大後の見出しが2〜3文字で折れていた。2026-09-20） */}
          <h1 className={`ui-page-title min-[360px]:whitespace-nowrap ${en ? "max-[479px]:!text-[34px]" : ""}`}>
            {en ? (
              <>
                Scout the location
                <br />
                from your desk.
              </>
            ) : (
              <>
                ロケハンを、
                <br />
                机の上から。
              </>
            )}
          </h1>
          <ul className="mt-6 space-y-2 text-[13px] leading-relaxed text-muted">
            {(en
              ? [
                  "Free account — browse the catalogue right away",
                  "Walk, measure and check daylight in the browser",
                  "Upgrade only when you need more scenes",
                ]
              : [
                  "無料アカウントでカタログをすぐ閲覧",
                  "ブラウザで歩く・測る・光を見る",
                  "もっと見たくなってからのアップグレードで大丈夫",
                ]
            ).map((t) => (
              <li key={t} className="flex gap-2">
                <span aria-hidden className="text-accent">
                  —
                </span>
                <span>{t}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="flex min-w-0 w-full max-w-[400px] flex-col items-center gap-4 justify-self-center min-[1200px]:justify-self-end">
      {/* New sign-ups go to /onboarding to pick account type + accept NDA. */}
      <SignUp
        signInUrl="/sign-in"
        forceRedirectUrl={onboardingUrl}
        appearance={{ elements: { rootBox: "w-full! max-w-full!", cardBox: "w-full! max-w-full!", card: "w-full! max-w-full!" } }}
        fallback={<CardSkeleton h={570} />}
      />
      {/* 明示的な同意チェックボックスは Clerk ウィジェット内には差し込めないため、
          多くの SaaS と同じ「続行=同意」形式の告知文をウィジェット直下に表示する。 */}
      <p className="max-w-sm text-center text-[12px] text-muted leading-relaxed">
        {en ? (
          <>
            By creating an account, you agree to our{" "}
            <Link href={lh("/terms/service")} className="text-accent hover:underline">
              Terms of Service
            </Link>{" "}
            and{" "}
            <Link href={lh("/privacy")} className="text-accent hover:underline">
              Privacy Policy
            </Link>
            .
          </>
        ) : (
          <>
            アカウントを作成すると、
            <Link href={lh("/terms/service")} className="text-accent hover:underline">
              利用規約
            </Link>
            および
            <Link href={lh("/privacy")} className="text-accent hover:underline">
              プライバシーポリシー
            </Link>
            に同意したものとみなされます。
          </>
        )}
      </p>
        </div>
      </div>
    </div>
  );
}
