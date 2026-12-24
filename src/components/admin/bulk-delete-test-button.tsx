"use client";

import { useActionState } from "react";
import { bulkDeleteTestPurchasesAction } from "@/lib/admin-actions";

/**
 * 完了していない購入記録（処理中のまま・キャンセル等）を一括削除するボタン。
 * 消える記録は一覧に既定では出ないため、実行中と結果をここに必ず出す
 * （2026-12-24「機能してない」: 13件消えていたのに画面が変わらず分からなかった）。
 */
export default function BulkDeleteTestButton({ count }: { count: number }) {
  const [result, formAction, pending] = useActionState(
    async () => {
      try {
        return await bulkDeleteTestPurchasesAction();
      } catch {
        return { deleted: 0, failed: -1 };
      }
    },
    null,
  );

  return (
    <form action={formAction} className="flex flex-wrap items-center justify-end gap-3">
      <span role="status" className={`text-[13px] ${result?.failed ? "text-red-600" : "text-ink"}`}>
        {!pending && result && (
          result.failed < 0
            ? "削除できませんでした。再読み込みしてもう一度お試しください。"
            : `${result.deleted}件を削除しました${result.failed ? `（${result.failed}件は失敗）` : ""}`
        )}
      </span>
      {(count > 0 || pending) && (
        <button
          type="submit"
          disabled={pending}
          className="min-h-[40px] text-[12px] border border-red-400/50 text-red-600 px-3 hover:bg-red-400 hover:text-bg transition disabled:opacity-50"
          onClick={(e) => {
            if (!confirm(`完了していない購入の記録（処理中・キャンセルなど）${count} 件を削除しますか？\n完了した購入と売上は消えません。元には戻せません。`)) {
              e.preventDefault();
            }
          }}
        >
          {pending ? "削除しています…" : `未完了の記録を一括削除（${count}）`}
        </button>
      )}
    </form>
  );
}
