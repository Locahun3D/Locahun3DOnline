// デプロイ前の関門（2026-12-16 ISMS T5）。npm run deploy の前に自動で走る。
// 1) 本番の Clerk 鍵（pk_live）で組むこと — 11/27〜30 に開発キーで本番が動いた事故の再発防止
// 2) src/ public/ に未コミットの変更が無いこと — 本番に出たものをコミットで追えるように
import fs from 'node:fs';
import { execSync } from 'node:child_process';
const fail = (m) => { console.error('[predeploy] 中止: ' + m); process.exit(1); };
const env = fs.existsSync('.env.production.local') ? fs.readFileSync('.env.production.local', 'utf8') : '';
const pk = (env.match(/^NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=(.*)$/m) || [])[1]?.trim().replace(/^["']|["']$/g, '') || '';
if (!pk.startsWith('pk_live_')) fail('.env.production.local の NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY が pk_live_ でない（無い）');
const dirty = execSync('git status --porcelain -- src public next.config.ts wrangler.jsonc package.json package-lock.json', { encoding: 'utf8' }).trim();
if (dirty && !process.env.ALLOW_DIRTY_DEPLOY) fail('未コミットの変更がある（コミットしてから。やむを得ない時だけ ALLOW_DIRTY_DEPLOY=1）\n' + dirty);
const head = execSync('git log -1 --format=%h%x20%s', { encoding: 'utf8' }).trim();
console.log('[predeploy] OK pk_live / commit ' + head.slice(0, 100));
