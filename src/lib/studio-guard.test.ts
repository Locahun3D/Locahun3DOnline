import { describe, it, expect } from "vitest";
import { protectStudioManagedFields } from "./studio-guard";
import type { Property } from "./schemas";

/** 最小限の Property を作るヘルパ（必要な欄だけ上書き）。 */
function prop(over: Partial<Property>): Property {
  return {
    splatUrl: "",
    zipUrl: "",
    zipSizeMb: 0,
    splatSizeMb: 0,
    splatItems: [],
    status: "draft",
    publishRequestedAt: null,
    ...over,
  } as Property;
}

describe("protectStudioManagedFields", () => {
  it("studio の保存では 3DGS 系フィールドを既存値で上書きする", () => {
    const incoming = prop({
      splatUrl: "evil.splat",
      splatSizeMb: 999,
      zipUrl: "evil.zip",
      zipSizeMb: 999,
      splatItems: [{ id: "x" }] as Property["splatItems"],
    });
    const existing = prop({
      splatUrl: "real.splat",
      splatSizeMb: 12,
      zipUrl: "real.zip",
      zipSizeMb: 34,
      splatItems: [],
    });

    const out = protectStudioManagedFields(incoming, existing, "studio");

    expect(out.splatUrl).toBe("real.splat");
    expect(out.splatSizeMb).toBe(12);
    expect(out.zipUrl).toBe("real.zip");
    expect(out.zipSizeMb).toBe(34);
    expect(out.splatItems).toEqual([]);
  });

  it("admin の保存では 3DGS 系フィールドをそのまま通す", () => {
    const incoming = prop({ splatUrl: "new.splat", splatSizeMb: 50 });
    const existing = prop({ splatUrl: "old.splat", splatSizeMb: 10 });

    const out = protectStudioManagedFields(incoming, existing, "admin");

    expect(out.splatUrl).toBe("new.splat");
    expect(out.splatSizeMb).toBe(50);
  });

  it("studio は status と publishRequestedAt を書き換えられない", () => {
    const incoming = prop({ status: "published", publishRequestedAt: "2026-01-01T00:00:00.000Z" });
    const existing = prop({ status: "draft", publishRequestedAt: null });

    const out = protectStudioManagedFields(incoming, existing, "studio");

    expect(out.status).toBe("draft");
    expect(out.publishRequestedAt).toBeNull();
  });

  it("既存が無い（新規作成直後）場合も studio の 3DGS 欄は空にする", () => {
    const incoming = prop({ splatUrl: "evil.splat", splatSizeMb: 999 });

    const out = protectStudioManagedFields(incoming, null, "studio");

    expect(out.splatUrl).toBe("");
    expect(out.splatSizeMb).toBe(0);
  });
});

describe("protectStudioManagedFields (2026-12-16 監査)", () => {
  it("studio は ポイント単価・同意記録・持ち主・掲載日を書き換えられない", () => {
    const existing = prop({ tokenCost: 1, ownerId: "", publishedAt: undefined, dataSaleConsent: undefined, contactEmail: "a@studio.jp" } as Partial<Property>);
    const incoming = prop({ tokenCost: 20, ownerId: "user_evil", publishedAt: "2030-01-01T00:00:00.000Z",
      dataSaleConsent: { status: "granted" } as unknown as Property["dataSaleConsent"], contactEmail: "<x>" } as unknown as Partial<Property>);
    const out = protectStudioManagedFields(incoming, existing, "studio");
    expect(out.tokenCost).toBe(1);
    expect(out.ownerId).toBe("");
    expect(out.publishedAt).toBeUndefined();
    expect(out.dataSaleConsent).toBeUndefined();
    expect(out.contactEmail).toBe("a@studio.jp");
  });
  it("正しいメールアドレスへの変更は通す", () => {
    const out = protectStudioManagedFields(prop({ contactEmail: "new@studio.jp" } as Partial<Property>), prop({ contactEmail: "a@studio.jp" } as Partial<Property>), "studio");
    expect(out.contactEmail).toBe("new@studio.jp");
  });
});

describe("restrictStudioUrlsWhenLive (audit S4)", () => {
  const base = { id: "p", status: "published", publishFlow: {}, cover: { src: "/api/r2/uploads/p/a.jpg" }, gallery: [], blueprints: [] } as unknown as Property;
  it("drops new external URLs on a published listing for studios", async () => {
    const { restrictStudioUrlsWhenLive } = await import("./studio-guard");
    const incoming = { ...base, cover: { src: "https://evil.example/t.gif" }, gallery: [{ src: "/api/r2/uploads/p/b.jpg" }], blueprints: [{ url: "//evil.example/x.pdf" }] } as unknown as Property;
    const out = restrictStudioUrlsWhenLive(incoming, base, "studio");
    expect(out.cover.src).toBe("");
    expect(out.gallery[0].src).toBe("/api/r2/uploads/p/b.jpg");
    expect(out.blueprints[0].url).toBe("");
    expect(restrictStudioUrlsWhenLive(incoming, base, "admin").cover.src).toBe("https://evil.example/t.gif");
    expect(restrictStudioUrlsWhenLive(incoming, { ...base, status: "draft", publishFlow: {} } as unknown as Property, "studio").cover.src).toBe("https://evil.example/t.gif");
  });
});
