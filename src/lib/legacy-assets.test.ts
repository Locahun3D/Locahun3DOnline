import { describe, expect, it } from "vitest";
import { isLegacyMarketingAssetPath as ok } from "./legacy-assets";

describe("isLegacyMarketingAssetPath", () => {
  it("allows legacy marketing media", () => {
    expect(ok(["Digiloke_OG_Cover.jpg"])).toBe(true);
    expect(ok(["works-header.css"])).toBe(true);
    expect(ok(["logo", "locahun3d-logo-dark-amber.png"])).toBe(true);
  });
  it("blocks product uploads and non-media", () => {
    expect(ok(["zip", "abc-sale.zip"])).toBe(false);
    expect(ok(["splat", "abc-scene.zip"])).toBe(false);
    expect(ok(["splat", "abc.rad"])).toBe(false);
    expect(ok(["image", "abc.jpg"])).toBe(false);
    expect(ok(["document", "abc.pdf"])).toBe(false);
    expect(ok(["scene.zip"])).toBe(false);
    expect(ok(["a.rad"])).toBe(false);
    expect(ok(["logo", "build_logo.py"])).toBe(false);
    expect(ok([])).toBe(false);
  });
});
