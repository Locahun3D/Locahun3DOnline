"use client";

import { Fragment, useState } from "react";
import Jp from "@/components/jp";
import { isJpDayOff, jpDayKind, jpHolidayName } from "@/lib/jp-holidays";
import { applyEstimateRow, dailyEstimates, matchEstimateRow, priceChoices, simulateDailyPrice, simulatePrice, surchargeWaived, usageEstimates, type DayKind, type RateSurcharge, type UsageEstimate } from "@/lib/property-presentation";

type RatePlan = { label: string; labelEn: string; hourlyPrice: number; minHours: number };

/** "YYYY-MM-DD" の n 日後（UTCで日付だけを進める。時差の影響を受けない）。 */
function addDays(iso: string, n: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return "";
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + n)).toISOString().slice(0, 10);
}

/**
 * 概要カードの「撮影別の目安」＋「料金シミュレーション」。
 * 2026-09-19 採用（20案の18＋02）→ 2026-09-20 拡張: 用途の切り替え、カレンダーで日付を選ぶと土日・祝日を
 * 自動判定、開始時刻と利用時間から時間帯の割増を1時間ごとに計算する。
 * 2026-09-20 本人指示「全て選択制になるように」: 用途別プランが無い物件でも、必ず選択肢（時間貸し／1日貸し）を
 * 出して選んでから計算する（選択肢の合成は priceChoices）。1日貸しは日数で計算し、時間帯の割増は掛けない。
 * 時間貸し（priceType=hourly）で単価か日額のある物件だけに出す。
 */
/**
 * 注記の日本語を句点ごとに改行し（説明文の1文1行ルール）、各文を <Jp> で包んで
 * iPhone Safari でも語の途中で折れないようにする。最終文の後には改行を入れない。
 */
function jpSentences(text: string) {
  const parts = text.split("。").filter((s) => s !== "");
  return parts.map((s, i) => (
    <Fragment key={i}>
      {i > 0 && <br />}
      <Jp>{`${s}。`}</Jp>
    </Fragment>
  ));
}


/** 英訳が未入力の料金ラベルを、決まった語だけ英語に置き換える（12/17 全物件確認: EN で「土日祝」「深夜」等が残っていた）。 */
const JA_RATE_WORDS: [RegExp, string][] = [
  [/深夜早朝/g, "Late night / early morning"],
  [/土日祝日?/g, "Weekends & holidays"],
  [/早朝/g, "Early morning"],
  [/深夜/g, "Late night"],
  [/平日/g, "Weekdays"],
  [/スチール/g, "Stills"],
  [/ムービー/g, "Movie"],
  [/動画/g, "Video"],
  [/撮影/g, "Shoot"],
];
function enRateLabel(labelEn: string | undefined | null, label: string): string {
  if (labelEn) return labelEn;
  let out = label;
  for (const [re, en] of JA_RATE_WORDS) out = out.replace(re, en);
  return out;
}

