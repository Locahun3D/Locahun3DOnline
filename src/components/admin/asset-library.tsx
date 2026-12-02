"use client";

import { useMemo, useRef, useState } from "react";
import type { Asset, AssetKind } from "@/lib/schemas";
import { uploadAsset, replaceAssetFile } from "./upload-client";
import { fmtDateOnlyJST } from "@/lib/date-format";
// アセットのリネーム/削除/サムネ更新を永続化する。以前は localhost 以外で
// 早期 return しており、本番では UI 上は成功してもサーバーに保存されず
// リロードで巻き戻る不具合があった（修正済み）。失敗は握りつぶさず log する。
async function assetApi(body: Record<string, unknown>): Promise<boolean> {
  try {
    const res = await fetch("/api/admin/assets/update", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      console.error("asset update failed", res.status, await res.text().catch(() => ""));
      return false;
    }
    return true;
  } catch (e) {
    console.error("asset update error", e);
    return false;
  }
}

interface FolderProperty {
  id: string;
  title: string;
  cover: string;
}

interface Props {
  initialAssets: Asset[];
  usage: Record<string, string[]>;
  properties: FolderProperty[];
}

/** 物件に紐付いていないアセットの受け皿フォルダ（利用箇所ゼロ = usage[url]が空）。 */
const UNASSIGNED_FOLDER = "__unassigned__";
/** 空フォルダ用の共有インスタンス。毎レンダー [] を作ると参照が変わり、
 *  これを依存に持つ useMemo が毎回再計算されるため定数にしておく。 */
const EMPTY_ASSETS: Asset[] = [];

