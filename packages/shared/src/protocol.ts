import { z } from "zod";

import {
  BUILD_MAX_LENGTH,
  MAX_ACTIONS,
  MAX_BOTS,
  MAX_CHAT_LENGTH,
  MAX_NAME_RAW_LENGTH,
  MAX_SESSION_TOKEN_LENGTH,
  PASSWORD_MAX_LENGTH,
} from "./constants.js";
import type { ErrorCode, MatchState } from "./constants.js";

export const ALLOWED_ACTIONS = [
  "reload",
  "interact",
  "ability",
  "swap1",
  "swap2",
  "melee",
  "consumable",
] as const;
export type InputAction = (typeof ALLOWED_ACTIONS)[number];

export type WeaponId = "pistol" | "smg" | "shotgun" | "ar" | "sniper" | "melee";
export type Rarity = "common" | "uncommon" | "rare" | "epic" | "legendary";
export type NpcKind = "grunt" | "spitter" | "brute";
export type LootKind = "weapon" | "consumable" | "armor" | "ammo" | "powerup";
export type ZoneMode = "wait" | "shrink" | "closed";

const nameSchema = z.string().min(1).max(MAX_NAME_RAW_LENGTH);
const buildSchema = z.string().min(1).max(BUILD_MAX_LENGTH);
const actionSchema = z.enum(ALLOWED_ACTIONS);

export const helloMessageSchema = z.object({
  type: z.literal("hello"),
  protocol: z.number().int().min(0).max(10_000),
  build: buildSchema,
  name: nameSchema,
  password: z.string().max(PASSWORD_MAX_LENGTH).optional(),
  sessionToken: z.string().min(1).max(MAX_SESSION_TOKEN_LENGTH).optional(),
});

export const setNameMessageSchema = z.object({
  type: z.literal("set_name"),
  name: nameSchema,
});

export const startMatchMessageSchema = z.object({
  type: z.literal("start_match"),
});

export const setBotsMessageSchema = z.object({
  type: z.literal("set_bots"),
  count: z.number().int().min(0).max(MAX_BOTS),
});

export const inputMessageSchema = z.object({
  type: z.literal("input"),
  seq: z.number().int().min(1),
  clientTick: z.number().int().nonnegative(),
  moveX: z.number().finite(),
  moveY: z.number().finite(),
  aim: z.number().finite(),
  buttons: z.number().int().min(0).max(255),
  actions: z.array(actionSchema).max(MAX_ACTIONS),
});

export const spectateMessageSchema = z.object({
  type: z.literal("spectate"),
  targetId: z.number().int().positive().nullable(),
});

export const chatMessageSchema = z.object({
  type: z.literal("chat"),
  text: z.string().min(1).max(MAX_CHAT_LENGTH),
});

export const pingMessageSchema = z.object({
  type: z.literal("ping"),
  id: z.number().int().nonnegative(),
  clientTime: z.number().finite(),
});

export const clientMessageSchema = z.discriminatedUnion("type", [
  helloMessageSchema,
  setNameMessageSchema,
  startMatchMessageSchema,
  setBotsMessageSchema,
  inputMessageSchema,
  spectateMessageSchema,
  chatMessageSchema,
  pingMessageSchema,
]);

export type ClientMessage = z.infer<typeof clientMessageSchema>;
export type HelloMessage = z.infer<typeof helloMessageSchema>;
export type SetNameMessage = z.infer<typeof setNameMessageSchema>;
export type StartMatchMessage = z.infer<typeof startMatchMessageSchema>;
export type SetBotsMessage = z.infer<typeof setBotsMessageSchema>;
export type InputMessage = z.infer<typeof inputMessageSchema>;
export type SpectateMessage = z.infer<typeof spectateMessageSchema>;
export type ChatRequestMessage = z.infer<typeof chatMessageSchema>;
export type PingMessage = z.infer<typeof pingMessageSchema>;

export type ParseClientMessageResult =
  | { ok: true; message: ClientMessage }
  | { ok: false; error: string };

export function parseClientMessage(value: unknown): ParseClientMessageResult {
  const parsed = clientMessageSchema.safeParse(value);
  if (parsed.success) return { ok: true, message: parsed.data };

  const issue = parsed.error.issues[0];
  const path = issue?.path.length ? issue.path.join(".") : "message";
  return { ok: false, error: `${path}: ${issue?.message ?? "invalid value"}` };
}

export interface ServerInfo {
  name: string;
  version: string;
  build: string;
  maxPlayers: number;
  minPlayers: number;
  passwordRequired: boolean;
  tickRate: number;
  snapshotRate: number;
  worldSize: number;
}

export interface LobbyPlayerView {
  id: number;
  name: string;
  isHost: boolean;
  connected: boolean;
  colorIndex: number;
}

export interface LobbyState {
  serverTime: number;
  matchState: MatchState;
  hostId: number | null;
  minPlayers: number;
  maxPlayers: number;
  bots: number;
  maxBots: number;
  canStart: boolean;
  countdownEndsAt: number | null;
  players: LobbyPlayerView[];
}

export type LobbyStateMessage = LobbyState & { type: "lobby_state" };

export interface MatchResume {
  seed: number;
  mapHash: string;
  startsAt: number;
  tickRate: number;
  snapshotRate: number;
  worldSize: number;
  players: MatchPlayer[];
}

