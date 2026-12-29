/**
 * 渋谷サンプルデータの申請（/contact/sample）— PURE（server / client 両方から import してよい）。
 *
 * 2026-12-30 本人決定: 無差別には配らない。会社の方の申請を1件ずつ人が確認し、メールでお渡しする。
 * 用途は社内での試用・検証のみ。公開のダウンロードリンクはどこにも置かない。
 * フリーメールでも申請は受け付け、管理画面に印を出すだけにする。
 * 案内メールの受け取りは申請の必須条件（利用条件とは別のチェックボックス。最初から入れない）。
 */

type Lang = "ja" | "en";

/** 文面を変えたら必ず上げる。申請ごとに、どの版のどの言語に同意したかが残る。 */
export const SAMPLE_TERMS_VERSION = "2026-12-30";
export const MAIL_CONSENT_VERSION = "2026-12-30";

export const SAMPLE_TERMS: Record<Lang, string[]> = {
  ja: [
    "使えるのは、申請した会社の中での試用と検証だけです。",
    "映像・画像・ゲームなどの作品には使えません。",
    "再配布はできません。一部だけでも、手を加えたものでも同じです。",
    "無保証です。現状のままお渡しします。",
  ],
  en: [
    "Use it only for trials and testing inside the company that applied.",
    "Do not use it in works such as films, images or games.",
    "Do not redistribute it, in whole, in part or in modified form.",
    "It comes as is, with no warranty.",
  ],
};

/** label＝チェックボックス、notes＝その下の小さい文（1要素＝1文）。送信者名はサイトの法務表記に合わせる。 */
export const MAIL_CONSENT: Record<Lang, { label: string; notes: string[] }> = {
  ja: {
    label: "ロケハン3Dの新しいデータや制作サービスのご案内メールを受け取る",
    notes: [
      "お申し込みには、ご案内メールの受け取りが含まれます。",
      "配信はいつでも停止できます。停止しても、サンプルはお使いいただけます。",
      "送信者：ロケハン3D（運営：Kawaii World Industries株式会社）",
    ],
  },
  en: {
    label: "Receive emails from Locahun 3D about new data and production services",
    notes: [
      "Applying includes receiving these emails.",
      "You can stop them at any time and still keep using the sample.",
      "Sender: Locahun 3D (operated by Kawaii World Industries Inc.)",
    ],
  },
};

/** チェックボックスの値＝画面に出ていた文面の版と言語。 */
export const consentValue = (version: string, lang: Lang) => `${version}-${lang}`;
/** 送られてきた値が今の版なら、その言語を返す。未チェック・古い版・改ざんは null。 */
function consentLang(value: string, version: string): Lang | null {
  return value === consentValue(version, "ja") ? "ja" : value === consentValue(version, "en") ? "en" : null;
}

/** 本文の上限(4000)に同意の記録を足しても収まる長さ。 */
export const SAMPLE_PURPOSE_MAX = 2000;

export const SAMPLE_ERRORS = {
  company: "会社名を入力してください",
  url: "会社のWebサイトのURLを入力してください",
  purpose: "使う目的を入力してください",
  purposeLong: "使う目的は2000文字以内で入力してください",
  terms: "利用条件への同意が必要です",
  mail: "お申し込みには、ご案内メールの受け取りへの同意が必要です",
} as const;

/** 「example.co.jp」のような入力も受け、http(s) の URL に整える。URL でなければ空を返す。 */
export function normalizeCompanyUrl(input: string): string {
  const v = input.trim();
  if (!v || /\s/.test(v)) return "";
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : `https://${v}`);
    if (u.protocol !== "https:" && u.protocol !== "http:") return "";
    if (u.username || u.password || !/^[^.]+(\.[^.]+)+$/.test(u.hostname)) return "";
    return u.href.length <= 300 ? u.href : "";
  } catch {
    return "";
  }
}

/** 申請に固有の必須項目の検証。氏名とメールの形式は contact-actions の共通スキーマが見る。 */
export function checkSampleRequest(f: {
  company: string;
  url: string;
  message: string;
  termsConsent: string;
  mailConsent: string;
}): { ok: true; url: string; termsLang: Lang; mailLang: Lang } | { ok: false; error: string } {
  const fail = (error: string) => ({ ok: false as const, error });
  if (!f.company.trim()) return fail(SAMPLE_ERRORS.company);
  const url = normalizeCompanyUrl(f.url);
  if (!url) return fail(SAMPLE_ERRORS.url);
  if (!f.message.trim()) return fail(SAMPLE_ERRORS.purpose);
  if (f.message.trim().length > SAMPLE_PURPOSE_MAX) return fail(SAMPLE_ERRORS.purposeLong);
  const termsLang = consentLang(f.termsConsent, SAMPLE_TERMS_VERSION);
  if (!termsLang) return fail(SAMPLE_ERRORS.terms);
  const mailLang = consentLang(f.mailConsent, MAIL_CONSENT_VERSION);
  if (!mailLang) return fail(SAMPLE_ERRORS.mail);
  return { ok: true, url, termsLang, mailLang };
}

/** 申請の本文の末尾に、同意した日時・版・条件の全文を残す（DB に列を足さない）。 */
export function withConsentRecord(purpose: string, langs: { termsLang: Lang; mailLang: Lang }, at: Date): string {
  const jst = new Date(at.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 16).replace("T", " ");
  return [
    purpose,
    "",
    "――――――――",
    `【利用条件】同意あり ／ ${jst}（日本時間） ／ 版 ${consentValue(SAMPLE_TERMS_VERSION, langs.termsLang)}`,
    ...SAMPLE_TERMS[langs.termsLang].map((t, i) => `${i + 1}. ${t}`),
    `【ご案内メール】同意あり ／ ${jst}（日本時間） ／ 版 ${consentValue(MAIL_CONSENT_VERSION, langs.mailLang)}`,
    MAIL_CONSENT[langs.mailLang].label,
  ].join("\n");
}

/** 案内メールの同意の記録。問い合わせ1件ごとに持つ（data の JSON の中。列は増えない）。 */
export type MailConsent = {
  agreed: boolean;
  /** 同意した日時（ISO）。 */
  at: string;
  /** 文面の版と言語（例: 2026-12-30-ja）。 */
  version: string;
  /** 画面に出ていた文面の全文。 */
  text: string;
  /** 配信停止リンク用のランダムな値（/unsubscribe?r=<申請ID>&t=<token>）。 */
  token: string;
  /** 配信を止めた日時（ISO）。null = 配信対象。 */
  stoppedAt: string | null;
};

export function newMailConsent(lang: Lang, at: Date, token: string): MailConsent {
  const c = MAIL_CONSENT[lang];
  return {
    agreed: true,
    at: at.toISOString(),
    version: consentValue(MAIL_CONSENT_VERSION, lang),
    text: [c.label, ...c.notes].join("\n"),
    token,
    stoppedAt: null,
  };
}

/**
 * 案内メールを送ってよいアドレス（重複なし・小文字）。
 * 配信停止は「その時点までの同意すべて」に印を付けるので、停止したアドレスは、
 * 本人が新しく申請して同意し直さない限り戻らない。迷惑判定の記録は含めない。
 */
export function mailRecipients(
  requests: { email: string; forwardedTo: string; mailConsent: MailConsent | null }[],
): string[] {
  const ok = requests.filter(
    (r) => r.email && r.mailConsent?.agreed && !r.mailConsent.stoppedAt && !r.forwardedTo.startsWith("spam:"),
  );
  return [...new Set(ok.map((r) => r.email.trim().toLowerCase()))];
}
