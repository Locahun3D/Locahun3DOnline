import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { safeWriteFile, canAccessLocalFs } from "./fs-safe";
import { getD1, d1GetData, d1ListData, d1Upsert, d1Delete } from "./d1";
import { z } from "zod";
import { mailRecipients } from "./sample-request";

/**
 * サイト全体向けの一般お問い合わせ（/contact）。物件に紐付く既存の
 * inquiries（スタジオへの問い合わせ）とは別モデル — propertyId を持たず、
 * 運営（operatorAddress）へ転送する。
 */
/**
 * 今受け付けている窓口。ここに無い種別は新規に選べない。
 * ⚠ 過去に受け付けていた種別は LEGACY_CONTACT_TYPES に残すこと。
 *   読み出しは safeParse なので、enum から外すと**保存済みの問い合わせが
 *   管理画面から黙って消える**（履歴の消失＝復旧不能）。
 */
export const CONTACT_TYPES = ["request", "listing", "license", "scan", "vfx", "sample"] as const;
/** 受付終了したが、保存済みレコードのために型として残す種別。 */
export const LEGACY_CONTACT_TYPES = ["bug", "general"] as const;
export type ContactType = (typeof CONTACT_TYPES)[number] | (typeof LEGACY_CONTACT_TYPES)[number];

export const CONTACT_TYPE_LABEL: Record<ContactType, string> = {
  // 受付終了（2026-07-29）。ラベルは過去レコードの表示に必要なので残す。
  bug: "バグ報告（受付終了）",
  // 受付終了（2026-07-30）。内容別の窓口に寄せたため汎用窓口は畳んだ。
  general: "ご相談（受付終了）",
  request: "ほしい物件追加",
  listing: "掲載依頼",
  // データの再配布・AI学習利用・API/データ連携などの個別相談窓口。禁止ではなく
  // 「案件による」ため、既存の一般問い合わせ(general)とは分けて受け付ける
  // （2026-07-23新設）。
  license: "データ利用・提携のご相談",
  // 撮影・映像制作のためのロケ地/施設スキャンの依頼窓口（2026-08-16新設）。
  // /contact/scan に概算シミュレーターを併設し、選択内容を本文へ添えて届く。
  // ⚠ 表記は本人指示どおり「制作側」。社内の他所は「制作」表記が多いので、
  //   統一するかどうかは本人確認事項（勝手に直さない）。
  scan: "制作側スキャン依頼",
  // VFX LINE（/data?line=vfx）の相談ボタンの行き先（2026-12-22 本人指示「メールフォームに飛ぶように」）。
  vfx: "VFXアセット制作のご相談",
  // 渋谷サンプルの申請（2026-12-30 本人指示）。入口は /data?line=vfx の枠。1件ずつ確認してメールで渡す。
  sample: "渋谷サンプルの申請",
};

export const contactStatusSchema = z.enum(["new", "read", "archived"]);
export type ContactStatus = z.infer<typeof contactStatusSchema>;

export const contactRequestSchema = z.object({
  id: z.string(),
  // 保存済みの旧種別も読めるように、受付終了分を含めて許可する。
  type: z.enum([...CONTACT_TYPES, ...LEGACY_CONTACT_TYPES]),
  name: z.string().max(80).default(""),
  email: z.string().max(120).default(""),
  company: z.string().max(120).default(""), // listing: 会社名・オーナー名
  phone: z.string().max(40).default(""), // listing: 電話番号（任意）
  url: z.string().max(300).default(""), // bug: 発生ページURL
  environment: z.string().max(200).default(""), // bug: ご利用環境（自動入力・任意）
  area: z.string().max(120).default(""), // request: 希望エリア
  propertyName: z.string().max(120).default(""), // listing: 物件名
  address: z.string().max(200).default(""), // listing: 所在地
  // listing(公開申請): 公開URL。フォームの値ではなく propertyId からサーバーで導出する。
  publicUrl: z.string().max(200).default(""),
  message: z.string().max(4000).default(""), // 全type共通の本文
  attachments: z.array(z.string().max(300)).max(3).default([]), // bug: 添付画像URL
  forwardedTo: z.string().max(120).default(""),
  emailed: z.boolean().default(false),
  // 運営からの返信（inquiries と同じ単一返信モデル。再返信は上書き）
  reply: z.string().max(4000).default(""),
  repliedAt: z.string().nullable().default(null),
  replyEmailed: z.boolean().default(false),
  status: contactStatusSchema.default("new"),
  createdAt: z.string().default(() => new Date().toISOString()),
  // sample: 案内メールの同意の記録（型と意味は lib/sample-request.ts の MailConsent）。
  mailConsent: z
    .object({
      agreed: z.boolean(),
      at: z.string(),
      version: z.string(),
      text: z.string(),
      token: z.string(),
      stoppedAt: z.string().nullable(),
    })
    .nullable()
    .default(null),
});

