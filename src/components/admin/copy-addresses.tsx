"use client";

import { useState } from "react";

/** 案内メールの対象アドレスを改行区切りでコピーする（/admin/contact-requests のサンプル申請）。 */
export default function CopyAddresses({ addresses }: { addresses: string[] }) {
  const [state, setState] = useState<"" | "ok" | "ng">("");
  return (
    <button
      type="button"
      disabled={addresses.length === 0}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(addresses.join("\n"));
          setState("ok");
        } catch {
          setState("ng");
        }
      }}
      className="inline-flex min-h-[40px] items-center border border-line px-3 text-[12px] hover:border-accent hover:text-accent transition disabled:opacity-40"
    >
      {state === "ok" ? "コピーしました" : state === "ng" ? "コピーできませんでした" : "アドレスをコピー"}
    </button>
  );
}
