import { describe, it, expect } from "vitest";
import { parseCspReports } from "./csp-report";

describe("parseCspReports", () => {
  it("reads the legacy application/csp-report body and keeps only origin and path", () => {
    expect(parseCspReports({ "csp-report": { "document-uri": "https://locahun3d.com/properties/tasuki?x=1", "violated-directive": "script-src-elem", "blocked-uri": "https://evil.example/a.js?k=secret" } }))
      .toEqual([{ directive: "script-src-elem", blocked: "https://evil.example", page: "/properties/tasuki" }]);
  });
  it("reads Reporting API arrays, ignores other report types, and maps inline/data", () => {
    const r = parseCspReports([
      { type: "csp-violation", body: { documentURL: "https://locahun3d.com/", effectiveDirective: "script-src-elem", blockedURL: "inline" } },
      { type: "csp-violation", body: { documentURL: "https://locahun3d.com/works/a.html", effectiveDirective: "img-src", blockedURL: "data:image/png;base64,AAA" } },
      { type: "deprecation", body: {} },
    ]);
    expect(r).toEqual([
      { directive: "script-src-elem", blocked: "inline", page: "/" },
      { directive: "img-src", blocked: "data", page: "/works/a.html" },
    ]);
  });
  it("returns nothing for junk", () => {
    expect(parseCspReports(null)).toEqual([]);
    expect(parseCspReports({ foo: 1 })).toEqual([]);
  });
});
