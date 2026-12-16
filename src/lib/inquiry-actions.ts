"use server";

import { z } from "zod";
import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { auth } from "@clerk/nextjs/server";
import { repo as propertyRepo } from "./store";
import { inquiryRepo } from "./inquiries";
import { notifyInquiry } from "./email";
import { userRepo } from "./users";
import { createNotification } from "./notifications";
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

const inputSchema = z.object({
  propertyId: z.string().min(1),
  name: z.string().trim().min(1, "お名前を入力してください").max(80),
  company: z.string().trim().max(120).optional().default(""),
  email: z.string().trim().email("メールアドレスの形式が正しくありません").max(120),
  phone: z.string().trim().max(40).optional().default(""),
  purpose: z.string().trim().max(60).optional().default(""),
  preferredDate: z.string().trim().max(20).optional().default(""),
  preferredTime: z.string().trim().max(40).optional().default(""),
  message: z.string().trim().min(1, "お問い合わせ内容を入力してください").max(4000),
});

export type InquiryState =
  | { ok: true }
  | { ok: false; error: string }
  | undefined;

/**
 * 公開フォームからのスタジオ問い合わせを受け、(1) 必ず保存し、(2) 先方メールへ転送する。
 * 認証不要（公開フォーム）。保存が成功すれば lead は失われないので成功扱いにし、
 * メール転送の成否は記録に残す（Resend キー未設定でも UI は成功）。
 */
export async function submitInquiryAction(
  _prev: InquiryState,
  formData: FormData,
): Promise<InquiryState> {
  // ── スパム対策（3層） ──────────────────────────────────────
  // 外部サービス（Turnstile 等）に依存しない自己完結の防御。実データ保存/メール
  // 転送の前で弾く。bot と分かる場合は「静かに成功」を返して再試行/学習を防ぐ。
  //
  // (1) ハニーポット: 人間に見えない隠しフィールドに値があれば bot。
  if (isHoneypotTripped(formData.get(HONEYPOT_FIELD))) {
    return { ok: true };
  }
  // (2) 時間ガード: 開いてから送信までの経過時間で判定。
  const timing = checkTiming(formData.get(RENDERED_AT_FIELD));
  if (timing === "too-fast") {
    return { ok: true }; // bot 疑い、静かに成功
  }
  if (timing === "stale") {
    return {
      ok: false,
      error: "フォームの有効期限が切れました。ページを再読み込みのうえ再度お試しください。",
    };
  }

  const parsed = inputSchema.safeParse({
    propertyId: formData.get("propertyId"),
    name: formData.get("name"),
    company: formData.get("company"),
    email: formData.get("email"),
    phone: formData.get("phone"),
    purpose: formData.get("purpose"),
    preferredDate: formData.get("preferredDate"),
    preferredTime: formData.get("preferredTime"),
    message: formData.get("message"),
  });
  if (!parsed.success) {
    const first = parsed.error.issues[0]?.message ?? "入力内容をご確認ください。";
    return { ok: false, error: first };
  }
  const d = parsed.data;

  const property = await propertyRepo.get(d.propertyId);
  if (!property) {
    return { ok: false, error: "対象のスタジオが見つかりませんでした。" };
  }

  // (3) 送信元レート制限: 同一 IP（サインイン済なら userId 優先）× 同一物件で
  //     直近の件数を上限に抑える。Worker インスタンス内メモリの TTL カウンタ。
  // サインイン済みなら userId を記録内容にも残す（返信をアカウント通知でも
  // 気づけるようにするため。匿名送信は null のまま = メールのみが通知経路）。
  let source = "";
  let ip = "";
  let signedInUserId: string | null = null;
  try {
    const h = await headers();
    ip = h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
    const { userId } = await auth();
    if (userId) {
      source = `u:${userId}`;
      signedInUserId = userId;
    } else {
      source = ip;
    }
  } catch {
    // ヘッダ/認証が取れない環境（ローカル等）はレート制限をスキップ。
  }
  // Cloudflare Turnstile（2026-10-07）。人間でも失敗し得るので静かに捨てずにエラーを返す。
  if (!(await verifyTurnstile(formData.get("cf-turnstile-response")?.toString() ?? "", ip))) {
    return { ok: false, error: TURNSTILE_ERROR };
  }
  if (!allowByRate(source, property.id) || !(await allowByEdgeRate("RL_FORMS", source, "inquiry"))) {
    return {
      ok: false,
      error: "短時間に送信が集中しています。しばらく時間をおいて再度お試しください。",
    };
  }

  // 詐欺・売り込み（なりすましドメイン、英語の SEO 売り込み等）は掲載先スタジオへ転送しない。
  // 送信者には成功を返す（2026-10-07）。
  if (spamReason({ email: d.email, message: d.message })) {
    return { ok: true };
  }

  // 1) 先方メールへ転送（キー未設定なら false）。
  const emailed = await notifyInquiry({
    propertyTitle: property.title,
    // 2026-12-16: 先方へ転送するのは公開中の物件だけ。下書きは運営宛てのみ
    // （スタジオ登録→下書きの連絡先に他人のアドレス→問い合わせ、で当社の差出人から任意の相手へ送れた）。
    studioEmail: property.status === "published" ? property.contactEmail : "",
    name: d.name,
    company: d.company,
    fromEmail: d.email,
    phone: d.phone,
    purpose: d.purpose,
    preferredDate: d.preferredDate,
    preferredTime: d.preferredTime,
    message: d.message,
  });

  const inquiryId = randomUUID();
  // 2) 必ず記録（メール不可でも運営が後から確認できる）。
  try {
    await inquiryRepo.upsert({
      id: inquiryId,
      propertyId: property.id,
      propertyTitle: property.title,
      userId: signedInUserId,
      name: d.name,
      company: d.company,
      email: d.email,
      phone: d.phone,
      purpose: d.purpose,
      preferredDate: d.preferredDate,
      preferredTime: d.preferredTime,
      message: d.message,
      forwardedTo: property.contactEmail,
      emailed,
      status: "new",
      reply: "",
      repliedAt: null,
      createdAt: new Date().toISOString(),
    });
  } catch {
    // 保存に失敗してもメールが飛んでいれば lead は届いている。
    if (!emailed) {
      return {
        ok: false,
        error: "送信に失敗しました。お手数ですが時間をおいて再度お試しください。",
      };
    }
  }

  // 3) 全adminへアプリ内通知（ヘッダーのベルで新着に気づけるように）。
  //    メール転送はRESEND未設定だと届かないため、気づける経路をもう1本置く。
  //    通知作成に失敗しても公開フォームは落とさない。
  try {
    const admins = (await userRepo.list()).filter((u) => u.role === "admin");
    for (const a of admins) {
      await createNotification({
        userId: a.id,
        type: "inquiry_new",
        title: "物件への問い合わせが届きました",
        body: `${d.name || "匿名"} さん（${property.title}）: ${d.message.slice(0, 120)}`,
        link: `/admin/inquiries#${inquiryId}`,
      });
    }
  } catch (e) {
    console.error("[inquiry] admin通知の作成に失敗（送信処理は継続）:", e);
  }

  return { ok: true };
}
