"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { buildViewerUrl, proxySplatUrl } from "@/lib/viewer";
import type { TokenCost } from "@/lib/schemas";
import { useLocale, useHref } from "@/components/locale-provider";
import { VIEWING_IS_FREE } from "@/lib/view-pricing";
import { PanoPreview } from "@/components/pano-preview";

/**
 * 位置から見るの「ここから3Dで見る」（2026-11-30）。photo-map.tsx が window に
 * "l3d:open3d" {pose:"x,y,z,yaw", scene?} を同期で投げる（クリックの中なので window.open が通る）。
 * scene が splatUrl に含まれるゲートのうち最初の 1 つだけが受ける。
 */
export type Open3dDetail = { pose: string; scene?: string; handled?: boolean };
function PoseListener({ splatUrl, onPose }: { splatUrl: string; onPose: (pose: string) => void }) {
  const cb = useRef(onPose);
  useEffect(() => { cb.current = onPose; });
  useEffect(() => {
    const on = (ev: Event) => {
      const d = (ev as CustomEvent<Open3dDetail>).detail;
      if (!d || d.handled || (d.scene && !splatUrl.includes(d.scene))) return;
      d.handled = true;
      cb.current(d.pose);
    };
    window.addEventListener("l3d:open3d", on);
    return () => window.removeEventListener("l3d:open3d", on);
  }, [splatUrl]);
  return null;
}

/**
 * 1物件に複数シーンがあると ViewerGate が並ぶ分だけ自動再生プレビュー動画も
 * 並び、初期表示だけで全動画を同時ダウンロード/デコードしてページが重くなる。
 * IntersectionObserver で画面付近に入るまで <video> 自体をマウントしない。
 */
