import { randomBytes } from "node:crypto";

import type { FastifyInstance } from "fastify";

import {
  COUNTDOWN_MS,
  CRATE_MAX_HP,
  CRATE_RADIUS,
  RESULTS_MS,
  ZONE_PHASES,
  INPUT_BUTTON_FIRE,
  INTEREST_RADIUS,
  LOOT_INTEREST_RADIUS,
  PLAYER_COLORS,
  PLAYER_RADIUS,
  SNAPSHOT_RATE,
  TICK_RATE,
  WEAPON_DEFINITIONS,
  WORLD_SIZE,
  AMMO_PICKUP_AMOUNTS,
  AMMO_RESERVE_CAPS,
  CONSUMABLE_DEFINITIONS,
  NPC_DEFINITIONS,
  NPC_DROP_RATES,
  abilityCooldownMs,
  abilityName,
  circleBlocked,
  isAbilityId,
  isActiveAbilityId,
  isPassiveAbilityId,
  npcStats,
  FLOOR_AMMO_TYPES,
  LOOTABLE_WEAPONS,
  applyDamage,
  createRng,
  fireIntervalMs,
  generateMap,
  initialZoneCircle,
  interpolateZoneCircle,
  isConsumableId,
  mapHash,
  meleeConeContains,
  normalizeAngle,
  RARITY_ORDER,
  rollRarity,
  sampleNextZoneCircle,
  segmentCircleHit,
  segmentRectHit,
  spreadAngle,
  stepPlayerMovement,
  uniqueName,
  weaponStats,
  type AbilityState,
  type ActiveAbilityId,
  type AmmoType,
  type CollisionWorld,
  type ConsumableId,
  type CrateView,
  type ErrorCode,
  type EventsMessage,
  type GameEvent,
  type InputAction,
  type InputMessage,
  type LootKind,
  type LootView,
  type MapDescriptor,
  type NpcKind,
  type NpcView,
  type PassiveAbilityId,
  type MatchConfig,
  type MatchEndMessage,
  type MatchResult,
  type MatchResume,
  type MatchStartMessage,
  type MatchState,
  type MatchView,
  type PlayerView,
  type ProjectileView,
  type Rarity,
  type SelfState,
  type ServerMessage,
  type SnapshotMessage,
  type WeaponId,
  type WeaponState,
  type ZoneCircle,
  type ZonePhaseDefinition,
  type ZoneView,
  type Rng,
} from "@brr/shared";

import type { ServerConfig } from "./config.js";
import type { Lobby } from "./lobby.js";

interface RuntimeWeapon {
  id: WeaponId;
  rarity: Rarity;
  ammo: number | null;
  reserve: number | null;
  magazine: number;
  reloadEnd: number | null;
  nextFireAt: number;
}

interface BotTarget {
  kind: "player" | "npc";
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  distance: number;
}

interface BotRuntime {
  strafe: 1 | -1;
  goalX: number;
  goalY: number;
  goalKind: "fight" | "loot" | "zone" | "roam";
  lootId: number | null;
  nextGoalAt: number;
  lastX: number;
  lastY: number;
  lastProgressAt: number;
}

interface MatchPlayerState {
  id: number;
  name: string;
  colorIndex: number;
  bot: BotRuntime | null;
  body: {
    x: number;
    y: number;
    vx: number;
    vy: number;
  };
  aim: number;
  alive: boolean;
  hp: number;
  armor: number;
  overshield: number;
  lastInputAt: number;
  lastReceivedSeq: number;
  lastAckSeq: number;
  weapons: [RuntimeWeapon | null, RuntimeWeapon | null];
  melee: RuntimeWeapon;
  slot: 1 | 2;
  consumable: { id: string; count: number } | null;
  use: ConsumableRuntime | null;
  activeAbility: ActiveAbilityRuntime | null;
  passives: PassiveAbilityRuntime[];
  overshieldUntil: number;
  lastDamageAt: number;
  stats: { kills: number; npcKills: number; damage: number };
  reloadEnd: number | null;
  swapEnd: number;
  firing: boolean;
  invulnerableUntil: number;
  place: number | null;
  deathAt: number | null;
  abilitiesCollected: number;
  spectating: number | null;
}

interface LootEntity {
  id: number;
  kind: LootKind;
  item: string;
  rarity: Rarity | null;
  x: number;
  y: number;
  ammo: number | null;
  reserve: number | null;
  count: number | null;
  level: number | null;
  lockedTo: number | null;
  lockUntil: number;
}

interface ConsumableRuntime {
  id: string;
  source: "consumable" | "ability";
  startedAt: number;
  endsAt: number;
  effect: "heal" | "armor";
  amount: number;
  max: number;
}

interface ActiveAbilityRuntime {
  id: ActiveAbilityId;
  lvl: 1 | 2;
  cdEnd: number;
}

interface PassiveAbilityRuntime {
  id: PassiveAbilityId;
  lvl: 1 | 2;
}

interface NpcState {
  id: number;
  kind: NpcKind;
  body: { x: number; y: number; vx: number; vy: number };
  aim: number;
  hp: number;
  maxHp: number;
  damage: number;
  speed: number;
  state: "idle" | "patrol" | "chase" | "attack" | "reposition";
  targetId: number | null;
  nextAttackAt: number;
  nextThinkAt: number;
  patrolX: number;
  patrolY: number;
  outsideSince: number | null;
  strafeDirection: 1 | -1;
  windupEnd: number;
  alive: boolean;
}

interface ProjectileState {
  id: number;
  owner: number;
  npcOwner: number | null;
  weapon: WeaponId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  damage: number;
  remainingRange: number;
}

export type StartMatchResult =
  | { ok: true; seed: number }
  | { ok: false; code: ErrorCode; message: string };

export interface MatchTuning {
  countdownMs?: number;
  resultsMs?: number;
  zonePhases?: readonly ZonePhaseDefinition[];
}

interface MatchOptions {
  config: ServerConfig;
  lobby: Lobby;
  log: FastifyInstance["log"];
  send: (playerId: number, message: ServerMessage) => void;
  broadcastLobby: () => void;
  tuning?: MatchTuning;
}

interface ZoneRuntime {
  phaseIndex: number;
  mode: "wait" | "shrink" | "closed";
  circle: ZoneCircle;
  shrinkFrom: ZoneCircle;
  next: ZoneCircle;
  transitionAt: number;
  shrinkStartedAt: number;
}

const TICK_MS = 1_000 / TICK_RATE;
const SNAPSHOT_EVERY = Math.max(1, Math.round(TICK_RATE / SNAPSHOT_RATE));
const INPUT_STALE_MS = 500;
const SWAP_MS = 250;
const SPAWN_PROTECTION_MS = 2_000;
const AUTO_RELOAD_DELAY_MS = 300;
const LOOT_PICKUP_RADIUS = 48;
const LOOT_DROP_LOCK_MS = 2_000;
const ARMOR_PLATE_AMOUNT = 25;
const BOT_ID_BASE = 900_000;
const BOT_ENGAGE_RADIUS = 850;
const BOT_NPC_ENGAGE_RADIUS = 430;
const BOT_LOOT_RADIUS = 520;
const BOT_SAFE_MARGIN = 70;
const BOT_NAMES = [
  "Astra",
  "Cinder",
  "Echo",
  "Nova",
  "Rook",
  "Vex",
  "Wraith",
  "Zephyr",
] as const;

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function randomSeed(): number {
  return randomBytes(4).readUInt32BE(0);
}

function createWeapon(id: WeaponId, rarity: Rarity, reserve: number | null): RuntimeWeapon {
  const stats = weaponStats(id, rarity);
  const definition = WEAPON_DEFINITIONS[id];
  return {
    id,
    rarity,
    ammo: definition.melee ? null : stats.magazine,
    reserve: definition.melee ? null : reserve,
    magazine: stats.magazine,
    reloadEnd: null,
    nextFireAt: 0,
  };
}

function startingWeapons(): [RuntimeWeapon | null, RuntimeWeapon | null] {
  return [createWeapon("pistol", "common", 24), null];
}

function startingMelee(): RuntimeWeapon {
  return createWeapon("melee", "common", null);
}

function serializeWeapon(weapon: RuntimeWeapon | null): WeaponState | null {
  if (!weapon) return null;
  return {
    id: weapon.id,
    r: weapon.rarity,
    ammo: weapon.ammo,
    reserve: weapon.reserve,
    reloadEnd: weapon.reloadEnd,
  };
}

export class Match {
  private readonly config: ServerConfig;
  private readonly lobby: Lobby;
  private readonly log: FastifyInstance["log"];
  private readonly send: (playerId: number, message: ServerMessage) => void;
  private readonly broadcastLobby: () => void;
  private readonly countdownMs: number;
  private readonly resultsMs: number;
  private readonly tickDurations = new Float64Array(32_768);
  private tickDurationIndex = 0;
  private tickDurationCount = 0;
  private tickDurationMax = 0;
  private readonly zonePhases: readonly ZonePhaseDefinition[];

  private phase: MatchState = "lobby";
  private map: MapDescriptor | null = null;
  private collisionWorld: CollisionWorld | null = null;
  private currentHash: string | null = null;
  private startsAt = 0;
  private activeStartedAt = 0;
  private tick = 0;
  private lastTickAt = 0;
  private accumulator = 0;
  private overruns = 0;
  private countdownTimer: NodeJS.Timeout | null = null;
  private tickTimer: NodeJS.Timeout | null = null;
  private readonly players = new Map<number, MatchPlayerState>();
  private readonly pendingInputs = new Map<number, InputMessage>();
  private readonly pendingActions = new Map<number, InputAction[]>();
  private readonly projectiles: ProjectileState[] = [];
  private readonly npcs = new Map<number, NpcState>();
  private readonly crateHp = new Map<number, number>();
  private readonly loot: LootEntity[] = [];
  private pendingEvents: GameEvent[] = [];
  private rng: Rng = createRng(1);
  private nextProjectileId = 1;
  private nextLootId = 1;
  private nextNpcId = 1;
  private nextNpcRespawnAt = 0;
  private zonePhase = 1;
  private zone: ZoneRuntime | null = null;
  private lastZoneDamageAt = 0;
  private resultsTimer: NodeJS.Timeout | null = null;
  private matchEndedAt = 0;
  private lastResults: MatchEndMessage | null = null;

  constructor(options: MatchOptions) {
    this.config = options.config;
    this.lobby = options.lobby;
    this.log = options.log;
    this.send = options.send;
    this.broadcastLobby = options.broadcastLobby;
    this.countdownMs = Math.max(1, options.tuning?.countdownMs ?? COUNTDOWN_MS);
    this.resultsMs = Math.max(1, options.tuning?.resultsMs ?? RESULTS_MS);
    this.zonePhases =
      options.tuning?.zonePhases && options.tuning.zonePhases.length > 0
        ? options.tuning.zonePhases
        : ZONE_PHASES;
  }

  get tickOverruns(): number {
    return this.overruns;
  }

