import { describe, expect, it } from "vitest";
import { isFreeEmailDomain } from "./free-email-domains";

describe("isFreeEmailDomain (audit A7)", () => {
  it("treats personal domains as free and company domains as not", () => {
    expect(isFreeEmailDomain("a@gmail.com")).toBe(true);
    expect(isFreeEmailDomain("a@studio.co.jp")).toBe(false);
  });

  it("treats accounts without an e-mail as not a company address", () => {
    expect(isFreeEmailDomain("user_abc@clerk.local")).toBe(true);
    expect(isFreeEmailDomain("")).toBe(true);
    expect(isFreeEmailDomain("no-at-sign")).toBe(true);
  });
});
