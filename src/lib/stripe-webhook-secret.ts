/**
 * Stripe webhook の署名鍵（whsec_…）をサーバー側だけで持つ（2026-12-17）。
 * 管理画面の「Webhook 登録」で作った鍵を KV に保存し、webhook の検証で使う。
 * 鍵を人や画面に一度も出さずに済む（以前は wrangler secret put で手で入れていた）。
 * Worker シークレット STRIPE_WEBHOOK_SECRET があればそれも試す（両方 OK）。
 */
import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";

const KEY = "stripe:webhook_secret:v1";

interface Kv {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}

async function kv(): Promise<Kv | null> {
  try {
    const { env } = await getCloudflareContext({ async: true });
    const ns = (env as Record<string, unknown>).WORKS_KV as Kv | undefined;
    return ns && typeof ns.get === "function" ? ns : null;
  } catch {
    return null;
  }
}

export async function storeWebhookSecret(secret: string): Promise<boolean> {
  const ns = await kv();
  if (!ns || !/^whsec_/.test(secret)) return false;
  await ns.put(KEY, secret);
  return true;
}

/** 検証に使う鍵の候補（KV 保存分 → Worker シークレットの順、重複なし）。 */
export async function webhookSecrets(): Promise<string[]> {
  const out: string[] = [];
  const ns = await kv();
  const stored = ns ? await ns.get(KEY).catch(() => null) : null;
  if (stored) out.push(stored);
  const env = process.env.STRIPE_WEBHOOK_SECRET;
  if (env && !out.includes(env)) out.push(env);
  return out;
}
