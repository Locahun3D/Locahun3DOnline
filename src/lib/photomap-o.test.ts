import { describe, it, expect } from "vitest";
import { propertySchema } from "./schemas";

describe("photoMaps point o (2026-12-17)", () => {
  it("normalises 0..360 orientations instead of dropping the photo map", () => {
    const p = propertySchema.parse({
      id: "x", category: "studio", cover: {},
      photoMaps: [{ image: { src: "/api/r2/m.jpg", width: 10, height: 10 }, photoBase: "/api/r2/a", points: [{ id: "p1", x: 0.5, y: 0.5, yaw: 0, o: 270 }, { id: "p2", x: 0.1, y: 0.1, yaw: 0, o: -90 }, { id: "p3", x: 0.2, y: 0.2, yaw: 0 }] }],
    });
    const pts = p.photoMaps[0].points;
    expect(pts[0].o).toBe(-90);
    expect(pts[1].o).toBe(-90);
    expect(pts[2].o).toBeUndefined();
  });
});