export default function PriceEstimator({
  hourlyPrice, minUsageHours, dailyPrice, priceType, ratePlans = [], rateSurcharges = [], taxIncluded = false, openHours = ["", ""],
  estimates = [], hideSimulator = false, dailyCap = 0, en,
}: {
  hourlyPrice: number; minUsageHours: number; dailyPrice: number; priceType: string;
  ratePlans?: RatePlan[]; rateSurcharges?: (RateSurcharge & { labelEn?: string })[];
  taxIncluded?: boolean; openHours?: string[];
  /** スタジオが決めた目安（空なら自動）。2026-10-01 */
  estimates?: { label: string; labelEn: string; hours: number; total: number }[];
  /** 料金シミュレーションを出さない。2026-10-01 */
  hideSimulator?: boolean;
  /** 1日の上限（円・0=なし）。2026-10-03 */
  dailyCap?: number; en: boolean;
}) {
  const choices = priceChoices({ priceType, hourlyPrice, minUsageHours, dailyPrice, ratePlans });
  const surcharges = rateSurcharges.filter((s) => s.label && s.percent !== 0);
  const openFrom = /^\d{2}:/.test(openHours[0] ?? "") ? Number(openHours[0].slice(0, 2)) : 9;
  const [choiceIdx, setChoiceIdx] = useState(0);
  const [date, setDate] = useState("");
  const [startHour, setStartHour] = useState(Math.max(openFrom, 9));
  // 初期値は目安の1行目（3時間）に合わせ、開いた時から「選んでいる状態」にする（2026-09-20 追補）
  const [hoursRaw, setHours] = useState(3);
  const [pickedRow, setPickedRow] = useState<UsageEstimate["key"] | null>(null);
  const [days, setDays] = useState(1);
  const [pickedFixed, setPickedFixed] = useState(0);

  const choice = choices[Math.min(choiceIdx, choices.length - 1)];
  if (!choice) return null;
  const daily = choice.kind === "daily";
  const rate = choice.price;
  const min = Math.max(1, choice.minHours);
  const hours = Math.max(min, hoursRaw);

  // 目安表は選んだ料金に合わせる: 1日貸し → 1〜3日、時間貸し → 撮影の単位（1日行は日額があれば日額）、用途別プラン → その単価のみ
  // スタジオ指定の目安は、最初の料金（基本の時間料金）を選んでいる時だけ使う（用途別プラン・1日貸しは自動のまま）
  const fixedRows = !daily && !choice.fromPlan ? estimates : [];
  const rows = daily || fixedRows.length ? [] : usageEstimates({ priceType, hourlyPrice: rate, minUsageHours: min, dailyPrice: choice.fromPlan ? 0 : dailyPrice, dailyCap });
  const dayRows = daily ? dailyEstimates(rate) : [];
  const yen = (n: number) => `¥${n.toLocaleString(en ? "en-US" : "ja-JP")}`;
  // 目安の行名に用途（スチール／ムービー）を入れない（2026-09-25）。
  // 用途別プランを持つ物件では、上で「ムービー」を選んでも行に「スチール・」と出て矛盾して
  // 見えていた（PLEASE GREEN でスタジオから指摘）。行は「どれくらいの規模・長さか」だけを表す。
  const useLabels: Record<string, [string, string]> = {
    "still-small": ["少人数", "Small crew"],
    "still-half": ["半日", "Half day"],
    "movie-day": ["1日", "Full day"],
  };
  const holidayName = (() => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
    return m ? jpHolidayName(Number(m[1]), Number(m[2]), Number(m[3])) : null;
  })();
  const dayOff = isJpDayOff(date);
  const dayKinds: DayKind[] = Array.from({ length: days }, (_, i) => jpDayKind(date ? addDays(date, i) : ""));
  const rawSim = daily
    ? simulateDailyPrice({ dailyPrice: rate, days: dayKinds, surcharges })
    : simulatePrice({ hourlyPrice: rate, startHour, hours, holiday: dayOff, day: jpDayKind(date), surcharges });
  // 1日の上限（時間貸しのみ。24時間までの利用が上限で止まる）
  const capped = !daily && dailyCap > 0 && rawSim.total > dailyCap;
  const sim = capped ? { ...rawSim, total: dailyCap } : rawSim;
  const hasHolidayRule = surcharges.some((s) => s.holidays);
  const surchargeLabel = (label: string) => en ? enRateLabel(surcharges.find((s) => s.label === label)?.labelEn, label) : label;
  /**
   * 2026-09-21: 「N時間以上なら割増なし」の割増が、いま選んでいる日付・時間で免除されているか。
   * 合計が安くなる理由を曜日の行で説明するため（例: 「土曜 — 4時間以上のため通常料金」）。
   * 1日貸しは常に免除扱いなので出さない（時間帯の割増自体を出していない）。
   */
  const waivedNow = daily ? undefined : surcharges.find((s) => {
    if (!surchargeWaived(s, hours)) return false;
    if (!s.holidays) return true;
    const k = jpDayKind(date);
    return k === "sunday" || k === "holiday" || (k === "saturday" && s.includeSaturday !== false);
  });
  // 1日貸しでは時間帯の割増を掛けないので、注記にも出さない
  const notedSurcharges = daily ? surcharges.filter((s) => s.holidays) : surcharges;
  const unit = daily ? (en ? "/day" : "/日") : en ? "/h" : "/時間";
  // max-w-full + text-left: 長いプラン名でもカード幅を超えず、ラベルは折り返す（2026-09-20）
  const chip = "min-h-[40px] max-w-full px-3.5 py-1.5 border text-[13px] font-medium text-left transition";
  // 目安の行: ○ / 用途 / 時間 / 合計。列幅は固定にして行どうしで桁を揃える
  // スマホ幅では「時間」を用途名の下の小さい行へ回し、用途名が1文字ずつ折れないようにする
  const rowHours = "text-right whitespace-nowrap max-[480px]:col-start-2 max-[480px]:row-start-2 max-[480px]:text-left max-[480px]:text-[12px] max-[480px]:text-muted";
  const rowTotal = "text-right whitespace-nowrap font-bold max-[480px]:col-start-3 max-[480px]:row-start-1 max-[480px]:row-span-2";
  const rowGrid = "grid grid-cols-[18px_minmax(0,1fr)_3.4em_5.6em] max-[480px]:grid-cols-[18px_minmax(0,1fr)_auto] items-center gap-x-2 text-left";
  const rowBtn = "min-h-[44px] min-[721px]:max-lg:min-h-[56px] py-2 px-2 -mx-2 w-[calc(100%+1rem)] border-t border-line transition cursor-pointer";
  const rowOn = "bg-accent/10";
  const rowOff = "hover:bg-line/30";
  const dot = "grid place-items-center w-[18px] h-[18px] rounded-full border-2 bg-white";
  const activeRow = daily ? null : matchEstimateRow(rows, hours, pickedRow);
  const pickRow = (r: UsageEstimate) => {
    const a = applyEstimateRow(r);
    if (a.kind === "day") {
      // 日額の行 → 「1日貸し」の選択肢へ切り替え（1日）
      const i = choices.findIndex((c) => c.kind === "daily");
      if (i >= 0) { setChoiceIdx(i); setDays(1); }
      return;
    }
    setPickedRow(r.key);
    setHours(a.hours);
  };
  const stepBtn = "w-11 h-full text-[18px] leading-none disabled:opacity-30 hover:bg-line/40";

  return (
    <div className="mt-6 pt-6 border-t border-line" data-price-estimator>
      <div className="mono text-[10px] tracking-[0.22em] uppercase text-muted mb-3">
        {en ? "Pricing" : "料金"}
      </div>

      {/* 必ず選択制: 選択肢が1つでも「選んでいる状態」のチップとして見せる */}
      <div className="text-[12px] text-muted mb-2">{en ? "Choose a rate" : "料金を選ぶ"}</div>
      <div className="flex flex-wrap gap-2 mb-4" role="group" aria-label={en ? "Rate" : "料金の種類"} data-price-choices>
        {choices.map((c, i) => {
          const on = c.key === choice.key;
          return (
            <button key={c.key} type="button" aria-pressed={on} onClick={() => setChoiceIdx(i)}
              className={`${chip} ${on ? "bg-ink text-white border-ink" : "border-line hover:border-ink"}`}>
              {en ? enRateLabel(c.labelEn, c.label) : c.label}
              <span className={`ml-2 text-[12px] whitespace-nowrap ${on ? "text-white/70" : "text-muted"}`}>{yen(c.price)}{c.kind === "daily" ? (en ? "/day" : "/日") : en ? "/h" : "/時間"}</span>
            </button>
          );
        })}
      </div>

      {/* 目安の行は選べる（2026-09-20 本人指示の追補）: 行を押すと下のシミュレーターの時間（日額の行なら1日貸し）が切り替わる。
          時間を手で変えたら、その時間に合う行だけが選択中になる。ラジオの意味づけ・タッチで44px以上。 */}
      <div className="text-[12px] text-muted mb-1">{en ? "Choose a use to see the price" : "用途を選ぶと金額が出ます"}</div>
      <div role="radiogroup" aria-label={en ? "Typical use" : "撮影別の目安"} data-price-rows className="text-[14px]">
        <div aria-hidden className={`${rowGrid} text-[11px] text-muted tracking-[0.06em] font-medium py-1.5`}>
          <span />
          <span>{en ? "Use" : "目安"}</span>
          <span className="text-right max-[480px]:hidden">{daily ? (en ? "Days" : "日数") : en ? "Hours" : "時間"}</span>
          <span className="text-right">{en ? "Total" : "合計"}{hideSimulator ? (taxIncluded ? (en ? " (incl. tax)" : "（税込）") : en ? " (excl. tax)" : "（税別）") : ""}</span>
        </div>
        {fixedRows.map((r, i) => {
          const on = hideSimulator ? i === pickedFixed : r.hours === hours;
          return (
            <button key={i} type="button" role="radio" aria-checked={on} onClick={() => { setPickedFixed(i); setHours(r.hours); }} className={`${rowGrid} ${rowBtn} ${on ? rowOn : rowOff}`}>
              <span aria-hidden className={`${dot} max-[480px]:row-span-2 ${on ? "border-accent" : "border-line"}`}>{on && <span className="w-2 h-2 rounded-full bg-accent" />}</span>
              <span className="min-w-0">{en ? enRateLabel(r.labelEn, r.label) : r.label}</span>
              <span className={rowHours}>{en ? `${r.hours} h` : `${r.hours}時間`}</span>
              <span className={`${rowTotal} ${on ? "text-accent" : ""}`}>{yen(r.total)}</span>
            </button>
          );
        })}
        {rows.map((r) => {
          const on = r.key === activeRow;
          return (
            <button key={r.key} type="button" role="radio" aria-checked={on} onClick={() => pickRow(r)} className={`${rowGrid} ${rowBtn} ${on ? rowOn : rowOff}`}>
              <span aria-hidden className={`${dot} max-[480px]:row-span-2 ${on ? "border-accent" : "border-line"}`}>{on && <span className="w-2 h-2 rounded-full bg-accent" />}</span>
              <span className="min-w-0">{useLabels[r.key][en ? 1 : 0]}</span>
              <span className={rowHours}>{r.daily ? (en ? "1 day" : "1日") : en ? `${r.hours} h` : `${r.hours}時間`}</span>
              <span className={`${rowTotal} ${on ? "text-accent" : ""}`}>{yen(r.total)}</span>
            </button>
          );
        })}
        {dayRows.map((r) => {
          const on = r.days === days;
          return (
            <button key={r.days} type="button" role="radio" aria-checked={on} onClick={() => setDays(r.days)} className={`${rowGrid} ${rowBtn} ${on ? rowOn : rowOff}`}>
              <span aria-hidden className={`${dot} max-[480px]:row-span-2 ${on ? "border-accent" : "border-line"}`}>{on && <span className="w-2 h-2 rounded-full bg-accent" />}</span>
              <span className="min-w-0">{en ? (r.days === 1 ? "Single day" : `${r.days}-day shoot`) : r.days === 1 ? "1日撮影" : `${r.days}日連続`}</span>
              <span className={rowHours}>{en ? `${r.days} day${r.days > 1 ? "s" : ""}` : `${r.days}日`}</span>
              <span className={`${rowTotal} ${on ? "text-accent" : ""}`}>{yen(r.total)}</span>
            </button>
          );
        })}
      </div>

      {/* シミュレーション: 日付（土日祝を自動判定）・開始時刻・時間 → 1時間ごとに割増を計算。1日貸しは日付と日数だけ */}
      {!hideSimulator && <div className="mt-4 border border-line px-4 py-4">
        <div className="text-[12px] text-muted mb-3">{en ? "Price simulator" : "料金シミュレーション"}</div>
        {/* 列数は画面幅でなくカード幅で決める: iPad縦や2カラム時はカードが狭く、sm:3列だと日付欄が詰まる（2026-09-20） */}
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(150px,1fr))]">
          <label className="block">
            <span className="block text-[11px] text-muted mb-1">{daily ? (en ? "First day" : "利用開始日") : en ? "Date" : "利用日"}</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)}
              className="w-full h-11 border border-line bg-white px-2.5 text-[14px]" />
          </label>
          {daily ? (
            <div>
              <span className="block text-[11px] text-muted mb-1">{en ? "Days" : "日数"}</span>
              <div className="flex items-center border border-line h-11">
                <button type="button" aria-label={en ? "1 day less" : "1日減らす"} onClick={() => setDays(Math.max(1, days - 1))} disabled={days <= 1} className={stepBtn}>−</button>
                <span className="flex-1 text-center font-bold text-[15px] tabular-nums">{days}{en ? (days > 1 ? " days" : " day") : "日"}</span>
                <button type="button" aria-label={en ? "1 day more" : "1日増やす"} onClick={() => setDays(Math.min(31, days + 1))} disabled={days >= 31} className={stepBtn}>＋</button>
              </div>
            </div>
          ) : (
            <>
              <label className="block">
                <span className="block text-[11px] text-muted mb-1">{en ? "Start" : "開始時刻"}</span>
                <select value={startHour} onChange={(e) => setStartHour(Number(e.target.value))}
                  className="w-full h-11 border border-line bg-white px-2.5 text-[14px]">
                  {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>)}
                </select>
              </label>
              <div>
                <span className="block text-[11px] text-muted mb-1">{en ? "Hours" : "利用時間"}</span>
                <div className="flex items-center border border-line h-11">
                  <button type="button" aria-label={en ? "1 hour less" : "1時間減らす"} onClick={() => setHours(Math.max(min, hours - 1))} disabled={hours <= min} className={stepBtn}>−</button>
                  <span className="flex-1 text-center font-bold text-[15px] tabular-nums">{hours}{en ? " h" : "時間"}</span>
                  <button type="button" aria-label={en ? "1 hour more" : "1時間増やす"} onClick={() => setHours(Math.min(24, hours + 1))} disabled={hours >= 24} className={stepBtn}>＋</button>
                </div>
              </div>
            </>
          )}
        </div>

        {/* 2026-09-21: 免除が効いている時は「◯時間以上のため通常料金」と曜日の行で説明する（合計が安くなる理由） */}
        {(date || waivedNow) && (
          <p className="text-[12px] mt-2.5">
            {date && dayOff
              ? <span className="text-accent font-bold">{holidayName ? (en ? `Holiday (${holidayName})` : `祝日（${holidayName}）`) : jpDayKind(date) === "saturday" ? (en ? "Saturday" : "土曜") : en ? "Sunday" : "日曜"}{hasHolidayRule && sim.lines.some((l) => l.label !== "通常") ? (en ? " — surcharge applies" : " — 割増料金で計算") : ""}</span>
              : date ? <span className="text-muted">{en ? "Weekday" : "平日"}</span> : null}
            {waivedNow && (
              <span className="text-muted">{date ? (en ? " — " : " — ") : ""}{en ? `${waivedNow.waiveFromHours} h or more: standard rate (${enRateLabel(waivedNow.labelEn, waivedNow.label)} waived)` : `${waivedNow.waiveFromHours}時間以上のため通常料金（${waivedNow.label}なし）`}</span>
            )}
          </p>
        )}

        <ul className="mt-3 text-[13px]">
          {sim.lines.map((l, i) => (
            <li key={i} className="flex justify-between gap-3 py-1.5 border-t border-line first:border-t-0">
              <span>{l.label === "通常" ? (en ? "Standard" : "通常") : surchargeLabel(l.label)}<span className="text-muted ml-2">{yen(l.rate)} × {l.hours}{daily ? (en ? (l.hours > 1 ? " days" : " day") : "日") : en ? " h" : "時間"}</span></span>
              <span className="tabular-nums whitespace-nowrap">{yen(l.rate * l.hours)}</span>
            </li>
          ))}
          {capped && (
            <li className="flex justify-between gap-3 py-1.5 border-t border-line text-accent">
              <span>{en ? "Daily maximum applied" : "1日の上限を適用"}</span>
              <span className="tabular-nums whitespace-nowrap">{yen(dailyCap)}</span>
            </li>
          )}
        </ul>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 mt-2 pt-3 border-t border-ink/20">
          <span className="text-[12px] text-muted">
            {daily
              ? `${yen(rate)}${unit} × ${days}`
              : <>{String(startHour).padStart(2, "0")}:00{en ? "–" : "〜"}{String((startHour + hours) % 24).padStart(2, "0")}:00{startHour + hours > 24 ? (en ? " (next day)" : "（翌日）") : ""}</>}
          </span>
          <span className="ml-auto whitespace-nowrap"><span className="text-[11px] text-muted mr-2">{taxIncluded ? (en ? "incl. tax" : "税込") : en ? "excl. tax" : "税別"}</span>
            <span className="text-[24px] font-black text-accent tabular-nums" aria-live="polite">{yen(sim.total)}</span></span>
        </div>
      </div>}

      <p className="text-[12px] text-muted mt-2 leading-relaxed">
        {daily
          ? en
            ? "Estimate only. Time-of-day surcharges do not apply to the full-day rate."
            : jpSentences("目安の金額です。1日貸しには時間帯の割増はかかりません。")
          : en
            ? `Estimate only. ${min > 1 ? `${min} h minimum. ` : ""}Load-in to load-out counts as usage time.`
            : jpSentences(`目安の金額です。${min > 1 ? `最低${min}時間から。` : ""}搬入から完全撤去までが利用時間です。`)}
        {/* 2026-09-20 本人指示: 料金は変わりうるので、確認先を明記する */}
        <br />
        {en ? "Rates may change. Please confirm the details with the studio." : jpSentences("料金は変動する可能性があります。詳しくはスタジオにご確認ください。")}
        {dailyCap > 0 && !daily && (
          <>
            <br />
            {en ? `Up to ${yen(dailyCap)} per day (up to 24 h), including surcharges.` : <Jp>{`1日（24時間まで）の料金は、割増を含めて上限 ${yen(dailyCap)} です。`}</Jp>}
          </>
        )}
        {notedSurcharges.length > 0 && (
          <>
            <br />
            {/* 2026-09-21: 「N時間以上は通常料金」の例外も注記に出す（注記だけに残していた免除を計算と揃える） */}
            {notedSurcharges.map((s) => {
              const scope = s.holidays
                ? (s.includeSaturday === false ? (en ? " (not Saturdays)" : "（土曜は対象外）") : "")
                : en ? ` (${s.fromHour}:00–${s.toHour}:00)` : `（${s.fromHour}:00〜${s.toHour}:00）`;
              const waive = (s.waiveFromHours ?? 0) > 0 ? (en ? ` (waived from ${s.waiveFromHours} h)` : `（${s.waiveFromHours}時間以上は通常料金）`) : "";
              return `${surchargeLabel(s.label)} ${s.percent > 0 ? "+" : ""}${s.percent}%${scope}${waive}`;
            }).join(" ／ ")}
          </>
        )}
      </p>
    </div>
  );
}