export interface WelcomeMessage {
  type: "welcome";
  protocol: number;
  serverTime: number;
  playerId: number;
  sessionToken: string;
  resumed: boolean;
  server: ServerInfo;
  lobby: LobbyState;
  match: MatchResume | null;
}

export interface ErrorMessage {
  type: "error";
  code: ErrorCode;
  message: string;
  fatal: boolean;
  retryAfterMs: number | null;
}

export interface PongMessage {
  type: "pong";
  id: number;
  clientTime: number;
  serverTime: number;
}

export interface MatchPlayer {
  id: number;
  name: string;
  colorIndex: number;
  bot: boolean;
}

export interface MatchConfig {
  tickRate: number;
  snapshotRate: number;
  worldSize: number;
  interestRadius: number;
  lootInterestRadius: number;
}

export interface MatchStartMessage {
  type: "match_start";
  serverTime: number;
  startsAt: number;
  seed: number;
  mapHash: string;
  players: MatchPlayer[];
  config: MatchConfig;
}

export interface WeaponState {
  id: WeaponId;
  r: Rarity;
  ammo: number | null;
  reserve: number | null;
  reloadEnd: number | null;
}

export interface ActiveAbilityState {
  id: string;
  lvl: number;
  cdEnd: number;
}

export interface PassiveAbilityState {
  id: string;
  lvl: number;
}

export interface AbilityState {
  active: ActiveAbilityState | null;
  passives: PassiveAbilityState[];
}

export interface ConsumableUse {
  id: string;
  startedAt: number;
  endsAt: number;
  effect: "heal" | "armor";
}

export interface SelfState {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  a: number;
  hp: number;
  ar: number;
  os: number;
  alive: boolean;
  slot: 1 | 2;
  spectating: number | null;
  weapons: [WeaponState | null, WeaponState | null];
  melee: Rarity | null;
  cons: { id: string; count: number } | null;
  use: ConsumableUse | null;
  ab: AbilityState;
  stats: { kills: number; npcKills: number; damage: number };
  place: number | null;
}

export interface PlayerView {
  id: number;
  x: number;
  y: number;
  a: number;
  ci: number;
  name: string;
  bot: boolean;
  alive: boolean;
  w: WeaponId | null;
  stats: { kills: number; npcKills: number; damage: number };
  place: number | null;
}

export interface NpcView {
  id: number;
  k: NpcKind;
  x: number;
  y: number;
  a: number;
  hp: number;
  mhp: number;
}

export interface ProjectileView {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  o: number;
  w: WeaponId;
}

export interface CrateView {
  id: number;
  hp: number;
}

export interface LootView {
  id: number;
  k: LootKind;
  item: string;
  r: Rarity | null;
  n: number | null;
  lvl: number | null;
  x: number;
  y: number;
}

export interface ZoneView {
  phase: number;
  mode: ZoneMode;
  active: boolean;
  cx: number;
  cy: number;
  r: number;
  ncx: number;
  ncy: number;
  nr: number;
  nextAt: number | null;
  dps: number;
}

export interface MatchView {
  alive: number;
  npcs: number;
  elapsedMs: number;
}

export interface SnapshotMessage {
  type: "snapshot";
  serverTime: number;
  tick: number;
  ackSeq: number;
  self: SelfState;
  players: PlayerView[];
  npcs: NpcView[];
  projectiles: ProjectileView[];
  crates: CrateView[];
  loot: LootView[];
  zone: ZoneView;
  match: MatchView;
}

export type GameEvent =
  | { k: "shot"; p: number; w: WeaponId; x: number; y: number; a: number }
  | { k: "hit"; t: number; dmg: number; src: string; x: number; y: number }
  | {
      k: "kill";
      by: number | null;
      victim: number;
      place: number;
      src: "player" | "npc" | "zone";
    }
  | { k: "npc_kill"; by: number | null; npc: number; kind: NpcKind }
  | { k: "pickup"; p: number; item: string; kind: LootKind; r?: Rarity; lvl?: number }
  | { k: "ability"; p: number; id: string; x: number; y: number }
  | { k: "zone_phase"; phase: number }
  | { k: "crate_break"; id: number; x: number; y: number }
  | { k: "player_left"; p: number; name: string; graceEndsAt: number }
  | { k: "player_resumed"; p: number; name: string };

export interface EventsMessage {
  type: "events";
  serverTime: number;
  tick: number;
  events: GameEvent[];
}

export interface MatchResult {
  playerId: number;
  name: string;
  bot: boolean;
  placement: number;
  kills: number;
  npcKills: number;
  damage: number;
  survivalMs: number;
  abilitiesCollected: number;
}

export interface MatchEndMessage {
  type: "match_end";
  serverTime: number;
  winnerId: number | null;
  draw: boolean;
  results: MatchResult[];
  resultsMs: number;
}

export interface ChatMessage {
  type: "chat";
  channel: "lobby" | "match";
  fromId: number | null;
  name: string;
  text: string;
  serverTime: number;
}

export type ServerMessage =
  | WelcomeMessage
  | LobbyStateMessage
  | ErrorMessage
  | PongMessage
  | MatchStartMessage
  | SnapshotMessage
  | EventsMessage
  | MatchEndMessage
  | ChatMessage;
