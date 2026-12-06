import type { NpcKind } from "./protocol.js";

export interface NpcDefinition {
  kind: NpcKind;
  name: string;
  hp: number;
  damage: number;
  speed: number;
  attackCooldownMs: number;
  range: number;
  aggroRadius: number;
  radius: number;
  color: string;
  shape: "circle" | "triangle" | "diamond";
}

export const NPC_DEFINITIONS: Record<NpcKind, NpcDefinition> = {
  grunt: {
    kind: "grunt",
    name: "Grunt",
    hp: 40,
    damage: 8,
    speed: 140,
    attackCooldownMs: 800,
    range: 50,
    aggroRadius: 300,
    radius: 14,
    color: "#ff8787",
    shape: "circle",
  },
  spitter: {
    kind: "spitter",
    name: "Spitter",
    hp: 30,
    damage: 6,
    speed: 100,
    attackCooldownMs: 1_500,
    range: 450,
    aggroRadius: 350,
    radius: 13,
    color: "#b197fc",
    shape: "diamond",
  },
  brute: {
    kind: "brute",
    name: "Brute",
    hp: 150,
    damage: 20,
    speed: 90,
    attackCooldownMs: 1_200,
    range: 60,
    aggroRadius: 250,
    radius: 22,
    color: "#ff922b",
    shape: "triangle",
  },
};

export interface NpcStats {
  hp: number;
  damage: number;
  speed: number;
}

export function npcStats(kind: NpcKind, phase: number): NpcStats {
  const definition = NPC_DEFINITIONS[kind];
  const cappedPhase = Math.min(5, Math.max(1, Math.floor(phase)));
  let speedMultiplier = 1;
  if (kind === "brute" && cappedPhase > 2) {
    speedMultiplier += 0.1 * (cappedPhase - 2);
  }
  return {
    hp: Math.round(definition.hp * (1 + 0.25 * (cappedPhase - 1))),
    damage: definition.damage * (1 + 0.2 * (cappedPhase - 1)),
    speed: definition.speed * speedMultiplier,
  };
}

export const NPC_DROP_RATES: Record<
  NpcKind,
  { weapon: number; consumable: number; powerup: number }
> = {
  grunt: { weapon: 0.1, consumable: 0.2, powerup: 0.08 },
  spitter: { weapon: 0.1, consumable: 0.2, powerup: 0.08 },
  brute: { weapon: 0.4, consumable: 0.5, powerup: 0.35 },
};
