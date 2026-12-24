import Link from "next/link";
import { requireAdmin } from "@/lib/dal";
import { inquiryRepo } from "@/lib/inquiries";
import { setInquiryStatusAction } from "@/lib/admin-actions";
import AdminPageHeader, { AdminPageShell, AdminEmpty, adminChip } from "@/components/admin/admin-page-header";
import { fmtDateTimeLocaleJST } from "@/lib/date-format";

export const metadata = { title: "問い合わせ" };

function fmtDate(iso: string) {
  return fmtDateTimeLocaleJST(iso);
}

export default async function AdminInquiriesPage({
  searchParams,
}: {
  searchParams: Promise<{ purpose?: string }>;
}) {
  await requireAdmin();

  const { purpose: purposeFilter } = await searchParams;
  const all = await inquiryRepo.list();
  const hrefFor = (purpose?: string) => `/admin/inquiries${purpose ? `?${new URLSearchParams({ purpose })}` : ""}`;
  const newCount = all.filter((i) => i.status === "new").length;
  const purposes = [...new Set(all.map((i) => i.purpose).filter(Boolean))].sort();
  const inquiries = purposeFilter ? all.filter((i) => i.purpose === purposeFilter) : all;

  return (
    <AdminPageShell className="theme-online">
      {/* 2026-09-20: 小型ヘッダーへ。転送の仕組み（環境変数名を含む）は毎回読むものではないので「使い方」に畳んだ。 */}
      <AdminPageHeader
        title="スタジオ宛の問い合わせ"
        count={newCount > 0 ? <span className="inline-block bg-accent text-white text-[12px] font-bold px-2 py-0.5 rounded-full">未読 {newCount}</span> : undefined}
        description="物件ページのフォームから届いた問い合わせです。"
        help="各物件の「スタジオ連絡先メール」へ自動転送されます。メール送信の設定がない環境でも、内容はここに保存されます。"
      />

      {purposes.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <span className="text-muted text-[12px] mr-1">種別</span>
          <Link href={hrefFor()} className={adminChip(!purposeFilter)}>
            全て（{all.length}）
          </Link>
          {purposes.map((p) => (
            <Link key={p} href={hrefFor(p)} className={adminChip(purposeFilter === p)}>
              {p}（{all.filter((i) => i.purpose === p).length}）
            </Link>
          ))}
        </div>
      )}

      {inquiries.length === 0 ? (
        <AdminEmpty>問い合わせはありません。</AdminEmpty>
      ) : (
        <div className="flex flex-col gap-4">
          {inquiries.map((i) => (
            <div
              key={i.id}
              id={i.id}
              className={`border rounded-md p-5 ${
                i.status === "new" ? "border-accent/60 bg-[#1a1a1a]" : "border-line"
              }`}
            >
              <div className="flex flex-wrap items-center gap-3 mb-3">
                <span className="mono text-[10px] tracking-[0.16em] uppercase opacity-50">
                  {fmtDate(i.createdAt)}
                </span>
                {i.status === "new" && (
                  <span className="bg-accent text-white text-[10px] mono tracking-[0.16em] uppercase px-2 py-0.5 rounded-sm">
                    NEW
                  </span>
                )}
                <span
                  className={`text-[11px] px-2 py-0.5 rounded-sm ${
                    i.emailed
                      ? "bg-green-900/30 text-green-400"
                      : "bg-yellow-900/30 text-yellow-400"
                  }`}
                  title={i.forwardedTo || "先方メール未設定"}
                >
                  {i.emailed ? `転送済 → ${i.forwardedTo}` : "メール未転送"}
                </span>
                <Link
                  href={`/properties/${i.propertyId}`}
                  target="_blank"
                  className="ml-auto text-[12px] text-accent hover:underline"
                >
                  {i.propertyTitle || i.propertyId} ↗
                </Link>
              </div>

              <div className="grid md:grid-cols-2 gap-x-8 gap-y-1.5 text-[14px] mb-3">
                <div>
                  <span className="text-muted mr-2">お名前</span>
                  {i.name}
                  {i.company && <span className="text-muted">（{i.company}）</span>}
                </div>
                <div>
                  <span className="text-muted mr-2">メール</span>
                  <a href={`mailto:${i.email}`} className="text-accent hover:underline">
                    {i.email}
                  </a>
                </div>
                {i.phone && (
                  <div>
                    <span className="text-muted mr-2">電話</span>
                    {i.phone}
                  </div>
                )}
                {i.purpose && (
                  <div>
                    <span className="text-muted mr-2">利用目的</span>
                    {i.purpose}
                  </div>
                )}
                {i.preferredDate && (
                  <div>
                    <span className="text-muted mr-2">利用希望日</span>
                    {i.preferredDate}
                  </div>
                )}
                {i.preferredTime && (
                  <div>
                    <span className="text-muted mr-2">希望時間帯</span>
                    {i.preferredTime}
                  </div>
                )}
              </div>

              <div className="bg-[#0f0f0f] border border-line rounded-md p-3.5 text-[14px] leading-relaxed whitespace-pre-wrap mb-3">
                {i.message || <span className="text-muted italic">（本文なし）</span>}
              </div>

              {i.reply && (
                <div className="bg-[#0a1a0a] border border-green-900/40 rounded-md p-3.5 text-[14px] leading-relaxed whitespace-pre-wrap mb-3">
                  <div className="mono text-[10px] tracking-[0.16em] uppercase text-green-600 mb-1.5">
                    返信済み{i.repliedAt ? `（${fmtDate(i.repliedAt)}）` : ""}
                  </div>
                  {i.reply}
                </div>
              )}

              {/* 2026-12-24 本人指示: やりとりは利用者とスタジオが直接行うので、運営の操作は既読だけ。 */}
              {i.status === "new" ? (
                <form action={setInquiryStatusAction}>
                  <input type="hidden" name="id" value={i.id} />
                  <input type="hidden" name="status" value="read" />
                  <button className="inline-flex min-h-[40px] items-center justify-center text-[12px] border border-line text-ink px-3 py-1.5 rounded-sm hover:border-accent hover:text-accent transition">
                    既読にする
                  </button>
                </form>
              ) : (
                <span className="text-[12px] text-muted">既読</span>
              )}
            </div>
          ))}
        </div>
      )}
    </AdminPageShell>
  );
}
