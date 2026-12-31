import { requireAdmin } from "@/lib/dal";
import { listWorksSlugs, UNGATED_SLUGS } from "@/lib/works-content";
import { listWorksMeta } from "@/lib/works-gating";
import WorksAdminTable from "@/components/admin/works-admin-table";
import AdminPageHeader, { AdminPageShell } from "@/components/admin/admin-page-header";

export const metadata = { title: "実績＆技術ブログ" };
export const dynamic = "force-dynamic";

/** 2026-09-20: 一覧では全記事に付く「｜ロケハン3D 技術ブログ」等のサイト名の尾を省く（見分けに不要）。 */
function shortTitle(title: string) {
  const t = title.replace(/\s*[｜|]\s*(ロケハン3D|LOCAHUN\s?3D)[^｜|]*$/i, "").trim();
  return t || title;
}

/**
 * /admin/works — works 記事の公開状態。
 *
 * 記事そのものの生成は今までどおりマーケサイト側（digiroke3d_Web/works）で行い、
 * `node scripts/import-works.mjs` で取り込んで commit する。ここで扱うのは
 * 「その記事を今出すかどうか」だけ（保存先は Cloudflare KV `WORKS_KV`）。
 *
 * ⚠ dev には KV バインディングが無い。その場合は全部 published 表示になり、
 *   切替も効かない（保存できないことを画面に出す）。
 */
export default async function AdminWorksPage() {
  await requireAdmin();

  const pages = listWorksSlugs();
  const stored = await listWorksMeta();
  const kvAvailable = Object.keys(stored).length > 0 || (await hasKv());

  return (
    <AdminPageShell>
      {/* 2026-09-20: 小型ヘッダーへ。記事の取り込み手順は「使い方」に畳んだ。表は横スクロール容器に入れ、
          状態ボタンは iPad 用に高さ 40px。 */}
      <AdminPageHeader
        title="実績＆技術ブログ"
        count={`${pages.length} 件`}
        description="記事の公開状態を切り替えます。"
        help={
          <>
            記事の追加・修正は <code className="mono">digiroke3d_Web/works</code> で行い、
            <code className="mono">node scripts/import-works.mjs</code> で取り込みます。
          </>
        }
      />

      {!kvAvailable && (
        <p className="mb-4 border border-line bg-[#1c1c1c] px-4 py-2 text-[13px] text-muted">
          この環境では公開状態を保存できません（全記事が「公開」として表示されます）。
        </p>
      )}

      <WorksAdminTable
        canSave={kvAvailable}
        rows={pages.map(({ slug, title, hasEn }) => ({
          slug,
          title: shortTitle(title) || slug,
          hasEn,
          ungated: UNGATED_SLUGS.has(slug),
          meta: stored[slug] ?? { status: "published", shareToken: null },
        }))}
      />
    </AdminPageShell>
  );
}

/** KV が使えるか（空のネームスペースと未バインドを区別するため別に見る）。 */
async function hasKv(): Promise<boolean> {
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const { env } = await getCloudflareContext();
    return Boolean((env as Record<string, unknown>).WORKS_KV);
  } catch {
    return false;
  }
}
