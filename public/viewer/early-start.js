/*
 * 3Dデータの先頭を、ビューアー本体の準備を待たずに取り始める（2027-01-01 本人「埋め込みの3Dを開く速度が遅いかも」）。
 *
 * なぜ: これまでは 1.8MB の HTML → 部品（three / Spark）→ シーンの ZIP → 本体の見出し → 最初の断片、と
 *   1つ終わるたびに次を取りに行っていた。回線が空いている間に、必ず使う3つを先に取る。
 * 取るもの: ①シーンの ZIP（自社 R2 の署名付きURL）②本体 RAD の先頭 64KB（見出し）③最初の断片（全体の粗い形）。
 *   Spark と同じ範囲で取るので、rad-chunk-cache.js の「取得中・保存済みの使い回し」にそのまま乗る（余分な転送なし）。
 * 失敗したら何もしない（ビューアーが今までどおり自分で取る）。
 * 止め方: URL に ?early=0。戻すときは offline-viewer.html の読み込み1行を消す。rad-chunk-cache.js より後に読むこと。
 */
(function () {
  "use strict";
  try {
    const qs = new URLSearchParams(location.search);
    if (qs.get("early") === "0" || !self.fetch) return;
    const R2 = "https://9ad06a76157fb2f40dfef1f4b7a14a93.r2.cloudflarestorage.com"; // 本体側の許可と同じ
    const auto = qs.get("autoload") || "";
    const stream = qs.get("streamref") || "";

    // 本体を最後まで読み切ってから渡す。読まれないまま置いた応答は途中で止まることがある（低速回線の試験で
    // 3回に1回、44% のまま動かなくなった）。8秒届かない・16MB を超える・失敗したときは null（＝通常の取得に任せる）。
    async function grab(get, url) {
      const ac = new AbortController();
      let timer = setTimeout(() => ac.abort(), 8000);
      try {
        const res = await get.call(self, url, { cache: "no-store", signal: ac.signal });
        const size = parseInt(res.headers.get("content-length") || "0", 10);
        if (!res.ok || !res.body || !(size > 0 && size <= 16 * 1024 * 1024)) { ac.abort(); return null; }
        const out = new Uint8Array(size);
        const reader = res.body.getReader();
        let at = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          clearTimeout(timer);
          timer = setTimeout(() => ac.abort(), 8000);
          if (at + value.byteLength > size) { ac.abort(); return null; }
          out.set(value, at);
          at += value.byteLength;
        }
        return at === size ? new Response(out, { status: 200, headers: { "Content-Length": String(size) } }) : null;
      } finally { clearTimeout(timer); }
    }

    // ① ZIP。最初に同じURLを取りに来た呼び出しへ1回だけ渡す。
    let abs = null;
    try { abs = new URL(auto); } catch (_) {}
    if (abs && abs.origin === R2 && /\.zip$/i.test(abs.pathname)) {
      const pass = self.fetch;
      let early = grab(pass, auto).catch(() => null);
      self.fetch = function (input, init) {
        if (early && input === auto) {
          const p = early;
          early = null;
          return p.then((r) => r || pass.call(self, input, init));
        }
        return pass.call(self, input, init);
      };
    }

    // ②③ 本体。保存（Cache Storage）が使えないと使い回せず二重に取ることになるので、そのときはやらない。
    if (!stream.startsWith("/api/viewer-stream/") || /(^|\/)\.\.?(\/|$)|%2e/i.test(stream)) return;
    if (!self.__l3dRadCacheStats) return;
    (async () => {
      const url = new URL(stream, location.href).href;
      const range = (a, b) => self.fetch(url, { headers: { Range: "bytes=" + a + "-" + b } });
      const head = await range(0, 65535);
      if (head.status !== 206) return;
      const buf = await head.arrayBuffer();
      const v = new DataView(buf);
      if (v.getUint32(0, true) !== 0x30444152) return; // "RAD0"
      const n = v.getUint32(4, true);
      if (8 + n > buf.byteLength) return; // 見出しが 64KB を超える大きいシーンは本体に任せる
      const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n)));
      const c = meta.chunks && meta.chunks[0];
      if (!c || !(c.bytes > 0)) return;
      const at = 8 + ((n + 7) & ~7) + c.offset;
      const first = await range(at, at + c.bytes - 1);
      await first.arrayBuffer();
    })().catch(() => {});
  } catch (_) {}
})();
