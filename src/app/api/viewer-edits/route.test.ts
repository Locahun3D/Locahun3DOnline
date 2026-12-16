import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ user: vi.fn(), list: vi.fn(), usage: vi.fn(), save: vi.fn(), edits: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/dal", () => ({ getCurrentUser: m.user }));
vi.mock("@/lib/store", () => ({ repo: { list: m.list } }));
vi.mock("@/lib/viewer-edits", async (orig) => ({
  ...(await orig<typeof import("@/lib/viewer-edits")>()),
  viewerEditUsage: m.usage,
  saveViewerEdit: m.save,
  listViewerEdits: m.edits,
}));

import { POST } from "./route";

const SRC = "/api/r2/assets/splat/scene.zip";
const zip = (n: number) => {
  const b = new Uint8Array(n);
  b.set([0x50, 0x4b, 0x03, 0x04]);
  return b;
};
const post = (body: BodyInit, headers: Record<string, string> = {}): Promise<Response> =>
  POST(new Request(`https://locahun3d.com/api/viewer-edits?src=${encodeURIComponent(SRC)}&name=x`, { method: "POST", body, headers, duplex: "half" } as RequestInit)) as Promise<Response>;

beforeEach(() => {
  vi.clearAllMocks();
  m.user.mockResolvedValue({ id: "u1", role: "studio", status: "active", plan: "free", linkedPropertyIds: [] });
  m.list.mockResolvedValue([{ id: "p", status: "published", ownerId: "other", splatItems: [{ splatUrl: SRC }] }]);
  m.usage.mockResolvedValue({ count: 0, bytes: 0 });
  m.edits.mockResolvedValue([]);
  m.save.mockResolvedValue({ id: "abcdef", name: "x", savedAt: "", size: 100 });
});

describe("viewer-edits POST (audit B10/S6)", () => {
  it("saves a small ZIP on a published scene", async () => {
    expect((await post(zip(100))).status).toBe(200);
    expect(m.save).toHaveBeenCalled();
  });

  it("refuses scenes of another owner's draft", async () => {
    m.list.mockResolvedValue([{ id: "p", status: "draft", ownerId: "other", splatItems: [{ splatUrl: SRC }] }]);
    expect((await post(zip(100))).status).toBe(404);
  });

  it("stops reading a chunked body past the cap", async () => {
    const big = 31 * 1024 * 1024;
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(zip(1024 * 1024));
        for (let i = 1; i < big / (1024 * 1024); i++) c.enqueue(new Uint8Array(1024 * 1024));
        c.close();
      },
    });
    expect((await post(stream)).status).toBe(413);
    expect(m.save).not.toHaveBeenCalled();
  });

  it("applies the per-user quota to non-admins only", async () => {
    m.usage.mockResolvedValue({ count: 1, bytes: 500 * 1024 * 1024 });
    expect((await post(zip(100))).status).toBe(409);
    m.user.mockResolvedValue({ id: "a", role: "admin", status: "active", plan: "free" });
    expect((await post(zip(100))).status).toBe(200);
  });
});
