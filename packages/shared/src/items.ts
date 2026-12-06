import type { AmmoType } from "./combat.js";

export const CONSUMABLE_IDS = ["bandage", "medkit", "shield_cell"] as const;
export type ConsumableId = (typeof CONSUMABLE_IDS)[number];

export interface ConsumableDefinition {
  id: ConsumableId;
  name: string;
  effect: "heal" | "armor";
  amount: number;
  max: number;
  useMs: number;
  stack: number;
}

export const CONSUMABLE_DEFINITIONS: Record<ConsumableId, ConsumableDefinition> = {
  bandage: {
    id: "bandage",
    name: "Bandage",
    effect: "heal",
    amount: 15,
    max: 75,
    useMs: 3_000,
    stack: 3,
  },
  medkit: {
    id: "medkit",
    name: "Medkit",
    effect: "heal",
    amount: 50,
    max: 100,
    useMs: 5_000,
    stack: 3,
  },
  shield_cell: {
    id: "shield_cell",
    name: "Shield Cell",
    effect: "armor",
    amount: 25,
    max: 100,
    useMs: 2_000,
    stack: 3,
  },
};

export const LOOTABLE_WEAPONS = ["smg", "shotgun", "ar", "sniper"] as const;
export const FLOOR_AMMO_TYPES: readonly AmmoType[] = ["light", "heavy", "shells"];

export function isConsumableId(value: string): value is ConsumableId {
  return (CONSUMABLE_IDS as readonly string[]).includes(value);
}
