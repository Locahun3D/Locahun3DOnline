import { describe, expect, it } from "vitest";
import { readEnvironmentRad } from "./zip-stored-entry";

/** 無圧縮だけの最小 ZIP（テスト用） */
function zipSync(files: Record<string, [Uint8Array, unknown] | Uint8Array>): Uint8Array {
  const parts: number[] = [], cd: number[] = [];
  const u16 = (a: number[], v: number) => a.push(v & 255, (v >> 8) & 255);
  const u32 = (a: number[], v: number) => a.push(v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255);
  let n = 0;
  for (const [name, f] of Object.entries(files)) {
    const data = Array.isArray(f) ? f[0] : f, nm = new TextEncoder().encode(name), off = parts.length;
    u32(parts, 0x04034b50); u16(parts, 20); u16(parts, 0); u16(parts, 0); u32(parts, 0); u32(parts, 0); u32(parts, data.length); u32(parts, data.length); u16(parts, nm.length); u16(parts, 0);
    parts.push(...nm, ...data);
    u32(cd, 0x02014b50); u16(cd, 20); u16(cd, 20); u16(cd, 0); u16(cd, 0); u32(cd, 0); u32(cd, 0); u32(cd, data.length); u32(cd, data.length); u16(cd, nm.length); u16(cd, 0); u16(cd, 0); u16(cd, 0); u16(cd, 0); u32(cd, 0); u32(cd, off);
    cd.push(...nm); n++;
  }
  const cdOff = parts.length; parts.push(...cd);
  u32(parts, 0x06054b50); u16(parts, 0); u16(parts, 0); u16(parts, n); u16(parts, n); u32(parts, cd.length); u32(parts, cdOff); u16(parts, 0);
  return new Uint8Array(parts);
}

describe("readEnvironmentRad", () => {
  const env = new Uint8Array([1, 2, 3, 4, 5, 6, 7]);
  const zip = zipSync({ "splat/0_Main.rad": [new Uint8Array(4096), { level: 0 }], "splat/env_environment.rad": [env, { level: 0 }], "project.json": new TextEncoder().encode("{}") });
  const read = async (o: number, l: number) => zip.slice(o, o + l);
  it("finds the stored environment RAD through the central directory", async () => {
    const got = await readEnvironmentRad(read, zip.byteLength);
    expect(got?.name).toBe("env_environment.rad");
    expect(Array.from(got!.bytes)).toEqual(Array.from(env));
  });
  it("returns null when there is no environment layer", async () => {
    const z2 = zipSync({ "splat/0_Main.rad": [new Uint8Array(10), { level: 0 }] });
    expect(await readEnvironmentRad(async (o, l) => z2.slice(o, o + l), z2.byteLength)).toBeNull();
  });
});
