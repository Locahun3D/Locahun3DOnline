"use client";

import { useEffect, useRef, useState } from "react";
import { buildViewerUrl } from "@/lib/viewer";
import { PanoPreview } from "@/components/pano-preview";

/**
 * 掲載スタジオのサイトに貼られた iframe の中で、3Dツアーを**その場で**動かすための部品
 * （2026-09-21 本人指示「向こうのサイトに埋め込める3Dビューアーのリンク」「Matterportを参考に」）。
 *
 * これまでの埋め込みページは、押すと**新しいタブ**でビューアーを開く作りだった。
 * 貼った側から見ると「サイトの中で歩ける」ようには見えず、埋め込みの意味が薄い。
 * Matterport は iframe の中でそのまま動く。ここも同じにする。
 *
 * 重いデータ（数百MB）なので、既定では**押してから**読み込む（Matterport の play=1 と同じ考え方）。
 * ページを開いただけで全員ぶん転送すると、先方のサイトの表示も当社の転送量も重くなる。
 * `autoplay` を付けたときだけ、最初から読み込む。
 *
 * 2026-11-05 本人指示「共有してる埋め込みリンク、クリックしたら全画面表示に」「別タブでひらくように」:
 * 貼られた枠の中で押されたら、枠では動かさず同じ埋め込みページを別タブで開いて、そちらで開始する。
 * 別タブ側は枠の外なのでその場で動く。ポップアップが止められた枠（sandbox 等）では、従来どおり枠の中で動かす。
 */

/** 貼られた枠の中なら別タブで開く。開けたら true（呼び出し側はその場で動かさない）。 */
function openInNewTabIfFramed(href: string): boolean {
  if (window.self === window.top) return false;
  const url = new URL(href, window.location.href);
  url.searchParams.set("autoplay", "1");
  const opened = window.open(url.toString(), "_blank");
  if (!opened) return false;
  opened.opener = null;
  return true;
}

/** 複数シーンの切り替え。枠の中では押したシーンを別タブで開く。別タブ側では同じタブで切り替える。 */
export function EmbedSceneLink({
  href,
  current,
  className,
  children,
}: {
  href: string;
  current: boolean;
  className: string;
  children: React.ReactNode;
}) {
  return (
    <a
      href={href}
      aria-current={current ? "page" : undefined}
      className={className}
      onClick={(e) => {
        if (openInNewTabIfFramed(href)) e.preventDefault();
      }}
    >
      {children}
    </a>
  );
}

export default function EmbedPlayer({
  splatUrl,
  embedToken,
  label,
  previewVideoUrl,
  autoplay = false,
  initialViewerUrl,
  en = false,
}: {
  splatUrl: string;
  embedToken: string;
  label: string;
  previewVideoUrl?: string;
  autoplay?: boolean;
  /** サーバーで先に用意したビューアーのURL（autoplay=1 のとき）。あれば画面の準備を待たずに始まる。 */
  initialViewerUrl?: string;
  en?: boolean;
}) {
  const [viewerUrl, setViewerUrl] = useState<string | null>(initialViewerUrl ?? null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const started = useRef(false);
  const [noPano, setNoPano] = useState(false);
  const streamUrl = /^(https?:|blob:)/.test(splatUrl)
    ? null
    : "/api/viewer-stream/" + splatUrl.replace(/^\/+/, "").replace(/^api\/(r2|viewer-stream)\//, "");

  const start = async () => {
    if (started.current) return;
    started.current = true;
    setState("loading");
    try {
      const res = await fetch(
        `/api/viewer-asset?key=${encodeURIComponent(splatUrl)}&embed=${encodeURIComponent(embedToken)}`,
        { cache: "no-store" },
      );
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { url?: string; streamUrl?: string };
      if (!data.url) throw new Error("no url");
      setViewerUrl(buildViewerUrl(data.url, { protected: true, streamRef: data.streamUrl, embed: true }));
      setState("idle");
    } catch {
      started.current = false;
      setState("error");
    }
  };

  useEffect(() => {
    // autoplay=1 のときだけ、描画のあとに開始する。started で二重起動を防ぐ。
    if (!autoplay || initialViewerUrl) return;
    const id = setTimeout(() => void start(), 0);
    return () => clearTimeout(id);
    // start は ref で二重起動を止めているため依存に入れない。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoplay, initialViewerUrl]);

  if (viewerUrl) {
    return (
      <iframe
        src={viewerUrl}
        title={label}
        className="block w-full h-full border-0"
        allow="fullscreen; xr-spatial-tracking; accelerometer; gyroscope"
        allowFullScreen
      />
    );
  }

  return (
    <button
      type="button"
      onClick={() => {
        if (!openInNewTabIfFramed(window.location.href)) void start();
      }}
      className="group relative block w-full h-full overflow-hidden bg-[#141414] text-left"
      aria-label={en ? `Start the 3D tour: ${label}` : `3Dツアーを開始: ${label}`}
    >
      {streamUrl && !noPano ? (
        // 開始位置の 360° 画像を回してサムネイルにする（2026-11-19 動画から切り替え。無ければ下の動画）。
        <PanoPreview streamUrl={streamUrl} onMissing={() => setNoPano(true)} />
      ) : previewVideoUrl ? (
        // 回転プレビュー動画をサムネイルにする（音は無し・端末の判断で自動再生）。
        <video
          src={previewVideoUrl}
          className="absolute inset-0 w-full h-full object-cover"
          muted
          loop
          playsInline
          autoPlay
          preload="metadata"
        />
      ) : (
        <div
          className="absolute inset-0"
          style={{
            backgroundImage:
              "radial-gradient(ellipse at center, rgba(94,200,232,.12) 0%, transparent 65%)",
          }}
        />
      )}
      <span className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/45 transition group-hover:bg-black/55">
        <span className="flex items-center justify-center w-16 h-16 rounded-full border-2 border-white/80 text-white">
          {state === "loading" ? (
            <span className="mono text-[10px] tracking-[0.2em]">…</span>
          ) : (
            <svg viewBox="0 0 24 24" className="w-7 h-7 translate-x-[2px]" fill="currentColor" aria-hidden="true">
              <path d="M8 5v14l11-7z" />
            </svg>
          )}
        </span>
        <span className="mono text-[11px] tracking-[0.28em] uppercase text-white drop-shadow">
          {state === "loading"
            ? en ? "Loading…" : "読み込み中…"
            : state === "error"
              ? en ? "Could not start. Tap to retry." : "開始できませんでした。もう一度押してください。"
              : en ? "Start 3D tour" : "3Dツアーを開始"}
        </span>
      </span>
    </button>
  );
}
