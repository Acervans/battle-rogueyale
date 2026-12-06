import { describe, expect, it } from "vitest";

import { PLAYER_RADIUS, PLAYER_SPEED } from "../src/constants.js";
import type { CollisionWorld } from "../src/movement.js";
import { stepPlayerMovement, type MovementBody } from "../src/movement.js";

const DT = 1 / 30;

function stepMany(
  body: MovementBody,
  input: { moveX: number; moveY: number },
  world: CollisionWorld,
  count: number,
): void {
  for (let index = 0; index < count; index += 1) {
    stepPlayerMovement(body, input, DT, world);
  }
}

describe("stepPlayerMovement", () => {
  it("accelerates toward the target speed and moves", () => {
    const body: MovementBody = { x: 100, y: 100, vx: 0, vy: 0 };
    const world: CollisionWorld = { worldSize: 1000, obstacles: [] };

    stepPlayerMovement(body, { moveX: 1, moveY: 0 }, DT, world);
    expect(body.vx).toBeCloseTo(66.666_666, 4);
    expect(body.x).toBeGreaterThan(100);

    stepMany(body, { moveX: 1, moveY: 0 }, world, 30);
    expect(body.vx).toBeCloseTo(PLAYER_SPEED, 5);
  });

  it("normalizes diagonal movement", () => {
    const body: MovementBody = { x: 200, y: 200, vx: 0, vy: 0 };
    const world: CollisionWorld = { worldSize: 1000, obstacles: [] };

    stepMany(body, { moveX: 1, moveY: 1 }, world, 30);
    expect(Math.hypot(body.vx, body.vy)).toBeCloseTo(PLAYER_SPEED, 4);
  });

  it("stops at rectangular walls and slides", () => {
    const body: MovementBody = { x: 400, y: 500, vx: 0, vy: 0 };
    const world: CollisionWorld = {
      worldSize: 1000,
      obstacles: [{ id: 1, kind: "rect", x: 500, y: 0, w: 100, h: 1000 }],
    };

    stepMany(body, { moveX: 1, moveY: 0 }, world, 90);
    expect(body.x).toBeLessThanOrEqual(500 - PLAYER_RADIUS + 0.001);
    expect(body.vx).toBeLessThanOrEqual(0.001);
  });

  it("pushes out of circular obstacles", () => {
    const body: MovementBody = { x: 400, y: 500, vx: 0, vy: 0 };
    const world: CollisionWorld = {
      worldSize: 1000,
      obstacles: [{ id: 1, kind: "circle", x: 500, y: 500, r: 50 }],
    };

    stepMany(body, { moveX: 1, moveY: 0 }, world, 90);
    expect(body.x).toBeLessThanOrEqual(500 - 50 - PLAYER_RADIUS + 0.001);
  });

  it("clamps impossible input to the legal speed", () => {
    const body: MovementBody = { x: 500, y: 500, vx: 0, vy: 0 };
    const world: CollisionWorld = { worldSize: 10_000, obstacles: [] };
    const start = { x: body.x, y: body.y };

    stepMany(body, { moveX: 1_000_000, moveY: -1_000_000 }, world, 30);

    expect(Math.hypot(body.vx, body.vy)).toBeLessThanOrEqual(PLAYER_SPEED + 0.001);
    expect(Math.hypot(body.x - start.x, body.y - start.y)).toBeLessThanOrEqual(
      PLAYER_SPEED + 1,
    );
  });

  it("keeps players inside world bounds", () => {
    const body: MovementBody = { x: 20, y: 20, vx: 0, vy: 0 };
    const world: CollisionWorld = { worldSize: 1000, obstacles: [] };

    stepMany(body, { moveX: -1, moveY: -1 }, world, 60);
    expect(body.x).toBeGreaterThanOrEqual(PLAYER_RADIUS);
    expect(body.y).toBeGreaterThanOrEqual(PLAYER_RADIUS);
  });
});