export type ContactRequest = z.infer<typeof contactRequestSchema>;

const DATA_FILE = path.join(process.cwd(), "data", "contact-requests.json");
const TABLE = "contact_requests";

interface StoreShape {
  version: 1;
  requests: ContactRequest[];
}

/**
 * 読み出し時に必ずスキーマを通して欠損フィールドを既定値で埋める。
 * 保存後にスキーマへ列を足すと、旧レコードには新列が無く
 * `c.attachments.length` 等で一覧ページごと500になる（実害あり）。
 */
function normalize(rows: unknown[]): ContactRequest[] {
  const out: ContactRequest[] = [];
  for (const r of rows) {
    const p = contactRequestSchema.safeParse(r);
    if (p.success) out.push(p.data);
    else console.error("[contact-requests] 不正レコードをスキップ:", p.error.issues[0]);
  }
  return out;
}

async function fileReadAll(): Promise<ContactRequest[]> {
  try {
    const raw = await fs.readFile(DATA_FILE, "utf8");
    const s = JSON.parse(raw) as StoreShape;
    return normalize(s.requests ?? []);
  } catch {
    return [];
  }
}

async function fileWriteAll(requests: ContactRequest[]): Promise<void> {
  await safeWriteFile(DATA_FILE, JSON.stringify({ version: 1, requests }, null, 2));
}

function contactCols(c: ContactRequest): Record<string, string | number | null> {
  return {
    id: c.id,
    type: c.type,
    status: c.status,
    created_at: c.createdAt,
  };
}

export const contactRequestRepo = {
  async list(opts?: { type?: ContactType; status?: ContactStatus }): Promise<ContactRequest[]> {
    let out: ContactRequest[];
    if (canAccessLocalFs()) {
      out = await fileReadAll();
    } else {
      const db = await getD1();
      if (!db) return [];
      out = normalize(await d1ListData<ContactRequest>(db, TABLE));
    }
    if (opts?.type) out = out.filter((c) => c.type === opts.type);
    if (opts?.status) out = out.filter((c) => c.status === opts.status);
    return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async get(id: string): Promise<ContactRequest | null> {
    if (canAccessLocalFs()) {
      const all = await fileReadAll();
      return all.find((c) => c.id === id) ?? null;
    }
    const db = await getD1();
    if (!db) return null;
    const row = await d1GetData<ContactRequest>(db, TABLE, "id", id);
    return row ? (normalize([row])[0] ?? null) : null;
  },

  async upsert(c: ContactRequest): Promise<ContactRequest> {
    const validated = contactRequestSchema.parse(c);
    if (canAccessLocalFs()) {
      const all = await fileReadAll();
      const idx = all.findIndex((x) => x.id === validated.id);
      if (idx >= 0) all[idx] = validated;
      else all.push(validated);
      await fileWriteAll(all);
      return validated;
    }
    const db = await getD1();
    if (!db) throw new Error("お問い合わせの保存先 (D1) が利用できません");
    await d1Upsert(db, TABLE, "id", contactCols(validated), validated);
    return validated;
  },

  /** 案内メールを止める。そのアドレスの、これまでの同意すべてに停止の印を付ける。止めた件数を返す。 */
  async stopMail(email: string): Promise<number> {
    const key = email.trim().toLowerCase();
    const targets = (await this.list({ type: "sample" })).filter(
      (c) => c.email.trim().toLowerCase() === key && c.mailConsent && !c.mailConsent.stoppedAt,
    );
    const stoppedAt = new Date().toISOString();
    for (const c of targets) {
      await this.upsert({ ...c, mailConsent: { ...c.mailConsent!, stoppedAt } });
    }
    return targets.length;
  },

  /** 案内メールを送ってよいアドレス（重複・配信停止・迷惑判定を除く）。 */
  async mailRecipients(): Promise<string[]> {
    return mailRecipients(await this.list({ type: "sample" }));
  },

  async remove(id: string): Promise<void> {
    if (canAccessLocalFs()) {
      const all = await fileReadAll();
      await fileWriteAll(all.filter((c) => c.id !== id));
      return;
    }
    const db = await getD1();
    if (db) await d1Delete(db, TABLE, "id", id);
  },
};
