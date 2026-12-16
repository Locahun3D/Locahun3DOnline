-- ── audit_log（管理操作の記録） ─────────────────────────────────────────────
-- 2026-12-16 ISMS T7。誰が・いつ・何を変えたかを残す（A.8.15 ログ取得）。
-- 書き込みは src/lib/audit-log.ts の recordAudit だけ。表が無い環境でも同じ定義で自動作成する。
-- 消さない・書き換えない（追記のみ）。閲覧は /admin/audit（管理者のみ）。
CREATE TABLE IF NOT EXISTS audit_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  at          TEXT NOT NULL,
  actor_id    TEXT,
  actor_email TEXT,
  actor_role  TEXT,
  action      TEXT NOT NULL,
  target      TEXT,
  detail      TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_audit_log_at ON audit_log(at);
CREATE INDEX IF NOT EXISTS idx_audit_log_target ON audit_log(target);
