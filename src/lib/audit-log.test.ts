import { describe, it, expect, vi } from "vitest";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require("node:sqlite");

vi.mock("server-only", () => ({}));
const sqlite = new DatabaseSync(":memory:");
const db = { prepare: (sql: string) => { const st = sqlite.prepare(sql) as { run: (...a: never[]) => unknown; all: (...a: never[]) => unknown[]; get: (...a: never[]) => unknown }; let args: unknown[] = [];
  const o = { bind: (...a: unknown[]) => { args = a; return o; }, run: async () => st.run(...(args as never[])), all: async () => ({ results: st.all(...(args as never[])) }), first: async () => st.get(...(args as never[])) }; return o; } };
vi.mock("./d1", () => ({ getD1: async () => db }));
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: "u1" }) }));
vi.mock("./users", () => ({ userRepo: { get: async () => ({ id: "u1", email: "a@kwi.jp", role: "admin" }) } }));

const { recordAudit, listAudit, changedFields } = await import("./audit-log");

describe("audit-log", () => {
  it("creates the table on first use and records who did what", async () => {
    await recordAudit("property.save", "luna", { status: ["draft", "published"] });
    await recordAudit("property.delete", "old");
    const rows = await listAudit();
    expect(rows.map((r) => r.action)).toEqual(["property.delete", "property.save"]);
    expect(rows[1]).toMatchObject({ actorEmail: "a@kwi.jp", actorRole: "admin", target: "luna", detail: { status: ["draft", "published"] } });
    expect((await listAudit({ target: "luna" })).length).toBe(1);
  });
  it("changedFields reports only watched keys that changed", () => {
    expect(changedFields({ role: "individual", plan: "free", tokens: 1 }, { role: "studio", plan: "free", tokens: 9 }, ["role", "plan"])).toEqual({ role: ["individual", "studio"] });
    expect(changedFields(null, { role: "admin" }, ["role"])).toEqual({ role: [null, "admin"] });
  });
});
