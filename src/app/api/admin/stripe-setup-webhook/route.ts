import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/dal";
import { stripeEnabled, getStripe, appUrl } from "@/lib/stripe";
import { storeWebhookSecret } from "@/lib/stripe-webhook-secret";
import type Stripe from "stripe";

export const runtime = "nodejs";

// このアプリの webhook ハンドラが実際に処理するイベント（route.ts と一致させる）。
const EVENTS: Stripe.WebhookEndpointCreateParams.EnabledEvent[] = [
  "checkout.session.completed",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.paid",
  "charge.refunded",
  "charge.dispute.created",
];

const ENDPOINT_URL = appUrl("/api/stripe/webhook");

/**
 * 管理者専用: Stripe に webhook エンドポイントをプログラムで登録する。
 * - 使う鍵は Worker シークレットの STRIPE_SECRET_KEY なので、登録先の環境
 *   （本番アカウントのテストモード / 本番モード）が鍵と自動的に一致する。
 *   ダッシュボードで環境を探して間違える事故を防ぐ。
 * - 新規作成時のみ Stripe が署名シークレット（whsec_…）を返す。これを
 *   `wrangler secret put STRIPE_WEBHOOK_SECRET` で投入する（値は管理画面にのみ表示）。
 * - 既に同URLのエンドポイントがある場合、Stripe は whsec を再取得させないため、
 *   ?rotate=1 で削除→再作成し、新しい whsec を発行する。
 */
export async function POST(req: Request) {
  await requireAdmin();
  if (!stripeEnabled()) {
    return NextResponse.json({ ok: false, error: "STRIPE_SECRET_KEY 未設定" }, { status: 503 });
  }
  const stripe = getStripe();
  const rotate = new URL(req.url).searchParams.get("rotate") === "1";

  try {
    const existing = await stripe.webhookEndpoints.list({ limit: 100 });
    const match = existing.data.find((e) => e.url === ENDPOINT_URL) ?? null;

    if (match && !rotate) {
      // 購読イベントが足りなければ足す（署名シークレットは変わらない）。2026-12-17 返金・チャージバック追加。
      const missing = EVENTS.filter((e) => !match.enabled_events.includes(e) && !match.enabled_events.includes("*"));
      if (missing.length) {
        const updated = await stripe.webhookEndpoints.update(match.id, {
          enabled_events: [...new Set([...match.enabled_events, ...EVENTS])] as Stripe.WebhookEndpointUpdateParams.EnabledEvent[],
        });
        return NextResponse.json({ ok: true, exists: true, updated: true, id: updated.id, url: updated.url, events: updated.enabled_events });
      }
      return NextResponse.json({
        ok: true,
        exists: true,
        id: match.id,
        url: match.url,
        events: match.enabled_events,
        message:
          "同じURLのWebhookが既に存在します。署名シークレット(whsec)を再発行するには rotate=1 を付けて実行してください。",
      });
    }

    if (match && rotate) {
      await stripe.webhookEndpoints.del(match.id);
    }

    const created = await stripe.webhookEndpoints.create({
      url: ENDPOINT_URL,
      enabled_events: EVENTS,
      description: "Locahun3D online — subscription & data-sale events",
    });

    return NextResponse.json({
      ok: true,
      created: true,
      rotated: !!(match && rotate),
      id: created.id,
      url: created.url,
      events: created.enabled_events,
      // whsec_… は作成時のみ取得可能。画面には出さず、サーバー側（KV）に保存して webhook の検証に使う。
      secretStored: created.secret ? await storeWebhookSecret(created.secret) : false,
    });
  } catch (e: unknown) {
    const err = e as Stripe.StripeRawError;
    return NextResponse.json(
      { ok: false, error: err?.message || String(e) },
      { status: 500 },
    );
  }
}

/** 管理者専用: 登録済み webhook の一覧（署名鍵は返さない）。重複登録の確認用。 */
export async function GET() {
  await requireAdmin();
  if (!stripeEnabled()) {
    return NextResponse.json({ ok: false, error: "STRIPE_SECRET_KEY 未設定" }, { status: 503 });
  }
  const list = await getStripe().webhookEndpoints.list({ limit: 100 });
  return NextResponse.json({
    ok: true,
    expectedUrl: ENDPOINT_URL,
    endpoints: list.data.map((e) => ({
      id: e.id, url: e.url, status: e.status, created: e.created,
      events: e.enabled_events, description: e.description,
    })),
  });
}

/** 管理者専用: ?id=we_… の webhook を削除（重複を片付ける用）。 */
export async function DELETE(req: Request) {
  await requireAdmin();
  if (!stripeEnabled()) {
    return NextResponse.json({ ok: false, error: "STRIPE_SECRET_KEY 未設定" }, { status: 503 });
  }
  const id = new URL(req.url).searchParams.get("id") || "";
  if (!/^we_[A-Za-z0-9]+$/.test(id)) {
    return NextResponse.json({ ok: false, error: "id が不正" }, { status: 400 });
  }
  const r = await getStripe().webhookEndpoints.del(id);
  return NextResponse.json({ ok: true, id: r.id, deleted: r.deleted });
}
