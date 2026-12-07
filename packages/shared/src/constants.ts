export const APP_NAME = "Battle Rogueyale";
export const APP_VERSION = "0.1.0";
export const PROTOCOL_VERSION = 1;

export const DEFAULT_HOST = "0.0.0.0";
export const DEFAULT_PORT = 8080;
export const DEFAULT_MAX_PLAYERS = 16;
export const ABSOLUTE_MAX_PLAYERS = 32;
export const MIN_PLAYERS = 2;
export const MAX_BOTS = ABSOLUTE_MAX_PLAYERS - 1;

export const NAME_MIN_LENGTH = 2;
export const NAME_MAX_LENGTH = 16;
export const PASSWORD_MAX_LENGTH = 128;
export const BUILD_MAX_LENGTH = 32;
export const MAX_CHAT_LENGTH = 120;

export const HANDSHAKE_TIMEOUT_MS = 10_000;
export const SOCKET_PING_INTERVAL_MS = 15_000;
export const SOCKET_PONG_TIMEOUT_MS = 45_000;
export const MAX_MESSAGE_BYTES = 64 * 1024;
export const MAX_NAME_RAW_LENGTH = 64;
export const MAX_SESSION_TOKEN_LENGTH = 128;
export const MAX_SEED = 0xffffffff;
export const DEFAULT_CONNECTION_LIMIT = 64;
export const MAX_CONNECTION_LIMIT = 1024;
export const DEFAULT_SERVER_NAME = "Rogueyale Server";
export const SERVER_NAME_MAX_LENGTH = 48;
export const MAX_ACTIONS = 4;
export const MAX_CONNECTIONS_PER_IP = 4;
export const MAX_HELLO_ATTEMPTS = 3;
export const HELLO_WINDOW_MS = 10_000;
export const MAX_INVALID_MESSAGES = 5;
export const INVALID_MESSAGE_WINDOW_MS = 10_000;

export const TICK_RATE = 30;
export const SNAPSHOT_RATE = 15;
export const WORLD_SIZE = 3200;
export const MAP_TILE_SIZE = 32;
export const MAP_MIN_POIS = 8;
export const MAP_MAX_POIS = 12;
export const MAP_POI_MIN_SEPARATION = 500;
export const PLAYER_RADIUS = 16;
export const PLAYER_SPEED = 220;
export const PLAYER_ACCELERATION = 2_000;
export const PLAYER_MAX_SPEED_MODIFIER = 0.3;
export const CRATE_RADIUS = 20;
export const CRATE_MAX_HP = 100;
export const INTEREST_RADIUS = 1200;
export const LOOT_INTEREST_RADIUS = 900;
export const VISION_RADIUS = 800;
export const RECONNECT_GRACE_MS = 45_000;
export const COUNTDOWN_MS = 5_000;
export const RESULTS_MS = 15_000;

export const MATCH_STATES = ["lobby", "countdown", "active", "results"] as const;
export type MatchState = (typeof MATCH_STATES)[number];

