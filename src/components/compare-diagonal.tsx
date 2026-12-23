"use client";

import { useCallback, useRef, useState } from "react";

/**
 * 実写と CG を斜めの境目で見比べる（2026-12-21 本人指示「つまんでどっちかわかるように」・手描きの斜め分割案）。
 * 左＝実写、右＝CG（実写ラベルは左上、CGラベルは右下。CGは下のグラデーションより前面に出す。スマホは右上）。境目の中央のつまみを左右にドラッグ（またはキーボードの ←→）で動かす。
 * clientX と getBoundingClientRect() はどちらも html の zoom 適用後の実画面座標なので、比率で割れば zoom の補正は要らない。
 */
export default function CompareDiagonal({
  photo,
  cg,
  photoLabel,
  cgLabel,
  handleLabel,
  cgChart,
  className = "",
}: {
  photo: { src: string; alt: string };
  cg: { src: string; alt: string };
  photoLabel: string;
  cgLabel: string;
  handleLabel: string;
  /** CG側の右下に置くカラーチャート（同じシーンの光で描いて切り抜いた透過画像）。 */
  cgChart?: { src: string; alt: string };
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [p, setP] = useState(50); // 境目の中心（左からの%）
  const S = 9; // 斜めの傾き（上端と下端の差の半分、%）

  const move = useCallback((clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (!r || r.width === 0) return;
    setP(Math.min(100, Math.max(0, ((clientX - r.left) / r.width) * 100)));
  }, []);

  const top = p + S;
  const bottom = p - S;
  return (
    <div
      ref={box}
      className={`relative overflow-hidden select-none touch-pan-y ${className}`}
      onPointerDown={(e) => {
        (e.target as Element).setPointerCapture?.(e.pointerId);
        move(e.clientX);
      }}
      onPointerMove={(e) => {
        if (e.buttons === 1 || e.pointerType === "touch") move(e.clientX);
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- next/image は使わない（CLAUDE.md） */}
      <img src={cg.src} alt={cg.alt} draggable={false} className="absolute inset-0 w-full h-full object-cover" />
      {/* eslint-disable-next-line @next/next/no-img-element -- next/image は使わない（CLAUDE.md） */}
      <img
        src={photo.src}
        alt={photo.alt}
        draggable={false}
        className="absolute inset-0 w-full h-full object-cover"
        style={{ clipPath: `polygon(0 0, ${top}% 0, ${bottom}% 100%, 0 100%)` }}
      />
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden className="absolute inset-0 w-full h-full pointer-events-none">
        <line x1={top} y1={0} x2={bottom} y2={100} stroke="white" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      </svg>
      {/* 2026-12-22 本人「みえずらい」: 小さく、CG は右下でヒーローの暗いグラデーションに沈んでいた。
          両方を上端に大きく置く（スマホは上のライン切替の下）。 */}
      <span className="absolute top-[84px] left-3 sm:top-6 sm:left-6 bg-black/80 text-white font-bold text-[14px] sm:text-[20px] tracking-[0.14em] px-4 py-1.5 sm:px-5 sm:py-2 rounded-md shadow-[0_2px_12px_rgba(0,0,0,0.45)] pointer-events-none">
        {photoLabel}
      </span>
      {/* 2026-12-23 本人「右下にカラーチャート配置」。画像に焼き込むと画面幅で左右が切れて消えるので、
          独立の層にする。CG側だけに見えるよう境目で切り、下の暗いグラデーションより前面に出す。 */}
      {cgChart && (
        <div
          className="absolute inset-0 z-10 pointer-events-none"
          style={{ clipPath: `polygon(${top}% 0, 100% 0, 100% 100%, ${bottom}% 100%)` }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- next/image は使わない（CLAUDE.md） */}
          <img
            src={cgChart.src}
            alt={cgChart.alt}
            draggable={false}
            className="absolute right-3 bottom-[196px] max-[389px]:bottom-[324px] w-[132px] sm:right-8 md:bottom-8 md:w-[230px] lg:w-[340px] h-auto"
          />
        </div>
      )}
      <span className={`absolute z-10 top-[84px] right-3 sm:top-auto ${cgChart ? "sm:bottom-[270px] md:bottom-[152px] lg:bottom-[204px]" : "sm:bottom-8"} sm:right-8 bg-accent text-white font-bold text-[14px] sm:text-[20px] tracking-[0.14em] px-4 py-1.5 sm:px-5 sm:py-2 rounded-md shadow-[0_2px_12px_rgba(0,0,0,0.45)] pointer-events-none`}>
        {cgLabel}
      </span>
      <button
        type="button"
        role="slider"
        aria-label={handleLabel}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(p)}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") setP((v) => Math.max(0, v - 5));
          if (e.key === "ArrowRight") setP((v) => Math.min(100, v + 5));
        }}
        className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-white text-black shadow-[0_2px_10px_rgba(0,0,0,.35)] flex items-center justify-center cursor-ew-resize focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-accent)]"
        style={{ left: `${p}%` }}
      >
        <svg viewBox="0 0 24 24" aria-hidden className="w-6 h-6 fill-none stroke-current [stroke-width:2]">
          <path d="M9 6l-6 6 6 6M15 6l6 6-6 6" />
        </svg>
      </button>
    </div>
  );
}
