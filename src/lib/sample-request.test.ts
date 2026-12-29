import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAIL_CONSENT, SAMPLE_ERRORS, SAMPLE_PURPOSE_MAX, SAMPLE_TERMS, mailRecipients, newMailConsent, normalizeCompanyUrl } from "./sample-request";
import { localizeActionError } from "./i18n/action-errors";

const saved: Record<string, unknown>[] = [];
const mailed: Record<string, unknown>[] = [];
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: null }) }));
vi.mock("@/app/admin/_actions", () => ({ requestPublishAction: vi.fn() }));
vi.mock("./users", () => ({ userRepo: { list: async () => [] } }));
vi.mock("./notifications", () => ({ createNotification: vi.fn() }));
vi.mock("./email", () => ({ notifyGeneralContact: async (o: Record<string, unknown>) => (mailed.push(o), false) }));
vi.mock("./turnstile", () => ({ verifyTurnstile: async () => true, TURNSTILE_ERROR: "x" }));
vi.mock("./edge-rate", () => ({ allowByEdgeRate: async () => true }));
vi.mock("./contact-requests", async (orig) => {
  const real = await orig<typeof import("./contact-requests")>();
  return {
    ...real,
    contactRequestRepo: { upsert: async (c: unknown) => (saved.push(real.contactRequestSchema.parse(c)), c) },
  };
});
import { submitContactRequestAction } from "./contact-actions";

const VALID: Record<string, string> = {
  type: "sample",
  company: "株式会社テスト",
  url: "example.co.jp",
  name: "山田 太郎",
  email: "taro@example.co.jp",
  message: "社内でのライティング検証",
  termsConsent: "2026-12-30-ja",
  mailConsent: "2026-12-30-ja",
};
const send = (patch: Record<string, string | null> = {}) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ ...VALID, ...patch })) if (v !== null) fd.set(k, v);
  return submitContactRequestAction(undefined, fd);
};

beforeEach(() => {
  saved.length = 0;
  mailed.length = 0;
});

describe("渋谷サンプルデータの申請（サーバー側の検証）", () => {
  it("条件がそろえば受け付け、2つの同意を日時・版・文面つきで残す", async () => {
    expect(await send()).toEqual({ ok: true, hasEmail: true });
    expect(saved).toHaveLength(1);
    const r = saved[0] as { url: string; message: string; mailConsent: ReturnType<typeof newMailConsent> };
    expect(r.url).toBe("https://example.co.jp/");
    expect(r.message.startsWith("社内でのライティング検証\n")).toBe(true);
    for (const t of SAMPLE_TERMS.ja) expect(r.message).toContain(t);
    expect(r.message).toMatch(/【利用条件】同意あり ／ \d{4}-\d\d-\d\d \d\d:\d\d（日本時間） ／ 版 2026-12-30-ja/);
    expect(r.message).toContain("【ご案内メール】同意あり");
    expect(r.mailConsent).toMatchObject({ agreed: true, version: "2026-12-30-ja", stoppedAt: null });
    expect(r.mailConsent.text).toContain(MAIL_CONSENT.ja.label);
    expect(Date.now() - Date.parse(r.mailConsent.at)).toBeLessThan(60_000);
    expect(r.mailConsent.token).toMatch(/^[0-9a-f-]{36}$/);
    expect(mailed[0].message).toBe(r.message);
  });

  it("英語版で同意したら英語の文面を残す", async () => {
    await send({ termsConsent: "2026-12-30-en", mailConsent: "2026-12-30-en" });
    const r = saved[0] as { message: string; mailConsent: { text: string } };
    expect(r.message).toContain(SAMPLE_TERMS.en[0]);
    expect(r.mailConsent.text).toContain(MAIL_CONSENT.en.label);
  });

  it("フリーメールでも受け付ける", async () => {
    expect(await send({ email: "taro@gmail.com" })).toEqual({ ok: true, hasEmail: true });
    expect(saved).toHaveLength(1);
  });

  it.each([
    ["会社名なし", { company: " " }, SAMPLE_ERRORS.company],
    ["会社サイトなし", { url: null }, SAMPLE_ERRORS.url],
    ["会社サイトがURLでない", { url: "なし" }, SAMPLE_ERRORS.url],
    ["目的なし", { message: "" }, SAMPLE_ERRORS.purpose],
    ["目的が長すぎる", { message: "あ".repeat(SAMPLE_PURPOSE_MAX + 1) }, SAMPLE_ERRORS.purposeLong],
    ["利用条件に同意していない", { termsConsent: null }, SAMPLE_ERRORS.terms],
    ["古い版の利用条件", { termsConsent: "2026-01-01-ja" }, SAMPLE_ERRORS.terms],
    ["案内メールに同意していない", { mailConsent: null }, SAMPLE_ERRORS.mail],
    ["案内メールの値が版でない", { mailConsent: "on" }, SAMPLE_ERRORS.mail],
    ["氏名なし", { name: "" }, "ご担当者名を入力してください"],
    ["メールなし", { email: "" }, "メールアドレスを入力してください"],
    ["メールの形式", { email: "taro" }, "メールアドレスの形式が正しくありません"],
  ] as [string, Record<string, string | null>, string][])("%s は断り、保存もメールもしない", async (_n, patch, error) => {
    expect(await send(patch)).toEqual({ ok: false, error });
    expect(saved).toHaveLength(0);
    expect(mailed).toHaveLength(0);
    expect(localizeActionError(error, true)).not.toBe(error);
  });

  it("英語の売り込みは、同意の記録を足しても見逃さない", async () => {
    expect((await send({ message: "We offer SEO and backlinks for your site" }))?.ok).toBe(true);
    expect(mailed).toHaveLength(0);
    expect(saved[0]).toMatchObject({ status: "archived", forwardedTo: "spam:promo-en" });
    expect(mailRecipients(saved as never)).toEqual([]);
  });

  it("上限いっぱいの目的でも、保存できる長さに収まる", async () => {
    expect((await send({ message: "あ".repeat(SAMPLE_PURPOSE_MAX) }))?.ok).toBe(true);
    expect(saved).toHaveLength(1);
  });
});

describe("案内メールの対象", () => {
  const row = (email: string, stoppedAt: string | null = null) => ({
    email,
    forwardedTo: "operator",
    mailConsent: { ...newMailConsent("ja", new Date(0), "t"), stoppedAt },
  });
  it("重複と配信停止を除く", () => {
    expect(mailRecipients([row("A@x.jp"), row("a@x.jp"), row("b@x.jp", "2027-01-02T00:00:00Z")])).toEqual(["a@x.jp"]);
  });
  it("配信停止のあと新しく同意したときだけ戻る", () => {
    const stopped = row("b@x.jp", "2027-01-02T00:00:00Z");
    expect(mailRecipients([stopped])).toEqual([]);
    expect(mailRecipients([stopped, row("b@x.jp")])).toEqual(["b@x.jp"]);
  });
  it("同意の記録が無い問い合わせは入らない", () => {
    expect(mailRecipients([{ email: "c@x.jp", forwardedTo: "", mailConsent: null }])).toEqual([]);
  });
});

describe("normalizeCompanyUrl", () => {
  it.each([
    ["example.co.jp", "https://example.co.jp/"],
    [" http://example.com/a ", "http://example.com/a"],
    ["javascript:alert(1)", ""],
    ["ftp://example.com", ""],
    ["localhost", ""],
    ["", ""],
  ])("%s", (input, out) => expect(normalizeCompanyUrl(input)).toBe(out));
});
