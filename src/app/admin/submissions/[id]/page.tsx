import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/dal";
import { scanSubmissionRepo } from "@/lib/scan-submissions-repo";
import { scanStatusLabel } from "@/lib/scan-submissions";
import { categoryLabel } from "@/lib/schemas";
import { userRepo } from "@/lib/users";
import { payeeRepo } from "@/lib/payouts";
import { getUploadMode } from "@/lib/uploads";
import { fmtDateTimeLocaleJST } from "@/lib/date-format";
import { SubmissionStatusForm, CreateDraftButton } from "@/components/admin/submission-actions";
import AdminPageHeader, { AdminPageShell } from "@/components/admin/admin-page-header";

export const metadata = { title: "持ち込みスキャン 詳細" };

export default async function AdminScanSubmissionDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireAdmin();
  const { id } = await params;

  const submission = await scanSubmissionRepo.get(id);
  if (!submission) notFound();

  const applicant = await userRepo.get(submission.userId);
  const uploadMode = await getUploadMode();

  // 申請者が受取者(payee)として登録済みか（連絡先メールの完全一致で判定）
  const existingPayee = applicant?.email
    ? (await payeeRepo.list()).find((p) => p.contactEmail === applicant.email) ?? null
    : null;

  return (
    <AdminPageShell className="theme-online max-w-[960px]">
      {/* 2026-09-20: 管理画面共通の小型ヘッダー */}
      <AdminPageHeader
        back={
          <Link href="/admin/submissions" className="inline-flex min-h-[32px] items-center text-muted hover:text-accent transition">
            ← 一覧に戻る
          </Link>
        }
        title={submission.locationName || "（無題）"}
        count={
          <span className="text-[11px] text-accent border border-accent/40 rounded-full px-2.5 py-0.5">
            {scanStatusLabel(submission.status)}
          </span>
        }
      />

      <div className="grid md:grid-cols-2 gap-x-8 gap-y-2 text-[14px] mb-4 border border-line rounded-md p-4">
        <Field label="申請者">{applicant?.email ?? submission.userId}</Field>
        <Field label="カテゴリ">{categoryLabel(submission.category)}</Field>
        <Field label="所在地">
          {submission.prefecture || submission.city
            ? `${submission.prefecture}${submission.city}`
            : "（未記入）"}
        </Field>
        <Field label="撮影機材">{submission.captureDevice || "（未記入）"}</Field>
        <Field label="撮影年月">{submission.capturedAt || "（未記入）"}</Field>
        <Field label="施設の連絡先">{submission.facilityContact || "（未記入）"}</Field>
        <Field label="申請日">{fmtDateTimeLocaleJST(submission.createdAt)}</Field>
        <Field label="同意日時">{fmtDateTimeLocaleJST(submission.agreedAt)}</Field>
        {submission.dataLink && (
          <Field label="データ共有リンク">
            <a href={/^https?:\/\//i.test(submission.dataLink) ? submission.dataLink : undefined} target="_blank" rel="noreferrer" className="text-accent hover:underline break-all">
              {submission.dataLink}
            </a>
          </Field>
        )}
        {submission.createdPropertyId && (
          <Field label="作成済み物件">
            <a href={`/admin/properties/${submission.createdPropertyId}/edit`} className="text-accent hover:underline">
              {submission.createdPropertyId} →
            </a>
          </Field>
        )}
      </div>

      <div className="mb-6">
        <div className="mono text-[10px] tracking-[0.18em] uppercase text-muted mb-2">
          空間の説明・撮影範囲
        </div>
        <div className="bg-[#0f0f0f] border border-line rounded-md p-3.5 text-[14px] leading-relaxed whitespace-pre-wrap">
          {submission.description || <span className="text-muted italic">（本文なし）</span>}
        </div>
      </div>

      {submission.sampleImages.length > 0 && (
        <div className="mb-6">
          <div className="mono text-[10px] tracking-[0.18em] uppercase text-muted mb-2">
            サンプル画像（{submission.sampleImages.length}枚）
          </div>
          <div className="flex flex-wrap gap-2">
            {submission.sampleImages.map((img) => (
              <a key={img.src} href={img.src} target="_blank" rel="noreferrer" className="block">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={img.src}
                  alt={img.alt}
                  className="h-32 w-auto border border-line rounded-sm hover:border-accent transition"
                />
              </a>
            ))}
          </div>
        </div>
      )}

      {submission.status === "rejected" && (
        <div className="mb-6 text-[12.5px] border border-line rounded-md p-3.5">
          {uploadMode === "r2" ? (
            <span className="text-muted">
              見送り時にサンプル画像の削除を試みています（失敗分はサーバーログを確認してください）。
            </span>
          ) : (
            <span className="text-yellow-400">
              ローカル環境のため、サンプル画像（public/uploads/scan-{submission.id}/）は手動で削除してください。
            </span>
          )}
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-4">
        <SubmissionStatusForm id={submission.id} initialStatus={submission.status} initialNote={submission.adminNote} />

        {submission.status === "cleared" && !submission.createdPropertyId && (
          <div className="border border-line rounded-md p-4">
            <div className="mono text-[10px] tracking-[0.18em] uppercase text-muted mb-3">
              物件化
            </div>
            <p className="text-[12.5px] text-muted mb-3 leading-relaxed">
              場所名・所在地・カテゴリ・説明を引き写した物件下書きを作成します。
            </p>
            <CreateDraftButton id={submission.id} />
          </div>
        )}

        {submission.status === "cleared" && (
          <div className="border border-line rounded-md p-4">
            <div className="mono text-[10px] tracking-[0.18em] uppercase text-muted mb-3">
              分配（受取者）
            </div>
            {existingPayee ? (
              <p className="text-[12.5px] text-muted leading-relaxed">
                申請者は受取者として登録済みです（{existingPayee.name}）。{" "}
                <Link href="/admin/payouts" className="text-accent hover:underline">
                  分配・精算画面へ →
                </Link>
              </p>
            ) : applicant?.email ? (
              <>
                <p className="text-[12.5px] text-muted mb-3 leading-relaxed">
                  申請者の氏名・メールを引き写して受取者登録フォームを開きます
                  （振込口座は登録時に入力）。
                </p>
                <Link
                  href={`/admin/payouts?payeeName=${encodeURIComponent(applicant.displayName || applicant.name || applicant.email)}&payeeEmail=${encodeURIComponent(applicant.email)}&payeeNote=${encodeURIComponent(`持ち込み申請 ${submission.id}（${submission.locationName}）`)}`}
                  className="inline-block inline-flex min-h-[40px] items-center justify-center text-[12px] border border-accent text-accent px-4 py-2 rounded-sm hover:bg-accent hover:text-bg transition"
                >
                  受取者として登録 →
                </Link>
              </>
            ) : (
              <p className="text-[12.5px] text-muted leading-relaxed">
                申請者のメールアドレスが取得できないため、受取者登録は
                /admin/payouts から手動で行ってください。
              </p>
            )}
          </div>
        )}
      </div>
    </AdminPageShell>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <span className="text-muted mr-2">{label}</span>
      <span>{children}</span>
    </div>
  );
}
