import { describe, expect, it } from "vitest";

import { MAP_MAX_POIS, MAP_MIN_POIS, PLAYER_RADIUS, WORLD_SIZE } from "../src/constants.js";
import { sha256Hex } from "../src/hash.js";
import {
  canonicalMapJson,
  generateMap,
  mapHash,
  verifyMapHash,
} from "../src/mapgen.js";

describe("sha256Hex", () => {
  it("matches known SHA-256 vectors", () => {
    expect(sha256Hex("")).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
    expect(sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(sha256Hex("The quick brown fox jumps over the lazy dog")).toBe(
      "d7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592",
    );
  });
});

describe("generateMap", () => {
  it("is deterministic for a seed", () => {
    const first = generateMap(123456);
    const second = generateMap(123456);

    expect(second).toEqual(first);
    expect(canonicalMapJson(second)).toBe(canonicalMapJson(first));
    expect(mapHash(second)).toBe(mapHash(first));
  });

  it("produces different maps for different seeds", () => {
    expect(mapHash(generateMap(1))).not.toBe(mapHash(generateMap(2)));
  });

  it("places the expected POIs, cover, crates, and spawns", () => {
    const map = generateMap(0xdeadbeef);

    expect(map.seed).toBe(0xdeadbeef);
    expect(map.worldSize).toBe(WORLD_SIZE);
    expect(map.pois.length).toBeGreaterThanOrEqual(MAP_MIN_POIS);
    expect(map.pois.length).toBeLessThanOrEqual(MAP_MAX_POIS);
    expect(map.obstacles.length).toBeGreaterThan(20);
    expect(map.crates.length).toBeGreaterThan(10);
    expect(map.spawns.length).toBeGreaterThanOrEqual(16);
    expect(map.lootSpawns.length).toBeGreaterThan(20);
    expect(mapHash(map)).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it("detects tampered map hashes", () => {
    const seed = 0xbadc0de;
    const map = generateMap(seed);
    const hash = mapHash(map);

    expect(verifyMapHash(seed, hash)).toBe(true);
    expect(verifyMapHash(seed + 1, hash)).toBe(false);
    expect(verifyMapHash(seed, `sha256:${"0".repeat(64)}`)).toBe(false);
    expect(verifyMapHash(seed, `${hash}00`)).toBe(false);
  });

  it("keeps POIs and spawns inside the world", () => {
    const map = generateMap(42);

    for (const poi of map.pois) {
      expect(poi.x - poi.w / 2).toBeGreaterThanOrEqual(0);
      expect(poi.y - poi.h / 2).toBeGreaterThanOrEqual(0);
      expect(poi.x + poi.w / 2).toBeLessThanOrEqual(WORLD_SIZE);
      expect(poi.y + poi.h / 2).toBeLessThanOrEqual(WORLD_SIZE);
    }

    for (const spawn of map.spawns) {
      expect(spawn.x).toBeGreaterThanOrEqual(PLAYER_RADIUS);
      expect(spawn.y).toBeGreaterThanOrEqual(PLAYER_RADIUS);
      expect(spawn.x).toBeLessThanOrEqual(WORLD_SIZE - PLAYER_RADIUS);
      expect(spawn.y).toBeLessThanOrEqual(WORLD_SIZE - PLAYER_RADIUS);
    }
  });
});
