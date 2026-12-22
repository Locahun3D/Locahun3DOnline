import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/dal";
import { getPublishedProperties } from "@/lib/properties";
import BookmarksManager from "@/components/dashboard/bookmarks-manager";
import { localizeProperty } from "@/lib/schemas";
import { getLocale } from "@/lib/i18n/server";
import { localizedHref } from "@/lib/i18n/dictionaries";
import TitleText from "@/components/title-text";

export async function generateMetadata() {
  const locale = await getLocale();
  return { title: locale === "en" ? "Saved Properties" : "保存した物件" };
}

export default async function BookmarksPage() {
  const locale = await getLocale();
  const en = locale === "en";
  const lh = (href: string) => localizedHref(href, locale);

  const user = await getCurrentUser();
  // ⚠ 2026-09-21: サインイン画面も戻り先も今の言語のまま保つ。
  //   素の "/sign-in?redirect_url=/dashboard/bookmarks" だと EN の人が
  //   日本語のサインイン→日本語のダッシュボードに着地していた。
  if (!user) redirect(lh(`/sign-in?redirect_url=${encodeURIComponent(lh("/dashboard/bookmarks"))}`));

  const ids = new Set(user.bookmarks ?? []);
  const all = await getPublishedProperties();
  // ブックマーク順（登録順）を保つ。
  const order = new Map((user.bookmarks ?? []).map((id, i) => [id, i]));
  const saved = all
    .filter((p) => ids.has(p.id))
    .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
    .map((p) => localizeProperty(p, locale));

  return (
    <div className="theme-online frame ui-page-shell pb-12 sm:pb-32">

      <header className="ui-page-header">
        <h1 className="ui-page-title">
          <TitleText text={en ? "Saved locations" : "保存した物件"} />
        </h1>
        <p className="ui-page-lead text-[14px] text-muted">
          {en
            ? `Locations you saved with ★. ${saved.length} item(s).`
            : `★ で保存した物件の一覧です。${saved.length} 件。`}
        </p>
      </header>

      {saved.length === 0 ? (
        <div className="border border-line p-10 text-center">
          <p className="text-sm opacity-50 mb-4">
            {en
              ? "You haven't saved any locations yet. Save them from the ☆ on a card or detail page."
              : "まだ保存した物件はありません。物件カードや詳細ページの ☆ から保存できます。"}
          </p>
          <Link
            href={lh("/properties")}
            className="mono text-[11px] tracking-[0.22em] uppercase border border-accent text-accent px-4 py-2 hover:bg-accent hover:text-bg transition"
          >
            {en ? "Browse locations →" : "物件を探す →"}
          </Link>
        </div>
      ) : (
        <BookmarksManager
          properties={saved}
          initialFolders={user.bookmarkFolders ?? []}
          initialAssignments={user.bookmarkFolderAssignments ?? {}}
          initialTags={user.bookmarkTags ?? {}}
          locale={locale}
          userPlan={user.plan}
        />
      )}

      <div className="mt-10 text-center">
        <Link
          href={lh("/account")}
          className="mono text-[10px] tracking-[0.22em] uppercase opacity-50 hover:opacity-100 transition max-[720px]:inline-flex max-[720px]:items-center max-[720px]:min-h-[44px]"
        >
          {en ? "← Back to account" : "← アカウントに戻る"}
        </Link>
      </div>
    </div>
  );
}
