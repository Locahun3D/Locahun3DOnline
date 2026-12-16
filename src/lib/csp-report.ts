/**
 * CSP 違反の集計（2026-12-16 ISMS T6）。Report-Only の CSP を本適用する前に、本番で実際に
 * 何が引っかかるかを集める。ブラウザが送る報告（旧 application/csp-report・新 Reporting API の配列）を
 * 「指令 × ブロックされた送り先（オリジンまで）× ページのパス」ごとの件数にまとめて D1 に残す。
 * 生のURL（クエリ）や利用者の情報は残さない。
 */
type Raw = Record<string, unknown>;
export type CspKey = { directive: string; blocked: string; page: string };

const origin = (u: string): string => {
  if (!u) return "";
  if (/^(inline|eval|wasm-eval|data|blob|self|trusted-types-sink)$/i.test(u)) return u.toLowerCase();
  try { const x = new URL(u); return x.protocol === "data:" || x.protocol === "blob:" ? x.protocol.slice(0, -1) : x.origin; } catch { return u.slice(0, 60); }
};
const path = (u: string): string => {
  try { return new URL(u).pathname.replace(/\/[^/]*\d[^/]*$/, "/*").slice(0, 120); } catch { return ""; }
};

/** 報告の本文（JSON）を集計キーの配列にする。読めないものは捨てる。 */
export function parseCspReports(body: unknown): CspKey[] {
  const items: Raw[] = Array.isArray(body)
    ? (body as Raw[]).filter((r) => r && r.type === "csp-violation").map((r) => (r.body ?? {}) as Raw)
    : body && typeof body === "object" && (body as Raw)["csp-report"] ? [((body as Raw)["csp-report"]) as Raw] : [];
  return items.slice(0, 20).map((r) => ({
    directive: String(r.effectiveDirective ?? r["effective-directive"] ?? r["violated-directive"] ?? "").split(" ")[0].slice(0, 40),
    blocked: origin(String(r.blockedURL ?? r["blocked-uri"] ?? "")),
    page: path(String(r.documentURL ?? r["document-uri"] ?? "")),
  })).filter((k) => k.directive);
}

export const CSP_DDL = [
  `CREATE TABLE IF NOT EXISTS csp_reports (directive TEXT NOT NULL, blocked TEXT NOT NULL, page TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0, first_at TEXT NOT NULL, last_at TEXT NOT NULL, PRIMARY KEY (directive, blocked, page))`,
];
