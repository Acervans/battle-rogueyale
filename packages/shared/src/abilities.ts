export const ACTIVE_ABILITY_IDS = ["blink", "heal", "shield", "shockwave"] as const;
export const PASSIVE_ABILITY_IDS = [
  "shield_regen",
  "swift",
  "overclock",
  "fast_hands",
] as const;

export type ActiveAbilityId = (typeof ACTIVE_ABILITY_IDS)[number];
export type PassiveAbilityId = (typeof PASSIVE_ABILITY_IDS)[number];
export type AbilityId = ActiveAbilityId | PassiveAbilityId;

export interface ActiveAbilityDefinition {
  id: ActiveAbilityId;
  name: string;
  cooldownMs: [number, number];
  description: string;
}

export interface PassiveAbilityDefinition {
  id: PassiveAbilityId;
  name: string;
  description: string;
}

export const ACTIVE_ABILITIES: Record<ActiveAbilityId, ActiveAbilityDefinition> = {
  blink: {
    id: "blink",
    name: "Blink",
    cooldownMs: [8_000, 8_000],
    description: "Teleport toward aim",
  },
  heal: {
    id: "heal",
    name: "Heal",
    cooldownMs: [20_000, 20_000],
    description: "Channel to restore health",
  },
  shield: {
    id: "shield",
    name: "Shield",
    cooldownMs: [25_000, 25_000],
    description: "Gain a temporary overshield",
  },
  shockwave: {
    id: "shockwave",
    name: "Shockwave",
    cooldownMs: [12_000, 12_000],
    description: "Damage and push nearby enemies",
  },
};

export const PASSIVE_ABILITIES: Record<PassiveAbilityId, PassiveAbilityDefinition> = {
  shield_regen: {
    id: "shield_regen",
    name: "Shield Regen",
    description: "Regenerate armor after avoiding damage",
  },
  swift: {
    id: "swift",
    name: "Swift",
    description: "Move faster",
  },
  overclock: {
    id: "overclock",
    name: "Overclock",
    description: "Reduce active ability cooldowns",
  },
  fast_hands: {
    id: "fast_hands",
    name: "Fast Hands",
    description: "Reload faster",
  },
};

export function isActiveAbilityId(value: string): value is ActiveAbilityId {
  return (ACTIVE_ABILITY_IDS as readonly string[]).includes(value);
}

export function isPassiveAbilityId(value: string): value is PassiveAbilityId {
  return (PASSIVE_ABILITY_IDS as readonly string[]).includes(value);
}

export function isAbilityId(value: string): value is AbilityId {
  return isActiveAbilityId(value) || isPassiveAbilityId(value);
}

export function abilityName(id: string): string {
  if (isActiveAbilityId(id)) return ACTIVE_ABILITIES[id].name;
  if (isPassiveAbilityId(id)) return PASSIVE_ABILITIES[id].name;
  return id.replaceAll("_", " ");
}

export function abilityCooldownMs(id: ActiveAbilityId, level: number, overclockLevel = 0): number {
  const base = ACTIVE_ABILITIES[id].cooldownMs[Math.min(1, Math.max(0, level - 1))] ?? 8_000;
  const reduction = overclockLevel >= 2 ? 0.25 : overclockLevel >= 1 ? 0.15 : 0;
  return Math.round(base * (1 - reduction));
}