function fmtBytes(n: number) {
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function fmtDate(iso: string) {
  return fmtDateOnlyJST(iso).replace(/-/g, "/");
}

const SUGGESTED_TAGS = ["ロケ地", "スタジオ", "倉庫", "屋外", "内装", "外装", "広角", "4K", "テスト", "納品済"];

const kindLabels: Record<AssetKind, string> = {
  image: "画像",
  splat: "3DGS",
  zip: "ZIP",
  document: "書類",
};

const kindIcons: Record<AssetKind, string> = {
  image: "🖼",
  splat: "◈",
  zip: "📦",
  document: "📄",
};

// 2026-09-20: 管理画面の整理 — 操作要素は iPad 用に高さ 40px、空状態は1行、
// ホバーでしか出なかった「＋タグ」等はタッチ端末でも見えるよう常時表示(薄め)にした。
export default function AssetLibrary({ initialAssets, usage, properties }: Props) {
  const [assets, setAssets] = useState<Asset[]>(initialAssets);
  const propertyById = useMemo(
    () => new Map(properties.map((p) => [p.id, p])),
    [properties],
  );

  // 物件フォルダ単位でアセットをグルーピング（Dropbox風のドリルダウン用）。
  // アセット自体に propertyId は持たせず、既存の usage（URL→参照物件ID[]）から
  // 導出する — 複数物件から参照されているアセットは該当する全フォルダに現れる。
  const folders = useMemo(() => {
    const map = new Map<string, { id: string; title: string; cover: string; assets: Asset[] }>();
    for (const a of assets) {
      const pids = usage[a.url] ?? [];
      const keys = pids.length > 0 ? pids : [UNASSIGNED_FOLDER];
      for (const pid of keys) {
        const meta =
          pid === UNASSIGNED_FOLDER
            ? { id: UNASSIGNED_FOLDER, title: "未整理（未使用アセット）", cover: "" }
            : { id: pid, title: propertyById.get(pid)?.title ?? pid, cover: propertyById.get(pid)?.cover ?? "" };
        const f = map.get(pid) ?? { ...meta, assets: [] };
        f.assets.push(a);
        map.set(pid, f);
      }
    }
    return [...map.values()].sort((a, b) => {
      if (a.id === UNASSIGNED_FOLDER) return 1;
      if (b.id === UNASSIGNED_FOLDER) return -1;
      return a.title.localeCompare(b.title, "ja");
    });
  }, [assets, usage, propertyById]);

  const [openFolder, setOpenFolder] = useState<string | null>(null);
  const currentFolder = openFolder ? folders.find((f) => f.id === openFolder) : null;
  // 「開いていたフォルダの最後の1件を削除した」等でfoldersから消えた場合、
  // 検索対象を空配列にフォールバックする（クラッシュせず「空です」表示になる）。
  const folderAssets = openFolder ? (currentFolder?.assets ?? EMPTY_ASSETS) : assets;

  const [folderQuery, setFolderQuery] = useState("");
  const visibleFolders = useMemo(() => {
    if (!folderQuery) return folders;
    const needle = folderQuery.toLowerCase();
    return folders.filter((f) => f.title.toLowerCase().includes(needle));
  }, [folders, folderQuery]);

  const [q, setQ] = useState("");
  const [kindFilter, setKindFilter] = useState<"all" | AssetKind>("all");
  const [tagFilter, setTagFilter] = useState("");
  const [onlyUnused, setOnlyUnused] = useState(false);
  const [progress, setProgress] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);
  const [editingTags, setEditingTags] = useState<string | null>(null);
  const [tagInput, setTagInput] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const replaceRef = useRef<HTMLInputElement>(null);
  const [replacingId, setReplacingId] = useState<string | null>(null);
  const [replaceProgress, setReplaceProgress] = useState<number | null>(null);
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [thumbSize, setThumbSize] = useState<"sm" | "md" | "lg">("md");
  const GRID_COLS: Record<typeof thumbSize, string> = {
    sm: "grid-cols-3 sm:grid-cols-4 lg:grid-cols-6",
    md: "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4",
    lg: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3",
  };

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const a of folderAssets) for (const t of a.tags ?? []) set.add(t);
    return [...set].sort();
  }, [folderAssets]);

  const filtered = useMemo(() => {
    return folderAssets.filter((a) => {
      if (kindFilter !== "all" && a.kind !== kindFilter) return false;
      if (onlyUnused && (usage[a.url]?.length ?? 0) > 0) return false;
      if (tagFilter && !(a.tags ?? []).includes(tagFilter)) return false;
      if (q && !`${a.label} ${a.filename} ${(a.tags ?? []).join(" ")}`.toLowerCase().includes(q.toLowerCase()))
        return false;
      return true;
    });
  }, [folderAssets, kindFilter, onlyUnused, tagFilter, q, usage]);

  // 形式（画像/3DGS/ZIP/書類）ごとにセクション分けして表示する。
  // フィルタ適用後の集合を分配するので、検索・タグ・未使用の絞り込みと共存する。
  const KIND_ORDER: AssetKind[] = ["image", "splat", "zip", "document"];
  const grouped = useMemo(
    () =>
      KIND_ORDER.map((kind) => ({
        kind,
        items: filtered.filter((a) => a.kind === kind),
      })).filter((g) => g.items.length > 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filtered],
  );

  async function handleFiles(list: FileList | File[]) {
    setError(null);
    for (const file of Array.from(list)) {
      const kind: AssetKind = file.type.startsWith("image/") ? "image" : "splat";
      const tmpKey = `${file.name}-${file.size}`;
      setProgress((p) => ({ ...p, [tmpKey]: 0 }));
      try {
        const asset = await uploadAsset(file, kind, {
          onProgress: (pct) => setProgress((p) => ({ ...p, [tmpKey]: pct })),
        });
        setAssets((prev) => [asset, ...prev]);
      } catch (e) {
        setError(`${file.name}: ${e instanceof Error ? e.message : String(e)}`);
      } finally {
        setProgress((p) => {
          const { [tmpKey]: _drop, ...rest } = p;
          return rest;
        });
      }
    }
  }

  function onRename(a: Asset) {
    const label = prompt("表示名", a.label);
    if (label == null) return;
    setAssets((prev) => prev.map((x) => (x.id === a.id ? { ...x, label } : x)));
    assetApi({ action: "rename", id: a.id, label });
  }

  function onDelete(a: Asset) {
    const inUse = usage[a.url]?.length ?? 0;
    const msg = inUse
      ? `このアセットは ${inUse} 件の物件で使用中です。削除すると表示が壊れます。削除しますか？`
      : "削除しますか？（R2 のファイルも削除されます）";
    if (!confirm(msg)) return;
    setAssets((prev) => prev.filter((x) => x.id !== a.id));
    assetApi({ action: "delete", id: a.id });
  }

  // 中身だけを差し替える（URL/ID不変）。差し替え元の孤立ファイルは発生しない
  // 設計のため、削除処理は不要 — このURLを参照する全物件が自動で新内容を指す。
  function onReplaceClick(a: Asset) {
    if (!a.r2Key) {
      alert("このアセットはローカルアップロードのため差し替えに対応していません。");
      return;
    }
    setReplacingId(a.id);
    replaceRef.current?.click();
  }

  async function onReplaceFileSelected(file: File) {
    const a = assets.find((x) => x.id === replacingId);
    setReplacingId(null);
    if (!a) return;
    setReplaceProgress(0);
    try {
      const updated = await replaceAssetFile(a, file, {
        onProgress: (pct) => setReplaceProgress(pct),
      });
      setAssets((prev) => prev.map((x) => (x.id === a.id ? updated : x)));
    } catch (e) {
      setError(`${a.label || a.filename}: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setReplaceProgress(null);
    }
  }

  function onAddTag(a: Asset, tag: string) {
    const trimmed = tag.trim();
    if (!trimmed || (a.tags ?? []).includes(trimmed)) return;
    const newTags = [...(a.tags ?? []), trimmed];
    setAssets((prev) => prev.map((x) => (x.id === a.id ? { ...x, tags: newTags } : x)));
  }

  function onRemoveTag(a: Asset, tag: string) {
    const newTags = (a.tags ?? []).filter((t) => t !== tag);
    setAssets((prev) => prev.map((x) => (x.id === a.id ? { ...x, tags: newTags } : x)));
  }

  function onSetThumbnail(a: Asset) {
    const url = prompt("サムネイルURL（空欄で削除）", a.thumbnailUrl ?? "");
    if (url == null) return;
    setAssets((prev) => prev.map((x) => (x.id === a.id ? { ...x, thumbnailUrl: url } : x)));
    assetApi({ action: "thumbnail", id: a.id, thumbnailUrl: url });
  }

  // シーン編集の保存途中のファイル（wf_…・アップロード中）は、編集の期限＋猶予の計 48 時間はサーバーが削除を断る
  // （編集中の保存を壊さないため）。数えると「消せない 1 件」が残って見えるので、その間は対象に入れない（2026-11-02）。
  const [loadedAt] = useState(() => Date.now());
  const isEditReservation = (a: { id: string; status?: string; uploadedAt?: string }) =>
    /^wf_[a-f0-9]{64}$/.test(a.id) && a.status === "uploading"
    && loadedAt - Date.parse(a.uploadedAt ?? "") < 48 * 60 * 60 * 1000;
  // 現在の検索/種類/タグ絞り込みは維持しつつ、対象は常に「未使用」に限定する
  // 二重ガード（onlyUnused チェックのON/OFFに関係なく、削除実行はこの計算結果のみ
  // を使う。誤って使用中アセットを一括削除に巻き込まないための安全策）。
  const unusedInFiltered = useMemo(
    () => filtered.filter((a) => (usage[a.url]?.length ?? 0) === 0 && !isEditReservation(a)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- isEditReservation は loadedAt だけに依存し、loadedAt は変わらない
    [filtered, usage],
  );
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const allUnused = assets.filter(a => (usage[a.url]?.length ?? 0) === 0 && !isEditReservation(a));

  async function onBulkDeleteUnused(targets = unusedInFiltered) {
    if (targets.length === 0) return;
    const totalBytes = targets.reduce((sum, a) => sum + (a.size || 0), 0);
    const ok = confirm(
      `未使用アセット ${targets.length} 件（合計 ${fmtBytes(totalBytes)}）を削除します。\n` +
        `R2上の実体ファイルも完全に削除され、元に戻せません。よろしいですか？`,
    );
    if (!ok) return;
    setBulkDeleting(true);
    try {
      // 40 件ずつサーバーの一括削除に渡す（全件同時の個別リクエストは数百件で全滅した）
      const ids = new Set(targets.map((a) => a.id));
      const failedIds = new Set<string>();
      const reasons: Record<string, number> = {};
      const all = targets.map((a) => a.id);
      for (let i = 0; i < all.length; i += 40) {
        const chunk = all.slice(i, i + 40);
        try {
          const res = await fetch("/api/admin/assets/update", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "deleteUnusedMany", id: "bulk", ids: chunk }),
          });
          const j = res.ok ? ((await res.json()) as { results?: { id: string; ok: boolean; reason?: string }[] }) : null;
          const got = new Map((j?.results ?? []).map((r) => [r.id, r]));
          for (const cid of chunk) {
            const r = got.get(cid);
            if (!r?.ok) {
              failedIds.add(cid);
              const k = r?.reason ?? `http_${res.status}`;
              reasons[k] = (reasons[k] ?? 0) + 1;
            }
          }
        } catch {
          for (const cid of chunk) failedIds.add(cid);
          reasons.network = (reasons.network ?? 0) + chunk.length;
        }
      }
      setAssets((prev) => prev.filter((x) => !ids.has(x.id) || failedIds.has(x.id)));
      if (failedIds.size > 0) {
        const label: Record<string, string> = {
          asset_in_use: "使用中",
          scene_edit_reserved: "オンライン編集の保存中",
          scene_edit_recovery_in_use: "編集履歴で使用中",
        };
        const detail = Object.entries(reasons).map(([k, n]) => `${label[k] ?? k} ${n}件`).join("・");
        setError(`${failedIds.size} 件は削除できませんでした（${detail}）。`);
      }
    } finally {
      setBulkDeleting(false);
    }
  }

  // 隠しinput（アップロード/差し替え）はフォルダ一覧・フォルダ内どちらでも
  // 使えるよう、フォルダ表示の分岐の外に常設する。
  const hiddenInputs = (
    <>
      <input
        ref={fileRef}
        type="file"
        hidden
        multiple
        accept="image/*,.splat,.ply,.ksplat"
        onChange={(e) => {
          if (e.target.files?.length) handleFiles(e.target.files);
          e.target.value = "";
        }}
      />
      {/* 差し替え専用の隠しinput（対象アセットは replacingId で識別）。 */}
      <input
        ref={replaceRef}
        type="file"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) onReplaceFileSelected(file);
        }}
      />
    </>
  );

  if (openFolder === null) {
    return (
      <div>
        {hiddenInputs}
        <div className="flex flex-wrap gap-2 items-center mb-4">
          <button
            onClick={() => fileRef.current?.click()}
            className="min-h-[40px] bg-accent text-black px-4 text-[13px] font-medium"
          >
            ＋ アップロード（未整理へ）
          </button>
          <input
            value={folderQuery}
            onChange={(e) => setFolderQuery(e.target.value)}
            placeholder="物件フォルダを検索…"
            className="min-h-[40px] bg-[#222] border border-line px-2 py-1 text-[13px] w-52"
          />
          <button
            onClick={() => onBulkDeleteUnused(allUnused)}
            disabled={bulkDeleting || allUnused.length === 0}
            className="inline-flex min-h-[40px] items-center justify-center text-[12px] border border-red-900/50 text-red-400 hover:bg-red-900/20 px-3 py-1.5 disabled:opacity-40"
            title="全フォルダの未使用アセットが対象です。使用中のアセットは削除しません。"
          >
            {bulkDeleting ? "削除中…" : `未使用アセットを削除（${allUnused.length}件）`}
          </button>
          {replaceProgress != null && (
            <span className="mono text-[11px] text-accent">差し替え中… {replaceProgress}%</span>
          )}
          <span className="mono text-[11px] text-muted ml-auto">
            {visibleFolders.length} フォルダ ・ {assets.length} 件
          </span>
        </div>

        {error && <div className="text-red-400 text-[12px] mb-3">{error}</div>}
        {Object.entries(progress).map(([k, pct]) => (
          <div key={k} className="mono text-[11px] text-muted mb-1">
            {k} … {pct}%
          </div>
        ))}

        {visibleFolders.length === 0 ? (
          <div className="border border-line px-4 py-3 text-[13px] text-muted">
            {folderQuery ? "一致するフォルダがありません。" : "アセットがありません。"}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {visibleFolders.map((f) => {
              const totalBytes = f.assets.reduce((s, a) => s + (a.size || 0), 0);
              const unusedCount = f.assets.filter((a) => (usage[a.url]?.length ?? 0) === 0).length;
              return (
                <button
                  key={f.id}
                  onClick={() => setOpenFolder(f.id)}
                  className={`border bg-[#1d1d1d] hover:border-accent/50 transition-colors text-left ${
                    f.id === UNASSIGNED_FOLDER ? "border-amber-800/50" : "border-line"
                  }`}
                >
                  <div className="aspect-video bg-[#111] flex items-center justify-center overflow-hidden">
                    {f.cover ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={f.cover} alt={f.title} className="object-cover w-full h-full opacity-80" />
                    ) : (
                      <span className="text-[32px] opacity-30">
                        {f.id === UNASSIGNED_FOLDER ? "⚠" : "📁"}
                      </span>
                    )}
                  </div>
                  <div className="p-2.5 text-[12px] space-y-1">
                    <div className="truncate font-medium" title={f.title}>{f.title}</div>
                    <div className="mono text-[10px] text-muted flex flex-wrap gap-x-2">
                      <span>{f.assets.length} 件</span>
                      <span>{fmtBytes(totalBytes)}</span>
                      {unusedCount > 0 && (
                        <span className="text-amber-400/80">未使用 {unusedCount}</span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div>
      {hiddenInputs}
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 mb-2 text-[13px]">
        <button onClick={() => setOpenFolder(null)} className="min-h-[40px] text-muted hover:text-accent transition-colors">
          📁 フォルダ一覧
        </button>
        <span className="text-muted opacity-50">／</span>
        <span className="font-medium">{currentFolder?.title ?? "（削除されました）"}</span>
      </div>
      {/* Toolbar */}
      <div className="flex flex-wrap gap-2 items-center mb-4">
        <button
          onClick={() => fileRef.current?.click()}
          className="min-h-[40px] bg-accent text-black px-4 text-[13px] font-medium"
        >
          ＋ アップロード
        </button>
        {replaceProgress != null && (
          <span className="mono text-[11px] text-accent">差し替え中… {replaceProgress}%</span>
        )}
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="検索（名前・タグ）"
          className="min-h-[40px] bg-[#222] border border-line px-2 py-1 text-[13px] w-40"
        />
        <select
          value={kindFilter}
          onChange={(e) => setKindFilter(e.target.value as "all" | AssetKind)}
          className="min-h-[40px] bg-[#222] border border-line px-2 py-1 text-[13px]"
        >
          <option value="all">すべて</option>
          <option value="image">画像</option>
          <option value="splat">3DGS</option>
          <option value="zip">ZIP</option>
          <option value="document">書類</option>
        </select>
        <select
          value={tagFilter}
          onChange={(e) => setTagFilter(e.target.value)}
          className="min-h-[40px] bg-[#222] border border-line px-2 py-1 text-[13px]"
        >
          <option value="">タグ: すべて</option>
          {allTags.map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>
        <label className="text-[12px] text-muted flex items-center gap-1">
          <input type="checkbox" checked={onlyUnused} onChange={(e) => setOnlyUnused(e.target.checked)} />
          未使用のみ
        </label>
        {unusedInFiltered.length > 0 && (
          <button
            onClick={() => onBulkDeleteUnused()}
            disabled={bulkDeleting}
            className="inline-flex min-h-[40px] items-center justify-center text-[12px] border border-red-900/50 text-red-400 hover:bg-red-900/20 px-2.5 py-1 transition-colors disabled:opacity-40"
            title="現在の検索・絞り込み条件に一致する未使用アセットのみを削除します（使用中のアセットは対象外）"
          >
            {bulkDeleting
              ? "削除中…"
              : `未使用を一括削除（${unusedInFiltered.length}件・${fmtBytes(unusedInFiltered.reduce((s, a) => s + (a.size || 0), 0))}）`}
          </button>
        )}
        <span className="mono text-[11px] text-muted ml-auto">
          {filtered.length} / {folderAssets.length} 件
        </span>

        {/* 表示切替: 一覧 / サムネ */}
        <div className="flex border border-line">
          <button
            type="button"
            onClick={() => setViewMode("list")}
            aria-pressed={viewMode === "list"}
            title="一覧表示"
            className={`grid place-items-center w-10 h-10 transition-colors ${
              viewMode === "list" ? "bg-accent text-black" : "text-muted hover:text-accent"
            }`}
          >
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => setViewMode("grid")}
            aria-pressed={viewMode === "grid"}
            title="サムネ表示"
            className={`grid place-items-center w-10 h-10 border-l border-line transition-colors ${
              viewMode === "grid" ? "bg-accent text-black" : "text-muted hover:text-accent"
            }`}
          >
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <rect x="4" y="4" width="16" height="16" rx="1.5" />
            </svg>
          </button>
        </div>

        {/* サムネサイズ（サムネ表示時のみ意味を持つ） */}
        {viewMode === "grid" && (
          <div className="flex border border-line text-[12px]">
            {(["sm", "md", "lg"] as const).map((s, i) => (
              <button
                key={s}
                type="button"
                onClick={() => setThumbSize(s)}
                aria-pressed={thumbSize === s}
                title={s === "sm" ? "小" : s === "md" ? "中" : "大"}
                className={`min-h-[40px] px-3 transition-colors ${i > 0 ? "border-l border-line" : ""} ${
                  thumbSize === s ? "bg-accent text-black" : "text-muted hover:text-accent"
                }`}
              >
                {s === "sm" ? "小" : s === "md" ? "中" : "大"}
              </button>
            ))}
          </div>
        )}
      </div>

      {error && <div className="text-red-400 text-[12px] mb-3">{error}</div>}
      {Object.entries(progress).map(([k, pct]) => (
        <div key={k} className="mono text-[11px] text-muted mb-1">
          {k} … {pct}%
        </div>
      ))}

      {/* Grid */}
      {/* 形式（画像/3DGS/ZIP/書類）ごとのセクション */}
      <div className="space-y-6">
        {grouped.map(({ kind, items }) => (
          <section key={kind}>
            <div className="flex items-baseline gap-2 mb-3 border-b border-line pb-1.5">
              <span className="text-[13px] opacity-60">{kindIcons[kind]}</span>
              <h2 className="text-[13px] font-bold">
                {kindLabels[kind]}
              </h2>
              <span className="mono text-[10px] text-muted">
                {items.length} 件
                {(() => {
                  const usedCount = items.filter((a) => (usage[a.url]?.length ?? 0) > 0).length;
                  const unusedCount = items.length - usedCount;
                  return (
                    <span className="ml-1.5 opacity-70">
                      （使用中 {usedCount} ・ 未使用 {unusedCount}）
                    </span>
                  );
                })()}
              </span>
            </div>
            {viewMode === "list" ? (
              <div className="border border-line divide-y divide-line">
                {items.map((a) => (
                  <AssetRow
                    key={a.id}
                    asset={a}
                    used={usage[a.url]?.length ?? 0}
                    isEditing={editingTags === a.id}
                    tagInput={tagInput}
                    setTagInput={setTagInput}
                    setEditingTags={setEditingTags}
                    onAddTag={onAddTag}
                    onRemoveTag={onRemoveTag}
                    onRename={onRename}
                    onSetThumbnail={onSetThumbnail}
                    onReplaceClick={onReplaceClick}
                    onDelete={onDelete}
                    replaceDisabled={replaceProgress != null}
                  />
                ))}
              </div>
            ) : (
            <div className={`grid ${GRID_COLS[thumbSize]} gap-3`}>
        {items.map((a) => {
          const used = usage[a.url]?.length ?? 0;
          const hasThumbnail = a.kind === "image" ? !!a.url : !!(a.thumbnailUrl);
          const thumbSrc = a.kind === "image" ? a.url : a.thumbnailUrl;
          const isEditing = editingTags === a.id;
          return (
            <div
              key={a.id}
              className={`border bg-[#1d1d1d] group hover:border-accent/40 transition-colors ${
                used > 0 ? "border-green-800/60" : "border-amber-800/50"
              }`}
            >
              {/* Preview */}
              <div className="aspect-video bg-[#111] flex items-center justify-center overflow-hidden relative">
                {hasThumbnail && thumbSrc ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={thumbSrc} alt={a.label} className="object-cover w-full h-full" />
                ) : (
                  <div className="flex flex-col items-center gap-1">
                    <span className="text-[28px] opacity-40">{kindIcons[a.kind]}</span>
                    <span className="mono text-[9px] opacity-30 uppercase">{a.ext || a.kind}</span>
                  </div>
                )}
                {/* Kind badge */}
                <span className="absolute top-1.5 right-1.5 bg-black/70 text-[9px] mono px-1.5 py-0.5 uppercase tracking-wider">
                  {kindLabels[a.kind]}
                </span>
                {/* Status indicator */}
                {a.status === "uploading" && (
                  <span className="absolute top-1.5 left-1.5 bg-yellow-600/80 text-[9px] mono px-1.5 py-0.5">
                    アップロード中
                  </span>
                )}
                {used > 0 ? (
                  <span className="absolute bottom-1.5 right-1.5 bg-green-700/80 text-[9px] mono px-1.5 py-0.5">
                    使用 {used}
                  </span>
                ) : (
                  <span className="absolute bottom-1.5 right-1.5 bg-amber-700/70 text-[9px] mono px-1.5 py-0.5">
                    未使用
                  </span>
                )}
              </div>

              {/* Info */}
              <div className="p-2.5 text-[12px] space-y-1.5">
                <div className="truncate font-medium" title={a.label || a.filename}>
                  {a.label || a.filename || "名前なし"}
                </div>
                <div className="mono text-[10px] text-muted flex flex-wrap gap-x-2">
                  <span>{fmtBytes(a.size)}</span>
                  <span>{fmtDate(a.uploadedAt)}</span>
                </div>

                {/* Tags */}
                <div className="flex flex-wrap gap-1 min-h-[20px]">
                  {(a.tags ?? []).map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-0.5 bg-[#2a2a2a] border border-line text-[10px] px-1.5 py-0.5 rounded-sm"
                    >
                      {tag}
                      {isEditing && (
                        <button
                          onClick={() => onRemoveTag(a, tag)}
                          className="text-red-400 hover:text-red-300 ml-0.5 text-[10px]"
                        >
                          ×
                        </button>
                      )}
                    </span>
                  ))}
                  {!isEditing && (
                    <button
                      onClick={() => { setEditingTags(a.id); setTagInput(""); }}
                      className="text-[10px] text-muted hover:text-accent opacity-60 group-hover:opacity-100 transition-opacity"
                    >
                      + タグ
                    </button>
                  )}
                </div>

                {/* Tag editor */}
                {isEditing && (
                  <div className="space-y-1">
                    <div className="flex gap-1">
                      <input
                        value={tagInput}
                        onChange={(e) => setTagInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && tagInput.trim()) {
                            e.preventDefault();
                            onAddTag(a, tagInput);
                            setTagInput("");
                          }
                          if (e.key === "Escape") setEditingTags(null);
                        }}
                        placeholder="タグ名…"
                        className="bg-[#111] border border-line px-1.5 py-0.5 text-[10px] flex-1 min-w-0"
                        autoFocus
                      />
                      <button
                        onClick={() => setEditingTags(null)}
                        className="text-[10px] text-muted hover:text-white px-1"
                      >
                        完了
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {SUGGESTED_TAGS.filter((t) => !(a.tags ?? []).includes(t)).slice(0, 5).map((t) => (
                        <button
                          key={t}
                          onClick={() => onAddTag(a, t)}
                          className="bg-[#252525] text-[9px] px-1 py-0.5 text-muted hover:text-accent hover:border-accent/40 border border-transparent transition-colors"
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Actions */}
                <div className="flex gap-x-2 opacity-80 group-hover:opacity-100 transition-opacity flex-wrap">
                  <button onClick={() => onRename(a)} className="min-h-[40px] px-1 text-[12px] hover:text-accent transition-colors">名前</button>
                  {a.kind !== "image" && (
                    <button onClick={() => onSetThumbnail(a)} className="min-h-[40px] px-1 text-[12px] hover:text-accent transition-colors">サムネ</button>
                  )}
                  <button
                    onClick={() => onReplaceClick(a)}
                    disabled={replaceProgress != null}
                    title="ファイルの中身だけを差し替え（URLは変わらないため、参照中の物件も自動的に新しい内容になります）"
                    className="min-h-[40px] px-1 text-[12px] hover:text-accent transition-colors disabled:opacity-40"
                  >
                    差し替え
                  </button>
                  <button onClick={() => onDelete(a)} className="min-h-[40px] px-1 text-[12px] text-red-400/70 hover:text-red-400 transition-colors ml-auto">削除</button>
                </div>
              </div>
            </div>
          );
        })}
            </div>
            )}
          </section>
        ))}
      </div>
      {filtered.length === 0 && (
        <div className="border border-line px-4 py-3 text-[13px] text-muted">
          {folderAssets.length === 0 ? "このフォルダにアセットがありません。" : "条件に一致するアセットがありません。"}
        </div>
      )}
    </div>
  );
}

/** 一覧表示の1行。サムネ表示の情報密度を落とし、横並びで多数を見渡せるようにする。 */
function AssetRow({
  asset: a,
  used,
  isEditing,
  tagInput,
  setTagInput,
  setEditingTags,
  onAddTag,
  onRemoveTag,
  onRename,
  onSetThumbnail,
  onReplaceClick,
  onDelete,
  replaceDisabled,
}: {
  asset: Asset;
  used: number;
  isEditing: boolean;
  tagInput: string;
  setTagInput: (v: string) => void;
  setEditingTags: (id: string | null) => void;
  onAddTag: (a: Asset, tag: string) => void;
  onRemoveTag: (a: Asset, tag: string) => void;
  onRename: (a: Asset) => void;
  onSetThumbnail: (a: Asset) => void;
  onReplaceClick: (a: Asset) => void;
  onDelete: (a: Asset) => void;
  replaceDisabled: boolean;
}) {
  const hasThumbnail = a.kind === "image" ? !!a.url : !!a.thumbnailUrl;
  const thumbSrc = a.kind === "image" ? a.url : a.thumbnailUrl;

  return (
    <div className="flex items-center gap-3 px-3 py-2 hover:bg-[#1d1d1d] transition-colors group">
      {/* Thumbnail */}
      <div className="w-10 h-10 shrink-0 bg-[#111] border border-line grid place-items-center overflow-hidden">
        {hasThumbnail && thumbSrc ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={thumbSrc} alt={a.label} className="object-cover w-full h-full" />
        ) : (
          <span className="text-[14px] opacity-40">{kindIcons[a.kind]}</span>
        )}
      </div>

      {/* Name + tags */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="truncate text-[12.5px] font-medium" title={a.label || a.filename}>
            {a.label || a.filename || "名前なし"}
          </span>
          {a.status === "uploading" && (
            <span className="mono text-[9px] bg-yellow-600/80 px-1.5 py-0.5 shrink-0">アップロード中</span>
          )}
        </div>
        <div className="flex flex-wrap gap-1 mt-0.5">
          {(a.tags ?? []).map((tag) => (
            <span
              key={tag}
              className="inline-flex items-center gap-0.5 bg-[#2a2a2a] border border-line text-[9.5px] px-1.5 py-0.5 rounded-sm"
            >
              {tag}
              {isEditing && (
                <button onClick={() => onRemoveTag(a, tag)} className="text-red-400 hover:text-red-300 ml-0.5">×</button>
              )}
            </span>
          ))}
          {isEditing ? (
            <input
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && tagInput.trim()) {
                  e.preventDefault();
                  onAddTag(a, tagInput);
                  setTagInput("");
                }
                if (e.key === "Escape") setEditingTags(null);
              }}
              onBlur={() => setEditingTags(null)}
              placeholder="タグ名…"
              autoFocus
              className="bg-[#111] border border-line px-1.5 py-0.5 text-[9.5px] w-20"
            />
          ) : (
            <button
              onClick={() => { setEditingTags(a.id); setTagInput(""); }}
              className="text-[9.5px] text-muted hover:text-accent opacity-60 group-hover:opacity-100 transition-opacity"
            >
              + タグ
            </button>
          )}
        </div>
      </div>

      {/* Kind / size / date */}
      <div className="mono text-[10px] text-muted w-16 shrink-0 uppercase">{kindLabels[a.kind]}</div>
      <div className="mono text-[10px] text-muted w-16 shrink-0 text-right">{fmtBytes(a.size)}</div>
      <div className="mono text-[10px] text-muted w-20 shrink-0">{fmtDate(a.uploadedAt)}</div>
      <div className="w-14 shrink-0">
        {used > 0 ? (
          <span className="mono text-[9px] bg-green-700/80 px-1.5 py-0.5">使用 {used}</span>
        ) : (
          <span className="mono text-[9px] bg-amber-700/70 px-1.5 py-0.5">未使用</span>
        )}
      </div>

      {/* Actions */}
      <div className="flex gap-2 shrink-0 opacity-70 group-hover:opacity-100 transition-opacity">
        <button onClick={() => onRename(a)} className="min-h-[40px] px-1 text-[12px] hover:text-accent transition-colors">名前</button>
        {a.kind !== "image" && (
          <button onClick={() => onSetThumbnail(a)} className="min-h-[40px] px-1 text-[12px] hover:text-accent transition-colors">サムネ</button>
        )}
        <button
          onClick={() => onReplaceClick(a)}
          disabled={replaceDisabled}
          title="ファイルの中身だけを差し替え（URLは変わらないため、参照中の物件も自動的に新しい内容になります）"
          className="min-h-[40px] px-1 text-[12px] hover:text-accent transition-colors disabled:opacity-40"
        >
          差し替え
        </button>
        <button onClick={() => onDelete(a)} className="min-h-[40px] px-1 text-[12px] text-red-400/70 hover:text-red-400 transition-colors">削除</button>
      </div>
    </div>
  );
}
