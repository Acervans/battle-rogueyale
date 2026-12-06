import {
  CRATE_RADIUS,
  MAP_MAX_POIS,
  MAP_MIN_POIS,
  MAP_POI_MIN_SEPARATION,
  PLAYER_RADIUS,
  WORLD_SIZE,
} from "./constants.js";
import { sha256Hex } from "./hash.js";
import { clamp, distanceSq } from "./math.js";
import { createRng, type Rng } from "./rng.js";

export const POI_KINDS = [
  "warehouse",
  "camp",
  "ruins",
  "gas_station",
  "bunker",
] as const;

export type PoiKind = (typeof POI_KINDS)[number];

export interface MapPoint {
  x: number;
  y: number;
}

export interface MapPoi extends MapPoint {
  id: number;
  kind: PoiKind;
  w: number;
  h: number;
}

export type MapObstacle =
  | {
      id: number;
      kind: "rect";
      x: number;
      y: number;
      w: number;
      h: number;
    }
  | {
      id: number;
      kind: "circle";
      x: number;
      y: number;
      r: number;
    };

export interface MapCrate extends MapPoint {
  id: number;
}

export interface MapDescriptor {
  version: 1;
  seed: number;
  worldSize: number;
  pois: MapPoi[];
  obstacles: MapObstacle[];
  crates: MapCrate[];
  spawns: MapPoint[];
  lootSpawns: MapPoint[];
}

interface PoiSize {
  minW: number;
  maxW: number;
  minH: number;
  maxH: number;
}

const POI_SIZES: Record<PoiKind, PoiSize> = {
  warehouse: { minW: 320, maxW: 400, minH: 240, maxH: 300 },
  camp: { minW: 260, maxW: 340, minH: 220, maxH: 300 },
  ruins: { minW: 280, maxW: 360, minH: 240, maxH: 320 },
  gas_station: { minW: 260, maxW: 330, minH: 200, maxH: 260 },
  bunker: { minW: 240, maxW: 300, minH: 200, maxH: 260 },
};

type AddRect = (x: number, y: number, w: number, h: number) => void;
type AddCircle = (x: number, y: number, r: number) => void;

function circleRectOverlap(
  x: number,
  y: number,
  radius: number,
  rect: Extract<MapObstacle, { kind: "rect" }>,
): boolean {
  const closestX = clamp(x, rect.x, rect.x + rect.w);
  const closestY = clamp(y, rect.y, rect.y + rect.h);
  return distanceSq(x, y, closestX, closestY) < radius * radius;
}

function circleCircleOverlap(
  x: number,
  y: number,
  radius: number,
  otherX: number,
  otherY: number,
  otherRadius: number,
): boolean {
  return distanceSq(x, y, otherX, otherY) < (radius + otherRadius) ** 2;
}

function pointBlocked(
  x: number,
  y: number,
  radius: number,
  obstacles: readonly MapObstacle[],
  crates: readonly MapCrate[],
): boolean {
  for (const obstacle of obstacles) {
    if (obstacle.kind === "rect") {
      if (circleRectOverlap(x, y, radius, obstacle)) return true;
    } else if (circleCircleOverlap(x, y, radius, obstacle.x, obstacle.y, obstacle.r)) {
      return true;
    }
  }

  for (const crate of crates) {
    if (circleCircleOverlap(x, y, radius, crate.x, crate.y, CRATE_RADIUS)) return true;
  }

  return false;
}

function insidePoi(x: number, y: number, poi: MapPoi, padding = 0): boolean {
  return (
    Math.abs(x - poi.x) <= poi.w / 2 + padding &&
    Math.abs(y - poi.y) <= poi.h / 2 + padding
  );
}

function buildWarehouse(poi: MapPoi, addRect: AddRect): void {
  const thickness = 24;
  const door = 92;
  const left = poi.x - poi.w / 2;
  const top = poi.y - poi.h / 2;
  const right = poi.x + poi.w / 2;
  const bottom = poi.y + poi.h / 2;
  const sideWidth = (poi.w - door) / 2;

  addRect(left, top, sideWidth, thickness);
  addRect(left + sideWidth + door, top, sideWidth, thickness);
  addRect(left, bottom - thickness, sideWidth, thickness);
  addRect(left + sideWidth + door, bottom - thickness, sideWidth, thickness);
  addRect(left, top, thickness, poi.h);
  addRect(right - thickness, top, thickness, poi.h);
  addRect(left + poi.w * 0.54, top + thickness, thickness, poi.h * 0.42);
}

