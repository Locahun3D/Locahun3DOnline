"use server";

import { z } from "zod";
import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { auth } from "@clerk/nextjs/server";
import { contactRequestRepo, CONTACT_TYPES, CONTACT_TYPE_LABEL, type ContactType } from "./contact-requests";
import { notifyGeneralContact } from "./email";
import { requestPublishAction } from "@/app/admin/_actions";
import { userRepo } from "./users";
import { createNotification } from "./notifications";
import { propertyPublicUrl } from "./listing-funnel";
import {
  HONEYPOT_FIELD,
  RENDERED_AT_FIELD,
  isHoneypotTripped,
  checkTiming,
  allowByRate,
  spamReason,
} from "./inquiry-guard";
import { verifyTurnstile, TURNSTILE_ERROR } from "./turnstile";
import { allowByEdgeRate } from "@/lib/edge-rate";
import { checkSampleRequest, newMailConsent, withConsentRecord } from "./sample-request";

const inputSchema = z.object({
  type: z.enum(CONTACT_TYPES),
  // 匿名送信を許可するため、どちらも任意（未入力可）。email は入力された
  // 場合のみ形式チェックする — 空文字は z.string().email() 単体では弾けない
  // ため、空文字を許可した上で非空時だけ正規表現で検証する。
  name: z.string().trim().max(80).optional().default(""),
  email: z
    .string()
    .trim()
    .max(120)
    .optional()
    .default("")
    .refine((v) => v === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), {
      message: "メールアドレスの形式が正しくありません",
    }),
  company: z.string().trim().max(120).optional().default(""),
  phone: z.string().trim().max(40).optional().default(""),
  url: z.string().trim().max(300).optional().default(""),
  environment: z.string().trim().max(200).optional().default(""),
  area: z.string().trim().max(120).optional().default(""),
  propertyName: z.string().trim().max(120).optional().default(""),
  address: z.string().trim().max(200).optional().default(""),
  message: z.string().trim().min(1, "お問い合わせ内容を入力してください").max(4000),
});

// 掲載依頼(listing)とスキャン依頼(scan)は担当者へ連絡が取れないと見積・日程を
// 返せないため、ご担当者名・メールアドレスを必須にする（他 type は匿名送信を維持）。
// ⚠ フォーム側 contact-form.tsx の needsReply と必ず対にすること。
const requiredContactSchema = inputSchema
  .extend({
    name: z.string().trim().min(1, "ご担当者名を入力してください").max(80),
    email: z
      .string()
      .trim()
      .min(1, "メールアドレスを入力してください")
      .max(120)
      .refine((v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), {
        message: "メールアドレスの形式が正しくありません",
      }),
  });

export type ContactState =
  /** hasEmail: 返信先メールが入力されていたか。完了画面の文言分岐に使う。
   *  ⚠ クライアントで emailRef.current を読んで判定していたが、レンダー中に
   *     ref を読むのは不正（コミット前の値を見る可能性がある）。受け取った
   *     サーバー側が事実を返す形にした。 */
  | { ok: true; hasEmail: boolean }
  | { ok: false; error: string }
  | undefined;

/**
 * /contact/[type] の各フォームから送信される一般お問い合わせ。
 * 既存の物件問い合わせ（inquiry-actions.ts）と同じ3層スパム対策を再利用する。
 * 認証不要（公開フォーム）。
 */
