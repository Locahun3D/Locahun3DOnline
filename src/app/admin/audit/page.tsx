import { requireAdmin } from "@/lib/dal";
import { listAudit } from "@/lib/audit-log";
import AdminPageHeader, { AdminPageShell } from "@/components/admin/admin-page-header";

/** 操作記録（2026-12-16 ISMS T7）。追記のみの audit_log を新しい順に見る。?target=<物件ID等> で絞る。 */
export default async function AdminAuditPage({ searchParams }: { searchParams: Promise<{ target?: string }> }) {
  await requireAdmin();
  const { target } = await searchParams;
  const rows = await listAudit({ limit: 500, target: target?.trim() || undefined });
  const fmt = (s: string) => new Date(s).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" });
  return (
    <AdminPageShell>
      <AdminPageHeader title="操作記録" description="物件・アセット・会員・購入の変更を、誰がいつ行ったかの記録です（新しい順に最大500件）。" />
      <form className="mb-4 flex gap-2 text-sm">
        <input name="target" defaultValue={target ?? ""} placeholder="物件ID・会員IDで絞る" className="border px-2 py-1 w-72" />
        <button className="border px-3 py-1">絞る</button>
      </form>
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
