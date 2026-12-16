-- 2026-12-17 監査 MONEY-9: カート購入は1つの Stripe セッションに複数の購入行（商品ごと）を作るが、
-- 0001 の UNIQUE(stripe_session_id) のせいで2行目の INSERT が失敗し、Stripe セッションを
-- 作ったあとに 500 になっていた（本番にこの UNIQUE 索引があることを確認済み）。
-- 行の id は毎回ランダムなので重複行の防止には使われていない。検索用の普通の索引に置き換える。
DROP INDEX IF EXISTS idx_purchases_session;
CREATE INDEX IF NOT EXISTS idx_purchases_session ON purchases(stripe_session_id);
