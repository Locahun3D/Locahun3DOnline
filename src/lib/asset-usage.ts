/**
 * PURE: compute which properties reference each asset URL.
 * No server-only import — testable in node env.
 */
import type { Asset, Property } from "./schemas";
import {sceneEditSourceKey} from './scene-edit-contract';
import { toR2Key } from './asset-keys';

/**
 * url → propertyId[] (only urls actually referenced are present).
 *
 * ⚠ 参照元は多数のフィールドに散らばっている（実機で発覚: 複数シーンを持つ
 * 物件の 3DGS/プレビュー動画/ダウンロードファイルが軒並み「未使用」と誤判定
 * されていた）。トップレベルの splatUrl/zipUrl はレガシー1シーン時代の名残
 * で、現行エディタは splatItems[] に複数シーンを登録する（CLAUDE.md参照）。
 * 新しい参照経路を追加する時は必ずここにも追加すること。
 */
export function computeAssetUsage(
  properties: Pick<
    Property,
    "id" | "cover" | "gallery" | "splatUrl" | "zipUrl" | "blueprints" | "splatItems"
  >[],
  assets: (Pick<Asset, "url"> & Partial<Pick<Asset,"r2Key">>)[],
  options: {historyOnly?:boolean} = {},
): Record<string, string[]> {
  const known = new Set(assets.map((a) => a.url).filter(Boolean));
  const aliases = new Map<string,string[]>();
  for(const asset of assets){
    const key=asset.r2Key || sceneEditSourceKey(asset.url);
    if(key&&asset.url)aliases.set(key,[...(aliases.get(key)??[]),asset.url]);
  }
  const usage: Record<string, string[]> = {};
  const add = (url: string | undefined, pid: string) => {
    if (!url) return;
    const key=sceneEditSourceKey(url);
    const urls=new Set([...(known.has(url)?[url]:[]),...(key?aliases.get(key)??[]:[])]);
    // 同じ物件が同じURLを2か所で参照することがある（例: 参照保存の元ファイルは
    // editVersions[0] と streamUrl の両方に出る）。重複して数えない（2026-09-21）。
    for(const matched of urls){
      const list=(usage[matched]??=[]);
      if(!list.includes(pid))list.push(pid);
    }
  };
  for (const p of properties) {
    if (!options.historyOnly) {
    add(p.cover?.src, p.id);
    for (const g of p.gallery ?? []) add(g.src, p.id);
    add(p.splatUrl, p.id); // レガシー1シーン物件
    add(p.zipUrl, p.id); // レガシー1シーン物件
    for (const b of p.blueprints ?? []) add(b.url, p.id);
    }
    for (const item of p.splatItems ?? []) {
      for (const version of item.editVersions ?? []) add(version.url, p.id);
      add(item.streamUrl, p.id); // 参照保存の元ファイル（消すと編集後のシーンが開けなくなる。履歴と同じ扱いで守る）
      if(options.historyOnly)continue;
      add(item.splatUrl, p.id);
      add(item.previewVideoUrl, p.id);
      add(item.downloadFileUrl, p.id);
      for (const f of item.downloadFiles ?? []) add(f.url, p.id);
    }
  }
  // 安全網（2026-12-16 監査 B1）: 上のフィールド列挙は漏れやすい
  // （販売ZIPの絶対URL・downloadVersions・blueprints[].urlEn・photoMaps・
  // sceneTextEn.imagesEn・pageBlocks が「未使用」扱いになり、毎時の自動削除で
  // 使用中ファイルが消えうる）。物件JSONのどこかに R2 キーが文字列として
  // 現れていれば「使用中」とみなす。消し過ぎより残し過ぎを選ぶ。
  if (!options.historyOnly) {
    const texts = properties.map((p) => [p.id, JSON.stringify(p)] as const);
    for (const asset of assets) {
      if (!asset.url) continue;
      const key = (asset.r2Key || toR2Key(asset.url) || "").replace(/^\/+/, "");
      if (key.length < 8) continue;
      for (const [pid, text] of texts) {
        if (!text.includes(key)) continue;
        const list = (usage[asset.url] ??= []);
        if (!list.includes(pid)) list.push(pid);
      }
    }
  }
  return usage;
}
