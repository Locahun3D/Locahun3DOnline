import { requireAdmin } from "@/lib/dal";
import { listAudit } from "@/lib/audit-log";
import { getD1 } from "@/lib/d1";
import AdminPageHeader, { AdminPageShell } from "@/components/admin/admin-page-header";

/** 操作記録（2026-12-16 ISMS T7）。追記のみの audit_log を新しい順に見る。?target=<物件ID等> で絞る。 */
export default async function AdminAuditPage({ searchParams }: { searchParams: Promise<{ target?: string }> }) {
  await requireAdmin();
  const { target } = await searchParams;
  const rows = await listAudit({ limit: 500, target: target?.trim() || undefined });
  // CSP 違反の集計（本適用の判断材料。2026-12-16 ISMS T6）
  const csp = await (async () => {
    try {
      const db = await getD1();
      if (!db) return [];
      return ((await db.prepare("SELECT * FROM csp_reports ORDER BY count DESC LIMIT 100").all()).results ?? []) as { directive: string; blocked: string; page: string; count: number; last_at: string }[];
    } catch { return []; }
  })();
  const fmt = (s: string) => new Date(s).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" });
  return (
    <AdminPageShell>
      <AdminPageHeader title="操作記録" description="物件・アセット・会員・購入の変更を、誰がいつ行ったかの記録です（新しい順に最大500件）。" />
      <form className="mb-4 flex gap-2 text-sm">
        <input name="target" defaultValue={target ?? ""} placeholder="物件ID・会員IDで絞る" className="border px-2 py-1 w-72" />
        <button className="border px-3 py-1">絞る</button>
      </form>
      <h2 className="mt-2 mb-2 text-sm font-bold">CSP 違反（Report-Only・多い順）</h2>
      {csp.length === 0 ? (
        <p className="mb-6 text-sm text-neutral-500">報告はまだありません。</p>
      ) : (
        <table className="mb-6 text-xs font-mono">
          <tbody>
            {csp.map((c, i) => (
              <tr key={i}><td className="pr-3">{c.count}</td><td className="pr-3">{c.directive}</td><td className="pr-3 break-all">{c.blocked}</td><td className="pr-3">{c.page}</td><td>{fmt(c.last_at)}</td></tr>
            ))}
          </tbody>
        </table>
      )}
      <h2 className="mb-2 text-sm font-bold">操作</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-neutral-500">記録はまだありません。</p>
      ) : (
        <ul className="divide-y text-sm">
          {rows.map((r, i) => (
            <li key={i} className="py-2">
              <div className="font-mono text-xs text-neutral-500">{fmt(r.at)}</div>
              <div><span className="font-mono">{r.action}</span>　{r.target}</div>
              <div className="text-xs text-neutral-600">{r.actorEmail ? `${r.actorEmail}（${r.actorRole}）` : "システム（定期実行・Webhook・未ログイン）"}</div>
              {Object.keys(r.detail).length > 0 && <div className="font-mono text-xs break-all text-neutral-500">{JSON.stringify(r.detail)}</div>}
            </li>
          ))}
        </ul>
      )}
    </AdminPageShell>
  );
}
