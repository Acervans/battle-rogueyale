import { describe, expect, it } from "vitest";

import { isOriginAllowed } from "../src/origin.js";

describe("isOriginAllowed", () => {
  it("allows non-browser clients without an Origin header", () => {
    expect(isOriginAllowed(undefined, "localhost:8080", [])).toBe(true);
  });

  it("allows same-origin requests", () => {
    expect(isOriginAllowed("http://localhost:8080", "localhost:8080", [])).toBe(true);
    expect(isOriginAllowed("https://game.example.com", "game.example.com", [])).toBe(
      true,
    );
  });

  it("rejects cross-origin requests by default", () => {
    expect(isOriginAllowed("http://evil.example", "localhost:8080", [])).toBe(false);
    expect(isOriginAllowed("http://localhost:5173", "localhost:8080", [])).toBe(false);
  });

  it("honors an explicit allowlist", () => {
    const allowed = ["http://localhost:5173", "https://game.example.com"];
    expect(isOriginAllowed("http://localhost:5173", "localhost:8080", allowed)).toBe(
      true,
    );
    expect(isOriginAllowed("https://game.example.com", "localhost:8080", allowed)).toBe(
      true,
    );
    expect(isOriginAllowed("https://other.example", "localhost:8080", allowed)).toBe(
      false,
    );
  });

  it("supports the wildcard", () => {
    expect(isOriginAllowed("http://evil.example", "localhost:8080", "*")).toBe(true);
  });

  it("rejects malformed and non-HTTP origins", () => {
    expect(isOriginAllowed("not a url", "localhost:8080", [])).toBe(false);
    expect(isOriginAllowed("file://localhost", "localhost:8080", [])).toBe(false);
  });
});
