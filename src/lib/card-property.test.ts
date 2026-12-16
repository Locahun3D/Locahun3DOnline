import { describe, expect, it } from "vitest";
import type { Property } from "./schemas";
import { toCardProperty } from "./card-property";

describe("toCardProperty", () => {
  it("drops private fields and keeps card fields", () => {
    const p = ({ tags: [], publishFlow: { requestedBy: "op@example.com" }, dataSaleConsent: { keyHash: "h" },
      id: "x",
      title: "T",
      ownerId: "user_secret",
      contactEmail: "owner@example.com",
      splatNotes: "internal",
      splatItems: [
        { id: "a", splatUrl: "/api/r2/assets/splat/a.zip", forSale: true, notes: "n",
          downloadFiles: [{ format: "PLY", url: "/api/r2/assets/zip/secret.zip" }] },
        { id: "b", splatUrl: "/api/r2/assets/splat/b.zip", accessLevel: "nda_only" },
      ],
    }) as unknown as Property;
    const c = toCardProperty(p);
    const json = JSON.stringify(c);
    for (const bad of ["user_secret", "owner@example.com", "internal", "secret.zip", "assets/splat", "publishFlow", "dataSaleConsent", "nda_only"]) {
      expect(json).not.toContain(bad);
    }
    expect(c.title).toBe("T");
    expect(c.splatItems).toHaveLength(1);
    expect(c.splatItems[0].forSale).toBe(true);
    expect(!!c.splatItems[0].splatUrl).toBe(true);
  });
});
