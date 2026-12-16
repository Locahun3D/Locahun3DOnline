import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("./d1", () => ({ getD1: async () => null, d1GetData: vi.fn(), d1ListData: vi.fn(), d1Upsert: vi.fn(), d1Delete: vi.fn() }));
vi.mock("./audit-log", () => ({ recordAudit: vi.fn() }));
import { resolvePurchasedItem } from "./purchases";

const items = [{ id: "a" }, { id: "b" }];

describe("resolvePurchasedItem (audit MONEY-11)", () => {
  it("finds the item by id even after reordering", () => {
    expect(resolvePurchasedItem(items, { splatItemId: "b", splatItemIndex: 0 })).toEqual({ id: "b" });
  });
  it("does not fall back to the index when the purchased id is gone", () => {
    expect(resolvePurchasedItem(items, { splatItemId: "gone", splatItemIndex: 0 })).toBeNull();
  });
  it("legacy purchases without an id still use the index", () => {
    expect(resolvePurchasedItem(items, { splatItemId: "", splatItemIndex: 1 })).toEqual({ id: "b" });
  });
});