function LazyPreviewVideo({ src, className }: { src: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (visible || !ref.current) return;
    const el = ref.current;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: "200px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [visible]);

  return (
    <div ref={ref} className="absolute inset-0 w-full h-full">
      {visible && (
        <video src={src} autoPlay loop muted playsInline className={className} />
      )}
    </div>
  );
}

/**
 * カードの背景: 開始位置の 360° 画像があればそれを回して見せ（pano-preview.tsx）、無ければ従来のプレビュー動画、
 * それも無ければグラデーション（2026-11-10 本人「プレビュー動画、最初の3Dから用意した画像を回転させて表示させるのはどうか」）。
 */
function ScenePreview({ splatUrl, previewVideoUrl, fallback }: { splatUrl: string; previewVideoUrl?: string; fallback: React.ReactNode }) {
  const [noPano, setNoPano] = useState(false);
  // ビューアーの autoload と同じ配信経路（/api/viewer-stream/<R2 キー>）。キーの計算に使う HEAD をここへ送る。
  const streamUrl = /^(https?:|blob:)/.test(splatUrl)
    ? null
    : "/api/viewer-stream/" + splatUrl.replace(/^\/+/, "").replace(/^api\/(r2|viewer-stream)\//, "");
  if (streamUrl && !noPano) {
    return (
      <>
        <PanoPreview streamUrl={streamUrl} onMissing={() => setNoPano(true)} />
      </>
    );
  }
  return previewVideoUrl ? (
    <LazyPreviewVideo src={previewVideoUrl} className="absolute inset-0 w-full h-full object-cover" />
  ) : (
    <>{fallback}</>
  );
}

interface Props {
  splatUrl: string;
  propertyId: string;
  /** シーンの id（無ければ位置の番号）。英語ページで注釈の英訳を引くのに使う。 */
  sceneKey?: string;
  label: string;
  sizeMb: number;
  previewVideoUrl?: string;
  tokenCost?: TokenCost;
  hasSubscription?: boolean;
  freeAccess?: boolean;
  displaySimulation?: boolean;
  /** 表示専用。実際の無料視聴権限は API が検証する。 */
  freeViewer?: boolean;
  /** ログイン中か。無料期間でも 3DGS の配信はログイン必須（viewer-stream M1）なので、未ログインは登録の案内へ。 */
  signedIn?: boolean;
  /** 先方スタジオ共有用の限定プレビュートークン。あればログイン/課金なしで視聴可
   *  （/api/viewer-asset にトークンを渡し、サーバ側で検証して署名URLを発行）。 */
  previewToken?: string;
  /** 掲載者サイトへの埋め込み用トークン。previewToken と同じくゲートを外すが、
   *  期限がなく掲載者が停止できる（DECISION_LOG D-008 のホスティング商品）。 */
  embedToken?: string;
  /** 既にこのシーンをアンロック済み（1年以内）なら無償再視聴。 */
  alreadyUnlocked?: boolean;
}

export default function ViewerGate({
  splatUrl,
  propertyId,
  sceneKey,
  label,
  sizeMb,
  previewVideoUrl,
  tokenCost = 1,
  hasSubscription = false,
  freeAccess = false,
  signedIn = false,
  displaySimulation = false,
  freeViewer = false,
  previewToken,
  embedToken,
  alreadyUnlocked = false,
}: Props) {
  const en = useLocale() === "en";
  const lh = useHref();
  const [tokenError, setTokenError] = useState<
    {
      tokenBalance: number;
      purchasedTokens: number;
      bonusTokens: number;
      tokenCost: number;
    } | null
  >(null);
  const [showAuthModal, setShowAuthModal] = useState(false);
  // 登録モーダルは Esc でも閉じる（12/17 動作確認: ✕ でしか閉じられなかった）。
  useEffect(() => {
    if (!showAuthModal) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setShowAuthModal(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showAuthModal]);
  // 500MB超のシーンをタッチ端末（スマホ/タブレット）で開こうとした時の事前警告。
  // 幅ではなく pointer:coarse で判定する（PCのウィンドウを狭くしただけの誤爆を防ぐ）。
  // 「続行する」を押した後の再クリックは popup-blocker 回避のため必要
  // （window.open は必ずユーザー操作イベントの同期内で呼ぶ必要がある）。
  const [showSizeWarning, setShowSizeWarning] = useState(false);
  const LARGE_SCENE_MB = 500;
  const devBypass = !displaySimulation && process.env.NODE_ENV !== "production";
  // 共有プレビュートークンがあれば課金ゲートを外す（サーバ側で検証）。
  const effectiveSubscription =
    hasSubscription || devBypass || (freeAccess && signedIn) || !!previewToken || !!embedToken;
  // 2026-12-17: 未ログインで無料期間のボタンを押すと、ビューアーが HTTP 401 で何も出なかった（全物件）。
  // 配信側（/api/viewer-stream）は 12/9 から無料期間もログイン必須なので、ここで登録・ログインの案内を出す。

  const proxied = proxySplatUrl(splatUrl);
  // 英語ページから開くビューアーは英語表示で始め、注釈も英訳に差し替える（2026-10-16）。
  const langOpts = en
    ? { lang: "en" as const, sceneTextEn: sceneKey ? `/api/scene-text-en/${encodeURIComponent(propertyId)}/${encodeURIComponent(sceneKey)}` : undefined }
    : {};
  const fullViewerUrl = buildViewerUrl(proxied, { protected: true, ...langOpts });

  /* --- Paywall (signed out) --- */
  if (!effectiveSubscription) {
    return (
      <div className="group relative aspect-video w-full border border-line overflow-hidden">
        <PoseListener splatUrl={splatUrl} onPose={() => { if (!displaySimulation) setShowAuthModal(true); }} />
        <ScenePreview
          splatUrl={splatUrl}
          previewVideoUrl={previewVideoUrl}
          fallback={
          <div
            className="absolute inset-0 bg-[#222]"
            style={{
              backgroundImage:
                "radial-gradient(ellipse at center, rgba(94,200,232,.18) 0%, transparent 60%), radial-gradient(circle at 30% 70%, rgba(255,255,255,.06) 0%, transparent 50%)",
              filter: "blur(1px)",
            }}
          />
          }
        />
        {/* タップ/クリックで登録ポップアップを開く（ホバー非依存＝モバイルでも機能する）。 */}
        <button
          type="button"
          onClick={() => setShowAuthModal(true)}
          disabled={displaySimulation}
          className="absolute inset-0 w-full h-full flex flex-col items-center justify-center text-center px-6 cursor-pointer backdrop-blur-md bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
        >
          <div className="mono text-[11px] font-semibold tracking-[0.3em] uppercase text-accent mb-4 drop-shadow">
            {VIEWING_IS_FREE
              ? en ? "● Free account required" : "● 無料登録で見られます"
              : en
                ? `● Free account required · ${tokenCost} point(s)`
                : `● 無料登録が必要 · ${tokenCost} ポイント消費`}
          </div>
          <div className="serif text-2xl md:text-3xl font-bold leading-[1.5] max-w-[26ch] text-white drop-shadow-lg">
            {en ? (
              <>
                Create a free account
                <br />
                to unlock the 3DGS walkthrough.
              </>
            ) : (
              <>
                無料アカウント登録で
                <br />
                3DGS ウォークスルーが見られます。
              </>
            )}
          </div>
        </button>

        {/* 登録モーダル — 「Free でできること比較型」。
            旧実装は暗色前提（bg-[#1a1a1a]＋text-white）のままライトテーマ化され、
            白地に白文字で本文が不可視になっていた（実機スクショで発覚）。
            ライトテーマのトークンで作り直し、左=Free プランのままできること、
            右=CTA の2カラムで「登録=課金が始まる」という警戒を解く。 */}
        {showAuthModal && (
          <div
            className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
            onClick={() => setShowAuthModal(false)}
          >
            <div
              className="relative bg-white border border-line shadow-2xl max-w-[560px] w-full grid sm:grid-cols-[1.2fr_1fr] text-left"
              role="dialog"
              aria-modal="true"
              aria-label={en ? "Sign up to view in 3D" : "無料登録で3Dを見る"}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setShowAuthModal(false)}
                className="absolute top-1.5 right-2.5 text-muted hover:text-ink text-lg leading-none p-2 z-10"
                aria-label={en ? "Close" : "閉じる"}
                autoFocus
              >
                ✕
              </button>

              {/* 左: Free プランのままできること */}
              <div className="px-7 py-6 sm:border-r border-b sm:border-b-0 border-line">
                <div className="mono text-[9.5px] tracking-[0.24em] uppercase text-accent mb-3">
                  {en ? "What the Free plan includes" : "FREE プランのままできること"}
                </div>
                <ul className="space-y-1.5 text-[13px] leading-[1.8] text-ink">
                  <li className="flex gap-2.5">
                    <span className="text-accent font-bold shrink-0">✓</span>
                    {VIEWING_IS_FREE
                      ? en ? "3DGS walkthroughs, as often as you like" : "3DGS ウォークスルーを何度でも視聴"
                      : en
                        ? "3DGS walkthroughs (6 points on signup)"
                        : "3DGS ウォークスルー視聴（6ポイント付与）"}
                  </li>
                  <li className="flex gap-2.5">
                    <span className="text-accent font-bold shrink-0">✓</span>
                    {en
                      ? "Full catalog, photos & map search"
                      : "全物件のカタログ・写真・地図検索"}
                  </li>
                  <li className="flex gap-2.5">
                    <span className="text-accent font-bold shrink-0">✓</span>
                    {en ? "Location boards" : "ロケ地掲示板の閲覧"}
                  </li>
                  <li className="flex gap-2.5">
                    <span className="text-accent font-bold shrink-0">✓</span>
                    {en ? "Bookmarks (organized in boards)" : "ブックマーク保存（ボード整理）"}
                  </li>
                </ul>
                <p className="text-[10.5px] text-muted leading-[1.9] mt-4">
                  {en ? (
                    <>
                      No expiry. No credit card required.
                      <br />
                      Never auto-upgrades to a paid plan.
                    </>
                  ) : (
                    <>
                      期限なし・クレジットカード登録なし。
                      <br />
                      有料プランへの自動移行はありません。
                    </>
                  )}
                </p>
              </div>

              {/* 右: CTA */}
              <div className="px-6 py-7 flex flex-col justify-center text-center bg-[#fbfcfd]">
                <h3 className="text-[16px] font-bold leading-[1.6] mb-4 text-ink">
                  {en ? (
                    <>
                      Sign up free to
                      <br />
                      keep walking
                    </>
                  ) : (
                    <>
                      無料登録して
                      <br />
                      続きを歩く
                    </>
                  )}
                </h3>
                <Link
                  href={lh("/sign-up")}
                  className="px-6 py-3 text-[14px] font-bold bg-accent text-white hover:brightness-105 transition"
                >
                  {en ? "Create free account" : "無料で登録する"}
                </Link>
                <Link
                  href={lh(`/sign-in?redirect=/properties/${propertyId}`)}
                  className="mt-3 text-[12.5px] text-muted hover:text-ink transition"
                >
                  {en ? "Already a member? Sign in" : "サインインはこちら"}
                </Link>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  const trackOpen = () => {
    // 自動操作のブラウザ（検証スクリプト等）は数えない（2026-11-11）。
    if (navigator.webdriver) return;
    fetch("/api/track", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        propertyId,
        type: "viewer_open",
        meta: { label },
        referrer: document.referrer,
      }),
      keepalive: true,
    }).catch(() => {});
  };

  /**
   * 視聴を開く。署名URLが使える場合は R2 直取得URL でビューアーを開き、
   * Worker CPU を消費しない。署名未設定/失敗時は従来の Worker 経由にフォールバック。
   * ポップアップブロック回避のため、クリック同期で空タブを開いてから URL を流し込む。
   *
   * サイズ警告のチェックはここでは行わない（呼び出し側で判定）。「続行する」
   * ボタンから直接この関数を呼ぶ経路があり、setState 直後に同期で呼ぶと
   * sizeWarningAcked がまだ古い値のクロージャを見てしまい、警告が無限に
   * 再表示される（stale closure）。判定は openViewer 呼び出し前の一箇所に集約する。
   */
  const doOpenViewer = async (e: { preventDefault: () => void }, pose?: string) => {
    e.preventDefault();
    // GET /api/viewer-asset も残高・視聴履歴を書き換えるため、計測より前に止める。
    if (displaySimulation) return;
    setTokenError(null);
    // 共有プレビューは匿名アクセスなので閲覧計測は行わない（分析を汚さない）。
    if (!previewToken) trackOpen();
    const win = window.open("", "_blank");
    const closeWin = () => {
      // トークン不足で開かない場合、先に開いた空タブは閉じる。
      try { win?.close(); } catch { /* ignore */ }
    };
    const fallback = () => {
      const u = pose ? buildViewerUrl(proxied, { protected: true, pose, ...langOpts }) : fullViewerUrl;
      if (win) win.location.href = u;
      else window.open(u, "_blank");
    };
    // R2 ホストの相対アセットのみ署名対象（外部URLは従来どおり）。
    if (/^https?:\/\//.test(splatUrl)) {
      fallback();
      return;
    }
    try {
      const previewQs = previewToken
        ? `&preview=${encodeURIComponent(previewToken)}`
        : embedToken
          ? `&embed=${encodeURIComponent(embedToken)}`
          : "";
      const res = await fetch(
        `/api/viewer-asset?key=${encodeURIComponent(splatUrl)}${previewQs}`,
        { cache: "no-store" },
      );
      // 402 = トークン不足。ここで fallback すると /api/viewer-stream 経由で
      // トークン未チェックのまま視聴できてしまい機能が骨抜きになる。だから
      // 402 は絶対にフォールバックさせず、明確なエラーをユーザーに提示する。
      if (res.status === 402) {
        closeWin();
        let info: {
          tokenBalance: number;
          purchasedTokens: number;
          bonusTokens: number;
          tokenCost: number;
        } = { tokenBalance: 0, purchasedTokens: 0, bonusTokens: 0, tokenCost };
        try {
          const j = (await res.json()) as {
            tokenBalance?: number;
            purchasedTokens?: number;
            bonusTokens?: number;
            tokenCost?: number;
          };
          info = {
            tokenBalance: j.tokenBalance ?? 0,
            purchasedTokens: j.purchasedTokens ?? 0,
            bonusTokens: j.bonusTokens ?? 0,
            tokenCost: j.tokenCost ?? tokenCost,
          };
        } catch { /* keep defaults */ }
        setTokenError(info);
        return;
      }
      // その他の非200（503 署名未設定 / ネットワーク不良等）のみ従来フォールバック。
      if (!res.ok) return fallback();
      const data = (await res.json()) as { url?: string; streamUrl?: string; viewOnly?: boolean };
      if (!data.url) return fallback();
      const target = buildViewerUrl(data.url, { protected: true, streamRef: data.streamUrl, viewOnly: !!data.viewOnly, pose, ...langOpts });
      if (win) win.location.href = target;
      else window.open(target, "_blank");
    } catch {
      fallback();
    }
  };

  /** 通常のクリック経路。大容量シーン×タッチ端末なら先に警告を出して止める。 */
  const openViewer = (e: React.MouseEvent) => {
    if (displaySimulation) { e.preventDefault(); return; }
    if (
      sizeMb >= LARGE_SCENE_MB &&
      typeof window !== "undefined" &&
      window.matchMedia("(pointer: coarse)").matches
    ) {
      e.preventDefault();
      setShowSizeWarning(true);
      return;
    }
    doOpenViewer(e);
  };

  /* --- Always open in new tab --- */
  return (
    <>
    {/* ⚠ group を忘れると中のオーバーレイ（group-hover:opacity-100）が一生
        発火せず「未ログインでしか表示が出ない」ように見える（2026-08-14 実害）。
        未ログイン側(上)の外枠と同じく必ず group を付けること。 */}
    <div className="group relative aspect-video w-full border border-line overflow-hidden bg-[#141414]">
      <PoseListener splatUrl={splatUrl} onPose={(pose) => { if (!displaySimulation) doOpenViewer({ preventDefault() {} }, pose); }} />
      <ScenePreview
        splatUrl={splatUrl}
        previewVideoUrl={previewVideoUrl}
        fallback={
        <div
          className="absolute inset-0"
          style={{
            backgroundImage:
              "radial-gradient(ellipse at center, rgba(94,200,232,.10) 0%, transparent 65%), radial-gradient(circle at 30% 70%, rgba(255,255,255,.04) 0%, transparent 50%)",
          }}
        />
        }
      />

      {/* ⚠ 2026-08-13: ここは以前「白い箱＋ボタン」の独自UIだったが、背後のシーンを
          隠すうえに未ログイン時と見た目が別物で分かりづらかった。本人指示により
          **未ログイン時のオーバーレイと同じ形**に統一し、状態ごとに文言だけ変える。
          （未ログイン側の実装＝この上の <button> と構造・クラスを揃えてあるので、
            片方を触るときはもう片方も合わせること） */}
      <a
        href={displaySimulation ? undefined : fullViewerUrl}
        target="_blank"
        rel="noopener"
        onClick={openViewer}
        className="absolute inset-0 w-full h-full flex flex-col items-center justify-center text-center px-6 cursor-pointer backdrop-blur-md bg-black/55 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity duration-300"
      >
        <div
          className={`mono text-[11px] font-semibold tracking-[0.3em] uppercase mb-4 drop-shadow ${
            previewToken || embedToken || freeAccess || freeViewer || alreadyUnlocked || VIEWING_IS_FREE
              ? "text-green-400"
              : "text-accent"
          }`}
        >
          {previewToken
            ? en ? "● Shared preview · no points used" : "● 共有プレビュー · ポイント消費なし"
            : embedToken
              ? en ? "● 3D tour · free to view" : "● 3Dツアー · 無料で閲覧できます"
              : freeViewer
                ? en ? "● Administrator · no points used" : "● 管理者 · ポイント消費なし"
              : freeAccess
                ? en ? "● Free period · no points used" : "● 限定無料期間中 · ポイント消費なし"
                : alreadyUnlocked
                  ? en ? "● Unlocked · free re-view" : "● 視聴済み · 無料で再視聴"
                  : VIEWING_IS_FREE
                    ? en ? "● Free to view" : "● 無料で見られます"
                    : en
                      ? `● ${tokenCost} point${tokenCost > 1 ? "s" : ""}`
                      : `● ${tokenCost} ポイント消費`}
        </div>
        <div className="serif text-2xl md:text-3xl font-bold leading-[1.5] max-w-[26ch] text-white drop-shadow-lg">
          {previewToken || embedToken || freeViewer
            ? en ? (<>Open the 3DGS<br />walkthrough.</>) : (<>3DGS ウォークスルーを<br />開きます。</>)
            : freeAccess
              ? en ? (<>Watch the 3DGS walkthrough<br />free of charge.</>) : (<>無料で 3DGS<br />ウォークスルーが見られます。</>)
              : alreadyUnlocked
                ? en ? (<>Watch the 3DGS<br />walkthrough again.</>) : (<>3DGS ウォークスルーを<br />もう一度見られます。</>)
                : VIEWING_IS_FREE
                  ? en ? (<>Open the 3DGS<br />walkthrough.</>) : (<>3DGS ウォークスルーを<br />開きます。</>)
                  : en ? (<>Use {tokenCost} point{tokenCost > 1 ? "s" : ""} to see<br />the 3DGS walkthrough.</>)
                       : (<>{tokenCost} ポイントで<br />3DGS ウォークスルーが見られます。</>)}
        </div>
      </a>
    </div>

    {/* 大容量シーンの事前警告 / トークン不足は、カード内(aspect-video +
        overflow-hidden で高さ固定)に置くとスマホで警告の高さがカードを超え、
        上端が見切れる。だからカードの外の「画面中央 fixed モーダル」にして
        クリップから完全に逃がす（何度直しても再発していた見切れの根治）。 */}
    {showSizeWarning && (
      <div
        className="fixed inset-0 z-[60] bg-black/70 flex items-center justify-center p-4"
        onClick={() => setShowSizeWarning(false)}
      >
        <div
          className="w-full max-w-[400px] rounded-md border border-amber-300 bg-amber-50 px-5 py-4 text-left shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="text-[13px] font-bold text-amber-800 mb-1.5">
            {en ? "This scene is large" : "データ容量が大きいシーンです"}
          </div>
          <p className="text-[12.5px] text-amber-900/90 leading-[1.75]">
            {en
              ? `About ${sizeMb.toLocaleString()} MB. On phones and tablets this may load slowly, fail to render, or use a lot of mobile data. Viewing on a PC is recommended.`
              : `約 ${sizeMb.toLocaleString()} MB あります。スマートフォン・タブレットでは読み込みが遅い／描画できない／通信量を大きく消費する場合があります。PCでの閲覧を推奨します。`}
          </p>
          <div className="flex flex-wrap gap-2 mt-3.5">
            <button
              type="button"
              onClick={(ev) => {
                setShowSizeWarning(false);
                doOpenViewer(ev);
              }}
              className="px-4 py-2 text-[12px] font-bold rounded-sm bg-amber-600 text-white hover:bg-amber-700 transition"
            >
              {en ? "Continue anyway" : "それでも開く"}
            </button>
            <button
              type="button"
              onClick={() => setShowSizeWarning(false)}
              className="px-4 py-2 text-[12px] font-semibold rounded-sm border border-amber-300 text-amber-800 hover:bg-amber-100 transition"
            >
              {en ? "Cancel" : "閉じる"}
            </button>
          </div>
        </div>
      </div>
    )}

    {tokenError && (
      <div
        className="fixed inset-0 z-[60] bg-black/70 flex items-center justify-center p-4"
        onClick={() => setTokenError(null)}
      >
        <div
          className="w-full max-w-[400px] rounded-md border border-red-300 bg-red-50 px-5 py-4 text-left shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="text-[13px] font-bold text-red-700 mb-1.5">
            {en ? "Not enough points" : "ポイントが足りません"}
          </div>
          <p className="text-[12.5px] text-red-800/90 leading-[1.75]">
            {en
              ? `This scene needs ${tokenError.tokenCost} point${
                  tokenError.tokenCost > 1 ? "s" : ""
                }, but you have ${
                  tokenError.tokenBalance +
                  tokenError.purchasedTokens +
                  tokenError.bonusTokens
                }.`
              : `このシーンの視聴には ${tokenError.tokenCost} ポイント必要ですが、残高は ${
                  tokenError.tokenBalance +
                  tokenError.purchasedTokens +
                  tokenError.bonusTokens
                } です。`}
          </p>
          {/* ⚠ ここにあった「トークン5枚を購入 ¥3,000」の単発購入ボタンは
              2026-08-13 に廃止（運用判断。単発購入自体をサービスから撤去）。
              ポイント不足の解決導線はプラン(サブスク)へ一本化する。 */}
          <div className="flex flex-wrap gap-2 mt-3.5">
            <Link
              href={lh(`/pricing?from=${propertyId}`)}
              className="px-4 py-2 text-[12px] font-semibold rounded-sm border border-red-300 text-red-700 hover:bg-red-100 transition"
            >
              {en ? "See plans" : "プランを見る"}
            </Link>
            <Link
              href={lh("/account")}
              className="px-4 py-2 text-[12px] font-semibold rounded-sm border border-red-300 text-red-700 hover:bg-red-100 transition"
            >
              {en ? "My points" : "ポイント残高"}
            </Link>
          </div>
        </div>
      </div>
    )}
    </>
  );
}
