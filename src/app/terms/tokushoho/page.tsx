import { shareImage } from "@/lib/share-image";
import Link from "next/link";
import Jp from "@/components/jp";
import { getLocale } from "@/lib/i18n/server";
import { localizedHref } from "@/lib/i18n/dictionaries";
import TitleText from "@/components/title-text";

export async function generateMetadata() {
  const locale = await getLocale();
  return { ...shareImage("tokushoho", locale === "en"),
    title: locale === "en" ? "Legal Notice (Act on Specified Commercial Transactions)" : "特定商取引法に基づく表記｜ロケハン3D",
  };
}

export default async function TokushohoPage() {
  const locale = await getLocale();
  const en = locale === "en";
  if (en) return <TokushohoEN locale={locale} />;
  return (
    <div className="theme-online w-full px-[max(1.5rem,calc((100%_-_45rem)/2))] ui-page-shell pb-12 sm:pb-32">

      <header className="ui-page-header">
        <h1 className="ui-page-title">
          <TitleText text={"特定商取引法に基づく表記"} />
        </h1>
      </header>

      <div className="prose-terms space-y-8 text-[14px] leading-[1.85]">
        <Row label="販売業者" value="Kawaii World Industries株式会社（KWI株式会社）" />
        <Row label="資本金" value="60万円" />
        <Row label="運営統括責任者" value="中村 航" />
        <Row label="所在地" value="〒160-0022 東京都新宿区新宿1-24-12 THE GATE 新宿御苑 1F" />
        <Row label="電話番号" value="080-4623-0377（受付: 平日 10:00–18:00）" />
        <Row label="メールアドレス" value="contact@locahun3d.com" />
        <Row label="URL" value={<a href="https://locahun3d.com" className="text-accent hover:underline">https://locahun3d.com</a>} />
        <Row
          label="販売価格"
          value="各商品ページに表示する価格（税込）。決済時にStripe手数料等の追加料金はかかりません。"
        />
        <Row
          label="商品代金以外の必要料金"
          value="インターネット接続料金・通信料金はお客様のご負担となります。"
        />
        <Row
          label="支払方法"
          value="クレジットカード（Visa / Mastercard / American Express / JCB）— Stripe経由"
        />
        <Row
          label="支払時期"
          value="購入手続き完了時に即時決済されます。"
        />
        <Row
          label="商品の引渡し時期"
          value="決済完了後、即時ダウンロード可能またはオンラインビューアーでの閲覧が可能となります。"
        />
        <Row
          label="返品・キャンセル"
          value="デジタルデータの性質上、購入後の返品・キャンセルは原則として承りません。データの破損等、当方に起因する不具合が確認された場合は、購入日から1か月以内のお申し出により、返金または代替データの提供にて対応いたします。"
        />
        <Row
          label="サブスクリプションの解約"
          value="アカウント画面のポータル（Stripeカスタマーポータル）からいつでも解約できます。解約後も、既にお支払いいただいた契約期間の終了まではサービスをご利用いただけます。日割りでの返金は行いません。プラン変更時の差額は日割りで計算されます。"
        />
        <Row
          label="動作環境"
          value="Google Chrome / Safari / Firefox / Edge の最新版。3Dビューアーの利用にはWebGL 2.0対応ブラウザが必要です。"
        />

        <div className="border-t border-line pt-6 mt-10">
          <p className="mono text-[11px] opacity-40">
            制定日: 2026年7月1日<br />
            改定日: 2026年8月2日（サブスクリプションの解約条件を追記）<br />
            改定日: 2026年10月8日（販売業者を登記上の商号で表記／不具合時の返金・代替データの申出期間を購入日から1か月以内と明記）<br />
            ロケハン3D（運営：Kawaii World Industries株式会社（KWI株式会社））
          </p>
        </div>
      </div>

      <div className="mt-10 text-center">
        <Link
          href={localizedHref("/", locale)}
          className="mono text-[10px] tracking-[0.22em] uppercase opacity-50 hover:opacity-100 transition max-[720px]:inline-flex max-[720px]:items-center max-[720px]:min-h-[44px]"
        >
          ← トップに戻る
        </Link>
      </div>
    </div>
  );
}

function TokushohoEN({ locale }: { locale: "ja" | "en" }) {
  return (
    <div className="theme-online w-full px-[max(1.5rem,calc((100%_-_45rem)/2))] ui-page-shell pb-12 sm:pb-32">

      <header className="ui-page-header">
        <h1 className="ui-page-title">
          <TitleText text={"Notation Based on the Specified Commercial Transactions Act"} />
        </h1>
        <p className="text-[12px] text-amber-400/80 mt-3 border border-amber-400/30 bg-amber-400/5 px-3 py-2 rounded">
          This English text is a reference translation. The Japanese version is the
          legally binding document and prevails in case of any discrepancy.
        </p>
      </header>

      <div className="prose-terms space-y-8 text-[14px] leading-[1.85]">
        <Row label="Seller" value="Kawaii World Industries Inc. (KWI Inc.)" />
        <Row label="Capital" value="¥600,000" />
        <Row label="Operations Manager" value="Ko Nakamura" />
        <Row label="Address" value="THE GATE Shinjuku Gyoen 1F, 1-24-12 Shinjuku, Shinjuku-ku, Tokyo 160-0022, Japan" />
        <Row label="Phone" value="+81-80-4623-0377 (Weekdays 10:00–18:00 JST)" />
        <Row label="Email" value="contact@locahun3d.com" />
        <Row label="URL" value={<a href="https://locahun3d.com" className="text-accent hover:underline">https://locahun3d.com</a>} />
        <Row
          label="Pricing"
          value="As displayed on each product page (tax included). No additional fees are charged at checkout."
        />
        <Row
          label="Additional costs"
          value="Internet connection and data charges are borne by the customer."
        />
        <Row
          label="Payment methods"
          value="Credit card (Visa / Mastercard / American Express / JCB) via Stripe"
        />
        <Row
          label="Payment timing"
          value="Payment is charged immediately upon completing the purchase."
        />
        <Row
          label="Delivery"
          value="Available for immediate download or online viewer access upon payment completion."
        />
        <Row
          label="Returns & cancellations"
          value="Due to the nature of digital data, returns and cancellations after purchase are not accepted as a general rule. If a defect attributable to us (e.g. corrupted data) is confirmed and you contact us within one month of the purchase date, we will provide a refund or replacement data."
        />
        <Row
          label="Subscription cancellation"
          value="You may cancel anytime from the account portal (Stripe Customer Portal). After cancelling, you may continue using the Service through the end of the period you already paid for; we do not provide prorated refunds. When changing plans, the difference is prorated."
        />
        <Row
          label="System requirements"
          value="Latest version of Google Chrome / Safari / Firefox / Edge. WebGL 2.0 compatible browser required for the 3D viewer."
        />

        <div className="border-t border-line pt-6 mt-10">
          <p className="mono text-[11px] opacity-40">
            Established: July 1, 2026<br />
            Revised: August 2, 2026 (added subscription cancellation terms)<br />
            Revised: October 8, 2026 (seller shown by its registered name; refund or replacement for defects must be requested within one month of purchase)<br />
            Locahun 3D (operated by Kawaii World Industries Inc. (KWI Inc.))
          </p>
        </div>
      </div>

      <div className="mt-10 text-center">
        <Link
          href={localizedHref("/", locale)}
          className="mono text-[10px] tracking-[0.22em] uppercase opacity-50 hover:opacity-100 transition max-[720px]:inline-flex max-[720px]:items-center max-[720px]:min-h-[44px]"
        >
          ← Back to top
        </Link>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    // スマホでは「ラベル｜値」の2列にしない（CLAUDE.md）。640px 未満はラベルの下に値を全幅で置く。
    // 2026-10-16: 390px 幅で「（Stripeカスタマーポータル）」の値が画面の外へはみ出していた。
    <div className="grid grid-cols-1 sm:grid-cols-[140px_1fr] gap-1 sm:gap-4 border-b border-line/30 pb-4">
      <dt className="mono text-[12px] tracking-wider opacity-60 uppercase pt-0.5">
        {label}
      </dt>
      <dd className="opacity-80 min-w-0 [overflow-wrap:anywhere]">{typeof value === "string" ? <Jp>{value}</Jp> : value}</dd>
    </div>
  );
}
