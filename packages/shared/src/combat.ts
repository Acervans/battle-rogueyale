import { clamp, shortestAngleDelta } from "./math.js";
import type { Rarity, WeaponId } from "./protocol.js";
import type { Rng } from "./rng.js";

export type AmmoType = "light" | "heavy" | "shells";

export interface WeaponDefinition {
  id: WeaponId;
  name: string;
  ammo: AmmoType | null;
  damage: number;
  fireRate: number;
  magazine: number;
  reloadMs: number;
  range: number;
  projectileSpeed: number;
  spreadDeg: number;
  pellets: number;
  automatic: boolean;
  melee: boolean;
  coneDeg: number;
}

export interface WeaponStats {
  damage: number;
  magazine: number;
  reloadMs: number;
  spreadDeg: number;
}

export interface RarityDefinition {
  name: string;
  color: string;
  damageMultiplier: number;
  magazineMultiplier: number;
  reloadMultiplier: number;
  spreadMultiplier: number;
  weight: number;
  shape: "circle" | "square" | "triangle" | "diamond" | "star";
}

export const WEAPON_DEFINITIONS: Record<WeaponId, WeaponDefinition> = {
  pistol: {
    id: "pistol",
    name: "Pistol",
    ammo: "light",
    damage: 18,
    fireRate: 4,
    magazine: 12,
    reloadMs: 1_200,
    range: 600,
    projectileSpeed: 900,
    spreadDeg: 3,
    pellets: 1,
    automatic: false,
    melee: false,
    coneDeg: 0,
  },
  smg: {
    id: "smg",
    name: "SMG",
    ammo: "light",
    damage: 9,
    fireRate: 12,
    magazine: 30,
    reloadMs: 1_600,
    range: 500,
    projectileSpeed: 950,
    spreadDeg: 7,
    pellets: 1,
    automatic: true,
    melee: false,
    coneDeg: 0,
  },
  shotgun: {
    id: "shotgun",
    name: "Shotgun",
    ammo: "shells",
    damage: 8,
    fireRate: 1.1,
    magazine: 6,
    reloadMs: 2_200,
    range: 350,
    projectileSpeed: 800,
    spreadDeg: 12,
    pellets: 6,
    automatic: false,
    melee: false,
    coneDeg: 0,
  },
  ar: {
    id: "ar",
    name: "Assault Rifle",
    ammo: "heavy",
    damage: 14,
    fireRate: 8,
    magazine: 30,
    reloadMs: 1_800,
    range: 750,
    projectileSpeed: 1_200,
    spreadDeg: 4,
    pellets: 1,
    automatic: true,
    melee: false,
    coneDeg: 0,
  },
  sniper: {
    id: "sniper",
    name: "Sniper Rifle",
    ammo: "heavy",
    damage: 60,
    fireRate: 0.7,
    magazine: 5,
    reloadMs: 2_500,
    range: 1_200,
    projectileSpeed: 2_000,
    spreadDeg: 0.5,
    pellets: 1,
    automatic: false,
    melee: false,
    coneDeg: 0,
  },
  melee: {
    id: "melee",
    name: "Melee",
    ammo: null,
    damage: 15,
    fireRate: 2,
    magazine: 0,
    reloadMs: 0,
    range: 60,
    projectileSpeed: 0,
    spreadDeg: 0,
    pellets: 1,
    automatic: false,
    melee: true,
    coneDeg: 60,
  },
};

export const RARITY_DEFINITIONS: Record<Rarity, RarityDefinition> = {
  common: {
    name: "Common",
    color: "#9CA3AF",
    damageMultiplier: 1,
    magazineMultiplier: 1,
    reloadMultiplier: 1,
    spreadMultiplier: 1,
    weight: 50,
    shape: "circle",
  },
  uncommon: {
    name: "Uncommon",
    color: "#22C55E",
    damageMultiplier: 1.1,
    magazineMultiplier: 1.1,
    reloadMultiplier: 0.95,
    spreadMultiplier: 0.95,
    weight: 28,
    shape: "square",
  },
  rare: {
    name: "Rare",
    color: "#3B82F6",
    damageMultiplier: 1.2,
    magazineMultiplier: 1.2,
    reloadMultiplier: 0.9,
    spreadMultiplier: 0.9,
    weight: 14,
    shape: "triangle",
  },
  epic: {
    name: "Epic",
    color: "#A855F7",
    damageMultiplier: 1.35,
    magazineMultiplier: 1.3,
    reloadMultiplier: 0.85,
    spreadMultiplier: 0.85,
    weight: 6,
    shape: "diamond",
  },
  legendary: {
    name: "Legendary",
    color: "#F59E0B",
    damageMultiplier: 1.5,
    magazineMultiplier: 1.5,
    reloadMultiplier: 0.8,
    spreadMultiplier: 0.8,
    weight: 2,
    shape: "star",
  },
};

export const RARITY_ORDER: readonly Rarity[] = [
  "common",
  "uncommon",
  "rare",
  "epic",
  "legendary",
];

export const RARITY_PHASE_WEIGHTS: readonly Record<Rarity, number>[] = [
  { common: 50, uncommon: 28, rare: 14, epic: 6, legendary: 2 },
  { common: 40, uncommon: 30, rare: 18, epic: 9, legendary: 3 },
  { common: 30, uncommon: 30, rare: 22, epic: 13, legendary: 5 },
  { common: 20, uncommon: 28, rare: 26, epic: 18, legendary: 8 },
  { common: 12, uncommon: 24, rare: 28, epic: 24, legendary: 12 },
];