function buildBunker(poi: MapPoi, addRect: AddRect): void {
  const thickness = 28;
  const door = 82;
  const left = poi.x - poi.w / 2;
  const top = poi.y - poi.h / 2;
  const right = poi.x + poi.w / 2;
  const bottom = poi.y + poi.h / 2;
  const sideWidth = (poi.w - door) / 2;

  addRect(left, top, poi.w, thickness);
  addRect(left, top, thickness, poi.h);
  addRect(right - thickness, top, thickness, poi.h);
  addRect(left, bottom - thickness, sideWidth, thickness);
  addRect(left + sideWidth + door, bottom - thickness, sideWidth, thickness);
  addRect(left + poi.w * 0.45, top + poi.h * 0.48, poi.w * 0.42, thickness);
}

function buildCamp(poi: MapPoi, addRect: AddRect, addCircle: AddCircle): void {
  const left = poi.x - poi.w / 2;
  const top = poi.y - poi.h / 2;
  addRect(left + 24, top + 30, 104, 72);
  addRect(poi.x + 22, top + 46, 96, 66);
  addRect(left + 46, poi.y + 38, 88, 60);
  addCircle(poi.x + 10, poi.y - 22, 20);
}

function buildRuins(poi: MapPoi, addRect: AddRect, addCircle: AddCircle, rng: Rng): void {
  const left = poi.x - poi.w / 2;
  const top = poi.y - poi.h / 2;

  for (let index = 0; index < 7; index += 1) {
    const horizontal = rng.next() < 0.5;
    const w = horizontal ? rng.int(70, 150) : rng.int(18, 26);
    const h = horizontal ? rng.int(18, 26) : rng.int(70, 140);
    const x = left + rng.int(20, Math.max(21, poi.w - w - 20));
    const y = top + rng.int(20, Math.max(21, poi.h - h - 20));
    addRect(x, y, w, h);
  }

  for (let index = 0; index < 4; index += 1) {
    addCircle(
      left + rng.int(35, poi.w - 35),
      top + rng.int(35, poi.h - 35),
      rng.int(14, 24),
    );
  }
}

function buildGasStation(poi: MapPoi, addRect: AddRect, addCircle: AddCircle): void {
  const thickness = 22;
  const door = 72;
  const left = poi.x - poi.w / 2;
  const top = poi.y - poi.h / 2;
  const buildingW = Math.min(180, poi.w - 50);
  const buildingH = Math.min(120, poi.h - 50);
  const bx = poi.x - buildingW / 2;
  const by = top + 28;
  const sideWidth = (buildingW - door) / 2;

  addRect(bx, by, buildingW, thickness);
  addRect(bx, by, thickness, buildingH);
  addRect(bx + buildingW - thickness, by, thickness, buildingH);
  addRect(bx, by + buildingH - thickness, sideWidth, thickness);
  addRect(bx + sideWidth + door, by + buildingH - thickness, sideWidth, thickness);
  addCircle(poi.x - 38, by + buildingH + 58, 14);
  addCircle(poi.x + 34, by + buildingH + 58, 14);
  addRect(left + 18, top + 18, 28, 28);
}

function buildPoi(poi: MapPoi, addRect: AddRect, addCircle: AddCircle, rng: Rng): void {
  switch (poi.kind) {
    case "warehouse":
      buildWarehouse(poi, addRect);
      break;
    case "bunker":
      buildBunker(poi, addRect);
      break;
    case "camp":
      buildCamp(poi, addRect, addCircle);
      break;
    case "ruins":
      buildRuins(poi, addRect, addCircle, rng);
      break;
    case "gas_station":
      buildGasStation(poi, addRect, addCircle);
      break;
  }
}

