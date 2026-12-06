import { describe, expect, it } from "vitest";

import {
  RARITY_PHASE_WEIGHTS,
  WEAPON_DEFINITIONS,
  applyDamage,
  fireIntervalMs,
  meleeConeContains,
  rollRarity,
  segmentCircleHit,
  segmentRectHit,
  spreadAngle,
  weaponStats,
} from "../src/combat.js";
import { createRng } from "../src/rng.js";

describe("weapon definitions", () => {
  it("matches the spec fire rates and magazines", () => {
    expect(WEAPON_DEFINITIONS.pistol.damage).toBe(18);
    expect(WEAPON_DEFINITIONS.smg.fireRate).toBe(12);
    expect(WEAPON_DEFINITIONS.shotgun.pellets).toBe(6);
    expect(WEAPON_DEFINITIONS.ar.magazine).toBe(30);
    expect(WEAPON_DEFINITIONS.sniper.range).toBe(1_200);
    expect(WEAPON_DEFINITIONS.melee.ammo).toBeNull();
    expect(fireIntervalMs("pistol")).toBe(250);
  });

  it("applies rarity damage, magazine, reload, and spread modifiers", () => {
    const common = weaponStats("ar", "common");
    const legendary = weaponStats("ar", "legendary");

    expect(common).toEqual({
      damage: 14,
      magazine: 30,
      reloadMs: 1_800,
      spreadDeg: 4,
    });
    expect(legendary.damage).toBeCloseTo(21, 5);
    expect(legendary.magazine).toBe(45);
    expect(legendary.reloadMs).toBe(1_440);
    expect(legendary.spreadDeg).toBeCloseTo(3.2, 5);
  });

  it("rolls rarity from the phase table", () => {
    const rng = createRng(7);
    for (let phase = 1; phase <= 5; phase += 1) {
      const counts: Record<string, number> = {};
      for (let index = 0; index < 2_000; index += 1) {
        const rarity = rollRarity(phase, rng);
        counts[rarity] = (counts[rarity] ?? 0) + 1;
      }
      expect(counts.common ?? 0).toBeGreaterThan(0);
      expect(RARITY_PHASE_WEIGHTS[phase - 1]?.legendary).toBeGreaterThan(0);
    }

    const phaseOne = createRng(99);
    const phaseFive = createRng(99);
    let phaseOneLegendary = 0;
    let phaseFiveLegendary = 0;
    for (let index = 0; index < 5_000; index += 1) {
      if (rollRarity(1, phaseOne) === "legendary") phaseOneLegendary += 1;
      if (rollRarity(5, phaseFive) === "legendary") phaseFiveLegendary += 1;
    }
    expect(phaseFiveLegendary).toBeGreaterThan(phaseOneLegendary);
  });
});

describe("damage and collision helpers", () => {
  it("splits damage between overshield, armor, and health", () => {
    expect(applyDamage(100, 100, 0, 50)).toMatchObject({
      hp: 80,
      armor: 70,
      overshield: 0,
      healthDamage: 20,
      armorDamage: 30,
      totalDamage: 50,
    });

    expect(applyDamage(100, 0, 60, 100)).toMatchObject({
      hp: 60,
      armor: 0,
      overshield: 0,
      healthDamage: 40,
      overshieldDamage: 60,
      totalDamage: 100,
    });

    expect(applyDamage(5, 10, 0, 100)).toMatchObject({
      hp: 0,
      armor: 0,
      healthDamage: 5,
      armorDamage: 10,
      totalDamage: 15,
    });
  });

  it("finds segment intersections with circles and rectangles", () => {
    expect(segmentCircleHit(0, 0, 100, 0, 50, 0, 10)).toMatchObject({
      t: 0.4,
      x: 40,
      y: 0,
    });
    expect(segmentCircleHit(0, 0, 100, 0, 50, 30, 10)).toBeNull();
    expect(segmentRectHit(0, 0, 100, 0, 40, -10, 20, 20)).toMatchObject({
      t: 0.4,
      x: 40,
      y: 0,
    });
    expect(segmentRectHit(0, 0, 100, 0, 40, 20, 20, 20)).toBeNull();
  });

  it("checks melee cones and spread bounds", () => {
    expect(meleeConeContains(0, 0, 0, 60, 60, 50, 0)).toBe(true);
    expect(meleeConeContains(0, 0, 0, 60, 60, 0, 50)).toBe(false);
    expect(meleeConeContains(0, 0, 0, 60, 60, 70, 0)).toBe(false);
    expect(meleeConeContains(0, 0, 0, 60, 60, 50, 50, 16)).toBe(false);

    const rng = createRng(3);
    for (let index = 0; index < 100; index += 1) {
      const angle = spreadAngle(1, 12, rng);
      expect(Math.abs(angle - 1)).toBeLessThanOrEqual((12 * Math.PI) / 360 + 1e-9);
    }
  });
});