export async function submitContactRequestAction(
  _prev: ContactState,
  formData: FormData,
): Promise<ContactState> {
  if (isHoneypotTripped(formData.get(HONEYPOT_FIELD))) {
    return { ok: true, hasEmail: false };
  }
  const timing = checkTiming(formData.get(RENDERED_AT_FIELD));
  if (timing === "too-fast") {
    return { ok: true, hasEmail: false };
  }
  if (timing === "stale") {
    return {
      ok: false,
      error: "フォームの有効期限が切れました。ページを再読み込みのうえ再度お試しください。",
    };
  }

  // type ごとにフォームへ出していないフィールドは要素自体がDOMに無いため、
  // formData.get() が null を返す（未入力の空文字とは別扱い）。z.string() は
  // null を受け付けないので、ここで空文字に正規化してから渡す。
  const str = (key: string) => formData.get(key)?.toString() ?? "";
  const raw = {
    type: str("type"),
    name: str("name"),
    email: str("email"),
    company: str("company"),
    phone: str("phone"),
    url: str("url"),
    environment: str("environment"),
    area: str("area"),
    propertyName: str("propertyName"),
    address: str("address"),
    message: str("message"),
  };
  // 掲載依頼を「エディターからの公開申請」として送る場合に付く物件ID。
  // ⚠ 値は信用しない。所有者かどうかは下の requestPublishAction 側で検証する
  //    （assertPropertyAccess が他人の物件を弾く）。
  const propertyId = str("propertyId").trim();
  // スキャン依頼は概算シミュレーターの選択内容を本文の先頭に付ける。
  // ⚠ クライアント由来の文字列なので、長さを切って本文と同じ扱いにする
  //    （HTMLは email.ts 側で esc される）。本文が空でも選択内容だけの
  //    問い合わせにはしない（何をしたいのかが分からないため message は必須のまま）。
  const estimate = str("estimate").trim().slice(0, 800);
  if (raw.type === "scan" && estimate && raw.message) {
    // 合計は本文の上限(4000)に収める。付加分のせいで利用者の入力が
    // 「長すぎます」で弾かれるのを避ける。
    raw.message = `${estimate}\n\n${raw.message}`.slice(0, 4000);
  }
  // サンプルデータの申請は、会社名・会社サイト・目的・2つの同意（利用条件／案内メール）が必須。
  const sample =
    raw.type === "sample"
      ? checkSampleRequest({ ...raw, termsConsent: str("termsConsent"), mailConsent: str("mailConsent") })
      : null;
  if (sample && !sample.ok) return sample;
  if (sample) raw.url = sample.url;
  const parsed =
    raw.type === "listing" || raw.type === "scan" || raw.type === "vfx" || raw.type === "sample"
      ? requiredContactSchema.safeParse(raw)
      : inputSchema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0]?.message ?? "入力内容をご確認ください。";
    return { ok: false, error: first };
  }
  const d = parsed.data;

  let source = "";
  let ip = "";
  try {
    const h = await headers();
    ip = h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
    const { userId } = await auth();
    source = userId ? `u:${userId}` : ip;
  } catch {
    // ヘッダ/認証が取れない環境（ローカル等）はレート制限をスキップ。
  }
  // Cloudflare Turnstile（2026-10-07）。人間でも失敗し得るので静かに捨てずにエラーを返す。
  if (!(await verifyTurnstile(str("cf-turnstile-response"), ip))) {
    return { ok: false, error: TURNSTILE_ERROR };
  }
  if (!allowByRate(source, `contact:${d.type}`) || !(await allowByEdgeRate("RL_FORMS", source, "contact"))) {
    return {
      ok: false,
      error: "短時間に送信が集中しています。しばらく時間をおいて再度お試しください。",
    };
  }

  const typeLabel = CONTACT_TYPE_LABEL[d.type as ContactType];
  const id = randomUUID();

  // 本文で分かる詐欺・売り込み（なりすましドメイン、英語の SEO 売り込み等）。
  // 送信者には成功を返し、運営へのメール・通知は出さない。記録はアーカイブで残す（誤判定の確認用）。
  // ⚠ 判定は利用者が書いた文だけで行う。同意の記録は日本語なので、足したあとに見ると
  //   英語の売り込みの判定（日本語を含まない本文が対象）が効かなくなる。
  const spam = spamReason({ email: d.email, message: d.message });
  const now = new Date();
  const message = sample ? withConsentRecord(d.message, sample, now) : d.message;
  const mailConsent = sample ? newMailConsent(sample.mailLang, now, randomUUID()) : null;
  if (spam) {
    try {
      await contactRequestRepo.upsert({
        id, type: d.type, name: d.name, email: d.email, company: d.company, phone: d.phone, url: d.url,
        environment: d.environment, area: d.area, propertyName: d.propertyName, address: d.address,
        publicUrl: "", message, mailConsent, attachments: [], forwardedTo: `spam:${spam}`, emailed: false,
        reply: "", repliedAt: null, replyEmailed: false, status: "archived", createdAt: new Date().toISOString(),
      });
    } catch {
      // 記録に失敗しても送信者には同じ応答を返す
    }
    return { ok: true, hasEmail: d.email !== "" };
  }

  // ⚠ 画像添付はバグ報告専用の入口だった。バグ報告の受付を終了したので
  //    添付の受け取りも撤去した（2026-07-29）。保存済みレコードの
  //    attachments はそのまま残り、管理画面では従来どおり表示される。
  const attachments: string[] = [];

  const emailed = await notifyGeneralContact({
    typeLabel,
    name: d.name,
    email: d.email,
    company: d.company,
    phone: d.phone,
    url: d.url,
    urlLabel: sample ? "会社のWebサイト" : undefined,
    environment: d.environment,
    area: d.area,
    propertyName: d.propertyName,
    address: d.address,
    message,
    attachments,
  });

  try {
    await contactRequestRepo.upsert({
      id,
      type: d.type,
      name: d.name,
      email: d.email,
      company: d.company,
      phone: d.phone,
      url: d.url,
      environment: d.environment,
      area: d.area,
      propertyName: d.propertyName,
      address: d.address,
      // ⚠ フォームから来た値は使わない。読み取り専用欄でも改竄できるので、
      //    所有者検証を通った propertyId から必ずサーバー側で組み立てる。
      publicUrl: propertyId ? propertyPublicUrl(propertyId) : "",
      message,
      mailConsent,
      attachments,
      forwardedTo: emailed ? "operator" : "",
      emailed,
      reply: "",
      repliedAt: null,
      replyEmailed: false,
      status: "new",
      createdAt: new Date().toISOString(),
    });
  } catch {
    if (!emailed) {
      return {
        ok: false,
        error: "送信に失敗しました。お手数ですが時間をおいて再度お試しください。",
      };
    }
  }

  // 全adminへアプリ内通知（メール転送はRESEND未設定だと届かないため、
  // 気づける経路をもう1本置く）。通知失敗で公開フォームは落とさない。
  try {
    const admins = (await userRepo.list()).filter((u) => u.role === "admin");
    for (const a of admins) {
      await createNotification({
        userId: a.id,
        type: "contact_request",
        title: `【${typeLabel}】新しいお問い合わせが届きました`,
        body: `${d.name || "匿名"} さん: ${d.message.slice(0, 120)}`,
        link: `/admin/contact-requests#${id}`,
      });
    }
  } catch (e) {
    console.error("[contact] admin通知の作成に失敗（送信処理は継続）:", e);
  }

  // エディターから「公開を申請」で来た場合は、フォーム送信をもって申請確定とする。
  // ボタンを押しただけでは申請にならない（押して離脱した人が「申請したつもり」に
  // なるのを防ぐ）。所有者以外の propertyId は requestPublishAction が弾く。
  if (propertyId && d.type === "listing") {
    try {
      await requestPublishAction(propertyId);
    } catch (e) {
      // 申請に失敗しても問い合わせ自体は成立させる（運営には内容が届いている）。
      console.error("[contact] 公開申請の連動に失敗:", e);
    }
  }

  return { ok: true, hasEmail: !!d.email?.trim() };
}
