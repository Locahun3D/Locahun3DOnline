"use server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/dal";
import { listWorksSlugs } from "@/lib/works-content";
import {
  getWorksMeta,
  newShareToken,
  setWorksMeta,
  WORKS_STATUSES,
  type WorksMeta,
  type WorksStatus,
} from "@/lib/works-gating";

/**
 * works 記事の公開状態を切り替える（旧 `/api/works` の PUT 相当）。
 * 旧実装と同じ規則:
 *   private にしたら shareToken を発行（既にあれば保つ）
 *   private 以外にしたら shareToken を破棄
 */
export async function setWorksStatusAction(
  slug: string,
  status: WorksStatus,
): Promise<{ ok: true; meta: WorksMeta } | { ok: false }> {
  await requireAdmin();
  if (!isKnownSlug(slug) || !WORKS_STATUSES.includes(status)) return { ok: false };

  const current = await getWorksMeta(slug);
  const next: WorksMeta = {
    status,
    shareToken:
      status === "private" ? (current.shareToken ?? newShareToken()) : null,
  };
  if (!(await setWorksMeta(slug, next))) return { ok: false };
  revalidatePath("/admin/works");
  // KV は書いた直後の読み取りが古い値を返すことがあるので、画面はこの戻り値で更新する。
  return { ok: true, meta: next };
}

/** 共有トークンを作り直す（旧 `/api/works/:slug/regenerate-token` 相当）。 */
export async function regenerateWorksTokenAction(
  slug: string,
): Promise<{ ok: true; meta: WorksMeta } | { ok: false }> {
  await requireAdmin();
  if (!isKnownSlug(slug)) return { ok: false };
  const current = await getWorksMeta(slug);
  if (current.status !== "private") return { ok: false };
  const next: WorksMeta = { status: "private", shareToken: newShareToken() };
  if (!(await setWorksMeta(slug, next))) return { ok: false };
  revalidatePath("/admin/works");
  return { ok: true, meta: next };
}

/** 取り込み済みの記事以外のキーを KV に生やさない。 */
function isKnownSlug(slug: string): boolean {
  return listWorksSlugs().some((w) => w.slug === slug);
}
