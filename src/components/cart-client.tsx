"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { IndieEligibilityCheck } from "@/components/indie-eligibility-check";
import {
  getCart,
  removeFromCart,
  clearCart,
  onCartChange,
  reconcileCart,
  restoreRemovedCartItem,
  type RemovedCartItem,
  type CartItem,
} from "@/lib/cart";
import { dataLicenseLabel, dataLicenseDesc, type DataLicense } from "@/lib/schemas";
import Jp from "@/components/jp";
import PurchaseContents from "@/components/purchase-contents";
import type { PurchaseContent } from "@/lib/purchase-contents";
import { useLocale, useHref } from "@/components/locale-provider";
import { EMPTY_INTAKE, PurchaseIntakeFields, type IntakeValue } from "@/components/purchase-intake-fields";
import { localizeActionError } from "@/lib/i18n/action-errors";

export default function CartClient() {
  const en = useLocale() === "en";
  const lh = useHref();
  const [items, setItems] = useState<CartItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [indieEligible, setIndieEligible] = useState(false);
  const [intake, setIntake] = useState<IntakeValue>(EMPTY_INTAKE);
  const [mounted, setMounted] = useState(false);
  const [removedItems, setRemovedItems] = useState<RemovedCartItem[]>([]);
  const [details, setDetails] = useState<Record<string, { license?: DataLicense; purchaseContents: PurchaseContent[]; viewerHref?: string | null }>>({});
  // 価格変更/販売終了の再検証結果（マウント時の1回だけ表示するバナー）。
  const [notice, setNotice] = useState<{ removedCount: number; priceChangedCount: number } | null>(null);
  const cartRequestKey = JSON.stringify(items.map(i => [i.propertyId, i.splatItemIndex, i.license]));

  // ⚠ react-hooks/set-state-in-effect はここでは誤検知。
  //    カートの実体は localStorage。SSR では読めないのでマウント後に同期する。
  //    外部ストアの購読開始と初回同期であり、effect 以外に置き場所が無い。
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMounted(true);
    const sync = () => setItems(getCart());
    sync();
    return onCartChange(sync);
  }, []);

  // マウント時に現在の価格・販売可否をサーバーへ照会し、古いスナップショット
  // (localStorage)を最新化する。価格変更や販売終了に気付かず決済へ進む
  // UXバグを防ぐ（決済金額自体はサーバーが再確定するため安全だが、表示が
  // 古いままだとユーザーが混乱する）。
  useEffect(() => {
    const cart = getCart();
    if (cart.length === 0) return;
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/cart/prices", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            items: cart.map((i) => ({
              propertyId: i.propertyId,
              splatItemIndex: i.splatItemIndex,
              license: i.license,
            })),
          }),
        });
        if (!res.ok || !active) return;
        const data = (await res.json()) as {
          items: { propertyId: string; splatItemIndex: number; price: number; available: boolean; license?: DataLicense; purchaseContents: PurchaseContent[]; viewerHref?: string | null }[];
        };
        if (!active) return;
        setDetails(Object.fromEntries(data.items.map((item) => [`${item.propertyId}:${item.splatItemIndex}`, item])));
        const { changed, removed, priceChanged } = reconcileCart(data.items);
        if (changed) {
          setItems(getCart());
          setNotice({ removedCount: removed.length, priceChangedCount: priceChanged.length });
        }
      } catch {
        // 照会失敗時は何もしない（表示中のスナップショットのまま。決済時の
        // サーバー側再検証で最終的な安全性は担保される）。
      }
    })();
    return () => { active = false; };
  }, [cartRequestKey]);

  const total = items.reduce((n, i) => n + i.price, 0);

  const removeItem = (item: CartItem) => {
    const current = getCart();
    const index = current.findIndex(i => i.propertyId === item.propertyId && i.splatItemIndex === item.splatItemIndex);
    if (index < 0) return;
    setRemovedItems(previous => [...previous, { item: current[index], index }]);
    removeFromCart(item.propertyId, item.splatItemIndex);
  };

  const undoRemove = () => {
    const last = removedItems.at(-1);
    if (!last) return;
    restoreRemovedCartItem(last);
    setRemovedItems(previous => previous.slice(0, -1));
  };

  const hasIndie = items.some(
    (i) => (details[`${i.propertyId}:${i.splatItemIndex}`]?.license ?? i.license) === "indie",
  );

  const checkout = async () => {
    if (hasIndie && !indieEligible) {
      alert(en ? "Please confirm you are eligible for the Indie license." : "インディーライセンスの対象者であることを確認してください");
      return;
    }
    if (!agreed) {
      alert(en ? "Please agree to the purchase terms" : "購入規約に同意してください");
      return;
    }
    if (!intake.usePurpose) {
      alert(en ? "Please choose how you plan to use the data." : "ご利用の用途を選択してください");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/purchase/cart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: items.map((i) => ({
            propertyId: i.propertyId,
            splatItemIndex: i.splatItemIndex,
            license: i.license,
          })),
          // サーバー側でも必須検証され、同意時刻が購入レコードに記録される。
          agreedTerms: agreed,
          indieEligible: hasIndie ? indieEligible : undefined,
          ...intake,
        }),
      });
      const data = (await res.json()) as {
        url?: string;
        ok?: boolean;
        error?: string;
      };
      if (res.status === 401) {
        window.location.href = lh("/sign-in?redirect=/cart");
        return;
      }
      if (data.url) {
        window.location.href = data.url;
      } else if (data.ok) {
        clearCart();
        window.location.href = lh("/dashboard/purchases");
      } else {
        alert(localizeActionError(data.error, en) || (en ? "Purchase failed" : "購入処理に失敗しました"));
      }
    } catch {
      alert(en ? "A network error occurred" : "通信エラーが発生しました");
    } finally {
      setLoading(false);
    }
  };

  if (!mounted) return null;

  const undoNotice = removedItems.length > 0 && (
    <div role="status" className="border border-line bg-bg px-4 py-3 flex flex-wrap items-center gap-3 text-[13px]">
      <span className="flex-1 min-w-0 break-words">{en ? "Removed: " : "削除しました："}{removedItems.at(-1)?.item.title} {removedItems.at(-1)?.item.label}</span>
      <button type="button" onClick={undoRemove} className="border border-accent text-accent px-3 py-2 min-h-[44px]">{en ? "Undo" : "元に戻す"}</button>
    </div>
  );

  const usageLink = (
    <a href={`https://web.locahun3d.com/${en ? "en/" : ""}works/index.html#blog`} className="inline-flex items-center min-h-[44px] text-[13px] text-accent underline underline-offset-4">
      {en ? "How to use the data →" : "データの活用方法について →"}
    </a>
  );

  const noticeBanner = notice && (
    <div className="border border-amber-400/40 bg-amber-400/5 px-4 py-3 text-[12.5px] text-amber-300 flex items-start justify-between gap-3">
      <span>
        {en
          ? `Cart updated: ${notice.removedCount > 0 ? `${notice.removedCount} item(s) no longer available` : ""}${notice.removedCount > 0 && notice.priceChangedCount > 0 ? ", " : ""}${notice.priceChangedCount > 0 ? `${notice.priceChangedCount} item(s) price changed` : ""}.`
          : `カートを最新情報に更新しました：${notice.removedCount > 0 ? `${notice.removedCount}件が購入不可（購入済み/販売終了）のため削除` : ""}${notice.removedCount > 0 && notice.priceChangedCount > 0 ? "、" : ""}${notice.priceChangedCount > 0 ? `${notice.priceChangedCount}件の価格が変更` : ""}。`}
      </span>
      <button
        type="button"
        onClick={() => setNotice(null)}
        className="mono text-[10px] uppercase opacity-60 hover:opacity-100 shrink-0"
      >
        {en ? "Dismiss" : "閉じる"}
      </button>
    </div>
  );

  if (items.length === 0) {
    return (
      <div className="w-full max-w-[960px] space-y-4">
        {noticeBanner}
        {undoNotice}
        <div className="border border-line p-10 text-center">
          <p className="text-sm opacity-50 mb-4">{en ? "Your cart is empty." : "カートは空です。"}</p>
          <Link
            href={lh("/properties")}
            className="mono text-[11px] tracking-[0.22em] uppercase border border-accent text-accent px-4 py-2 hover:bg-accent hover:text-bg transition"
          >
            {en ? "Browse locations →" : "物件を探す →"}
          </Link>
        </div>
        {usageLink}
      </div>
    );
  }

  return (
    <div className="w-full max-w-[1240px] space-y-6">
      {noticeBanner}
      {undoNotice}
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0 space-y-4">
        {items.map((i) => {
          const detail = details[`${i.propertyId}:${i.splatItemIndex}`];
          const selectedLicense = detail?.license ?? i.license;
          return (
          <section
            key={`${i.propertyId}:${i.splatItemIndex}`}
            aria-label={en ? "Cart item" : "カートの商品"}
            className="grid min-w-0 grid-cols-1 sm:grid-cols-[minmax(130px,0.36fr)_minmax(0,1fr)] border border-line bg-card text-ink"
          >
            <div data-cart-identifier className="min-w-0 border-b border-accent/30 bg-accent/10 p-5 sm:border-b-0 sm:border-r flex flex-col items-start gap-3">
              {i.label?.trim() && i.label.trim() !== i.title?.trim() && (
                <span className="max-w-full border border-accent/30 bg-card px-2 py-1 text-[12px] font-medium leading-relaxed text-accent break-words">
                  {i.label}
                </span>
              )}
              <Link
                href={lh(`/properties/${i.propertyId}`)}
                className="min-w-0 text-sm font-medium leading-[1.8] break-words hover:text-accent transition"
              >
                {i.title || i.propertyId}
              </Link>
              {detail?.viewerHref && (
                <Link data-cart-viewer-link href={lh(detail.viewerHref)} prefetch={false}
                  style={{ minHeight: "calc(44px / var(--z, 1))" }}
                  className="inline-flex min-h-[44px] max-w-full items-center border border-accent/40 bg-card px-3 py-2 text-[13px] font-medium leading-relaxed text-accent">
                  {en ? "View 3DGS →" : "3DGSを見る →"}
                </Link>
              )}
            </div>
            <div data-cart-details className="min-w-0 p-5 sm:p-6 break-words">
              <div className="text-[13px] font-medium leading-relaxed">
                {en ? "Selected license: " : "選択ライセンス："}
                {selectedLicense ? dataLicenseLabel(selectedLicense, en ? "en" : "ja") : (en ? "Checking…" : "確認中…")}
              </div>
              {/* 決済直前にも、そのライセンスで何ができるのかを明示する。
                  ここまで名称だけで来ると、買った後で「使えない用途だった」に
                  なりかねない。 */}
              {selectedLicense && (
                <p className="mt-1 text-[12px] leading-relaxed text-muted whitespace-pre-line">
                  {en ? dataLicenseDesc(selectedLicense, "en") : <Jp>{dataLicenseDesc(selectedLicense, "ja")}</Jp>}
                </p>
              )}
              {detail ? <PurchaseContents files={detail.purchaseContents} en={en} /> : (
                <p className="mt-3 text-[13px] text-muted">{en ? "Download details are being checked. If they do not appear, check the property page before purchasing." : "ダウンロード内容を確認中です。"}{!en && <br />}{!en && "表示されない場合は、購入前に物件ページで確認してください。"}</p>
              )}
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <div className="mono text-[15px] tracking-[0.08em] whitespace-nowrap">
              ¥{i.price.toLocaleString(en ? "en-US" : "ja-JP")}
              <span className="ml-2 text-[10px] tracking-normal text-muted">{en ? "tax incl." : "税込"}</span>
            </div>
            <button
              type="button"
              onClick={() => removeItem(i)}
              className="mono text-[11px] uppercase border border-line px-3 py-2 min-h-[44px] text-muted hover:border-red-400 hover:text-red-400 transition"
            >
              {en ? "Remove" : "削除"}
            </button>
            </div>
            </div>
          </section>
        ); })}
      {usageLink}
      </div>

      <section aria-label={en ? "Order total and checkout" : "合計と購入手続き"} className="min-w-0 border border-line bg-card p-5 space-y-5 xl:sticky xl:top-24">
        <div>
          <div className="mono text-[10px] tracking-[0.28em] uppercase opacity-40">
            {en ? `${items.length} item(s) total` : `合計 ${items.length} 点`}
          </div>
          <div className="serif text-2xl text-accent">
            ¥{total.toLocaleString(en ? "en-US" : "ja-JP")}{" "}
            <span className="mono text-[10px] opacity-40">{en ? "tax incl." : "税込"}</span>
          </div>
        </div>
        <PurchaseIntakeFields value={intake} onChange={setIntake} en={en} className="sm:!grid-cols-1" />
        {hasIndie && <IndieEligibilityCheck checked={indieEligible} onChange={setIndieEligible} en={en} />}
        <label className="flex items-start gap-2 cursor-pointer text-[13px] text-muted">
          <input
            type="checkbox"
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
            className="w-4 h-4 mt-0.5 accent-accent shrink-0"
          />
          <span>
          {en ? (
            <>
              I agree to the{" "}
              <Link href={lh("/terms/data-download")} target="_blank" className="underline">
                3D data purchase terms
              </Link>
            </>
          ) : (
            <>
              <Link href={lh("/terms/data-download")} target="_blank" className="underline">
                3Dデータ購入規約
              </Link>
              に同意
            </>
          )}
          </span>
        </label>
        <button
          type="button"
          onClick={checkout}
          disabled={loading || !agreed || !intake.usePurpose || (hasIndie && !indieEligible)}
          className="w-full min-h-[48px] px-4 py-3 mono text-[11px] tracking-[0.24em] uppercase border border-accent text-accent hover:bg-accent hover:text-bg transition disabled:opacity-40 disabled:cursor-wait"
        >
          {loading ? (en ? "Processing..." : "処理中...") : en ? "Buy all" : "まとめて購入"}
        </button>
      </section>
      </div>
    </div>
  );
}
