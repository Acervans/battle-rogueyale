import {
  CRATE_RADIUS,
  PLAYER_ACCELERATION,
  PLAYER_MAX_SPEED_MODIFIER,
  PLAYER_RADIUS,
  PLAYER_SPEED,
} from "./constants.js";
import { clamp, normalize } from "./math.js";
import type { MapCrate, MapObstacle } from "./mapgen.js";

export interface MovementBody {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export interface MovementInput {
  moveX: number;
  moveY: number;
}

export interface CollisionWorld {
  worldSize: number;
  obstacles: readonly MapObstacle[];
  crates?: readonly MapCrate[];
}

function resolveRect(
  body: MovementBody,
  radius: number,
  rect: Extract<MapObstacle, { kind: "rect" }>,
): void {
  const closestX = clamp(body.x, rect.x, rect.x + rect.w);
  const closestY = clamp(body.y, rect.y, rect.y + rect.h);
  const dx = body.x - closestX;
  const dy = body.y - closestY;
  const distSq = dx * dx + dy * dy;

  if (distSq >= radius * radius) return;

  let nx = 0;
  let ny = 0;
  let penetration = 0;

  if (distSq === 0) {
    const left = body.x - rect.x;
    const right = rect.x + rect.w - body.x;
    const top = body.y - rect.y;
    const bottom = rect.y + rect.h - body.y;
    const nearest = Math.min(left, right, top, bottom);

    if (nearest === left) {
      nx = -1;
      penetration = left + radius;
    } else if (nearest === right) {
      nx = 1;
      penetration = right + radius;
    } else if (nearest === top) {
      ny = -1;
      penetration = top + radius;
    } else {
      ny = 1;
      penetration = bottom + radius;
    }
  } else {
    const distance = Math.sqrt(distSq);
    nx = dx / distance;
    ny = dy / distance;
    penetration = radius - distance;
  }

  body.x += nx * penetration;
  body.y += ny * penetration;

  const normalVelocity = body.vx * nx + body.vy * ny;
  if (normalVelocity < 0) {
    body.vx -= normalVelocity * nx;
    body.vy -= normalVelocity * ny;
  }
}

function resolveCircle(
  body: MovementBody,
  radius: number,
  x: number,
  y: number,
  otherRadius: number,
): void {
  const dx = body.x - x;
  const dy = body.y - y;
  const minDistance = radius + otherRadius;
  const distSq = dx * dx + dy * dy;

  if (distSq >= minDistance * minDistance) return;

  let nx = 0;
  let ny = 0;
  let penetration = 0;

  if (distSq === 0) {
    nx = 1;
    penetration = minDistance;
  } else {
    const distance = Math.sqrt(distSq);
    nx = dx / distance;
    ny = dy / distance;
    penetration = minDistance - distance;
  }

  body.x += nx * penetration;
  body.y += ny * penetration;

  const normalVelocity = body.vx * nx + body.vy * ny;
  if (normalVelocity < 0) {
    body.vx -= normalVelocity * nx;
    body.vy -= normalVelocity * ny;
  }
}

function resolveCollisions(body: MovementBody, world: CollisionWorld): void {
  for (const obstacle of world.obstacles) {
    if (obstacle.kind === "rect") {
      resolveRect(body, PLAYER_RADIUS, obstacle);
    } else {
      resolveCircle(body, PLAYER_RADIUS, obstacle.x, obstacle.y, obstacle.r);
    }
  }

  for (const crate of world.crates ?? []) {
    resolveCircle(body, PLAYER_RADIUS, crate.x, crate.y, CRATE_RADIUS);
  }

  const min = PLAYER_RADIUS;
  const max = world.worldSize - PLAYER_RADIUS;

  if (body.x < min) {
    body.x = min;
    if (body.vx < 0) body.vx = 0;
  } else if (body.x > max) {
    body.x = max;
    if (body.vx > 0) body.vx = 0;
  }

  if (body.y < min) {
    body.y = min;
    if (body.vy < 0) body.vy = 0;
  } else if (body.y > max) {
    body.y = max;
    if (body.vy > 0) body.vy = 0;
  }
}

export function stepPlayerMovement(
  body: MovementBody,
  input: MovementInput,
  dtSeconds: number,
  world: CollisionWorld,
  speedModifier = 0,
  baseSpeed = PLAYER_SPEED,
): void {
  const direction = normalize(input.moveX, input.moveY);
  const modifier = clamp(speedModifier, -0.5, PLAYER_MAX_SPEED_MODIFIER);
  const maxSpeed = baseSpeed * (1 + modifier);
  const targetVx = direction.x * maxSpeed;
  const targetVy = direction.y * maxSpeed;
  const deltaVx = targetVx - body.vx;
  const deltaVy = targetVy - body.vy;
  const deltaLength = Math.hypot(deltaVx, deltaVy);
  const maxDelta = PLAYER_ACCELERATION * dtSeconds;

  if (deltaLength > maxDelta && deltaLength > 0) {
    body.vx += (deltaVx / deltaLength) * maxDelta;
    body.vy += (deltaVy / deltaLength) * maxDelta;
  } else {
    body.vx = targetVx;
    body.vy = targetVy;
  }

  body.x += body.vx * dtSeconds;
  body.y += body.vy * dtSeconds;

  resolveCollisions(body, world);
}

export function circleBlocked(
  x: number,
  y: number,
  radius: number,
  world: CollisionWorld,
): boolean {
  if (x - radius < 0 || y - radius < 0 || x + radius > world.worldSize || y + radius > world.worldSize) {
    return true;
  }
  for (const obstacle of world.obstacles) {
    if (obstacle.kind === "rect") {
      const closestX = clamp(x, obstacle.x, obstacle.x + obstacle.w);
      const closestY = clamp(y, obstacle.y, obstacle.y + obstacle.h);
      const dx = x - closestX;
      const dy = y - closestY;
      if (dx * dx + dy * dy < radius * radius) return true;
    } else {
      const dx = x - obstacle.x;
      const dy = y - obstacle.y;
      const min = radius + obstacle.r;
      if (dx * dx + dy * dy < min * min) return true;
    }
  }
  for (const crate of world.crates ?? []) {
    const dx = x - crate.x;
    const dy = y - crate.y;
    const min = radius + CRATE_RADIUS;
    if (dx * dx + dy * dy < min * min) return true;
  }
  return false;
}