export const AMMO_RESERVE_CAPS: Record<AmmoType, number> = {
  light: 180,
  heavy: 120,
  shells: 60,
};

export const AMMO_PICKUP_AMOUNTS: Record<AmmoType, number> = {
  light: 30,
  heavy: 20,
  shells: 8,
};

export const INPUT_BUTTON_FIRE = 1;

export function weaponStats(id: WeaponId, rarity: Rarity): WeaponStats {
  const weapon = WEAPON_DEFINITIONS[id];
  const modifier = RARITY_DEFINITIONS[rarity];

  return {
    damage: weapon.damage * modifier.damageMultiplier,
    magazine: Math.round(weapon.magazine * modifier.magazineMultiplier),
    reloadMs: Math.round(weapon.reloadMs * modifier.reloadMultiplier),
    spreadDeg: weapon.spreadDeg * modifier.spreadMultiplier,
  };
}

export function fireIntervalMs(id: WeaponId): number {
  return 1_000 / WEAPON_DEFINITIONS[id].fireRate;
}

export function spreadAngle(aim: number, spreadDeg: number, rng: Rng): number {
  if (spreadDeg <= 0) return aim;
  const half = (spreadDeg * Math.PI) / 360;
  return aim + (rng.next() * 2 - 1) * half;
}

export function rollRarity(phase: number, rng: Rng): Rarity {
  const table = RARITY_PHASE_WEIGHTS[clamp(Math.floor(phase), 1, 5) - 1] ??
    RARITY_PHASE_WEIGHTS[0];
  if (!table) return "common";

  let total = 0;
  for (const rarity of RARITY_ORDER) total += table[rarity];
  let roll = rng.next() * total;
  for (const rarity of RARITY_ORDER) {
    roll -= table[rarity];
    if (roll <= 0) return rarity;
  }
  return "common";
}

export interface DamageResult {
  hp: number;
  armor: number;
  overshield: number;
  healthDamage: number;
  armorDamage: number;
  overshieldDamage: number;
  totalDamage: number;
}

export function applyDamage(
  hp: number,
  armor: number,
  overshield: number,
  damage: number,
): DamageResult {
  const incoming = Math.max(0, damage);
  let remaining = incoming;
  let nextOvershield = Math.max(0, overshield);
  let nextArmor = Math.max(0, armor);
  let nextHp = Math.max(0, hp);

  const overshieldDamage = Math.min(nextOvershield, remaining);
  nextOvershield -= overshieldDamage;
  remaining -= overshieldDamage;

  let armorDamage = 0;
  if (nextArmor > 0 && remaining > 0) {
    armorDamage = Math.min(nextArmor, remaining * 0.6);
    nextArmor -= armorDamage;
    remaining -= armorDamage;
  }

  const healthDamage = Math.min(nextHp, remaining);
  nextHp -= healthDamage;

  return {
    hp: nextHp,
    armor: nextArmor,
    overshield: nextOvershield,
    healthDamage,
    armorDamage,
    overshieldDamage,
    totalDamage: overshieldDamage + armorDamage + healthDamage,
  };
}

export interface SegmentHit {
  t: number;
  x: number;
  y: number;
}

export function segmentCircleHit(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  radius: number,
): SegmentHit | null {
  const dx = bx - ax;
  const dy = by - ay;
  const fx = ax - cx;
  const fy = ay - cy;
  const a = dx * dx + dy * dy;
  if (a <= 1e-9) {
    return fx * fx + fy * fy <= radius * radius ? { t: 0, x: ax, y: ay } : null;
  }

  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - radius * radius;
  const discriminant = b * b - 4 * a * c;
  if (discriminant < 0) return null;

  const root = Math.sqrt(discriminant);
  const t1 = (-b - root) / (2 * a);
  const t2 = (-b + root) / (2 * a);
  const t = t1 >= 0 && t1 <= 1 ? t1 : t2 >= 0 && t2 <= 1 ? t2 : null;
  if (t === null) return null;

  return { t, x: ax + dx * t, y: ay + dy * t };
}

export function segmentRectHit(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
): SegmentHit | null {
  const dx = bx - ax;
  const dy = by - ay;
  let tMin = 0;
  let tMax = 1;

  const axes: Array<[number, number, number, number]> = [
    [ax, dx, rx, rx + rw],
    [ay, dy, ry, ry + rh],
  ];

  for (const [origin, delta, min, max] of axes) {
    if (Math.abs(delta) < 1e-9) {
      if (origin < min || origin > max) return null;
      continue;
    }

    let t1 = (min - origin) / delta;
    let t2 = (max - origin) / delta;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  const t = tMin;
  return { t, x: ax + dx * t, y: ay + dy * t };
}

export function meleeConeContains(
  originX: number,
  originY: number,
  aim: number,
  range: number,
  coneDeg: number,
  targetX: number,
  targetY: number,
  targetRadius = 0,
): boolean {
  const dx = targetX - originX;
  const dy = targetY - originY;
  const distance = Math.hypot(dx, dy);
  if (distance > range + targetRadius) return false;
  if (distance <= targetRadius) return true;

  const angle = Math.atan2(dy, dx);
  const halfCone = (coneDeg * Math.PI) / 360;
  return Math.abs(shortestAngleDelta(aim, angle)) <= halfCone;
}
