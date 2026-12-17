import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/dal";
import { repo as propertyRepo } from "@/lib/store";
import { canViewBackyard, canViewConfidential, canViewNdaOnly, totalTokens, isStudioPurchaseRestricted } from "@/lib/account-schema";
import { ownsProperty } from "@/lib/listing-funnel";
import { userRepo } from "@/lib/users";
import {
  viewUnlockRepo,
  unlockId,
  oneYearFrom,
} from "@/lib/view-unlocks";
import { getSettings } from "@/lib/site-settings";
import { VIEWING_IS_FREE } from "@/lib/view-pricing";
import { isFreePeriodActive } from "@/lib/settings-schema";
import { presignViewerAsset, presignConfigured } from "@/lib/r2-presign";
import { allowAssetDownload } from "@/lib/asset-rate-limit";
import { propertyPreviewRepo, isPreviewExpired } from "@/lib/property-previews";
import { propertyEmbedRepo } from "@/lib/property-embeds";
import { viewerShareRepo, isViewerShareExpired } from "@/lib/viewer-shares";

export const runtime = "nodejs";

/**
 * 署名URLの有効期限。実ダウンロードは R2 に直接飛びアプリコードを経由しないため、
 * 発行したURLはこの秒数の間は誰でも(URLを知っていれば)再利用できてしまう。
 * 以前は 3600 (1時間) だったが、流出/転用の窓を絞るため短縮。ビューアーは
 * 1回の視聴セッションで発行された1つの署名URLを使い回すので、極端に短くすると
 * 大容量シーンの読み込み中に失効し得る — 実測の初回ロード(数秒〜十数秒)に対して
 * 十分な余裕を残しつつ、放置後の再利用は防げる値としている。
 */
const PRESIGN_TTL_SECONDS = 900;