  get tickP95Ms(): number {
    if (this.tickDurationCount === 0) return 0;
    const samples = Array.from(
      this.tickDurations.subarray(0, Math.min(this.tickDurationCount, this.tickDurations.length)),
    ).sort((a, b) => a - b);
    return samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.95))] ?? 0;
  }

  get tickMaxMs(): number {
    return this.tickDurationMax;
  }

  get tickSamples(): number {
    return this.tickDurationCount;
  }

  get matchState(): MatchState {
    return this.phase;
  }

  get playerCount(): number {
    return this.players.size;
  }

  start(): StartMatchResult {
    if (this.phase !== "lobby" || this.lobby.matchState !== "lobby") {
      return {
        ok: false,
        code: "WRONG_STATE",
        message: "A match is already running.",
      };
    }

    const roster = this.lobby.getPlayers().filter((player) => player.connected);
    const botCount = Math.min(
      this.lobby.botCount,
      Math.max(0, this.config.maxPlayers - roster.length),
    );
    if (roster.length + botCount < this.config.minPlayers) {
      return {
        ok: false,
        code: "NOT_ENOUGH_PLAYERS",
        message: `At least ${this.config.minPlayers} participants are required.`,
      };
    }

    const seed = this.config.seed ?? randomSeed();
    const map = generateMap(seed);
    const startsAt = Date.now() + this.countdownMs;
    const config: MatchConfig = {
      tickRate: TICK_RATE,
      snapshotRate: SNAPSHOT_RATE,
      worldSize: WORLD_SIZE,
      interestRadius: INTEREST_RADIUS,
      lootInterestRadius: LOOT_INTEREST_RADIUS,
    };

    this.phase = "countdown";
    this.map = map;
    this.currentHash = mapHash(map);
    this.collisionWorld = {
      worldSize: map.worldSize,
      obstacles: map.obstacles,
      crates: map.crates,
    };
    this.startsAt = startsAt;
    this.activeStartedAt = startsAt;
    this.matchEndedAt = 0;
    this.tick = 0;
    this.accumulator = 0;
    this.overruns = 0;
    this.players.clear();
    this.pendingInputs.clear();
    this.pendingActions.clear();
    this.projectiles.length = 0;
    this.crateHp.clear();
    this.loot.length = 0;
    this.pendingEvents = [];
    this.rng = createRng((seed ^ 0x9e3779b9) >>> 0);
    this.nextProjectileId = 1;
    this.nextNpcId = 1;
    this.nextNpcRespawnAt = 0;
    this.npcs.clear();
    this.nextLootId = 1;
    this.zonePhase = 1;
    this.zone = null;
    this.lastZoneDamageAt = 0;
    this.lastResults = null;
    for (const crate of map.crates) this.crateHp.set(crate.id, CRATE_MAX_HP);
    for (const point of map.lootSpawns) this.spawnFloorLoot(point.x, point.y);

    const takenNames = roster.map((player) => player.name);
    roster.forEach((player, index) => {
      this.players.set(
        player.id,
        this.createPlayerState(
          player.id,
          player.name,
          player.colorIndex,
          index,
          startsAt,
          null,
        ),
      );
    });

    for (let index = 0; index < botCount; index += 1) {
      const name = uniqueName(`BOT ${BOT_NAMES[index % BOT_NAMES.length]}`, takenNames);
      takenNames.push(name);
      const id = BOT_ID_BASE + index;
      this.players.set(
        id,
        this.createPlayerState(
          id,
          name,
          (roster.length + index) % PLAYER_COLORS.length,
          roster.length + index,
          startsAt,
          {
            strafe: index % 2 === 0 ? 1 : -1,
            goalX: map.worldSize / 2,
            goalY: map.worldSize / 2,
            goalKind: "roam",
            lootId: null,
            nextGoalAt: 0,
            lastX: 0,
            lastY: 0,
            lastProgressAt: startsAt,
          },
        ),
      );
    }

    this.lobby.setMatchState("countdown", startsAt);

    const matchStart: MatchStartMessage = {
      type: "match_start",
      serverTime: Date.now(),
      startsAt,
      seed: map.seed,
      mapHash: this.currentHash,
      players: Array.from(this.players.values()).map((player) => ({
        id: player.id,
        name: player.name,
        colorIndex: player.colorIndex,
        bot: player.bot !== null,
      })),
      config,
    };

    for (const player of roster) this.send(player.id, matchStart);
    this.broadcastLobby();

    this.countdownTimer = setTimeout(() => this.beginActive(), this.countdownMs);
    this.countdownTimer.unref();

    this.log.info(
      { seed: map.seed, mapHash: this.currentHash, players: this.players.size, bots: botCount },
      "match countdown started",
    );

    return { ok: true, seed: map.seed };
  }

  handleInput(playerId: number, input: InputMessage): boolean {
    if (this.phase !== "active") return false;
    const player = this.players.get(playerId);
    if (!player || !player.alive) return false;
    if (input.seq <= player.lastReceivedSeq) return false;

    player.lastReceivedSeq = input.seq;
    player.lastInputAt = Date.now();
    this.pendingInputs.set(playerId, input);
    if (input.actions.length > 0) {
      const queued = this.pendingActions.get(playerId) ?? [];
      for (const action of input.actions) {
        if (!queued.includes(action)) queued.push(action);
      }
      this.pendingActions.set(playerId, queued.slice(0, 8));
    }
    return true;
  }

  renamePlayer(playerId: number, name: string): void {
    const player = this.players.get(playerId);
    if (player) player.name = name;
  }

  removePlayer(playerId: number): void {
    const existed = this.players.delete(playerId);
    this.pendingInputs.delete(playerId);
    this.pendingActions.delete(playerId);
    for (let index = this.projectiles.length - 1; index >= 0; index -= 1) {
      if (this.projectiles[index]?.owner === playerId) this.projectiles.splice(index, 1);
    }
    if (!existed) return;

    for (const player of this.players.values()) {
      if (!player.alive && (player.spectating === playerId || !this.players.has(player.spectating ?? -1))) {
        player.spectating = this.chooseSpectatorTarget(player.id);
      }
    }

    if (
      this.phase === "countdown" &&
      (this.players.size < this.config.minPlayers || this.humanCount() === 0)
    ) {
      this.cancelToLobby("not enough players during countdown");
    } else if (this.phase === "active" && this.humanCount() === 0) {
      this.cancelToLobby("all players left the match");
    } else if (this.phase === "active") {
      this.checkMatchEnd(Date.now());
    }
  }

  hasPlayer(playerId: number): boolean {
    return this.players.has(playerId);
  }

  private humanCount(): number {
    let count = 0;
    for (const player of this.players.values()) {
      if (player.bot === null) count += 1;
    }
    return count;
  }

  queueEvent(event: GameEvent): void {
    if (this.pendingEvents.length < 100) this.pendingEvents.push(event);
  }

  resumeInfoFor(playerId: number): MatchResume | null {
    return this.players.has(playerId) ? this.resumeInfo() : null;
  }

  resumeInfo(): MatchResume | null {
    if (this.phase === "lobby" || this.map === null || this.currentHash === null) {
      return null;
    }

    return {
      seed: this.map.seed,
      mapHash: this.currentHash,
      startsAt: this.startsAt,
      tickRate: TICK_RATE,
      snapshotRate: SNAPSHOT_RATE,
      worldSize: WORLD_SIZE,
      players: Array.from(this.players.values()).map((player) => ({
        id: player.id,
        name: player.name,
        colorIndex: player.colorIndex,
        bot: player.bot !== null,
      })),
    };
  }

  sendSnapshotTo(playerId: number): void {
    const snapshot = this.snapshotFor(playerId);
    if (snapshot) this.send(playerId, snapshot);
  }

  stop(): void {
    this.clearTimers();
    this.phase = "lobby";
    this.map = null;
    this.collisionWorld = null;
    this.currentHash = null;
    this.players.clear();
    this.pendingInputs.clear();
    this.pendingActions.clear();
    this.projectiles.length = 0;
    this.crateHp.clear();
    this.loot.length = 0;
    this.npcs.clear();
    this.pendingEvents = [];
    this.tick = 0;
    this.nextLootId = 1;
    this.nextNpcId = 1;
    this.zonePhase = 1;
    this.zone = null;
    this.lastResults = null;
  }

  private beginActive(): void {
    if (this.phase !== "countdown") return;

    this.phase = "active";
    this.activeStartedAt = Date.now();
    this.zone = this.createInitialZone(this.activeStartedAt);
    this.zonePhase = 1;
    this.lastZoneDamageAt = this.activeStartedAt;
    this.tick = 0;
    this.lastTickAt = performance.now();
    this.accumulator = 0;
    this.tickDurationIndex = 0;
    this.tickDurationCount = 0;
    this.tickDurationMax = 0;
    for (const player of this.players.values()) {
      player.invulnerableUntil = this.activeStartedAt + SPAWN_PROTECTION_MS;
    }
    this.lobby.setMatchState("active", null);
    this.spawnNpcs(24, this.activeStartedAt);
    this.nextNpcRespawnAt = this.activeStartedAt + 20_000;

    this.tickTimer = setInterval(() => this.onTickTimer(), TICK_MS);
    this.tickTimer.unref();
    this.sendSnapshots();

    this.log.info({ players: this.players.size }, "match active");
  }

  private onTickTimer(): void {
    if (this.phase !== "active") return;

    const now = performance.now();
    const delta = Math.min(250, Math.max(0, now - this.lastTickAt));
    this.lastTickAt = now;
    this.accumulator += delta;

    let steps = 0;
    while (this.accumulator >= TICK_MS && steps < 5) {
      const stepStartedAt = performance.now();
      this.step();
      const duration = performance.now() - stepStartedAt;
      this.tickDurations[this.tickDurationIndex] = duration;
      this.tickDurationIndex = (this.tickDurationIndex + 1) % this.tickDurations.length;
      this.tickDurationCount = Math.min(this.tickDurationCount + 1, this.tickDurations.length);
      this.tickDurationMax = Math.max(this.tickDurationMax, duration);
      this.accumulator -= TICK_MS;
      steps += 1;
    }

    if (this.accumulator >= TICK_MS) {
      this.overruns += 1;
      this.accumulator = 0;
      this.log.warn({ tick: this.tick, overruns: this.overruns }, "tick catch-up capped");
    }
  }

  private step(): void {
    if (this.phase !== "active" || this.collisionWorld === null) return;

    this.tick += 1;
    const now = Date.now();
    const dt = 1 / TICK_RATE;

    this.updateBots(now);
    for (const player of this.players.values()) {
      const input = this.pendingInputs.get(player.id);
      this.pendingInputs.delete(player.id);
      const actions = this.pendingActions.get(player.id) ?? [];
      this.pendingActions.delete(player.id);

      const fresh = input !== undefined && now - player.lastInputAt <= INPUT_STALE_MS;
      if (fresh && input) {
        player.aim = normalizeAngle(input.aim);
        player.lastAckSeq = input.seq;
      } else {
        player.firing = false;
      }

      if (player.alive) {
        for (const action of actions) this.handleAction(player, action, now);
        if (fresh && input) this.handleCombatInput(player, input, now);
        this.updateWeapon(player, now);
        this.updateConsumable(player, now);
        this.updatePassives(player, now, dt);
        this.collectNearbyLoot(player, now);
      }

      stepPlayerMovement(
        player.body,
        {
          moveX: fresh && input ? input.moveX : 0,
          moveY: fresh && input ? input.moveY : 0,
        },
        dt,
        this.collisionWorld,
        (player.use ? -0.5 : 0) + this.swiftModifier(player),
      );
    }

    this.stepProjectiles(now, dt);
    this.updateNpcs(now, dt);
    this.updateZone(now);
    this.applyZoneDamage(now);
    this.checkMatchEnd(now);

    if (this.phase === "active" && this.tick % SNAPSHOT_EVERY === 0) this.sendSnapshots();
  }

  private createPlayerState(
    id: number,
    name: string,
    colorIndex: number,
    spawnIndex: number,
    startsAt: number,
    bot: BotRuntime | null,
  ): MatchPlayerState {
    const map = this.map;
    const spawn = map?.spawns[spawnIndex % Math.max(1, map.spawns.length)] ?? {
      x: WORLD_SIZE / 2,
      y: WORLD_SIZE / 2,
    };
    return {
      id,
      name,
      colorIndex,
      bot,
      body: { x: spawn.x, y: spawn.y, vx: 0, vy: 0 },
      aim: 0,
      alive: true,
      hp: 100,
      armor: 0,
      overshield: 0,
      lastInputAt: 0,
      lastReceivedSeq: 0,
      lastAckSeq: 0,
      weapons: startingWeapons(),
      melee: startingMelee(),
      slot: 1,
      consumable: { id: "bandage", count: 1 },
      use: null,
      activeAbility: null,
      passives: [],
      overshieldUntil: 0,
      lastDamageAt: 0,
      stats: { kills: 0, npcKills: 0, damage: 0 },
      reloadEnd: null,
      swapEnd: 0,
      firing: false,
      invulnerableUntil: startsAt + SPAWN_PROTECTION_MS,
      place: null,
      deathAt: null,
      abilitiesCollected: 0,
      spectating: null,
    };
  }

  private updateBots(now: number): void {
    if (this.phase !== "active") return;
    for (const player of this.players.values()) {
      if (player.bot === null || !player.alive) continue;
      const input = this.botInput(player, player.bot, now);
      this.handleInput(player.id, input);
    }
  }

  private botInput(player: MatchPlayerState, controller: BotRuntime, now: number): InputMessage {
    const zone = this.zoneView(now);
    const zoneDanger = this.botOutsideZone(player, zone);
    const target = this.findBotTarget(player);
    const weapon = this.activeWeapon(player);
    const definition = weapon ? WEAPON_DEFINITIONS[weapon.id] : null;
    const targetDistance = target?.distance ?? Infinity;

    if (now - controller.lastProgressAt >= 900) {
      const moved = Math.hypot(player.body.x - controller.lastX, player.body.y - controller.lastY);
      if (moved < 12 && (target !== null || zoneDanger || controller.lootId !== null)) {
        controller.strafe = controller.strafe === 1 ? -1 : 1;
        controller.lootId = null;
        controller.nextGoalAt = 0;
      }
      controller.lastX = player.body.x;
      controller.lastY = player.body.y;
      controller.lastProgressAt = now;
    }

    let moveX = 0;
    let moveY = 0;
    let aim = player.aim;
    let fire = false;
    let loot: LootEntity | null = null;
    let interact = false;

    if (zoneDanger) {
      controller.goalKind = "zone";
      const angle = (player.id - BOT_ID_BASE) * 2.399963 + now / 8_000;
      const safeRadius = Math.max(0, zone.r - BOT_SAFE_MARGIN);
      const ring = safeRadius * 0.5;
      controller.goalX = zone.cx + Math.cos(angle) * ring;
      controller.goalY = zone.cy + Math.sin(angle) * ring;
    } else if (!target) {
      loot = this.botLootTarget(player, controller, now, zone);
      if (!loot && now >= controller.nextGoalAt) {
        const angle = (player.id - BOT_ID_BASE) * 2.399963 + now / 9_000;
        const radius = Math.max(80, zone.r * 0.62);
        controller.goalX = zone.cx + Math.cos(angle) * radius;
        controller.goalY = zone.cy + Math.sin(angle) * radius;
        controller.goalKind = "roam";
        controller.nextGoalAt = now + 2_500;
      }
    }

    if (zoneDanger) {
      const steered = this.botSteer(
        player,
        controller,
        controller.goalX - player.body.x,
        controller.goalY - player.body.y,
      );
      moveX = steered.x;
      moveY = steered.y;
    } else if (target) {
      controller.goalKind = "fight";
      const combat = this.botCombatMove(player, controller, target, definition);
      const steered = this.botSteer(player, controller, combat.x, combat.y);
      moveX = steered.x;
      moveY = steered.y;
    } else if (loot) {
      const steered = this.botSteer(player, controller, loot.x - player.body.x, loot.y - player.body.y);
      moveX = steered.x;
      moveY = steered.y;
      controller.lootId = loot.id;
      const distance = Math.hypot(loot.x - player.body.x, loot.y - player.body.y);
      if (distance <= LOOT_PICKUP_RADIUS) interact = true;
    } else {
      const steered = this.botSteer(player, controller, controller.goalX - player.body.x, controller.goalY - player.body.y);
      moveX = steered.x;
      moveY = steered.y;
    }

    const actions = this.botActions(player, target, now, zoneDanger);
    if (interact && !actions.includes("interact")) actions.unshift("interact");
    const channeling = player.use !== null || actions.includes("consumable") || actions.includes("ability");

    if (target) {
      aim = this.botAimAt(player, target, definition, now);
      if (!channeling && definition) {
        const inRange = definition.melee
          ? target.distance <= definition.range + PLAYER_RADIUS
          : target.distance <= definition.range * 1.02;
        const clear = this.botHasClearShot(player, target);
        const semiAutoBlocked = !definition.automatic && player.firing;
        fire = inRange && clear && !semiAutoBlocked;
      }
    } else if (zoneDanger) {
      aim = Math.atan2(controller.goalY - player.body.y, controller.goalX - player.body.x);
    } else if (Math.hypot(moveX, moveY) > 0.01) {
      aim = Math.atan2(moveY, moveX);
    }

    const blink = target !== null &&
      player.activeAbility?.id === "blink" &&
      now >= player.activeAbility.cdEnd &&
      target.distance > 420 &&
      target.distance < 800;
    if (blink && !zoneDanger) {
      aim = this.botAimAt(player, target, definition, now);
      fire = false;
    }

    return {
      type: "input",
      seq: player.lastReceivedSeq + 1,
      clientTick: this.tick,
      moveX,
      moveY,
      aim,
      buttons: fire ? INPUT_BUTTON_FIRE : 0,
      actions,
    };
  }

  private botOutsideZone(player: MatchPlayerState, zone: ZoneView): boolean {
    if (!zone.active) return false;
    const dx = player.body.x - zone.cx;
    const dy = player.body.y - zone.cy;
    return dx * dx + dy * dy > (Math.max(0, zone.r - BOT_SAFE_MARGIN)) ** 2;
  }

  private botSteer(
    player: MatchPlayerState,
    controller: BotRuntime,
    dx: number,
    dy: number,
  ): { x: number; y: number } {
    const length = Math.hypot(dx, dy);
    if (length < 0.01) return { x: 0, y: 0 };
    const world = this.collisionWorld;
    if (!world) return { x: dx / length, y: dy / length };

    const base = Math.atan2(dy, dx);
    const probe = 42;
    const blocked = (angle: number): boolean =>
      circleBlocked(
        player.body.x + Math.cos(angle) * probe,
        player.body.y + Math.sin(angle) * probe,
        PLAYER_RADIUS,
        world,
      );

    if (!blocked(base)) return { x: Math.cos(base), y: Math.sin(base) };
    const side = controller.strafe;
    const offsets = [side * 0.6, -side * 0.6, side * 1.1, -side * 1.1, Math.PI * 0.5, -Math.PI * 0.5];
    for (const offset of offsets) {
      const angle = base + offset;
      if (!blocked(angle)) return { x: Math.cos(angle), y: Math.sin(angle) };
    }
    return { x: Math.cos(base + side * Math.PI * 0.5), y: Math.sin(base + side * Math.PI * 0.5) };
  }

  private botCombatMove(
    player: MatchPlayerState,
    controller: BotRuntime,
    target: BotTarget,
    definition: (typeof WEAPON_DEFINITIONS)[WeaponId] | null,
  ): { x: number; y: number } {
    const dx = target.x - player.body.x;
    const dy = target.y - player.body.y;
    const distance = Math.max(1, target.distance);
    const retreating = player.use !== null || player.hp < 26;
    const side = controller.strafe;

    if (retreating) return { x: -dx - dy * side * 0.7, y: -dy + dx * side * 0.7 };
    if (!definition || definition.melee) return { x: dx, y: dy };

    const ideal = definition.range * 0.55;
    if (distance > ideal * 1.2) {
      return { x: dx - dy * side * 0.25, y: dy + dx * side * 0.25 };
    }
    if (distance < ideal * 0.55) {
      return { x: -dx - dy * side * 0.6, y: -dy + dx * side * 0.6 };
    }
    return { x: -dy * side, y: dx * side };
  }

  private findBotTarget(player: MatchPlayerState): BotTarget | null {
    let best: BotTarget | null = null;
    let bestDistance = BOT_ENGAGE_RADIUS * BOT_ENGAGE_RADIUS;
    for (const other of this.players.values()) {
      if (other.id === player.id || !other.alive) continue;
      const dx = other.body.x - player.body.x;
      const dy = other.body.y - player.body.y;
      const distanceSq = dx * dx + dy * dy;
      if (distanceSq >= bestDistance) continue;
      if (!this.botHasClearShot(player, {
        kind: "player",
        id: other.id,
        x: other.body.x,
        y: other.body.y,
        vx: other.body.vx,
        vy: other.body.vy,
        distance: Math.sqrt(distanceSq),
      })) {
        continue;
      }
      bestDistance = distanceSq;
      best = {
        kind: "player",
        id: other.id,
        x: other.body.x,
        y: other.body.y,
        vx: other.body.vx,
        vy: other.body.vy,
        distance: Math.sqrt(distanceSq),
      };
    }
    if (best) return best;

    bestDistance = BOT_NPC_ENGAGE_RADIUS * BOT_NPC_ENGAGE_RADIUS;
    for (const npc of this.npcs.values()) {
      if (!npc.alive) continue;
      const dx = npc.body.x - player.body.x;
      const dy = npc.body.y - player.body.y;
      const distanceSq = dx * dx + dy * dy;
      if (distanceSq >= bestDistance) continue;
      const target: BotTarget = {
        kind: "npc",
        id: npc.id,
        x: npc.body.x,
        y: npc.body.y,
        vx: npc.body.vx,
        vy: npc.body.vy,
        distance: Math.sqrt(distanceSq),
      };
      if (!this.botHasClearShot(player, target)) continue;
      bestDistance = distanceSq;
      best = target;
    }
    return best;
  }

  private hasClearShot(ax: number, ay: number, bx: number, by: number): boolean {
    const world = this.collisionWorld;
    if (!world) return false;
    for (const obstacle of world.obstacles) {
      const hit =
        obstacle.kind === "rect"
          ? segmentRectHit(ax, ay, bx, by, obstacle.x, obstacle.y, obstacle.w, obstacle.h)
          : segmentCircleHit(ax, ay, bx, by, obstacle.x, obstacle.y, obstacle.r);
      if (hit && hit.t > 0.01 && hit.t < 0.99) return false;
    }
    return true;
  }

  private botHasClearShot(player: MatchPlayerState, target: BotTarget): boolean {
    return this.hasClearShot(player.body.x, player.body.y, target.x, target.y);
  }

  private botAimAt(
    player: MatchPlayerState,
    target: BotTarget,
    definition: (typeof WEAPON_DEFINITIONS)[WeaponId] | null,
    now: number,
  ): number {
    const dx = target.x - player.body.x;
    const dy = target.y - player.body.y;
    const distance = Math.max(1, Math.hypot(dx, dy));
    const flight = definition && !definition.melee ? Math.min(0.8, distance / Math.max(1, definition.projectileSpeed)) : 0;
    const aim = Math.atan2(
      target.y + target.vy * flight - player.body.y,
      target.x + target.vx * flight - player.body.x,
    );
    return normalizeAngle(aim + Math.sin(now * 0.0023 + player.id * 1.7) * 0.018);
  }

  private botLootTarget(
    player: MatchPlayerState,
    controller: BotRuntime,
    now: number,
    zone: ZoneView,
  ): LootEntity | null {
    const existing = controller.lootId === null
      ? null
      : this.loot.find((item) => item.id === controller.lootId) ?? null;
    if (existing && this.botWantsLoot(player, existing, now)) {
      const dx = existing.x - player.body.x;
      const dy = existing.y - player.body.y;
      if (dx * dx + dy * dy <= BOT_LOOT_RADIUS * BOT_LOOT_RADIUS) return existing;
    }

    let best: LootEntity | null = null;
    let bestDistance = BOT_LOOT_RADIUS * BOT_LOOT_RADIUS;
    for (const loot of this.loot) {
      if (!this.botWantsLoot(player, loot, now)) continue;
      const dx = loot.x - player.body.x;
      const dy = loot.y - player.body.y;
      const distanceSq = dx * dx + dy * dy;
      if (distanceSq >= bestDistance) continue;
      const zdx = loot.x - zone.cx;
      const zdy = loot.y - zone.cy;
      if (zdx * zdx + zdy * zdy > (Math.max(0, zone.r - 30)) ** 2) continue;
      bestDistance = distanceSq;
      best = loot;
    }
    controller.lootId = best?.id ?? null;
    return best;
  }

  private botWantsLoot(player: MatchPlayerState, loot: LootEntity, now: number): boolean {
    if (loot.lockedTo !== null && loot.lockedTo !== player.id && now < loot.lockUntil) return false;
    if (loot.kind === "armor") return player.armor < 85;
    if (loot.kind === "ammo") {
      if (!(loot.item in AMMO_RESERVE_CAPS)) return false;
      const type = loot.item as AmmoType;
      const cap = AMMO_RESERVE_CAPS[type];
      let reserve = 0;
      for (const weapon of player.weapons) {
        if (!weapon || weapon.reserve === null) continue;
        if (WEAPON_DEFINITIONS[weapon.id].ammo === type) reserve += weapon.reserve;
      }
      return reserve < cap * 0.35;
    }
    if (loot.kind === "consumable") {
      if (!isConsumableId(loot.item)) return false;
      if (!player.consumable) return true;
      if (player.consumable.id !== loot.item) return true;
      return player.consumable.count < CONSUMABLE_DEFINITIONS[loot.item].stack;
    }
    if (loot.kind === "powerup") {
      if (!isAbilityId(loot.item)) return false;
      if (isActiveAbilityId(loot.item)) {
        return !player.activeAbility || (player.activeAbility.id === loot.item && player.activeAbility.lvl === 1);
      }
      const passive = player.passives.find((candidate) => candidate.id === loot.item);
      return passive ? passive.lvl < 2 : player.passives.length < 2;
    }
    if (loot.kind === "weapon") {
      const freeSlot = player.weapons.some((weapon) => weapon === null);
      if (freeSlot) return true;
      const rank = (rarity: Rarity | null): number =>
        rarity === null ? 0 : ["common", "uncommon", "rare", "epic", "legendary"].indexOf(rarity);
      const bestCurrent = Math.max(...player.weapons.map((weapon) => rank(weapon?.rarity ?? null)));
      return rank(loot.rarity) >= bestCurrent;
    }
    return false;
  }

  private botActions(
    player: MatchPlayerState,
    target: BotTarget | null,
    now: number,
    zoneDanger: boolean,
  ): InputAction[] {
    const actions: InputAction[] = [];
    const ability = player.activeAbility;
    const targetDistance = target?.distance ?? Infinity;

    if (!player.use && ability && now >= ability.cdEnd && !zoneDanger) {
      if (ability.id === "heal" && player.hp < 60) actions.push("ability");
      else if (ability.id === "shield" && player.hp < 90 && targetDistance < 700) actions.push("ability");
      else if (ability.id === "shockwave" && targetDistance < 190) actions.push("ability");
      else if (ability.id === "blink" && targetDistance > 420 && targetDistance < 800) actions.push("ability");
    }

    if (!player.use && player.consumable && !zoneDanger && !actions.includes("ability")) {
      if (isConsumableId(player.consumable.id)) {
        const definition = CONSUMABLE_DEFINITIONS[player.consumable.id];
        if (definition.effect === "heal" && player.hp < 70 && targetDistance > 240) {
          actions.push("consumable");
        } else if (definition.effect === "armor" && player.armor < 55 && targetDistance > 300) {
          actions.push("consumable");
        }
      }
    }

    const weapon = this.activeWeapon(player);
    if (weapon) {
      const definition = WEAPON_DEFINITIONS[weapon.id];
      if (
        !definition.melee &&
        weapon.ammo !== null &&
        weapon.reserve !== null &&
        weapon.reloadEnd === null &&
        weapon.ammo < weapon.magazine * 0.3 &&
        targetDistance > definition.range * 0.9
      ) {
        actions.push("reload");
      }
      const empty = weapon.ammo !== null && weapon.ammo <= 0 && (weapon.reserve ?? 0) <= 0;
      if (empty) {
        const otherSlot = player.slot === 1 ? 2 : 1;
        const other = player.weapons[otherSlot - 1];
        if (other && other.ammo !== null && other.ammo > 0) {
          actions.push(otherSlot === 1 ? "swap1" : "swap2");
        }
      } else if (!definition.automatic && player.firing && target === null) {
        actions.push("reload");
      }
    }

    return actions.slice(0, 4);
  }

  private activeWeapon(player: MatchPlayerState): RuntimeWeapon | null {
    return player.weapons[player.slot - 1] ?? null;
  }

  private handleAction(player: MatchPlayerState, action: InputAction, now: number): void {
    switch (action) {
      case "reload":
        this.startReload(player, now);
        break;
      case "swap1":
        this.swapWeapon(player, 1, now);
        break;
      case "swap2":
        this.swapWeapon(player, 2, now);
        break;
      case "melee":
        this.useMelee(player, now);
        break;
      case "consumable":
        this.startConsumable(player, now);
        break;
      case "interact":
        this.tryInteract(player, now);
        break;
      case "ability":
        this.useAbility(player, now);
        break;
    }
  }

  private passiveLevel(player: MatchPlayerState, id: PassiveAbilityId): 0 | 1 | 2 {
    const passive = player.passives.find((candidate) => candidate.id === id);
    return (passive?.lvl ?? 0) as 0 | 1 | 2;
  }

  private swiftModifier(player: MatchPlayerState): number {
    const level = this.passiveLevel(player, "swift");
    return level === 2 ? 0.18 : level === 1 ? 0.1 : 0;
  }

  private updatePassives(player: MatchPlayerState, now: number, dt: number): void {
    if (player.overshield > 0 && now >= player.overshieldUntil) player.overshield = 0;
    const regen = this.passiveLevel(player, "shield_regen");
    if (regen > 0 && now - player.lastDamageAt >= 5_000 && player.armor < 100) {
      player.armor = Math.min(100, player.armor + (regen === 2 ? 12 : 8) * dt);
    }
  }

  private useAbility(player: MatchPlayerState, now: number): void {
    const ability = player.activeAbility;
    if (!ability || now < ability.cdEnd) return;

    const overclock = this.passiveLevel(player, "overclock");
    const cooldown = abilityCooldownMs(ability.id, ability.lvl, overclock);
    const level = ability.lvl;
    const x = player.body.x;
    const y = player.body.y;

    switch (ability.id) {
      case "blink": {
        const range = level === 2 ? 350 : 250;
        let distance = 0;
        for (let step = 20; step <= range; step += 10) {
          const nx = player.body.x + Math.cos(player.aim) * step;
          const ny = player.body.y + Math.sin(player.aim) * step;
          if (!this.collisionWorld || circleBlocked(nx, ny, PLAYER_RADIUS, this.collisionWorld)) break;
          distance = step;
        }
        if (distance < 20) return;
        player.body.x += Math.cos(player.aim) * distance;
        player.body.y += Math.sin(player.aim) * distance;
        player.body.vx = 0;
        player.body.vy = 0;
        break;
      }
      case "heal":
        player.use = {
          id: "heal",
          source: "ability",
          startedAt: now,
          endsAt: now + 3_000,
          effect: "heal",
          amount: level === 2 ? 60 : 40,
          max: 100,
        };
        break;
      case "shield":
        player.overshield = level === 2 ? 90 : 60;
        player.overshieldUntil = now + 3_000;
        break;
      case "shockwave": {
        const radius = level === 2 ? 300 : 200;
        const damage = level === 2 ? 15 : 10;
        const push = level === 2 ? 500 : 350;
        const selfPush = level === 2 ? 250 : 150;
        for (const target of this.players.values()) {
          if (target.id === player.id || !target.alive) continue;
          const dx = target.body.x - player.body.x;
          const dy = target.body.y - player.body.y;
          const distance = Math.hypot(dx, dy);
          if (distance > radius) continue;
          const nx = distance > 0 ? dx / distance : Math.cos(player.aim);
          const ny = distance > 0 ? dy / distance : Math.sin(player.aim);
          target.body.vx += nx * push;
          target.body.vy += ny * push;
          this.damagePlayer(player, target, damage, "melee", now);
        }
        for (const npc of Array.from(this.npcs.values())) {
          const dx = npc.body.x - player.body.x;
          const dy = npc.body.y - player.body.y;
          const distance = Math.hypot(dx, dy);
          if (distance > radius) continue;
          const nx = distance > 0 ? dx / distance : Math.cos(player.aim);
          const ny = distance > 0 ? dy / distance : Math.sin(player.aim);
          npc.body.vx += nx * push;
          npc.body.vy += ny * push;
          this.damageNpc(player, npc, damage, now);
        }
        player.body.vx += Math.cos(player.aim) * selfPush;
        player.body.vy += Math.sin(player.aim) * selfPush;
        break;
      }
    }

    ability.cdEnd = now + cooldown;
    this.pendingEvents.push({
      k: "ability",
      p: player.id,
      id: ability.id,
      x: round(x, 1),
      y: round(y, 1),
    });
  }

  private startConsumable(player: MatchPlayerState, now: number): void {
    if (player.use || !player.consumable) return;
    if (!isConsumableId(player.consumable.id)) return;
    const definition = CONSUMABLE_DEFINITIONS[player.consumable.id];
    if (definition.effect === "heal" && player.hp >= definition.max) return;
    if (definition.effect === "armor" && player.armor >= definition.max) return;

    player.use = {
      id: definition.id,
      source: "consumable",
      startedAt: now,
      endsAt: now + definition.useMs,
      effect: definition.effect,
      amount: definition.amount,
      max: definition.max,
    };
    player.firing = false;
  }

  private applyConsumableEffect(player: MatchPlayerState, amount: number): void {
    const use = player.use;
    if (!use) return;
    const rounded = Math.max(0, Math.round(amount));
    if (use.effect === "heal") {
      player.hp = Math.min(use.max, player.hp + rounded);
    } else {
      player.armor = Math.min(use.max, player.armor + rounded);
    }
  }

  private finishConsumable(player: MatchPlayerState, amount: number): void {
    const use = player.use;
    if (!use) return;
    this.applyConsumableEffect(player, amount);
    player.use = null;
    if (use.source === "consumable" && player.consumable && player.consumable.id === use.id) {
      player.consumable.count -= 1;
      if (player.consumable.count <= 0) player.consumable = null;
    }
  }

  private cancelConsumable(player: MatchPlayerState, now: number): void {
    const use = player.use;
    if (!use) return;
    if (use.source === "ability") {
      player.use = null;
      return;
    }
    const duration = Math.max(1, use.endsAt - use.startedAt);
    const elapsed = Math.min(duration, Math.max(0, now - use.startedAt));
    this.finishConsumable(player, (use.amount * elapsed) / duration);
  }

  private updateConsumable(player: MatchPlayerState, now: number): void {
    if (player.use && now >= player.use.endsAt) {
      this.finishConsumable(player, player.use.amount);
    }
  }

  private spawnLoot(
    kind: LootKind,
    item: string,
    rarity: Rarity | null,
    x: number,
    y: number,
    options: {
      ammo?: number | null;
      reserve?: number | null;
      count?: number | null;
      level?: number | null;
      lockedTo?: number | null;
      now?: number;
    } = {},
  ): LootEntity {
    const loot: LootEntity = {
      id: this.nextLootId,
      kind,
      item,
      rarity,
      x: Math.max(24, Math.min(WORLD_SIZE - 24, x)),
      y: Math.max(24, Math.min(WORLD_SIZE - 24, y)),
      ammo: options.ammo ?? null,
      reserve: options.reserve ?? null,
      count: options.count ?? null,
      level: options.level ?? null,
      lockedTo: options.lockedTo ?? null,
      lockUntil:
        options.lockedTo === null || options.lockedTo === undefined
          ? 0
          : (options.now ?? Date.now()) + LOOT_DROP_LOCK_MS,
    };
    this.nextLootId += 1;
    this.loot.push(loot);
    return loot;
  }

  private randomWeapon(): WeaponId {
    const index = Math.min(
      LOOTABLE_WEAPONS.length - 1,
      Math.floor(this.rng.next() * LOOTABLE_WEAPONS.length),
    );
    return LOOTABLE_WEAPONS[index] ?? "smg";
  }

  private randomConsumable(): ConsumableId {
    const roll = this.rng.next();
    return roll < 0.58 ? "bandage" : roll < 0.84 ? "shield_cell" : "medkit";
  }

  private spawnRandomLoot(
    x: number,
    y: number,
    lockedTo: number | null,
    now: number,
    phase = this.zonePhase,
  ): void {
    const roll = this.rng.next();
    if (roll < 0.4) {
      const weapon = this.rng.next() < 0.15 ? "melee" : this.randomWeapon();
      const rarity = rollRarity(phase, this.rng);
      this.spawnLoot("weapon", weapon, rarity, x, y, {
        ammo: weaponStats(weapon, rarity).magazine,
        reserve: 0,
        lockedTo,
        now,
      });
    } else if (roll < 0.7) {
      this.spawnLoot("consumable", this.randomConsumable(), null, x, y, {
        count: 1,
        lockedTo,
        now,
      });
    } else if (roll < 0.9) {
      const ammo = FLOOR_AMMO_TYPES[this.rng.int(0, FLOOR_AMMO_TYPES.length - 1)] ?? "light";
      this.spawnLoot("ammo", ammo, null, x, y, {
        count: AMMO_PICKUP_AMOUNTS[ammo],
        lockedTo,
        now,
      });
    } else {
      this.spawnLoot("armor", "plate", null, x, y, {
        count: ARMOR_PLATE_AMOUNT,
        lockedTo,
        now,
      });
    }
  }

  private spawnFloorLoot(x: number, y: number): void {
    this.spawnRandomLoot(x, y, null, Date.now(), 1);
  }

  private dropCrateLoot(
    crate: { id: number; x: number; y: number },
    ownerId: number | null,
    now: number,
  ): void {
    const drops = 1 + (this.rng.next() < 0.35 ? 1 : 0);
    for (let index = 0; index < drops; index += 1) {
      const angle = this.rng.next() * Math.PI * 2;
      this.spawnRandomLoot(
        crate.x + Math.cos(angle) * 18,
        crate.y + Math.sin(angle) * 18,
        ownerId,
        now,
      );
    }
  }

  private dropPowerup(
    player: MatchPlayerState,
    id: ActiveAbilityId | PassiveAbilityId,
    level: number,
    now: number,
  ): void {
    this.spawnLoot("powerup", id, null, player.body.x + 60, player.body.y, {
      level,
      lockedTo: player.id,
      now,
    });
  }

  private dropWeapon(
    weapon: RuntimeWeapon,
    x: number,
    y: number,
    lockedTo: number | null,
    now: number,
    includeReserve = true,
  ): void {
    this.spawnLoot("weapon", weapon.id, weapon.rarity, x, y, {
      ammo: weapon.ammo,
      reserve: includeReserve ? weapon.reserve : 0,
      lockedTo,
      now,
    });
  }

  private dropPlayerLoot(player: MatchPlayerState, killerId: number | null, now: number): void {
    let offset = 0;
    const nextPosition = (): { x: number; y: number } => {
      const angle = (offset * Math.PI * 2) / 5 + 0.3;
      offset += 1;
      return {
        x: player.body.x + Math.cos(angle) * 18,
        y: player.body.y + Math.sin(angle) * 18,
      };
    };

    for (const weapon of player.weapons) {
      if (!weapon || weapon.id === "melee") continue;
      const point = nextPosition();
      this.dropWeapon(weapon, point.x, point.y, killerId, now, false);
    }

    if (player.melee.rarity !== "common") {
      const point = nextPosition();
      this.dropWeapon(player.melee, point.x, point.y, killerId, now, false);
    }

    const seenAmmo = new Set<AmmoType>();
    for (const weapon of player.weapons) {
      if (!weapon || weapon.ammo === null || weapon.reserve === null) continue;
      const ammoType = WEAPON_DEFINITIONS[weapon.id].ammo;
      if (!ammoType || seenAmmo.has(ammoType)) continue;
      seenAmmo.add(ammoType);
      const reserve = player.weapons.reduce((total, candidate) => {
        if (!candidate || candidate.ammo === null) return total;
        return WEAPON_DEFINITIONS[candidate.id].ammo === ammoType
          ? total + (candidate.reserve ?? 0)
          : total;
      }, 0);
      if (reserve <= 0) continue;
      const point = nextPosition();
      this.spawnLoot("ammo", ammoType, null, point.x, point.y, {
        count: reserve,
        lockedTo: killerId,
        now,
      });
    }

    if (player.consumable) {
      const point = nextPosition();
      this.spawnLoot("consumable", player.consumable.id, null, point.x, point.y, {
        count: player.consumable.count,
        lockedTo: killerId,
        now,
      });
    }
  }

  private lootAvailable(loot: LootEntity, player: MatchPlayerState, now: number): boolean {
    if (loot.lockedTo !== null && loot.lockedTo !== player.id && now < loot.lockUntil) {
      return false;
    }
    const dx = loot.x - player.body.x;
    const dy = loot.y - player.body.y;
    return dx * dx + dy * dy <= LOOT_PICKUP_RADIUS * LOOT_PICKUP_RADIUS;
  }

  private nearestLoot(
    player: MatchPlayerState,
    now: number,
    kinds: readonly LootKind[],
  ): LootEntity | null {
    let nearest: LootEntity | null = null;
    let nearestDistance = Infinity;
    for (const loot of this.loot) {
      if (!kinds.includes(loot.kind) || !this.lootAvailable(loot, player, now)) continue;
      const dx = loot.x - player.body.x;
      const dy = loot.y - player.body.y;
      const distance = dx * dx + dy * dy;
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearest = loot;
      }
    }
    return nearest;
  }

  private removeLoot(loot: LootEntity): void {
    const index = this.loot.indexOf(loot);
    if (index !== -1) this.loot.splice(index, 1);
  }

  private pickupEvent(player: MatchPlayerState, loot: LootEntity, level?: number): void {
    this.pendingEvents.push({
      k: "pickup",
      p: player.id,
      item: loot.item,
      kind: loot.kind,
      ...(loot.rarity ? { r: loot.rarity } : {}),
      ...(level ? { lvl: level } : {}),
    });
  }

  private addReserveAmmo(player: MatchPlayerState, ammoType: AmmoType, amount: number): number {
    let remaining = amount;
    for (const weapon of player.weapons) {
      if (!weapon || weapon.ammo === null || weapon.reserve === null) continue;
      if (WEAPON_DEFINITIONS[weapon.id].ammo !== ammoType) continue;
      const capacity = AMMO_RESERVE_CAPS[ammoType] - weapon.reserve;
      const moved = Math.min(Math.max(0, capacity), remaining);
      weapon.reserve += moved;
      remaining -= moved;
      if (remaining <= 0) break;
    }
    return amount - remaining;
  }

  private collectNearbyLoot(player: MatchPlayerState, now: number): void {
    for (let index = this.loot.length - 1; index >= 0; index -= 1) {
      const loot = this.loot[index];
      if (!loot || !this.lootAvailable(loot, player, now)) continue;
      if (loot.kind === "armor") {
        if (player.armor >= 100) continue;
        const amount = Math.min(loot.count ?? ARMOR_PLATE_AMOUNT, 100 - player.armor);
        if (amount <= 0) continue;
        player.armor += amount;
        this.pickupEvent(player, loot);
        this.loot.splice(index, 1);
      } else if (loot.kind === "ammo") {
        if (!(loot.item in AMMO_RESERVE_CAPS)) continue;
        const ammoType = loot.item as AmmoType;
        const moved = this.addReserveAmmo(player, ammoType, loot.count ?? AMMO_PICKUP_AMOUNTS[ammoType]);
        if (moved <= 0) continue;
        this.pickupEvent(player, loot);
        if (moved >= (loot.count ?? AMMO_PICKUP_AMOUNTS[ammoType])) {
          this.loot.splice(index, 1);
        } else {
          loot.count = (loot.count ?? AMMO_PICKUP_AMOUNTS[ammoType]) - moved;
        }
      }
    }
  }

  private tryInteract(player: MatchPlayerState, now: number): void {
    const loot = this.nearestLoot(player, now, ["weapon", "consumable", "powerup"]);
    if (!loot) return;

    if (loot.kind === "weapon") {
      if (!(loot.item in WEAPON_DEFINITIONS)) return;
      const weaponId = loot.item as WeaponId;
      const rarity = loot.rarity ?? "common";

      if (weaponId === "melee") {
        if (RARITY_ORDER.indexOf(rarity) <= RARITY_ORDER.indexOf(player.melee.rarity)) return;
        const replaced = player.melee;
        player.melee = createWeapon(weaponId, rarity, null);
        this.dropWeapon(replaced, player.body.x, player.body.y, null, now, false);
        this.removeLoot(loot);
        this.pickupEvent(player, loot);
        return;
      }

      let targetSlot = -1;
      for (let index = 0; index < player.weapons.length; index += 1) {
        const equipped = player.weapons[index];
        if (
          equipped?.id === weaponId &&
          RARITY_ORDER.indexOf(rarity) > RARITY_ORDER.indexOf(equipped.rarity)
        ) {
          targetSlot = index;
          break;
        }
      }
      if (targetSlot === -1) {
        targetSlot = player.weapons[0] === null ? 0 : player.weapons[1] === null ? 1 : -1;
      }
      if (targetSlot === -1) {
        targetSlot = player.slot - 1;
      }
      const wasEmpty = player.weapons[targetSlot] === null;
      const replaced = player.weapons[targetSlot];
      if (replaced) this.dropWeapon(replaced, player.body.x, player.body.y, null, now);

      const replacement = createWeapon(weaponId, rarity, loot.reserve ?? 0);
      if (loot.ammo !== null) replacement.ammo = loot.ammo;
      player.weapons[targetSlot] = replacement;
      if (wasEmpty) {
        player.slot = (targetSlot + 1) as 1 | 2;
        player.swapEnd = now + SWAP_MS;
        player.reloadEnd = null;
      } else if (targetSlot === player.slot - 1) {
        player.swapEnd = now + SWAP_MS;
        player.reloadEnd = null;
      }
      this.removeLoot(loot);
      this.pickupEvent(player, loot);
      return;
    }

    if (loot.kind === "powerup") {
      if (!isAbilityId(loot.item)) return;
      const offered = loot.level === 2 ? 2 : 1;
      if (isActiveAbilityId(loot.item)) {
        if (!player.activeAbility) {
          player.activeAbility = { id: loot.item, lvl: offered, cdEnd: 0 };
        } else if (player.activeAbility.id === loot.item) {
          if (player.activeAbility.lvl >= 2) return;
          player.activeAbility.lvl = 2;
        } else {
          if (player.use?.source === "ability") this.cancelConsumable(player, now);
          const replaced = player.activeAbility;
          player.activeAbility = { id: loot.item, lvl: offered, cdEnd: 0 };
          this.dropPowerup(player, replaced.id, replaced.lvl, now);
        }
      } else if (isPassiveAbilityId(loot.item)) {
        const existing = player.passives.find((passive) => passive.id === loot.item);
        if (existing) {
          if (existing.lvl >= 2) return;
          existing.lvl = 2;
        } else if (player.passives.length < 2) {
          player.passives.push({ id: loot.item, lvl: offered });
        } else {
          let replaceIndex = 0;
          for (let index = 1; index < player.passives.length; index += 1) {
            if ((player.passives[index]?.lvl ?? 0) < (player.passives[replaceIndex]?.lvl ?? 0)) {
              replaceIndex = index;
            }
          }
          const replaced = player.passives[replaceIndex];
          if (!replaced) return;
          player.passives.splice(replaceIndex, 1);
          player.passives.push({ id: loot.item, lvl: offered });
          this.dropPowerup(player, replaced.id, replaced.lvl, now);
        }
      } else {
        return;
      }
      player.abilitiesCollected += 1;
      this.removeLoot(loot);
      const level =
        player.activeAbility?.id === loot.item
          ? player.activeAbility.lvl
          : (player.passives.find((passive) => passive.id === loot.item)?.lvl ?? 1);
      this.pickupEvent(player, loot, level);
      return;
    }

    if (loot.kind === "consumable") {
      if (!isConsumableId(loot.item)) return;
      const count = loot.count ?? 1;
      if (player.consumable?.id === loot.item) {
        const definition = CONSUMABLE_DEFINITIONS[loot.item];
        if (player.consumable.count >= definition.stack) return;
        const absorbed = Math.min(count, definition.stack - player.consumable.count);
        player.consumable.count += absorbed;
        if (absorbed >= count) {
          this.removeLoot(loot);
          this.pickupEvent(player, loot);
        } else {
          loot.count = count - absorbed;
        }
      } else {
        if (player.consumable) {
          this.spawnLoot(
            "consumable",
            player.consumable.id,
            null,
            player.body.x,
            player.body.y,
            { count: player.consumable.count, now },
          );
        }
        player.consumable = { id: loot.item, count };
        player.use = null;
        this.removeLoot(loot);
        this.pickupEvent(player, loot);
      }
    }
  }

  private startReload(player: MatchPlayerState, now: number): void {
    const weapon = this.activeWeapon(player);
    if (!weapon || weapon.ammo === null || weapon.reserve === null) return;
    if (weapon.reloadEnd !== null || weapon.ammo >= weapon.magazine || weapon.reserve <= 0) {
      return;
    }

    const fastHands = this.passiveLevel(player, "fast_hands");
    const reloadMultiplier = fastHands === 2 ? 0.6 : fastHands === 1 ? 0.75 : 1;
    weapon.reloadEnd =
      now + weaponStats(weapon.id, weapon.rarity).reloadMs * reloadMultiplier;
    player.reloadEnd = weapon.reloadEnd;
  }

  private finishReload(weapon: RuntimeWeapon): void {
    if (weapon.reloadEnd === null || weapon.ammo === null || weapon.reserve === null) {
      weapon.reloadEnd = null;
      return;
    }

    const needed = weapon.magazine - weapon.ammo;
    const moved = Math.min(needed, weapon.reserve);
    weapon.ammo += moved;
    weapon.reserve -= moved;
    weapon.reloadEnd = null;
  }

  private swapWeapon(player: MatchPlayerState, slot: 1 | 2, now: number): void {
    if (player.slot === slot || !player.weapons[slot - 1]) return;
    const weapon = this.activeWeapon(player);
    if (weapon) weapon.reloadEnd = null;
    player.reloadEnd = null;
    player.slot = slot;
    player.swapEnd = now + SWAP_MS;
    player.firing = false;
  }

  private updateWeapon(player: MatchPlayerState, now: number): void {
    for (const weapon of player.weapons) {
      if (weapon?.reloadEnd !== null && weapon?.reloadEnd !== undefined && weapon.reloadEnd <= now) {
        this.finishReload(weapon);
      }
    }

    if (player.reloadEnd !== null && player.reloadEnd <= now) player.reloadEnd = null;

    const weapon = this.activeWeapon(player);
    if (
      weapon &&
      weapon.ammo === 0 &&
      weapon.reserve !== null &&
      weapon.reserve > 0 &&
      weapon.reloadEnd === null
    ) {
      this.startReload(player, now + AUTO_RELOAD_DELAY_MS);
    }
  }

  private handleCombatInput(
    player: MatchPlayerState,
    input: InputMessage,
    now: number,
  ): void {
    const fireHeld = (input.buttons & INPUT_BUTTON_FIRE) !== 0;
    if (!fireHeld) {
      player.firing = false;
      return;
    }

    const weapon = this.activeWeapon(player);
    if (!weapon) {
      player.firing = false;
      return;
    }

    const wasFiring = player.firing;
    player.firing = true;
    if (!WEAPON_DEFINITIONS[weapon.id].automatic && wasFiring) return;

    if (player.use) this.cancelConsumable(player, now);
    this.tryFire(player, weapon, now);
  }

  private useMelee(player: MatchPlayerState, now: number): void {
    if (player.use) this.cancelConsumable(player, now);
    this.tryFire(player, player.melee, now);
  }

  private damageCrate(
    crate: { id: number; x: number; y: number },
    damage: number,
    ownerId: number | null,
    now: number,
  ): void {
    const hp = Math.max(0, (this.crateHp.get(crate.id) ?? 0) - damage);
    this.crateHp.set(crate.id, hp);
    if (hp > 0) return;

    this.pendingEvents.push({
      k: "crate_break",
      id: crate.id,
      x: round(crate.x, 1),
      y: round(crate.y, 1),
    });
    this.dropCrateLoot(crate, ownerId, now);
    if (this.collisionWorld) {
      this.collisionWorld = {
        ...this.collisionWorld,
        crates: this.collisionWorld.crates?.filter((candidate) => candidate.id !== crate.id),
      };
    }
  }

  private tryFire(player: MatchPlayerState, weapon: RuntimeWeapon, now: number): void {
    if (now < weapon.nextFireAt || now < player.swapEnd || weapon.reloadEnd !== null) {
      return;
    }

    const definition = WEAPON_DEFINITIONS[weapon.id];
    const stats = weaponStats(weapon.id, weapon.rarity);

    if (definition.melee) {
      weapon.nextFireAt = now + fireIntervalMs(weapon.id);
      player.invulnerableUntil = 0;
      this.pendingEvents.push({
        k: "shot",
        p: player.id,
        w: weapon.id,
        x: round(player.body.x, 1),
        y: round(player.body.y, 1),
        a: round(player.aim, 3),
      });

      for (const npc of this.npcs.values()) {
        if (
          meleeConeContains(
            player.body.x,
            player.body.y,
            player.aim,
            definition.range,
            definition.coneDeg,
            npc.body.x,
            npc.body.y,
            NPC_DEFINITIONS[npc.kind].radius,
          ) &&
          this.hasClearShot(player.body.x, player.body.y, npc.body.x, npc.body.y)
        ) {
          this.damageNpc(player, npc, stats.damage, now);
        }
      }

      for (const target of this.players.values()) {
        if (target.id === player.id || !target.alive) continue;
        if (
          !meleeConeContains(
            player.body.x,
            player.body.y,
            player.aim,
            definition.range,
            definition.coneDeg,
            target.body.x,
            target.body.y,
            PLAYER_RADIUS,
          ) ||
          !this.hasClearShot(player.body.x, player.body.y, target.body.x, target.body.y)
        ) {
          continue;
        }
        this.damagePlayer(player, target, stats.damage, weapon.id, now);
      }

      for (const crate of this.map?.crates ?? []) {
        if ((this.crateHp.get(crate.id) ?? 0) <= 0) continue;
        if (
          meleeConeContains(
            player.body.x,
            player.body.y,
            player.aim,
            definition.range,
            definition.coneDeg,
            crate.x,
            crate.y,
            CRATE_RADIUS,
          ) &&
          this.hasClearShot(player.body.x, player.body.y, crate.x, crate.y)
        ) {
          this.damageCrate(crate, stats.damage, player.id, now);
        }
      }
      return;
    }

    if (weapon.ammo === null || weapon.reserve === null) return;
    if (weapon.ammo <= 0) {
      this.startReload(player, now);
      return;
    }

    weapon.ammo -= 1;
    weapon.nextFireAt = now + fireIntervalMs(weapon.id);
    player.invulnerableUntil = 0;
    this.pendingEvents.push({
      k: "shot",
      p: player.id,
      w: weapon.id,
      x: round(player.body.x, 1),
      y: round(player.body.y, 1),
      a: round(player.aim, 3),
    });

    for (let pellet = 0; pellet < definition.pellets; pellet += 1) {
      const angle = spreadAngle(player.aim, stats.spreadDeg, this.rng);
      const muzzle = PLAYER_RADIUS + 6;
      this.projectiles.push({
        id: this.nextProjectileId,
        owner: player.id,
        npcOwner: null,
        weapon: weapon.id,
        x: player.body.x + Math.cos(angle) * muzzle,
        y: player.body.y + Math.sin(angle) * muzzle,
        vx: Math.cos(angle) * definition.projectileSpeed,
        vy: Math.sin(angle) * definition.projectileSpeed,
        damage: stats.damage,
        remainingRange: definition.range,
      });
      this.nextProjectileId += 1;
    }
  }

  private damagePlayer(
    source: MatchPlayerState,
    target: MatchPlayerState,
    damage: number,
    weapon: WeaponId,
    now: number,
  ): boolean {
    if (!target.alive || now < target.invulnerableUntil) return false;

    if (target.use) this.cancelConsumable(target, now);
    target.lastDamageAt = now;
    const result = applyDamage(target.hp, target.armor, target.overshield, damage);
    target.hp = result.hp;
    target.armor = result.armor;
    target.overshield = result.overshield;
    source.stats.damage += result.totalDamage;

    this.pendingEvents.push({
      k: "hit",
      t: target.id,
      dmg: Math.round(result.totalDamage * 10) / 10,
      src: weapon,
      x: round(target.body.x, 1),
      y: round(target.body.y, 1),
    });

    if (target.hp <= 0) {
      this.eliminatePlayer(target, source.id, "player", now);
    }

    return true;
  }

  private stepProjectiles(now: number, dt: number): void {
    if (this.collisionWorld === null || this.map === null) return;

    for (let index = this.projectiles.length - 1; index >= 0; index -= 1) {
      const projectile = this.projectiles[index];
      if (!projectile) continue;

      const speed = Math.hypot(projectile.vx, projectile.vy);
      const travel = Math.min(projectile.remainingRange, speed * dt);
      if (travel <= 0 || speed <= 0) {
        this.projectiles.splice(index, 1);
        continue;
      }

      const ax = projectile.x;
      const ay = projectile.y;
      const bx = ax + (projectile.vx / speed) * travel;
      const by = ay + (projectile.vy / speed) * travel;

      let bestT = 1.01;
      let hitPlayer: MatchPlayerState | null = null;
      let hitNpc: NpcState | null = null;
      let hitCrate: { id: number; x: number; y: number } | null = null;

      for (const obstacle of this.collisionWorld.obstacles) {
        const hit =
          obstacle.kind === "rect"
            ? segmentRectHit(ax, ay, bx, by, obstacle.x, obstacle.y, obstacle.w, obstacle.h)
            : segmentCircleHit(ax, ay, bx, by, obstacle.x, obstacle.y, obstacle.r);
        if (hit && hit.t < bestT) {
          bestT = hit.t;
          hitPlayer = null;
          hitNpc = null;
          hitCrate = null;
        }
      }

      for (const crate of this.map.crates) {
        if ((this.crateHp.get(crate.id) ?? 0) <= 0) continue;
        const hit = segmentCircleHit(ax, ay, bx, by, crate.x, crate.y, CRATE_RADIUS);
        if (hit && hit.t < bestT) {
          bestT = hit.t;
          hitPlayer = null;
          hitNpc = null;
          hitCrate = crate;
        }
      }

      if (projectile.npcOwner === null) {
        for (const npc of this.npcs.values()) {
          const hit = segmentCircleHit(
            ax,
            ay,
            bx,
            by,
            npc.body.x,
            npc.body.y,
            NPC_DEFINITIONS[npc.kind].radius,
          );
          if (hit && hit.t < bestT) {
            bestT = hit.t;
            hitPlayer = null;
            hitNpc = npc;
            hitCrate = null;
          }
        }
      }

      for (const target of this.players.values()) {
        if (target.id === projectile.owner || !target.alive) continue;
        if (now < target.invulnerableUntil) continue;
        const hit = segmentCircleHit(
          ax,
          ay,
          bx,
          by,
          target.body.x,
          target.body.y,
          PLAYER_RADIUS,
        );
        if (hit && hit.t < bestT) {
          bestT = hit.t;
          hitPlayer = target;
          hitNpc = null;
          hitCrate = null;
        }
      }

      if (bestT <= 1) {
        const hitX = ax + (bx - ax) * bestT;
        const hitY = ay + (by - ay) * bestT;
        const source = this.players.get(projectile.owner);

        if (hitPlayer) {
          const npcSource =
            projectile.npcOwner === null ? undefined : this.npcs.get(projectile.npcOwner);
          if (npcSource) {
            this.damagePlayerFromNpc(npcSource, hitPlayer, projectile.damage, now);
          } else if (source) {
            this.damagePlayer(source, hitPlayer, projectile.damage, projectile.weapon, now);
          }
        } else if (hitNpc && source) {
          this.damageNpc(source, hitNpc, projectile.damage, now);
        } else if (hitCrate) {
          this.damageCrate(hitCrate, projectile.damage, source?.id ?? null, now);
        }

        this.projectiles.splice(index, 1);
        continue;
      }

      projectile.x = bx;
      projectile.y = by;
      projectile.remainingRange -= travel;
      if (projectile.remainingRange <= 0) this.projectiles.splice(index, 1);
    }
  }

  private spawnNpcs(count: number, now: number): void {
    if (!this.map || !this.collisionWorld) return;
    const target = Math.min(40, 24 + 8 * (this.zonePhase - 1));
    let remaining = Math.min(count, Math.max(0, target - this.npcs.size));
    if (remaining <= 0) return;

    const rollKind = (): NpcKind => {
      const bruteCount = Array.from(this.npcs.values()).filter(
        (npc) => npc.kind === "brute",
      ).length;
      const roll = this.rng.next();
      const kind: NpcKind = roll < 0.6 ? "grunt" : roll < 0.85 ? "spitter" : "brute";
      return kind === "brute" && bruteCount >= 3 ? "grunt" : kind;
    };

    for (let index = 0; index < remaining; index += 1) {
      const kind = rollKind();
      const point = this.findNpcSpawn();
      if (!point) continue;
      const stats = npcStats(kind, this.zonePhase);
      const definition = NPC_DEFINITIONS[kind];
      const id = 10_000 + this.nextNpcId;
      this.nextNpcId += 1;
      this.npcs.set(id, {
        id,
        kind,
        body: { x: point.x, y: point.y, vx: 0, vy: 0 },
        aim: 0,
        hp: stats.hp,
        maxHp: stats.hp,
        damage: stats.damage,
        speed: stats.speed,
        state: "idle",
        targetId: null,
        nextAttackAt: now + this.rng.int(300, 1_200),
        nextThinkAt: now,
        patrolX: point.x,
        patrolY: point.y,
        outsideSince: null,
        strafeDirection: this.rng.next() < 0.5 ? -1 : 1,
        windupEnd: 0,
        alive: true,
      });
    }
  }

  private findNpcSpawn(): { x: number; y: number } | null {
    const map = this.map;
    const world = this.collisionWorld;
    if (!map || !world) return null;
    for (let attempt = 0; attempt < 60; attempt += 1) {
      let x = 0;
      let y = 0;
      if (map.pois.length > 0 && this.rng.next() < 0.75) {
        const poi = map.pois[this.rng.int(0, map.pois.length - 1)];
        if (!poi) continue;
        const angle = this.rng.next() * Math.PI * 2;
        const radius = this.rng.int(40, Math.max(50, Math.min(poi.w, poi.h) / 2 - 30));
        x = poi.x + Math.cos(angle) * radius;
        y = poi.y + Math.sin(angle) * radius;
      } else {
        x = this.rng.int(120, WORLD_SIZE - 120);
        y = this.rng.int(120, WORLD_SIZE - 120);
      }
      if (x < 80 || y < 80 || x > WORLD_SIZE - 80 || y > WORLD_SIZE - 80) continue;
      if (circleBlocked(x, y, 20, world)) continue;
      let tooClose = false;
      for (const player of this.players.values()) {
        if (!player.alive) continue;
        if (Math.hypot(player.body.x - x, player.body.y - y) < 320) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;
      return { x, y };
    }
    return null;
  }

  private updateNpcs(now: number, dt: number): void {
    if (now >= this.nextNpcRespawnAt) {
      const target = Math.min(40, 24 + 8 * (this.zonePhase - 1));
      this.spawnNpcs(target - this.npcs.size, now);
      this.nextNpcRespawnAt = now + 20_000;
    }

    for (const npc of Array.from(this.npcs.values())) {
      if (!npc.alive) continue;
      this.updateNpc(npc, now, dt);
    }
  }

  private updateNpc(npc: NpcState, now: number, dt: number): void {
    if (!this.collisionWorld) return;
    const definition = NPC_DEFINITIONS[npc.kind];
    let target: MatchPlayerState | null = null;
    let nearest = definition.aggroRadius * definition.aggroRadius;
    for (const player of this.players.values()) {
      if (!player.alive) continue;
      const dx = player.body.x - npc.body.x;
      const dy = player.body.y - npc.body.y;
      const distance = dx * dx + dy * dy;
      if (distance < nearest) {
        nearest = distance;
        target = player;
      }
    }

    let moveX = 0;
    let moveY = 0;

    if (!target) {
      npc.targetId = null;
      const px = npc.patrolX - npc.body.x;
      const py = npc.patrolY - npc.body.y;
      if (Math.hypot(px, py) > 24) {
        npc.state = "patrol";
        moveX = px;
        moveY = py;
        npc.aim = Math.atan2(py, px);
      } else {
        npc.state = "idle";
        npc.patrolX = npc.body.x + this.rng.int(-180, 180);
        npc.patrolY = npc.body.y + this.rng.int(-180, 180);
        npc.patrolX = Math.max(40, Math.min(WORLD_SIZE - 40, npc.patrolX));
        npc.patrolY = Math.max(40, Math.min(WORLD_SIZE - 40, npc.patrolY));
      }
      stepPlayerMovement(npc.body, { moveX, moveY }, dt, this.collisionWorld, 0, npc.speed);
      return;
    }

    npc.targetId = target.id;
    const dx = target.body.x - npc.body.x;
    const dy = target.body.y - npc.body.y;
    const distance = Math.hypot(dx, dy);
    npc.aim = Math.atan2(dy, dx);

    if (npc.kind === "spitter") {
      if (distance > definition.range) {
        npc.state = "chase";
        moveX = dx;
        moveY = dy;
      } else if (distance < 180) {
        npc.state = "reposition";
        moveX = -dx + -dy * npc.strafeDirection;
        moveY = -dy + dx * npc.strafeDirection;
      } else {
        npc.state = "reposition";
        moveX = -dy * npc.strafeDirection;
        moveY = dx * npc.strafeDirection;
      }

      if (distance <= definition.range && now >= npc.nextAttackAt) {
        npc.nextAttackAt = now + definition.attackCooldownMs;
        this.spawnNpcProjectile(npc, target);
      }
    } else if (npc.kind === "brute") {
      if (distance > definition.range + PLAYER_RADIUS || !this.hasClearShot(npc.body.x, npc.body.y, target.body.x, target.body.y)) {
        npc.state = "chase";
        npc.windupEnd = 0;
        moveX = dx;
        moveY = dy;
      } else {
        npc.state = "attack";
        if (npc.windupEnd === 0 && now >= npc.nextAttackAt) {
          npc.windupEnd = now + 600;
        }
        if (npc.windupEnd > 0 && now >= npc.windupEnd) {
          npc.windupEnd = 0;
          npc.nextAttackAt = now + definition.attackCooldownMs;
          if (
            distance <= definition.range + PLAYER_RADIUS + 8 &&
            this.hasClearShot(npc.body.x, npc.body.y, target.body.x, target.body.y)
          ) {
            target.body.vx += (dx / Math.max(1, distance)) * 320;
            target.body.vy += (dy / Math.max(1, distance)) * 320;
            this.damagePlayerFromNpc(npc, target, npc.damage, now);
          }
        }
      }
    } else {
      if (distance > definition.range - 4 || !this.hasClearShot(npc.body.x, npc.body.y, target.body.x, target.body.y)) {
        npc.state = "chase";
        moveX = dx;
        moveY = dy;
      } else {
        npc.state = "attack";
        if (now >= npc.nextAttackAt) {
          npc.nextAttackAt = now + definition.attackCooldownMs;
          this.pendingEvents.push({
            k: "shot",
            p: npc.id,
            w: "melee",
            x: round(npc.body.x, 1),
            y: round(npc.body.y, 1),
            a: round(npc.aim, 3),
          });
          this.damagePlayerFromNpc(npc, target, npc.damage, now);
        }
      }
    }

    stepPlayerMovement(npc.body, { moveX, moveY }, dt, this.collisionWorld, 0, npc.speed);
  }

  private spawnNpcProjectile(npc: NpcState, target: MatchPlayerState): void {
    const angle = Math.atan2(target.body.y - npc.body.y, target.body.x - npc.body.x);
    const speed = 620;
    this.projectiles.push({
      id: this.nextProjectileId,
      owner: npc.id,
      npcOwner: npc.id,
      weapon: "pistol",
      x: npc.body.x + Math.cos(angle) * (NPC_DEFINITIONS[npc.kind].radius + 6),
      y: npc.body.y + Math.sin(angle) * (NPC_DEFINITIONS[npc.kind].radius + 6),
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      damage: npc.damage,
      remainingRange: 500,
    });
    this.nextProjectileId += 1;
    this.pendingEvents.push({
      k: "shot",
      p: npc.id,
      w: "pistol",
      x: round(npc.body.x, 1),
      y: round(npc.body.y, 1),
      a: round(angle, 3),
    });
  }

  private damagePlayerFromNpc(
    npc: NpcState,
    target: MatchPlayerState,
    damage: number,
    now: number,
  ): boolean {
    if (!target.alive || now < target.invulnerableUntil) return false;
    if (target.use) this.cancelConsumable(target, now);
    target.lastDamageAt = now;
    const result = applyDamage(target.hp, target.armor, target.overshield, damage);
    target.hp = result.hp;
    target.armor = result.armor;
    target.overshield = result.overshield;
    this.pendingEvents.push({
      k: "hit",
      t: target.id,
      dmg: Math.round(result.totalDamage * 10) / 10,
      src: "npc",
      x: round(target.body.x, 1),
      y: round(target.body.y, 1),
    });
    if (target.hp <= 0) this.eliminatePlayer(target, null, "npc", now);
    return true;
  }

  private damageNpc(
    source: MatchPlayerState,
    npc: NpcState,
    damage: number,
    now: number,
  ): void {
    if (!npc.alive) return;
    npc.hp -= damage;
    source.stats.damage += damage;
    this.pendingEvents.push({
      k: "hit",
      t: npc.id,
      dmg: Math.round(damage * 10) / 10,
      src: "player",
      x: round(npc.body.x, 1),
      y: round(npc.body.y, 1),
    });
    if (npc.hp > 0) return;

    npc.alive = false;
    npc.hp = 0;
    this.npcs.delete(npc.id);
    source.stats.npcKills += 1;
    this.pendingEvents.push({
      k: "npc_kill",
      by: source.id,
      npc: npc.id,
      kind: npc.kind,
    });
    this.dropNpcLoot(npc, source.id, now);
  }

  private dropNpcLoot(npc: NpcState, killerId: number, now: number): void {
    const rates = NPC_DROP_RATES[npc.kind];
    if (this.rng.next() < rates.weapon) {
      const weapon = this.randomWeapon();
      const rarity = rollRarity(this.zonePhase, this.rng);
      this.spawnLoot("weapon", weapon, rarity, npc.body.x, npc.body.y, {
        ammo: weaponStats(weapon, rarity).magazine,
        reserve: 0,
        lockedTo: killerId,
        now,
      });
    }
    if (this.rng.next() < rates.consumable) {
      this.spawnLoot("consumable", this.randomConsumable(), null, npc.body.x + 8, npc.body.y, {
        count: 1,
        lockedTo: killerId,
        now,
      });
    }
    if (this.rng.next() < rates.powerup) {
      const id = this.rng.next() < 0.5
        ? (["blink", "heal", "shield", "shockwave"] as const)[this.rng.int(0, 3)]
        : (["shield_regen", "swift", "overclock", "fast_hands"] as const)[this.rng.int(0, 3)];
      if (id) {
        this.spawnLoot("powerup", id, null, npc.body.x - 8, npc.body.y, {
          lockedTo: killerId,
          now,
        });
      }
    }
  }

  private createInitialZone(now: number): ZoneRuntime {
    const phase = this.zonePhases[0] ?? ZONE_PHASES[0];
    const circle = initialZoneCircle(this.rng);
    if (phase) circle.r = phase.fromRadius;
    const next = sampleNextZoneCircle(this.rng, circle, phase?.toRadius ?? 0);
    return {
      phaseIndex: 0,
      mode: "wait",
      circle,
      shrinkFrom: { ...circle },
      next,
      transitionAt: now + (phase?.waitMs ?? 0),
      shrinkStartedAt: now,
    };
  }

  private updateZone(now: number): void {
    const zone = this.zone;
    if (!zone || zone.mode === "closed") return;

    let guard = 0;
    while (now >= zone.transitionAt && guard < 8) {
      guard += 1;
      const definition = this.zonePhases[zone.phaseIndex];
      if (!definition) {
        zone.mode = "closed";
        break;
      }

      if (zone.mode === "wait") {
        zone.mode = "shrink";
        zone.shrinkFrom = { ...zone.circle };
        zone.shrinkStartedAt = zone.transitionAt;
        zone.transitionAt = zone.shrinkStartedAt + definition.shrinkMs;
      } else {
        zone.circle = { ...zone.next };
        if (zone.phaseIndex + 1 >= this.zonePhases.length) {
          zone.mode = "closed";
          break;
        }
        zone.phaseIndex += 1;
        this.zonePhase = zone.phaseIndex + 1;
        const nextDefinition = this.zonePhases[zone.phaseIndex];
        if (!nextDefinition) {
          zone.mode = "closed";
          break;
        }
        zone.next = sampleNextZoneCircle(this.rng, zone.circle, nextDefinition.toRadius);
        zone.mode = "wait";
        zone.shrinkStartedAt = zone.transitionAt;
        zone.transitionAt += nextDefinition.waitMs;
        this.pendingEvents.push({ k: "zone_phase", phase: this.zonePhase });
        this.spawnNpcs(8, now);
      }
    }

    if (zone.mode === "shrink") {
      const definition = this.zonePhases[zone.phaseIndex];
      if (definition) {
        const progress = (now - zone.shrinkStartedAt) / Math.max(1, definition.shrinkMs);
        zone.circle = interpolateZoneCircle(zone.shrinkFrom, zone.next, progress);
      }
    }
  }

  private zoneView(now: number): ZoneView {
    const zone = this.zone;
    if (!zone) {
      return {
        phase: 1,
        mode: "wait",
        active: false,
        cx: WORLD_SIZE / 2,
        cy: WORLD_SIZE / 2,
        r: WORLD_SIZE / 2,
        ncx: WORLD_SIZE / 2,
        ncy: WORLD_SIZE / 2,
        nr: WORLD_SIZE / 2,
        nextAt: null,
        dps: 0,
      };
    }

    const definition = this.zonePhases[zone.phaseIndex];
    const active = zone.phaseIndex > 0 || zone.mode !== "wait";
    const circle = zone.mode === "shrink"
      ? interpolateZoneCircle(
          zone.shrinkFrom,
          zone.next,
          (now - zone.shrinkStartedAt) / Math.max(1, definition?.shrinkMs ?? 1),
        )
      : zone.circle;

    return {
      phase: zone.phaseIndex + 1,
      mode: zone.mode,
      active,
      cx: round(circle.x, 1),
      cy: round(circle.y, 1),
      r: round(circle.r, 1),
      ncx: round(zone.next.x, 1),
      ncy: round(zone.next.y, 1),
      nr: round(zone.next.r, 1),
      nextAt: zone.mode === "closed" ? null : zone.transitionAt,
      dps: active ? (definition?.dps ?? 0) : 0,
    };
  }

  private applyZoneDamage(now: number): void {
    const zone = this.zone;
    if (!zone) return;
    const view = this.zoneView(now);
    if (!view.active) return;
    if (now - this.lastZoneDamageAt < 1_000) return;
    this.lastZoneDamageAt = now;
    const definition = this.zonePhases[zone.phaseIndex];
    if (!definition) return;

    for (const player of this.players.values()) {
      if (!player.alive) continue;
      const dx = player.body.x - view.cx;
      const dy = player.body.y - view.cy;
      if (dx * dx + dy * dy <= view.r * view.r) continue;
      this.damagePlayerByZone(player, definition.dps, now);
    }

    for (const npc of Array.from(this.npcs.values())) {
      const dx = npc.body.x - view.cx;
      const dy = npc.body.y - view.cy;
      if (dx * dx + dy * dy <= view.r * view.r) {
        npc.outsideSince = null;
        continue;
      }
      if (npc.outsideSince === null) npc.outsideSince = now;
      npc.hp -= definition.dps;
      if (npc.hp <= 0) {
        this.npcs.delete(npc.id);
        this.pendingEvents.push({ k: "npc_kill", by: null, npc: npc.id, kind: npc.kind });
      } else if (now - npc.outsideSince >= 10_000) {
        this.npcs.delete(npc.id);
      }
    }
  }

  private damagePlayerByZone(player: MatchPlayerState, damage: number, now: number): void {
    if (!player.alive || now < player.invulnerableUntil) return;
    player.hp -= damage;
    player.use = null;
    this.pendingEvents.push({
      k: "hit",
      t: player.id,
      dmg: damage,
      src: "zone",
      x: round(player.body.x, 1),
      y: round(player.body.y, 1),
    });
    if (player.hp <= 0) {
      player.hp = 0;
      this.eliminatePlayer(player, null, "zone", now);
    }
  }

  private eliminatePlayer(
    player: MatchPlayerState,
    killerId: number | null,
    source: "player" | "npc" | "zone",
    now: number,
  ): void {
    if (!player.alive) return;
    player.alive = false;
    player.hp = 0;
    player.body.vx = 0;
    player.body.vy = 0;
    player.deathAt = now;
    this.assignPlacements();
    player.use = null;
    player.firing = false;
    player.spectating = this.chooseSpectatorTarget(player.id);

    if (killerId !== null && source === "player") {
      const killer = this.players.get(killerId);
      if (killer) killer.stats.kills += 1;
    }

    this.pendingEvents.push({
      k: "kill",
      by: killerId,
      victim: player.id,
      place: player.place ?? this.players.size,
      src: source,
    });
    this.dropPlayerLoot(player, killerId, now);

    for (const other of this.players.values()) {
      if (other.spectating === player.id) {
        other.spectating = this.chooseSpectatorTarget(other.id);
      }
    }
  }

  private assignPlacements(): void {
    const total = this.players.size;
    const dead = Array.from(this.players.values())
      .filter((player) => !player.alive)
      .sort((left, right) => (left.deathAt ?? 0) - (right.deathAt ?? 0));
    let deadBefore = 0;
    let index = 0;
    while (index < dead.length) {
      const first = dead[index];
      if (!first) break;
      const deathTime = first.deathAt ?? 0;
      let end = index + 1;
      while (end < dead.length && (dead[end]?.deathAt ?? 0) === deathTime) end += 1;
      const groupSize = end - index;
      const remaining = total - deadBefore;
      const place = deadBefore + groupSize >= total ? 1 : remaining - groupSize + 1;
      for (let cursor = index; cursor < end; cursor += 1) {
        const player = dead[cursor];
        if (player) player.place = place;
      }
      deadBefore += groupSize;
      index = end;
    }
    for (const event of this.pendingEvents) {
      if (event.k !== "kill") continue;
      const victim = this.players.get(event.victim);
      if (victim?.place != null) event.place = victim.place;
    }
  }

  private chooseSpectatorTarget(excludeId: number): number | null {
    for (const player of this.players.values()) {
      if (player.id !== excludeId && player.alive) return player.id;
    }
    return null;
  }

  private checkMatchEnd(now: number): void {
    if (this.phase !== "active") return;
    let alive = 0;
    let winner: MatchPlayerState | null = null;
    for (const player of this.players.values()) {
      if (player.alive) {
        alive += 1;
        winner = player;
      }
    }
    if (alive > 1 || this.players.size === 0) return;
    if (winner) {
      winner.place = 1;
      this.endMatch(now, winner.id, false);
    } else {
      this.endMatch(now, null, true);
    }
  }

  private endMatch(now: number, winnerId: number | null, draw: boolean): void {
    if (this.phase !== "active") return;
    this.assignPlacements();
    this.phase = "results";
    this.matchEndedAt = now;
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }

    const results: MatchResult[] = Array.from(this.players.values())
      .map((player) => ({
        playerId: player.id,
        name: player.name,
        bot: player.bot !== null,
        placement: player.place ?? (player.alive ? 1 : this.players.size),
        kills: player.stats.kills,
        npcKills: player.stats.npcKills,
        damage: Math.round(player.stats.damage * 10) / 10,
        survivalMs: Math.max(
          0,
          (player.deathAt ?? now) - this.activeStartedAt,
        ),
        abilitiesCollected: player.abilitiesCollected,
      }))
      .sort((left, right) => left.placement - right.placement || right.kills - left.kills);

    this.lobby.setMatchState("results", null);
    const message: MatchEndMessage = {
      type: "match_end",
      serverTime: now,
      winnerId,
      draw,
      results,
      resultsMs: this.resultsMs,
    };

    this.lastResults = message;
    this.sendSnapshots();
    for (const player of this.players.values()) {
      if (player.bot === null) this.send(player.id, message);
    }
    this.broadcastLobby();
    this.log.info({ winnerId, draw, results: results.length }, "match ended");

    this.resultsTimer = setTimeout(() => this.returnToLobby(), this.resultsMs);
    this.resultsTimer.unref();
  }

  private returnToLobby(): void {
    if (this.phase !== "results") return;
    if (this.resultsTimer) {
      clearTimeout(this.resultsTimer);
      this.resultsTimer = null;
    }
    this.phase = "lobby";
    this.map = null;
    this.collisionWorld = null;
    this.currentHash = null;
    this.players.clear();
    this.pendingInputs.clear();
    this.pendingActions.clear();
    this.projectiles.length = 0;
    this.crateHp.clear();
    this.loot.length = 0;
    this.pendingEvents = [];
    this.zone = null;
    this.lastResults = null;
    this.tick = 0;
    this.lobby.setMatchState("lobby", null);
    this.broadcastLobby();
    this.log.info("match returned to lobby after results");
  }

  resultsMessage(): MatchEndMessage | null {
    return this.phase === "results" ? this.lastResults : null;
  }

  isPlayerAlive(playerId: number): boolean {
    return this.players.get(playerId)?.alive === true;
  }

  setSpectator(playerId: number, targetId: number | null): boolean {
    const player = this.players.get(playerId);
    if (!player || player.alive || this.phase !== "active") return false;
    if (targetId === null) {
      player.spectating = this.chooseSpectatorTarget(playerId);
      return player.spectating !== null;
    }
    const target = this.players.get(targetId);
    if (!target || !target.alive || target.id === playerId) return false;
    player.spectating = target.id;
    return true;
  }

  private sendSnapshots(): void {
    for (const player of this.players.values()) {
      if (player.bot === null) this.sendSnapshotTo(player.id);
    }
    this.sendEvents();
  }

  private sendEvents(): void {
    if (this.pendingEvents.length === 0) return;

    const message: EventsMessage = {
      type: "events",
      serverTime: Date.now(),
      tick: this.tick,
      events: this.pendingEvents.slice(0, 100),
    };
    this.pendingEvents = [];

    for (const player of this.players.values()) {
      if (player.bot === null) this.send(player.id, message);
    }
  }

  private abilityState(player: MatchPlayerState): AbilityState {
    return {
      active: player.activeAbility
        ? { id: player.activeAbility.id, lvl: player.activeAbility.lvl, cdEnd: player.activeAbility.cdEnd }
        : null,
      passives: player.passives.map((passive) => ({ id: passive.id, lvl: passive.lvl })),
    };
  }

  private snapshotFor(playerId: number): SnapshotMessage | null {
    const player = this.players.get(playerId);
    if (!player || this.map === null) return null;

    const now = Date.now();
    const spectatorTarget =
      !player.alive && player.spectating !== null
        ? this.players.get(player.spectating)
        : undefined;
    const origin = spectatorTarget ?? player;
    const self: SelfState = spectatorTarget
      ? {
          id: player.id,
          x: round(spectatorTarget.body.x, 1),
          y: round(spectatorTarget.body.y, 1),
          vx: 0,
          vy: 0,
          a: round(spectatorTarget.aim, 3),
          hp: spectatorTarget.hp,
          ar: spectatorTarget.armor,
          os: spectatorTarget.overshield,
          alive: false,
          slot: 1,
          spectating: spectatorTarget.id,
          weapons: [null, null],
          melee: null,
          cons: null,
          use: null,
          ab: { active: null, passives: [] },
          stats: { ...player.stats },
          place: player.place,
        }
      : {
          id: player.id,
          x: round(player.body.x, 1),
          y: round(player.body.y, 1),
          vx: round(player.body.vx, 1),
          vy: round(player.body.vy, 1),
          a: round(player.aim, 3),
          hp: player.hp,
          ar: player.armor,
          os: player.overshield,
          alive: player.alive,
          slot: player.slot,
          spectating: null,
          weapons: [serializeWeapon(player.weapons[0]), serializeWeapon(player.weapons[1])],
          melee: player.melee.rarity,
          cons: player.consumable ? { ...player.consumable } : null,
          use: player.use
            ? {
                id: player.use.id,
                startedAt: player.use.startedAt,
                endsAt: player.use.endsAt,
                effect: player.use.effect,
              }
            : null,
          ab: this.abilityState(player),
          stats: { ...player.stats },
          place: player.place,
        };

    const players: PlayerView[] = [];
    for (const other of this.players.values()) {
      if (other.id === player.id) continue;
      const dx = other.body.x - origin.body.x;
      const dy = other.body.y - origin.body.y;
      if (dx * dx + dy * dy > INTEREST_RADIUS * INTEREST_RADIUS) continue;

      players.push({
        id: other.id,
        x: round(other.body.x, 1),
        y: round(other.body.y, 1),
        a: round(other.aim, 3),
        ci: other.colorIndex,
        name: other.name,
        bot: other.bot !== null,
        alive: other.alive,
        w: other.alive ? (this.activeWeapon(other)?.id ?? null) : null,
        stats: { ...other.stats },
        place: other.place,
      });
    }

    const npcs: NpcView[] = [];
    for (const npc of this.npcs.values()) {
      const dx = npc.body.x - origin.body.x;
      const dy = npc.body.y - origin.body.y;
      if (dx * dx + dy * dy > INTEREST_RADIUS * INTEREST_RADIUS) continue;
      npcs.push({
        id: npc.id,
        k: npc.kind,
        x: round(npc.body.x, 1),
        y: round(npc.body.y, 1),
        a: round(npc.aim, 3),
        hp: Math.round(npc.hp * 10) / 10,
        mhp: npc.maxHp,
      });
    }

    const projectiles: ProjectileView[] = [];
    for (const projectile of this.projectiles) {
      const dx = projectile.x - origin.body.x;
      const dy = projectile.y - origin.body.y;
      if (dx * dx + dy * dy > INTEREST_RADIUS * INTEREST_RADIUS) continue;
      projectiles.push({
        id: projectile.id,
        x: round(projectile.x, 1),
        y: round(projectile.y, 1),
        vx: round(projectile.vx, 1),
        vy: round(projectile.vy, 1),
        o: projectile.owner,
        w: projectile.weapon,
      });
    }

    const loot: LootView[] = [];
    for (const item of this.loot) {
      const dx = item.x - origin.body.x;
      const dy = item.y - origin.body.y;
      if (dx * dx + dy * dy > LOOT_INTEREST_RADIUS * LOOT_INTEREST_RADIUS) continue;
      loot.push({
        id: item.id,
        k: item.kind,
        item: item.item,
        r: item.rarity,
        n: item.count,
        lvl: item.level,
        x: round(item.x, 1),
        y: round(item.y, 1),
      });
    }

    const crates: CrateView[] = [];
    for (const crate of this.map.crates) {
      const hp = this.crateHp.get(crate.id) ?? 0;
      if (hp <= 0) continue;
      const dx = crate.x - origin.body.x;
      const dy = crate.y - origin.body.y;
      if (dx * dx + dy * dy > INTEREST_RADIUS * INTEREST_RADIUS) continue;
      crates.push({ id: crate.id, hp });
    }

    let alive = 0;
    for (const other of this.players.values()) {
      if (other.alive) alive += 1;
    }

    const zone = this.zoneView(now);

    const match: MatchView = {
      alive,
      npcs: this.npcs.size,
      elapsedMs: Math.max(0, now - this.activeStartedAt),
    };

    return {
      type: "snapshot",
      serverTime: now,
      tick: this.tick,
      ackSeq: player.lastAckSeq,
      self,
      players,
      npcs,
      projectiles,
      crates,
      loot,
      zone,
      match,
    };
  }

  private cancelToLobby(reason: string): void {
    const wasActive = this.phase;
    this.clearTimers();
    this.phase = "lobby";
    this.map = null;
    this.collisionWorld = null;
    this.currentHash = null;
    this.players.clear();
    this.pendingInputs.clear();
    this.pendingActions.clear();
    this.projectiles.length = 0;
    this.crateHp.clear();
    this.loot.length = 0;
    this.pendingEvents = [];
    this.tick = 0;
    this.nextLootId = 1;
    this.nextNpcId = 1;
    this.zonePhase = 1;
    this.zone = null;
    this.lastResults = null;
    if (this.resultsTimer) {
      clearTimeout(this.resultsTimer);
      this.resultsTimer = null;
    }
    this.lobby.setMatchState("lobby", null);
    this.broadcastLobby();
    this.log.info({ reason, previousState: wasActive }, "match returned to lobby");
  }

  private clearTimers(): void {
    if (this.countdownTimer) {
      clearTimeout(this.countdownTimer);
      this.countdownTimer = null;
    }
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    if (this.resultsTimer) {
      clearTimeout(this.resultsTimer);
      this.resultsTimer = null;
    }
  }
}
