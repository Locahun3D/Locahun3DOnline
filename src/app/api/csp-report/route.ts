import { NextResponse } from "next/server";
import { getD1 } from "@/lib/d1";
import { parseCspReports, CSP_DDL } from "@/lib/csp-report";
import { allowByRate } from "@/lib/inquiry-guard";
import { allowByEdgeRate } from "@/lib/edge-rate";

/**
 * CSP 違反の受け口（2026-12-16 ISMS T6）。next.config.ts の CSP（Report-Only）の report-uri / report-to。
 * 未ログインのブラウザから届くので、本文 16KB まで・送信元ごと 60 回/時・表は 500 行までに絞る。
 * 集計は /admin/audit の下に表示する。
 */
let ready: Promise<unknown> | null = null;

export async function POST(req: Request) {
  const ip = req.headers.get("cf-connecting-ip") ?? "";
  if (!allowByRate(ip, "csp-report", 60)) return new NextResponse(null, { status: 204 });
  // 2026-12-16 監査: 大きい本文は読む前に捨てる（16KB）。全体のレートも Cloudflare 側で見る。
  if (Number(req.headers.get("content-length") ?? "0") > 16_384) return new NextResponse(null, { status: 204 });
  if (!(await allowByEdgeRate("RL_FORMS", ip, "csp"))) return new NextResponse(null, { status: 204 });
  const text = (await req.text().catch(() => "")).slice(0, 16_384);
  let body: unknown = null;
  try { body = JSON.parse(text); } catch { return new NextResponse(null, { status: 204 }); }
  const keys = parseCspReports(body);
  if (!keys.length) return new NextResponse(null, { status: 204 });
  try {
    const db = await getD1();
    if (db) {
      ready ??= (async () => { for (const s of CSP_DDL) await db.prepare(s).run(); })().catch((e) => { ready = null; throw e; });
      await ready;
      const now = new Date().toISOString();
      for (const k of keys) {
        await db.prepare(
          `INSERT INTO csp_reports (directive, blocked, page, count, first_at, last_at)
           SELECT ?, ?, ?, 1, ?, ? WHERE (SELECT COUNT(*) FROM csp_reports) < 500
           ON CONFLICT(directive, blocked, page) DO UPDATE SET count = count + 1, last_at = excluded.last_at`,
        ).bind(k.directive, k.blocked, k.page, now, now).run();
      }
    } else {
      console.log("[csp-report]", JSON.stringify(keys).slice(0, 500));
    }
  } catch (e) {
    console.log("[csp-report] failed", String(e).slice(0, 200));
  }
  return new NextResponse(null, { status: 204 });
}