export function generateMap(seed: number): MapDescriptor {
  const normalizedSeed = seed >>> 0;
  const rng = createRng(normalizedSeed);
  const pois: MapPoi[] = [];
  const targetPois = rng.int(MAP_MIN_POIS, MAP_MAX_POIS);
  let attempts = 0;

  while (pois.length < targetPois && attempts < 5_000) {
    attempts += 1;
    const kind = rng.pick(POI_KINDS);
    const size = POI_SIZES[kind];
    const w = rng.int(size.minW, size.maxW);
    const h = rng.int(size.minH, size.maxH);
    const margin = Math.ceil(Math.max(w, h) / 2) + 80;
    const x = rng.int(margin, WORLD_SIZE - margin);
    const y = rng.int(margin, WORLD_SIZE - margin);

    const tooClose = pois.some(
      (other) =>
        distanceSq(x, y, other.x, other.y) <
        MAP_POI_MIN_SEPARATION * MAP_POI_MIN_SEPARATION,
    );
    if (tooClose) continue;

    pois.push({ id: pois.length + 1, kind, x, y, w, h });
  }

  const obstacles: MapObstacle[] = [];
  const crates: MapCrate[] = [];
  const lootSpawns: MapPoint[] = [];
  let nextObstacleId = 1;
  let nextCrateId = 1;

  const addRect: AddRect = (x, y, w, h) => {
    if (w <= 0 || h <= 0) return;
    obstacles.push({
      id: nextObstacleId,
      kind: "rect",
      x: Math.round(x),
      y: Math.round(y),
      w: Math.round(w),
      h: Math.round(h),
    });
    nextObstacleId += 1;
  };

  const addCircle: AddCircle = (x, y, r) => {
    if (r <= 0) return;
    obstacles.push({
      id: nextObstacleId,
      kind: "circle",
      x: Math.round(x),
      y: Math.round(y),
      r: Math.round(r),
    });
    nextObstacleId += 1;
  };

  for (const poi of pois) {
    buildPoi(poi, addRect, addCircle, rng);
  }

  for (let index = 0; index < 72; index += 1) {
    const x = rng.int(90, WORLD_SIZE - 90);
    const y = rng.int(90, WORLD_SIZE - 90);
    if (pois.some((poi) => insidePoi(x, y, poi, 56))) continue;

    if (rng.next() < 0.46) {
      addCircle(x, y, rng.int(12, 28));
    } else {
      const horizontal = rng.next() < 0.5;
      addRect(
        x,
        y,
        horizontal ? rng.int(46, 110) : rng.int(18, 28),
        horizontal ? rng.int(18, 28) : rng.int(46, 110),
      );
    }
  }

  for (const poi of pois) {
    const crateCount = rng.int(3, 6);
    for (let index = 0; index < crateCount; index += 1) {
      for (let tries = 0; tries < 24; tries += 1) {
        const x = poi.x + rng.int(-poi.w / 2 + 44, poi.w / 2 - 44);
        const y = poi.y + rng.int(-poi.h / 2 + 44, poi.h / 2 - 44);
        if (pointBlocked(x, y, CRATE_RADIUS + 4, obstacles, crates)) continue;
        crates.push({ id: nextCrateId, x, y });
        nextCrateId += 1;
        break;
      }
    }

    for (let index = 0; index < 4; index += 1) {
      const x = poi.x + rng.int(-poi.w / 2 + 34, poi.w / 2 - 34);
      const y = poi.y + rng.int(-poi.h / 2 + 34, poi.h / 2 - 34);
      if (!pointBlocked(x, y, 10, obstacles, crates)) lootSpawns.push({ x, y });
    }
  }

  for (let index = 0; index < 34; index += 1) {
    const x = rng.int(120, WORLD_SIZE - 120);
    const y = rng.int(120, WORLD_SIZE - 120);
    if (!pointBlocked(x, y, 10, obstacles, crates)) lootSpawns.push({ x, y });
  }

  const spawns: MapPoint[] = [];
  for (const poi of pois) {
    for (let index = 0; index < 3; index += 1) {
      const angle = rng.next() * Math.PI * 2;
      const radius = rng.int(110, 300);
      const x = clamp(poi.x + Math.cos(angle) * radius, 48, WORLD_SIZE - 48);
      const y = clamp(poi.y + Math.sin(angle) * radius, 48, WORLD_SIZE - 48);
      if (pointBlocked(x, y, PLAYER_RADIUS + 4, obstacles, crates)) continue;
      spawns.push({ x: Math.round(x), y: Math.round(y) });
    }
  }

  for (let y = 160; y < WORLD_SIZE && spawns.length < 32; y += 160) {
    for (let x = 160; x < WORLD_SIZE && spawns.length < 32; x += 160) {
      if (pointBlocked(x, y, PLAYER_RADIUS + 4, obstacles, crates)) continue;
      spawns.push({ x, y });
    }
  }

  return {
    version: 1,
    seed: normalizedSeed,
    worldSize: WORLD_SIZE,
    pois,
    obstacles,
    crates,
    spawns,
    lootSpawns,
  };
}

export function canonicalMapJson(map: MapDescriptor): string {
  return JSON.stringify(map);
}

export function mapHash(map: MapDescriptor): string {
  return `sha256:${sha256Hex(canonicalMapJson(map))}`;
}

export function verifyMapHash(seed: number, expectedHash: string): boolean {
  return mapHash(generateMap(seed)) === expectedHash;
}
