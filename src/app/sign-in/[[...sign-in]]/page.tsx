import { shareImage } from "@/lib/share-image";
import { SignIn } from "@clerk/nextjs";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/dal";
import { getLocale } from "@/lib/i18n/server";
import InAppBrowserWarning from "@/components/in-app-browser-warning";

export async function generateMetadata() {
  const locale = await getLocale();
  return { ...shareImage("sign-in", locale === "en"), title: locale === "en" ? "Sign in" : "ログイン" };
}

/** Strip to a same-site path so an attacker can't redirect off-site.
 *  ⚠ pathname だけだとクエリが落ちる（/sign-in?redirect_url=/account?tab=x で
 *  タブ指定が消える）。search も一緒に持って戻すこと。host は捨てるので
 *  外部サイトへのオープンリダイレクトにはならない。 */
function internalPath(raw?: string): string {
  if (!raw) return "/";
  try {
    const url = new URL(raw, "http://x");
    const out = (url.pathname || "/") + url.search;
    // 2026-11-01 セキュリティ監査: https://a//evil.com/x の pathname は //evil.com/x になり、
    // ブラウザは別サイトとして扱う（protocol-relative）。// や /\ で始まる結果はトップへ。
    return /^\/[\/\\]/.test(out) ? "/" : out;
  } catch {
    return raw.startsWith("/") && !/^\/[\/\\]/.test(raw) ? raw : "/";
  }
}

/** Clerk ウィジェットのマウント前に同じ大きさの箱を置いて高さを予約する。
 *  これが無いと、読込中はコピー文だけで高さ0 →ウィジェット出現時に
 *  ページが大きく飛ぶ（実測: 390px の /sign-in、744px の /sign-up）。 */
function CardSkeleton({ h }: { h: number }) {
  return (
    <div
      aria-hidden
      style={{ minHeight: h }}
      className="w-[400px] max-w-full rounded-lg border border-line bg-white/[0.03] animate-pulse"
    />
  );
}

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ redirect_url?: string }>;
}) {
  // Already signed in (e.g. arrived here via the browser Back button)? Leave at
  // once via a server redirect — never render the form, so Clerk's client-side
  // "already authenticated" bounce can't trap the history stack.
  if (await getCurrentUser()) {
    const { redirect_url } = await searchParams;
    redirect(internalPath(redirect_url));
  }

  const locale = await getLocale();

  const en = locale === "en";

  return (
    // ⚠ 以前はカードだけを縦センタリングしていたため、広い画面で
    // 「真っ黒な余白に小さなカードが1枚浮いている」状態になり、
    // ブランドも入会理由も何も伝わらない画面になっていた。
    // 見出し＋要点を左に置いた2カラムにして、カードに文脈を与える。
    <div className="frame ui-page-shell pb-10 sm:pb-20 min-h-[calc((100dvh-var(--header-h)-160px)/var(--z,1))]">
      <InAppBrowserWarning locale={locale} />
      {/* 2カラムに割るのは 1200px 以上だけ。768–1199px(iPad帯)は html の zoom が
          0.8 のため実効幅は広いが、Clerk カードは固定幅なので 2カラムにすると
          右側にカードだけ寄って左に不自然な空きが出た（実機で確認）。
          ⚠ md: と min-[1200px]: の併用は Tailwind の出力順で md: が後勝ちする
          罠があるため、md: は使わず min-[1200px]: に統一する。
          ⚠ 1カラム時は order でカードを先頭に出す。DOM順のままだと
          警告バナー＋見出し＋要点3行が先に来て、スマホでは肝心のログイン
          フォームが画面外に押し出されていた（X内ブラウザの実機報告）。
          見出し・要点はカードの下に回して補足として読ませる。 */}
      {/* Let the single column shrink below Clerk's 400px intrinsic width. */}
      <div className="mx-auto grid w-full max-w-[1040px] grid-cols-[minmax(0,1fr)] items-center gap-10 min-[1200px]:grid-cols-[minmax(0,1fr)_400px] min-[1200px]:gap-16">
        <div className="order-2 mx-auto min-w-0 w-full max-w-[400px] min-[1200px]:order-1 min-[1200px]:mx-0 min-[1200px]:max-w-none">
          {/* 左列の上限は見出しの字の大きさに合わせる（34ch は本文基準で、拡大後の見出しが2〜3文字で折れていた。2026-09-20） */}
          <h1 className={`ui-page-title min-[360px]:whitespace-nowrap ${en ? "max-[479px]:!text-[34px]" : ""}`}>
            {en ? (
              <>
                Walk the location
                <br />
                before you go.
              </>
            ) : (
              <>
                現場に行く前に、
                <br />
                歩いて確かめる。
              </>
            )}
          </h1>
          <ul className="mt-6 space-y-2 text-[13px] leading-relaxed text-muted">
            {(en
              ? [
                  "Walk, measure and check daylight in the browser",
                  "Share the same space with your team",
                  "No app install required",
                ]
              : [
                  "ブラウザで歩く・測る・光を見る",
                  "同じ空間をチームでそのまま共有",
                  "アプリのインストールは不要",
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
        <div className="order-1 min-w-0 w-full max-w-[400px] justify-self-center min-[1200px]:order-2 min-[1200px]:justify-self-end">
          <SignIn
            signUpUrl="/sign-up"
            appearance={{ elements: { rootBox: "w-full! max-w-full!", cardBox: "w-full! max-w-full!", card: "w-full! max-w-full!" } }}
            fallback={<CardSkeleton h={488} />}
          />
        </div>
      </div>
    </div>
  );
}
