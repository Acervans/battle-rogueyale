import { describe, expect, it } from "vitest";

import {
  NPC_DEFINITIONS,
  NPC_DROP_RATES,
  npcStats,
} from "../src/npc.js";
import {
  ACTIVE_ABILITY_IDS,
  PASSIVE_ABILITY_IDS,
  abilityCooldownMs,
  abilityName,
} from "../src/abilities.js";

describe("NPC definitions", () => {
  it("scales health and damage by phase and caps at phase five", () => {
    expect(npcStats("grunt", 1).hp).toBe(40);
    expect(npcStats("grunt", 3).hp).toBe(60);
    expect(npcStats("grunt", 5).hp).toBe(80);
    expect(npcStats("grunt", 99).hp).toBe(80);
    expect(npcStats("brute", 3).damage).toBeCloseTo(20 * 1.4);
    expect(npcStats("brute", 5).damage).toBeCloseTo(36);
  });

  it("gives brutes a speed bonus after phase two only", () => {
    expect(npcStats("brute", 1).speed).toBe(90);
    expect(npcStats("brute", 2).speed).toBe(90);
    expect(npcStats("brute", 3).speed).toBeCloseTo(99);
    expect(npcStats("brute", 5).speed).toBeCloseTo(117);
    expect(npcStats("grunt", 5).speed).toBe(NPC_DEFINITIONS.grunt.speed);
  });

  it("defines independent elite drop rolls", () => {
    expect(NPC_DROP_RATES.brute).toEqual({ weapon: 0.4, consumable: 0.5, powerup: 0.35 });
    expect(NPC_DROP_RATES.grunt.powerup).toBe(0.08);
  });
});

describe("ability catalog", () => {
  it("contains four active and four passive abilities", () => {
    expect(ACTIVE_ABILITY_IDS).toHaveLength(4);
    expect(PASSIVE_ABILITY_IDS).toHaveLength(4);
    expect(abilityName("shield_regen")).toBe("Shield Regen");
  });

  it("applies overclock to active cooldowns", () => {
    expect(abilityCooldownMs("blink", 1)).toBe(8_000);
    expect(abilityCooldownMs("blink", 1, 1)).toBe(6_800);
    expect(abilityCooldownMs("blink", 1, 2)).toBe(6_000);
  });
});
