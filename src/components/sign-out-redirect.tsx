"use client";

import { useEffect, useRef } from "react";
import { useClerk } from "@clerk/nextjs";

/**
 * マウントされたらサインアウトし、指定パスへ遷移する。/sign-out ページの実体。
 *
 * ⚠ 着地先は「/」で始まり「//」で始まらないパスだけ許可する。
 *   `//evil.example` は URL としては別オリジンへ飛ぶため、素朴な
 *   startsWith("/") チェックだけではオープンリダイレクトになる。
 *   `/\evil.example` もブラウザは `//` と同じに扱うので拒否する。バックスラッシュ・制御文字を含むものも拒否
 *   （2026-12-09 L1。sign-in の internalPath と同じ基準）。
 * ⚠ StrictMode の二重マウントで signOut が2回走らないよう ref で1回に固定する。
 */
/** 「/」1文字で始まる同一オリジンのパスだけ true。2文字目が「/」「\」、どこかに「\」・制御文字があれば false。 */
function isSafeInternalPath(to: string): boolean {
  if (to.charCodeAt(0) !== 47) return false; // "/"
  const second = to.charCodeAt(1);
  if (second === 47 || second === 92) return false; // "//" "/\"
  for (let i = 0; i < to.length; i++) {
    const c = to.charCodeAt(i);
    if (c === 92 || c < 32 || c === 127) return false;
  }
  return true;
}

export default function SignOutRedirect({ to }: { to: string }) {
  const { signOut } = useClerk();
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const safe = isSafeInternalPath(to) ? to : "/";
    void signOut({ redirectUrl: safe });
  }, [signOut, to]);

  return null;
}
