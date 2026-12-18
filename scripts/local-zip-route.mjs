// 本番に登録する前のシーンを、手元の ZIP のまま本番のページで開くための差し込み（2026-11-22 TKナイトクラブで写真ツアーを先に仕上げるため）。
//   シーン名: /api/viewer-stream/local/<ファイル名>.zip  →  <dir>/<ファイル名>.zip を返す（HEAD・Range・ETag 付き）
// ETag はファイルの大きさと更新時刻から作る（ビューアーの 360° 画像のキーはこれで決まる）。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const LOCAL_PREFIX = '/api/viewer-stream/local/';

export async function routeLocalZips(target, dir) {
  if (!dir) return;
  await target.route((u) => u.host === 'locahun3d.com' && u.pathname.startsWith(LOCAL_PREFIX), async (route) => {
    const req = route.request();
    const name = decodeURIComponent(new URL(req.url()).pathname.slice(LOCAL_PREFIX.length));
    const f = path.join(dir, path.basename(name));
    if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: '' });
    // 参照保存（streamRef: 'source'）の ZIP: ビューアーは同じ URL に ?ref=stream を付けて元の RAD を取りに来る。
    // <名前>.zip.streamref（中身は本番の /api/viewer-stream/... の URL）があれば、そちらへ回す（2026-11-27 シーン定義だけ直した ZIP を手元で試すため）
    if (new URL(req.url()).searchParams.get('ref') === 'stream' && fs.existsSync(f + '.streamref'))
      return route.continue({ url: 'https://locahun3d.com' + fs.readFileSync(f + '.streamref', 'utf8').trim() });
    const st = fs.statSync(f), size = st.size;
    const etag = '"' + crypto.createHash('sha1').update(`${path.basename(f)}:${size}:${st.mtimeMs}`).digest('hex').slice(0, 32) + '"';
    const base = { 'content-type': 'application/octet-stream', 'accept-ranges': 'bytes', etag, 'cache-control': 'no-store' };
    if (req.method() === 'HEAD') return route.fulfill({ status: 200, headers: { ...base, 'content-length': String(size) }, body: '' });
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers()['range'] || '');
    if (m) {
      let a = m[1] === '' ? size - Number(m[2]) : Number(m[1]);
      let b = m[1] === '' || m[2] === '' ? size - 1 : Math.min(size - 1, Number(m[2]));
      a = Math.max(0, a);
      const buf = Buffer.alloc(b - a + 1); const fd = fs.openSync(f, 'r'); fs.readSync(fd, buf, 0, buf.length, a); fs.closeSync(fd);
      return route.fulfill({ status: 206, headers: { ...base, 'content-range': `bytes ${a}-${b}/${size}`, 'content-length': String(buf.length) }, body: buf });
    }
    return route.fulfill({ status: 200, headers: { ...base, 'content-length': String(size) }, body: fs.readFileSync(f) });
  });
}

// 2026-12-18: 下書き物件のシーンは viewer-stream がログイン必須（M1・下書きは担当者だけ）で、撮影ツール（未ログイン）は 401 になる。
// 認証を緩めずに、本番と同じ URL を手元の同じ ZIP（R2 と大きさ一致を確かめたもの）で返す。ETag は R2 の値をそのまま渡すので、
// ビューアーが作る 360° 画像のキーは本番で開いたときと同じになる。
export async function routeSceneFile(target, scenePath, file, etag) {
  if (!scenePath || !file) return;
  const size = fs.statSync(file).size;
  await target.route((u) => u.host === 'locahun3d.com' && u.pathname === scenePath, async (route) => {
    const req = route.request();
    const base = { 'content-type': 'application/octet-stream', 'accept-ranges': 'bytes', etag, 'x-content-length': String(size), 'cache-control': 'no-store' };
    if (req.method() === 'HEAD') return route.fulfill({ status: 200, headers: { ...base, 'content-length': String(size) }, body: '' });
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers()['range'] || '');
    if (m) {
      let a = m[1] === '' ? size - Number(m[2]) : Number(m[1]);
      let b = m[1] === '' || m[2] === '' ? size - 1 : Math.min(size - 1, Number(m[2]));
      a = Math.max(0, a);
      const buf = Buffer.alloc(b - a + 1); const fd = fs.openSync(file, 'r'); fs.readSync(fd, buf, 0, buf.length, a); fs.closeSync(fd);
      return route.fulfill({ status: 206, headers: { ...base, 'content-range': `bytes ${a}-${b}/${size}`, 'content-length': String(buf.length) }, body: buf });
    }
    return route.fulfill({ status: 200, headers: { ...base, 'content-length': String(size) }, body: fs.readFileSync(file) });
  });
}