export const ERROR_CODES = [
  "PROTOCOL_MISMATCH",
  "SERVER_FULL",
  "PASSWORD_REQUIRED",
  "INVALID_PASSWORD",
  "INVALID_NAME",
  "MATCH_IN_PROGRESS",
  "NOT_HOST",
  "NOT_ENOUGH_PLAYERS",
  "WRONG_STATE",
  "SESSION_EXPIRED",
  "ORIGIN_REJECTED",
  "HANDSHAKE_TIMEOUT",
  "MAP_HASH_MISMATCH",
  "RATE_LIMITED",
  "INVALID_MESSAGE",
  "UNSUPPORTED",
  "SERVER_SHUTTING_DOWN",
  "INTERNAL",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const CLOSE_CODES = {
  NORMAL: 1000,
  GOING_AWAY: 1001,
  PROTOCOL_MISMATCH: 4000,
  SERVER_FULL: 4001,
  AUTH_FAILED: 4002,
  RATE_LIMITED: 4003,
  CONNECTION_REPLACED: 4004,
  SERVER_SHUTTING_DOWN: 4005,
  SESSION_EXPIRED: 4006,
  MATCH_IN_PROGRESS: 4007,
  ORIGIN_REJECTED: 4008,
  INVALID_NAME: 4009,
  HANDSHAKE_TIMEOUT: 4010,
} as const;

export const ERROR_CLOSE_CODES: Partial<Record<ErrorCode, number>> = {
  PROTOCOL_MISMATCH: CLOSE_CODES.PROTOCOL_MISMATCH,
  SERVER_FULL: CLOSE_CODES.SERVER_FULL,
  PASSWORD_REQUIRED: CLOSE_CODES.AUTH_FAILED,
  INVALID_PASSWORD: CLOSE_CODES.AUTH_FAILED,
  INVALID_NAME: CLOSE_CODES.INVALID_NAME,
  MATCH_IN_PROGRESS: CLOSE_CODES.MATCH_IN_PROGRESS,
  SESSION_EXPIRED: CLOSE_CODES.SESSION_EXPIRED,
  ORIGIN_REJECTED: CLOSE_CODES.ORIGIN_REJECTED,
  HANDSHAKE_TIMEOUT: CLOSE_CODES.HANDSHAKE_TIMEOUT,
  RATE_LIMITED: CLOSE_CODES.RATE_LIMITED,
  INVALID_MESSAGE: CLOSE_CODES.RATE_LIMITED,
  SERVER_SHUTTING_DOWN: CLOSE_CODES.SERVER_SHUTTING_DOWN,
};

export const CLOSE_REASONS: Record<number, string> = {
  1000: "Normal closure",
  1001: "Going away",
  4000: "Protocol mismatch",
  4001: "Server full",
  4002: "Authentication failed",
  4003: "Rate limited",
  4004: "Connection replaced",
  4005: "Server shutting down",
  4006: "Session expired",
  4007: "Match in progress",
  4008: "Origin rejected",
  4009: "Invalid name",
  4010: "Handshake timeout",
};

export const PLAYER_COLORS = [
  "#ff6b6b",
  "#ffa94d",
  "#ffd43b",
  "#a9e34b",
  "#51cf66",
  "#38d9a9",
  "#3bc9db",
  "#4dabf7",
  "#748ffc",
  "#9775fa",
  "#da77f2",
  "#f783ac",
  "#ff8787",
  "#ffc078",
  "#8ce99a",
  "#66d9e8",
] as const;

export type RateLimitedMessageType =
  | "input"
  | "chat"
  | "ping"
  | "spectate"
  | "start_match"
  | "set_bots"
  | "set_name";

export const MESSAGE_RATE_LIMITS: Record<
  RateLimitedMessageType,
  { limit: number; windowMs: number }
> = {
  input: { limit: 40, windowMs: 1_000 },
  chat: { limit: 2, windowMs: 2_000 },
  ping: { limit: 1, windowMs: 1_000 },
  spectate: { limit: 5, windowMs: 1_000 },
  start_match: { limit: 2, windowMs: 5_000 },
  set_bots: { limit: 3, windowMs: 1_000 },
  set_name: { limit: 1, windowMs: 5_000 },
};

export const DEFAULT_ERROR_MESSAGES: Record<ErrorCode, string> = {
  PROTOCOL_MISMATCH: "The server and client protocol versions do not match.",
  SERVER_FULL: "The server is full.",
  PASSWORD_REQUIRED: "This server requires a password.",
  INVALID_PASSWORD: "The password is incorrect.",
  INVALID_NAME: "That display name is not valid.",
  MATCH_IN_PROGRESS: "A match is already in progress.",
  NOT_HOST: "Only the host can do that.",
  NOT_ENOUGH_PLAYERS: "Not enough players are connected.",
  WRONG_STATE: "That action is not available right now.",
  SESSION_EXPIRED: "The session has expired.",
  ORIGIN_REJECTED: "This origin is not allowed by the server.",
  HANDSHAKE_TIMEOUT: "The handshake timed out.",
  MAP_HASH_MISMATCH: "The generated map did not match the server.",
  RATE_LIMITED: "Too many messages. Slow down.",
  INVALID_MESSAGE: "The server rejected an invalid message.",
  UNSUPPORTED: "That action is not supported yet.",
  SERVER_SHUTTING_DOWN: "The server is shutting down.",
  INTERNAL: "An internal server error occurred.",
};
