"use client";

import { useState, useTransition } from "react";
import { regenerateWorksTokenAction, setWorksStatusAction } from "@/lib/works-admin-actions";
import type { WorksMeta, WorksStatus } from "@/lib/works-gating";

const WORKS_ORIGIN = "https://locahun3d.com";

const LABEL: [WorksStatus, string][] = [
  ["published", "公開"],
  ["draft", "下書き"],
  ["private", "限定公開"],
];

const BTN = "min-h-[40px] px-3 text-[12px] border transition disabled:opacity-40";

export type WorksAdminRow = {
  slug: string;
  title: string;
  hasEn: boolean;
  ungated: boolean;
  meta: WorksMeta;
};

/**
 * 記事の公開状態の表（2027-01-01「削除ボタンが機能していない」）。
 * 削除した記事は表から外し、下の「削除した記事」に移す。
 * 保存先の KV は書いた直後に古い値を返すことがあるため、操作した行は保存結果をそのまま表示する。
 */
export default function WorksAdminTable({ rows, canSave }: { rows: WorksAdminRow[]; canSave: boolean }) {
  const [saved, setSaved] = useState<Record<string, WorksMeta>>({});
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const list = rows.map((r) => ({ ...r, meta: saved[r.slug] ?? r.meta }));
  const active = list.filter((r) => r.ungated || r.meta.status !== "removed");
  const removed = list.filter((r) => !r.ungated && r.meta.status === "removed");

  function run(
    slug: string,
    action: () => Promise<{ ok: true; meta: WorksMeta } | { ok: false }>,
    done: string,
  ) {
    startTransition(async () => {
      const failed = { error: true, text: "保存できませんでした。もう一度お試しください。" };
      try {
        const res = await action();
        if (!res.ok) return setMessage(failed);
        setSaved((s) => ({ ...s, [slug]: res.meta }));
        setMessage({ error: false, text: `${done}公開ページには最大1分ほどで反映されます。` });
      } catch {
        setMessage(failed);
      }
    });
  }

  function change(row: WorksAdminRow, status: WorksStatus, done: string) {
    run(row.slug, () => setWorksStatusAction(row.slug, status), done);
  }

  return (
    <>
      <p role="status" className={`min-h-[24px] mb-2 text-[13px] ${message?.error ? "text-red-400" : "text-muted"}`}>
        {pending ? "保存しています…" : message?.text}
      </p>
      <div className="overflow-x-auto">
        <table className="block sm:table w-full sm:min-w-[640px] text-sm border-collapse">
          <thead className="hidden sm:table-header-group">
            <tr className="text-left text-muted text-[12px] border-b border-line">
              <th className="py-2 pr-3 font-normal">記事</th>
              <th className="py-2 pr-3 font-normal whitespace-nowrap">状態</th>
              <th className="py-2 font-normal">共有リンク</th>
            </tr>
          </thead>
          <tbody className="block sm:table-row-group">
            {active.map((row) => (
              <tr key={row.slug} className="block sm:table-row border-b border-line py-2 sm:py-0 align-middle">
                <td className="block sm:table-cell py-1 sm:py-2 sm:pr-3 break-words">
                  <a
                    href={`${WORKS_ORIGIN}/works/${row.slug}.html`}
                    className="hover:text-accent transition"
                    target="_blank"
                    rel="noopener"
                  >
                    {row.title}
                  </a>
                  <div className="mono text-[11px] text-muted break-all sm:break-normal">
                    /works/{row.slug}.html{row.hasEn ? ` ・ /en/works/${row.slug}.html` : "（EN なし）"}
                  </div>
                </td>
                <td className="block sm:table-cell py-1 sm:py-2 sm:pr-3 whitespace-nowrap">
                  {row.ungated ? (
                    <span className="text-muted text-[12px]">常時公開（一覧・転送）</span>
                  ) : (
                    <div className="flex gap-1">
                      {LABEL.map(([s, label]) => (
                        <button
                          key={s}
                          type="button"
                          aria-pressed={row.meta.status === s}
                          disabled={!canSave || pending}
                          onClick={() => change(row, s, `「${label}」に変更しました。`)}
                          className={`${BTN} ${
                            row.meta.status === s
                              ? "border-accent text-accent"
                              : "border-line text-muted hover:text-ink"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                      <button
                        type="button"
                        disabled={!canSave || pending}
                        onClick={() => {
                          if (
                            confirm(
                              `「${row.title}」を削除しますか？\n記事のページと一覧から消えます。下の「削除した記事」から戻せます。`,
                            )
                          )
                            change(row, "removed", "記事を削除しました。");
                        }}
                        className={`${BTN} ml-2 border-red-400/40 text-red-400 hover:bg-red-400 hover:text-bg`}
                      >
                        削除
                      </button>
                    </div>
                  )}
                </td>
                <td className={`${row.meta.shareToken ? "block" : "hidden"} sm:table-cell py-1 sm:py-2`}>
                  {!row.ungated && row.meta.status === "private" && row.meta.shareToken ? (
                    <div className="flex flex-col gap-2 min-w-0">
                      <code className="mono text-[11px] text-muted break-all">
                        {`${WORKS_ORIGIN}/works/${row.slug}.html?token=${row.meta.shareToken}`}
                      </code>
                      <button
                        type="button"
                        disabled={!canSave || pending}
                        onClick={() =>
                          run(row.slug, () => regenerateWorksTokenAction(row.slug), "共有リンクを作り直しました。")
                        }
                        className={`${BTN} self-start border-line text-muted hover:text-accent hover:border-accent`}
                      >
                        トークン再生成
                      </button>
                    </div>
                  ) : (
                    <span className="text-muted text-[12px]">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {removed.length > 0 && (
        <details className="mt-6 border border-line">
          <summary className="min-h-[44px] px-4 py-3 text-[13px] text-muted cursor-pointer">
            削除した記事（{removed.length}件）
          </summary>
          <ul className="px-4 pb-2">
            {removed.map((row) => (
              <li
                key={row.slug}
                className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-2 text-sm"
              >
                <span className="min-w-0 text-muted">{row.title}</span>
                <button
                  type="button"
                  disabled={!canSave || pending}
                  onClick={() => change(row, "draft", "下書きに戻しました。")}
                  className={`${BTN} border-line text-muted hover:text-ink`}
                >
                  下書きに戻す
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
