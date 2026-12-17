/**
 * 2026-11-27〜11-30 の Clerk 開発キー事故の後始末（2026-12-02）。
 *
 * その間に本番 locahun3d.com のログインが Clerk の開発インスタンスで動いていたため、
 * その期間にログイン/登録した人は開発インスタンスの userId で購入・閲覧解放が
 * 記録された。本番キーに戻した後に同じメールでログインすると新しい userId になり、
 * 購入履歴・ダウンロードが見えなくなる（問い合わせ D2CF3780 で発覚）。
 *
 * 新しいアプリ用ユーザーを作った直後に、同じメールで「事故の期間に作られた」別の
 * ユーザー行があれば、その完了済み購入と閲覧解放を新しい userId に付け替える。
 * 期間外の行には触らない（通常の別アカウントを勝手に統合しない）。
 */
import "server-only";
import { getD1 } from "./d1";
import { canAccessLocalFs } from "./fs-safe";

const WINDOW_FROM = "2026-11-27T00:00:00.000Z";
const WINDOW_TO = "2026-11-30T02:10:00.000Z"; // 本番キーへ戻したデプロイ 732b9e9d
/** 引き継ぎの受付終了（監査 MONEY-10、2026-12-17 決定）。これ以降は付け替えない。 */
const ADOPT_UNTIL = "2027-01-31T15:00:00.000Z"; // 2027-02-01 00:00 JST

export async function adoptDevKeyRecords(userId: string, email: string): Promise<number> {
  if (canAccessLocalFs() || !email || email.endsWith("@clerk.local")) return 0;
  if (Date.now() >= Date.parse(ADOPT_UNTIL)) return 0;
  const db = await getD1();
  if (!db) return 0;
  const olds = (
    await db
      .prepare("SELECT id FROM users WHERE email_lower = ? AND id != ? AND created_at >= ? AND created_at <= ?")
      .bind(email.toLowerCase(), userId, WINDOW_FROM, WINDOW_TO)
      .all()
  ).results as { id: string }[];
  let moved = 0;
  for (const { id: oldId } of olds) {
    const r1 = await db
      .prepare(
        `UPDATE purchases SET user_id = ?1, data = json_set(data, '$.userId', ?1)
         WHERE user_id = ?2 AND status = 'completed'
           AND NOT EXISTS (SELECT 1 FROM purchases q WHERE q.user_id = ?1 AND q.status = 'completed'
                           AND q.property_id = purchases.property_id
                           AND IFNULL(q.splat_item_index, -1) = IFNULL(purchases.splat_item_index, -1))`,
      )
      .bind(userId, oldId)
      .run();
    const r2 = await db
      .prepare("UPDATE view_unlocks SET user_id = ?1, data = json_set(data, '$.userId', ?1) WHERE user_id = ?2")
      .bind(userId, oldId)
      .run();
    moved += (r1.meta?.changes ?? 0) + (r2.meta?.changes ?? 0);
  }
  return moved;
}
