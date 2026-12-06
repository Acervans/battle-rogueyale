import { describe, expect, it } from "vitest";

import { sanitizeName, uniqueName, validateName } from "../src/names.js";

describe("sanitizeName", () => {
  it("trims and collapses whitespace", () => {
    expect(sanitizeName("  Ada   Lovelace  ")).toBe("Ada Lovelace");
  });

  it("removes control and zero-width characters", () => {
    expect(sanitizeName("A\u0000d\u200Ba\uFEFF")).toBe("Ada");
  });

  it("normalizes and truncates to 16 code points", () => {
    const result = sanitizeName("abcdefghijklmnopqrstuvwxyz");
    expect(Array.from(result)).toHaveLength(16);
    expect(result).toBe("abcdefghijklmnop");
  });
});

describe("validateName", () => {
  it("accepts normal and Unicode names", () => {
    expect(validateName("Ada")).toEqual({ ok: true, name: "Ada" });
    expect(validateName("José").ok).toBe(true);
    expect(validateName("玩家 1").ok).toBe(true);
  });

  it("rejects names that are too short", () => {
    expect(validateName(" A ").ok).toBe(false);
  });

  it("rejects markup and emoji", () => {
    expect(validateName("Ada<script>").ok).toBe(false);
    expect(validateName("Ada 🚀").ok).toBe(false);
  });
});

describe("uniqueName", () => {
  it("appends a numeric suffix", () => {
    expect(uniqueName("Ada", ["Ada"])).toBe("Ada#2");
    expect(uniqueName("Ada", ["Ada", "ada#2"])).toBe("Ada#3");
  });

  it("keeps the result within 16 code points", () => {
    const result = uniqueName("abcdefghijklmnop", ["abcdefghijklmnop"]);
    expect(Array.from(result).length).toBeLessThanOrEqual(16);
    expect(result.endsWith("#2")).toBe(true);
  });
});
