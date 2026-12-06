import { WORLD_SIZE } from "./constants.js";
import type { Rng } from "./rng.js";

export interface ZonePhaseDefinition {
  waitMs: number;
  shrinkMs: number;
  fromRadius: number;
  toRadius: number;
  dps: number;
}

export const ZONE_PHASES: readonly ZonePhaseDefinition[] = [
  { waitMs: 120_000, shrinkMs: 60_000, fromRadius: 1_600, toRadius: 1_250, dps: 1 },
  { waitMs: 75_000, shrinkMs: 50_000, fromRadius: 1_250, toRadius: 900, dps: 2 },
  { waitMs: 60_000, shrinkMs: 45_000, fromRadius: 900, toRadius: 600, dps: 4 },
  { waitMs: 45_000, shrinkMs: 35_000, fromRadius: 600, toRadius: 350, dps: 7 },
  { waitMs: 30_000, shrinkMs: 30_000, fromRadius: 350, toRadius: 0, dps: 12 },
];

export const ZONE_TOTAL_MS = ZONE_PHASES.reduce(
  (total, phase) => total + phase.waitMs + phase.shrinkMs,
  0,
);
export const ZONE_INITIAL_RADIUS = ZONE_PHASES[0]?.fromRadius ?? 1_600;

export interface ZoneCircle {
  x: number;
  y: number;
  r: number;
}

export function initialZoneCircle(rng: Rng): ZoneCircle {
  const range = WORLD_SIZE * 0.25;
  return {
    x: WORLD_SIZE / 2 + (rng.next() * 2 - 1) * range,
    y: WORLD_SIZE / 2 + (rng.next() * 2 - 1) * range,
    r: ZONE_INITIAL_RADIUS,
  };
}

export function sampleNextZoneCircle(
  rng: Rng,
  current: ZoneCircle,
  nextRadius: number,
): ZoneCircle {
  const maxOffset = Math.max(0, current.r - nextRadius);
  const angle = rng.next() * Math.PI * 2;
  const distance = Math.sqrt(rng.next()) * maxOffset;
  return {
    x: current.x + Math.cos(angle) * distance,
    y: current.y + Math.sin(angle) * distance,
    r: nextRadius,
  };
}

export function interpolateZoneCircle(
  from: ZoneCircle,
  to: ZoneCircle,
  progress: number,
): ZoneCircle {
  const t = Math.max(0, Math.min(1, progress));
  return {
    x: from.x + (to.x - from.x) * t,
    y: from.y + (to.y - from.y) * t,
    r: from.r + (to.r - from.r) * t,
  };
}
