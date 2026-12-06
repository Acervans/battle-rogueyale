import { describe, expect, it } from "vitest";

import {
  ZONE_PHASES,
  ZONE_TOTAL_MS,
  initialZoneCircle,
  interpolateZoneCircle,
  sampleNextZoneCircle,
  type ZoneCircle,
} from "../src/zone.js";
import { createRng } from "../src/rng.js";

describe("zone math", () => {
  it("matches the configured five-phase schedule", () => {
    expect(ZONE_PHASES).toHaveLength(5);
    expect(ZONE_TOTAL_MS).toBe(550_000);
    expect(ZONE_PHASES.map((phase) => phase.fromRadius)).toEqual([1600, 1250, 900, 600, 350]);
    expect(ZONE_PHASES.map((phase) => phase.toRadius)).toEqual([1250, 900, 600, 350, 0]);
    expect(ZONE_PHASES.map((phase) => phase.dps)).toEqual([1, 2, 4, 7, 12]);
  });

  it("samples the next circle fully inside the previous circle", () => {
    const rng = createRng(123);
    for (let index = 0; index < 200; index += 1) {
      const current: ZoneCircle = { x: 1600, y: 1600, r: 900 };
      const next = sampleNextZoneCircle(rng, current, 600);
      expect(Math.hypot(next.x - current.x, next.y - current.y)).toBeLessThanOrEqual(300);
      expect(next.r).toBe(600);
    }
  });

  it("interpolates centers and radii linearly and clamps progress", () => {
    const from = { x: 10, y: 20, r: 100 };
    const to = { x: 110, y: 220, r: 0 };
    expect(interpolateZoneCircle(from, to, 0)).toEqual(from);
    expect(interpolateZoneCircle(from, to, 1)).toEqual(to);
    expect(interpolateZoneCircle(from, to, 0.5)).toEqual({ x: 60, y: 120, r: 50 });
    expect(interpolateZoneCircle(from, to, -2)).toEqual(from);
    expect(interpolateZoneCircle(from, to, 3)).toEqual(to);
  });

  it("places the initial center inside the central half of the map", () => {
    const rng = createRng(99);
    for (let index = 0; index < 100; index += 1) {
      const circle = initialZoneCircle(rng);
      expect(Math.abs(circle.x - 1600)).toBeLessThanOrEqual(800);
      expect(Math.abs(circle.y - 1600)).toBeLessThanOrEqual(800);
      expect(circle.r).toBe(1600);
    }
  });
});