/** 保存済みURL（公開r2.dev / 相対 /uploads / /api/r2 ...）から R2 オブジェクトキーを導く。 */
function toR2Key(url: string): string | null {
  if (!url) return null;
  let path = url;
  if (/^https?:\/\//.test(url)) {
    try {
      path = new URL(url).pathname;
    } catch {
      return null;
    }
  }
  path = path.replace(/^\/+/, "").replace(/^api\/r2\//, "");
  return path || null;
}

/**
 * 視聴用3DGSアセットの署名付きGET URLを発行する。
 * - 認証＋閲覧資格（管理者/有料/限定無料期間 ＋ アイテムのアクセスレベル）を判定。
 * - 資格があり、かつ key が「公開中物件の splatItem.splatUrl」に一致する場合のみ署名。
 *   任意キーの署名は拒否（情報漏えい防止）。
 */
export async function GET(req: Request) {
  try {
    const rawKey = new URL(req.url).searchParams.get("key") || "";
    const key = toR2Key(rawKey);
    if (!key) {
      return NextResponse.json({ error: "bad key" }, { status: 400 });
    }
    if (!presignConfigured()) {
      return NextResponse.json({ error: "signing not configured" }, { status: 503 });
    }

    // key -> 物件/シーンの照合は認証前に行う（プレビュートークン検証にも使うため）。
    // list() は draft/archived 含む全物件を返すので、公開前物件の splat も照合できる。
    const props = await propertyRepo.list();
    let matchedItem: (typeof props)[number]["splatItems"][number] | null = null;
    let matchedProperty: (typeof props)[number] | null = null;
    let matchedIndex = -1;
    for (const p of props) {
      for (let i = 0; i < p.splatItems.length; i++) {
        const item = p.splatItems[i];
        if (item.splatUrl && toR2Key(item.splatUrl) === key) {
          matchedItem = item;
          matchedProperty = p;
          matchedIndex = i;
          break;
        }
      }
      if (matchedItem) break;
    }
    if (!matchedItem || !matchedProperty) {
      return NextResponse.json({ error: "視聴対象が見つかりません" }, { status: 404 });
    }
    // 参照保存（編集後の小さい .zip）のシーンは、元の RAD の署名URLも一緒に返す（2026-09-21）。
    // ビューアーはそれを段階読み込みするので、編集後も読み込みが速いまま。返すのはこのシーン自身の streamUrl だけ。
    // 参照保存のシーン（編集後の小さい .zip）は、本体を別ファイルから段階読み込みする。
    // ⚠ 2026-09-21 本番で判明: ここで元ファイルの**署名付きURL**を渡すと、元が ZIP のときに
    //    中の .rad ではなく ZIP 全体を指してしまい、ビューアーは「本体なし」で真っ白になる。
    //    ZIP の中の位置を割り出せるのはサーバーだけなので、同一オリジンの
    //    /api/viewer-stream/<キー>?ref=stream を渡す（そこが中の .rad の範囲だけを返す）。
    //    このURLは視聴を許したのと同じ根拠（トークン、または会員資格）で通す必要があるため、
    //    許可に使ったトークンをそのまま引き継ぐ。
    const streamFor = (token?: { name: string; value: string }) => {
      if (!matchedItem?.streamUrl) return null;
      const key = toR2Key(matchedItem.splatUrl);
      if (!key) return null;
      const qs = new URLSearchParams({ ref: "stream" });
      if (token) qs.set(token.name, token.value);
      return `/api/viewer-stream/${key}?${qs}`;
    };
    const withStream = async (url: string, token?: { name: string; value: string }) => {
      const streamUrl = streamFor(token);
      return streamUrl ? { url, streamUrl } : { url };
    };

    /* ── 限定プレビュートークン経路（ログイン不要） ───────────────────
     * 先方スタジオへの共有URL(/preview/[token])からの視聴。トークンが有効
     * （存在・未期限切れ・その物件を指す）なら、認証・アクセスレベル・トークン
     * 消費ゲートをすべて外して署名URLを発行する。トークンは物件1件に紐づくため、
     * 他物件の splat キーには使えない（propertyId 一致を必須にする）。無効な
     * トークンは黙って通常の認証経路へフォールバック（情報を漏らさない）。 */
    const previewTokenParam = new URL(req.url).searchParams.get("preview") || "";
    if (previewTokenParam) {
      const preview = await propertyPreviewRepo.get(previewTokenParam);
      if (
        preview &&
        !isPreviewExpired(preview) &&
        preview.propertyId === matchedProperty.id &&
        // 2026-12-09 M3: 制限付き／NDA限定はプレビューURLでも出さない（URL転送で第三者に渡るため）。
        matchedItem.accessLevel !== "restricted" &&
        matchedItem.accessLevel !== "nda_only"
      ) {
        // 連続発行のレート制限はトークンをキーにして適用（userId の代わり）。
        if (!allowAssetDownload(`preview:${previewTokenParam}`, key)) {
          return NextResponse.json({ error: "rate_limited" }, { status: 429 });
        }
        const signedPreview = await presignViewerAsset(key, PRESIGN_TTL_SECONDS);
        if (!signedPreview) {
          return NextResponse.json({ error: "署名に失敗しました" }, { status: 500 });
        }
        return NextResponse.json(
          await withStream(signedPreview, { name: "preview", value: previewTokenParam }),
          { headers: { "Cache-Control": "no-store" } },
        );
      }
      // 無効なプレビュートークン → 通常の認証経路へ（下へフォールスルー）。
    }

    /* ── 埋め込みトークン経路（ログイン不要・期限なし） ────────────────
     * 掲載者サイトに貼られた iframe (/embed/[token]) からの視聴。
     * preview と同じくゲートを全て外すが、こちらは期限を持たない代わりに
     * enabled フラグで掲載者が停止できる（DECISION_LOG D-008）。
     * 訪問者に課金しないのは意図的 — この商品の課金相手は掲載者であり、
     * 埋め込みの閲覧者ではない。propertyId 一致は preview と同様に必須。 */
    const embedTokenParam = new URL(req.url).searchParams.get("embed") || "";
    if (embedTokenParam) {
      const embed = await propertyEmbedRepo.get(embedTokenParam);
      // 2026-10-08: 公開中の物件だけ（埋め込みページ側と同じ条件。利用規約 第7条5項）。
      if (
        embed &&
        embed.enabled &&
        embed.propertyId === matchedProperty.id &&
        matchedProperty.status === "published" &&
        matchedProperty.visibility !== "confidential" && // 12/17 認可監査 R2-3
        // 2026-12-09 M3: 制限付き／NDA限定のシーンは埋め込みでも出さない（通常経路の判定へ回す）。
        matchedItem.accessLevel !== "restricted" &&
        matchedItem.accessLevel !== "nda_only"
      ) {
        if (!allowAssetDownload(`embed:${embedTokenParam}`, key)) {
          return NextResponse.json({ error: "rate_limited" }, { status: 429 });
        }
        const signedEmbed = await presignViewerAsset(key, PRESIGN_TTL_SECONDS);
        if (!signedEmbed) {
          return NextResponse.json({ error: "署名に失敗しました" }, { status: 500 });
        }
        return NextResponse.json(
          await withStream(signedEmbed, { name: "embed", value: embedTokenParam }),
          { headers: { "Cache-Control": "no-store" } },
        );
      }
      // 無効・停止中の埋め込みトークン → 通常の認証経路へフォールスルー。
    }

    /* ── ビューアー共有URL経路（ログイン不要・2週間） ────────────────────
     * Team プランの利用者が /api/viewer-share で発行した /share/[token] からの視聴。
     * トークンは 1シーンに紐づく（asset_key 完全一致が必須）。制限付き／NDA 限定は発行時に弾いているが、
     * 後から設定が変わった場合に備えてここでも通さない。 */
    const shareTokenParam = new URL(req.url).searchParams.get("share") || "";
    if (shareTokenParam) {
      const share = await viewerShareRepo.get(shareTokenParam);
      if (
        share &&
        !isViewerShareExpired(share) &&
        share.assetKey === key &&
        share.propertyId === matchedProperty.id &&
        // 公開停止・アーカイブ後は共有リンクでも出さない（監査 S5/B4）。
        matchedProperty.status === "published" &&
        matchedProperty.visibility !== "confidential" &&
        matchedItem.accessLevel !== "restricted" &&
        matchedItem.accessLevel !== "nda_only"
      ) {
        if (!allowAssetDownload(`share:${shareTokenParam}`, key)) {
          return NextResponse.json({ error: "rate_limited" }, { status: 429 });
        }
        const signedShare = await presignViewerAsset(key, PRESIGN_TTL_SECONDS);
        if (!signedShare) {
          return NextResponse.json({ error: "署名に失敗しました" }, { status: 500 });
        }
        return NextResponse.json(await withStream(signedShare, { name: "share", value: shareTokenParam }), { headers: { "Cache-Control": "no-store" } });
      }
      // 無効・期限切れの共有トークン → 通常の認証経路へフォールスルー。
    }

    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "ログインが必要です" }, { status: 401 });
    }

    const settings = await getSettings();
    const freeAccess = isFreePeriodActive(settings.freePeriod, new Date().toISOString());
    // 閲覧ゲートはプラン階層ではなくトークン保有量そのもの。フリープランでも
    // サインインしてさえいれば試行でき、下のトークン消費ゲートで実際の可否が
    // 決まる（残高不足なら 402）。プラン階層で差が出るのは月額料金とトークン
    // 付与量、および Team の NDA/制限あり閲覧バイパスのみ。

    // 2026-12-16: 公開中でない物件（下書き・アーカイブ）は、管理者と持ち主だけ。
    // 以前はログインさえしていれば、アーカイブ済み（掲載をやめた）物件の元データも署名URLで取れた。
    if (matchedProperty.status !== "published" && user.role !== "admin" &&
        !ownsProperty(user, { id: matchedProperty.id, ownerId: matchedProperty.ownerId })) {
      return NextResponse.json({ error: "公開されていないデータです" }, { status: 404 });
    }
    // 機密物件（visibility=confidential）は閲覧資格のある人・持ち主だけ（12/17 認可監査 R2-3）。
    if (matchedProperty.visibility === "confidential" && user.role !== "admin" && !canViewConfidential(user) &&
        !ownsProperty(user, { id: matchedProperty.id, ownerId: matchedProperty.ownerId })) {
      return NextResponse.json({ error: "機密物件のデータです" }, { status: 403 });
    }
    if (matchedItem.accessLevel === "restricted" && !canViewBackyard(user)) {
      return NextResponse.json({ error: "制限付きデータです" }, { status: 403 });
    }
    if (matchedItem.accessLevel === "nda_only" && !canViewNdaOnly(user)) {
      return NextResponse.json({ error: "NDA限定データです" }, { status: 403 });
    }

    // 撮影スタジオは自分の物件管理専用アカウント。他物件のウォークスルー視聴
    // （トークン消費）は対象外。自分の物件は下の isOwnStudioProperty で
    // admin と同じ「無料・記録あり」扱いにする（掲載内容の確認に使うため）。
    const isOwnStudioProperty =
      isStudioPurchaseRestricted(user.role) &&
      ownsProperty(user, { id: matchedProperty.id, ownerId: matchedProperty.ownerId });
    if (isStudioPurchaseRestricted(user.role) && !isOwnStudioProperty) {
      return NextResponse.json(
        { error: "撮影スタジオアカウントは他物件の視聴対象外です" },
        { status: 403 },
      );
    }

    /* ── トークン消費ゲート ─────────────────────────────────────────
     * 全プラン共通で「シーン(splatItem)単位」で tokenCost トークンを消費して
     * 視聴をアンロックする（フリープランも含む — 月次付与分等で保有していれば
     * 視聴可）。一度アンロックしたシーンは 1 年間無償で再視聴できる
     * （実装は下の oneYearFrom。view-unlocks.ts の記述とも一致）。
     *
     * 管理者は無条件で視聴でき課金もされないが、「何を見たか」の記録
     * (tokensSpent: 0) は他ユーザーと同じ経路で残す。以前は isAdmin が
     * このブロック自体を丸ごとスキップしていたため、運営が自分の管理者
     * アカウントで動作確認しても /dashboard/unlocked が常に空になり、
     * 「閲覧履歴が正しく動いていない」ように見えていた（実際は記録自体が
     * 一度も作られていなかった）。
     *
     * 限定無料期間中 (freeAccess) は従来どおり記録もしない（キャンペーン中は
     * 全員無条件で無制限視聴のため、履歴に残す意味が薄い）。
     */
    const isAdmin = user.role === "admin";
    // 自分の物件は admin と同じ「無料・記録あり」扱い（掲載内容の確認用）。
    // VIEWING_IS_FREE（2026-11-11〜）: ログインしていれば誰でもポイントを使わずに見られる。
    // 記録は tokensSpent: 0 で残る（下の upsert）。
    const isFreeViewer = isAdmin || isOwnStudioProperty || VIEWING_IS_FREE;
    if (!freeAccess) {
      const propertyId = matchedProperty.id;
      const splatItemIndex = matchedIndex;
      const splatItemId = matchedItem.id;
      const tokenCost = matchedProperty.tokenCost ?? 1;

      // 既に有効なアンロックがあれば課金せずそのまま署名へ（1年間の再視聴無償）。
      // splatItemId（永続識別子）で判定。並び替え前の旧レコード向けに、現在の
      // index ベースの旧キーにもフォールバックする（hasValidUnlock 内部で実施）。
      const alreadyUnlocked = await viewUnlockRepo.hasValidUnlock(
        user.id,
        propertyId,
        splatItemId,
        splatItemIndex,
      );
      if (!alreadyUnlocked) {
        const now = new Date().toISOString();
        const unlock = {
          id: unlockId(user.id, propertyId, splatItemId),
          userId: user.id,
          propertyId,
          splatItemId,
          splatItemIndex,
          tokensSpent: isFreeViewer ? 0 : tokenCost,
          unlockedAt: now,
          expiresAt: oneYearFrom(now),
        };

        if (!isFreeViewer) {
          // 残高の確認と減算は最新行に対する条件付き更新（userRepo.patch = CAS）で1回にまとめる。
          // 以前は「読む→確認→アンロック作成→絶対値で上書き」だったので、別々のシーンへ並行に
          // N 本投げると全部が同じ残高で確認を通り、1回分の支払いで N 件解放できた（監査 MONEY-6）。
          // 消費順は「先に失効するものから」= 利用者にとって最も損の少ない順。
          //   ①tokenBalance  サブスク付与分。毎月満タンに補充される＝使わないと
          //                   翌月に上書きされて消えるので最優先。
          //   ②purchasedTokens 購入分。購入から1年で失効。
          //   ③bonusTokens   貢献特別枠。失効しないので最後。
          // 購入分を①より先に減らすと、補充で消えるはずの無料分を残したまま
          // 有料分から削ることになり、実質的に利用者へ不利益が出る。
          type Balances = { tokenBalance: number; purchasedTokens: number; bonusTokens: number };
          const seen: { short: Balances | null; took: Balances } = {
            short: null,
            took: { tokenBalance: 0, purchasedTokens: 0, bonusTokens: 0 },
          };
          const spent = await userRepo.patch(user.id, (cur) => {
            if (totalTokens(cur) < tokenCost) {
              seen.short = { tokenBalance: cur.tokenBalance, purchasedTokens: cur.purchasedTokens ?? 0, bonusTokens: cur.bonusTokens ?? 0 };
              return cur;
            }
            seen.short = null;
            let remaining = tokenCost;
            const fromBalance = Math.min(cur.tokenBalance, remaining);
            remaining -= fromBalance;
            const fromPurchased = Math.min(cur.purchasedTokens ?? 0, remaining);
            remaining -= fromPurchased;
            const fromBonus = Math.min(cur.bonusTokens ?? 0, remaining);
            remaining -= fromBonus;
            seen.took = { tokenBalance: fromBalance, purchasedTokens: fromPurchased, bonusTokens: fromBonus };
            return {
              ...cur,
              tokenBalance: cur.tokenBalance - fromBalance,
              purchasedTokens: (cur.purchasedTokens ?? 0) - fromPurchased,
              bonusTokens: (cur.bonusTokens ?? 0) - fromBonus,
            };
          });
          if (!spent || seen.short) {
            return NextResponse.json(
              { error: "insufficient_tokens", ...(seen.short ?? { tokenBalance: 0, purchasedTokens: 0, bonusTokens: 0 }), tokenCost },
              { status: 402 },
            );
          }
          const t = seen.took;
          const refund = () =>
            userRepo
              .patch(user.id, (cur) => ({
                ...cur,
                tokenBalance: cur.tokenBalance + t.tokenBalance,
                purchasedTokens: (cur.purchasedTokens ?? 0) + t.purchasedTokens,
                bonusTokens: (cur.bonusTokens ?? 0) + t.bonusTokens,
              }))
              .catch(() => null);
          // 同じシーンへの並行リクエスト（ダブルクリック・再試行）が先にアンロックを作っていたら、
          // こちらの減算は戻す（12/17 レビュー M2: 1件の解放で2回分減っていた）。
          if (await viewUnlockRepo.hasValidUnlock(user.id, propertyId, splatItemId, splatItemIndex).catch(() => false)) {
            await refund();
          } else {
            // 減算が通ってからアンロックを作る。作成に失敗したら減算を戻す（二重課金にしない）。
            try {
              await viewUnlockRepo.upsert(unlock);
            } catch (err) {
              await refund();
              throw err;
            }
          }
        } else {
          await viewUnlockRepo.upsert(unlock);
        }
      }
    }

    // 同一ユーザー×同一アセットへの短時間の連続発行要求を検出してレート制限。
    // 唯一の制御点はここ（この先の実ダウンロードはR2直リンクでアプリを経由しない）。
    if (!isAdmin && !allowAssetDownload(user.id, key)) {
      return NextResponse.json({ error: "rate_limited" }, { status: 429 });
    }

    const signed = await presignViewerAsset(key, PRESIGN_TTL_SECONDS);
    if (!signed) {
      return NextResponse.json({ error: "署名に失敗しました" }, { status: 500 });
    }
    // 2026-11-10 本人指示「無課金ではボタン非表示で、機能使えないようにしたい」: 無料プランの視聴は
    // 見るだけモード（ビューアーの道具のボタンとショートカットを出さない）。管理者・自分の物件は除く。
    const viewOnly = user.plan === "free" && !isFreeViewer;
    return NextResponse.json({ ...(await withStream(signed)), viewOnly }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    // 2026-11-01 セキュリティ監査: 例外の中身（内部のキー・設定）を利用者へ返さない。ログにだけ残す。
    console.error("[viewer-asset]", e);
    return NextResponse.json({ error: "internal" }, { status: 500 });
  }
}
