import { describe, it, expect } from "vitest";
import { generateReceiptHtml } from "./receipt";

describe("generateReceiptHtml", () => {
  it("物件名などの HTML を無害化する（2026-12-16 監査）", () => {
    const html = generateReceiptHtml({
      id: "abcdef123456", propertyTitle: "<img src=x onerror=alert(1)>", itemLabel: "<b>x</b>", priceYen: 1000,
      userEmail: "a@b.jp", createdAt: "2026-12-16T00:00:00.000Z", completedAt: "2026-12-16T00:00:00.000Z",
      licenseLabel: "<script>", licenseDesc: "\"'", en: false,
    } as unknown as Parameters<typeof generateReceiptHtml>[0]);
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("<b>x</b>");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });
});
