import path from "node:path";
import { parseArgs } from "node:util";

import {
  ABSOLUTE_MAX_PLAYERS,
  APP_NAME,
  APP_VERSION,
  BUILD_MAX_LENGTH,
  DEFAULT_CONNECTION_LIMIT,
  DEFAULT_HOST,
  DEFAULT_MAX_PLAYERS,
  DEFAULT_PORT,
  DEFAULT_SERVER_NAME,
  MAX_CONNECTION_LIMIT,
  MAX_SEED,
  MIN_PLAYERS,
  PASSWORD_MAX_LENGTH,
  SERVER_NAME_MAX_LENGTH,
} from "@brr/shared";

export type LogLevel = "fatal" | "error" | "warn" | "info" | "debug" | "trace" | "silent";

const LOG_LEVELS = new Set<LogLevel>([
  "fatal",
  "error",
  "warn",
  "info",
  "debug",
  "trace",
  "silent",
]);

export interface ServerConfig {
  host: string;
  port: number;
  serverName: string;
  maxPlayers: number;
  minPlayers: number;
  bots: number;
  password: string | null;
  seed: number | null;
  logLevel: LogLevel;
  trustProxy: boolean;
  allowedOrigins: string[] | "*";
  connectionLimit: number;
  clientDir: string;
  build: string;
}

export type ParsedServerConfig =
  | { kind: "help" }
  | { kind: "version" }
  | { kind: "config"; config: ServerConfig; warnings: string[] };

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

function envValue(env: NodeJS.ProcessEnv, key: string): string | undefined {
  const value = env[key];
  return value === undefined || value === "" ? undefined : value;
}

function pick(
  cliValue: string | undefined,
  env: NodeJS.ProcessEnv,
  envKey: string,
  fallback: string,
): string {
  return cliValue ?? envValue(env, envKey) ?? fallback;
}

function parseInteger(value: string, label: string, min: number, max: number): number {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new ConfigError(`${label} must be an integer.`);
  }

  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new ConfigError(`${label} must be between ${min} and ${max}.`);
  }

  return parsed;
}

function parseBoolean(value: string, label: string): boolean {
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  throw new ConfigError(`${label} must be true or false.`);
}

function parseLogLevel(value: string): LogLevel {
  const normalized = value.trim().toLowerCase();
  if (!LOG_LEVELS.has(normalized as LogLevel)) {
    throw new ConfigError(
      `Log level must be one of: ${Array.from(LOG_LEVELS).join(", ")}.`,
    );
  }
  return normalized as LogLevel;
}

function normalizeOrigin(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ConfigError(`Invalid allowed origin: ${value}`);
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ConfigError(`Allowed origins must use http or https: ${value}`);
  }
  if (url.username || url.password) {
    throw new ConfigError(`Allowed origins must not contain credentials: ${value}`);
  }
  if (url.pathname !== "/" || url.search || url.hash) {
    throw new ConfigError(`Allowed origins must be origins only (no path/query): ${value}`);
  }

  return url.origin;
}

function parseAllowedOrigins(raw: string | undefined): string[] | "*" {
  if (!raw || raw.trim() === "") return [];

  const parts = raw
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

  if (parts.includes("*")) {
    if (parts.length > 1) {
      throw new ConfigError("Use either '*' or an explicit origin list, not both.");
    }
    return "*";
  }

  return Array.from(new Set(parts.map(normalizeOrigin)));
}

function parseServerName(raw: string): string {
  const name = raw.trim();
  if (name.length < 1 || name.length > SERVER_NAME_MAX_LENGTH) {
    throw new ConfigError(`Server name must be 1-${SERVER_NAME_MAX_LENGTH} characters.`);
  }
  if (/[\u0000-\u001f\u007f]/.test(name)) {
    throw new ConfigError("Server name must not contain control characters.");
  }
  return name;
}

function parseBuild(raw: string): string {
  const build = raw.trim() || "dev";
  if (build.length > BUILD_MAX_LENGTH) {
    throw new ConfigError(`Build identifier must be at most ${BUILD_MAX_LENGTH} characters.`);
  }
  if (/[\u0000-\u001f\u007f]/.test(build)) {
    throw new ConfigError("Build identifier must not contain control characters.");
  }
  return build;
}

function parsePassword(raw: string | undefined): string | null {
  if (raw === undefined || raw === "") return null;
  if (raw.length > PASSWORD_MAX_LENGTH) {
    throw new ConfigError(`Password must be at most ${PASSWORD_MAX_LENGTH} characters.`);
  }
  return raw;
}

function isLoopbackHost(host: string): boolean {
  return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
}

export function parseServerConfig(
  argv: string[],
  env: NodeJS.ProcessEnv = process.env,
): ParsedServerConfig {
  let values;
  try {
    const parsed = parseArgs({
      args: argv,
      strict: true,
      allowPositionals: false,
      options: {
        host: { type: "string" },
        port: { type: "string" },
        name: { type: "string" },
        "max-players": { type: "string" },
        "min-players": { type: "string" },
        "bots": { type: "string" },
        password: { type: "string" },
        seed: { type: "string" },
        "log-level": { type: "string" },
        "trust-proxy": { type: "boolean" },
        "allowed-origins": { type: "string" },
        "client-dir": { type: "string" },
        help: { type: "boolean", short: "h" },
        version: { type: "boolean", short: "v" },
      },
    });
    values = parsed.values;
  } catch (error) {
    throw new ConfigError(error instanceof Error ? error.message : String(error));
  }

  if (values.help) return { kind: "help" };
  if (values.version) return { kind: "version" };

  const host = pick(values.host, env, "BRR_HOST", DEFAULT_HOST).trim();
  if (!host || !/^[A-Za-z0-9.:\-[\]]+$/.test(host)) {
    throw new ConfigError("Host must be a hostname or IP address.");
  }

  const port = parseInteger(
    pick(values.port, env, "BRR_PORT", String(DEFAULT_PORT)),
    "Port",
    0,
    65_535,
  );

  const serverName = parseServerName(
    pick(values.name, env, "BRR_SERVER_NAME", DEFAULT_SERVER_NAME),
  );

  const maxPlayers = parseInteger(
    pick(values["max-players"], env, "BRR_MAX_PLAYERS", String(DEFAULT_MAX_PLAYERS)),
    "Max players",
    MIN_PLAYERS,
    ABSOLUTE_MAX_PLAYERS,
  );

  const minPlayers = parseInteger(
    pick(values["min-players"], env, "BRR_MIN_PLAYERS", String(MIN_PLAYERS)),
    "Min players",
    MIN_PLAYERS,
    maxPlayers,
  );

  const configuredBots = values.bots ?? envValue(env, "BRR_BOTS");
  const bots = parseInteger(
    configuredBots ?? String(Math.min(3, Math.max(0, maxPlayers - 1))),
    "Bots",
    0,
    Math.max(0, maxPlayers - 1),
  );

  const password = parsePassword(values.password ?? env.BRR_PASSWORD);

  const seedRaw = values.seed ?? envValue(env, "BRR_SEED");
  const seed =
    seedRaw === undefined ? null : parseInteger(seedRaw, "Seed", 0, MAX_SEED);

  const logLevel = parseLogLevel(
    pick(values["log-level"], env, "BRR_LOG_LEVEL", "info"),
  );

  const trustProxy =
    values["trust-proxy"] ??
    (envValue(env, "BRR_TRUST_PROXY") !== undefined
      ? parseBoolean(envValue(env, "BRR_TRUST_PROXY") as string, "Trust proxy")
      : false);

  const allowedOrigins = parseAllowedOrigins(
    values["allowed-origins"] ?? envValue(env, "BRR_ALLOWED_ORIGINS"),
  );

  const connectionLimit = parseInteger(
    envValue(env, "BRR_CONNECTION_LIMIT") ?? String(DEFAULT_CONNECTION_LIMIT),
    "Connection limit",
    1,
    MAX_CONNECTION_LIMIT,
  );

  const clientDir = path.resolve(
    process.cwd(),
    values["client-dir"] ?? envValue(env, "BRR_CLIENT_DIR") ?? "apps/client/dist",
  );

  const build = parseBuild(envValue(env, "BRR_BUILD") ?? "dev");

  const config: ServerConfig = {
    host,
    port,
    serverName,
    maxPlayers,
    minPlayers,
    bots,
    password,
    seed,
    logLevel,
    trustProxy,
    allowedOrigins,
    connectionLimit,
    clientDir,
    build,
  };

  const warnings: string[] = [];
  if (port === 0) warnings.push("Port 0 selects a random available port.");
  if (!isLoopbackHost(host) && !password) {
    warnings.push("No password is set; anyone who can reach the server can join.");
  }
  if (allowedOrigins === "*") {
    warnings.push("Allowed origins is '*'; any website can open a WebSocket to this server.");
  }
  if (seed !== null) {
    warnings.push(`Fixed seed ${seed} configured.`);
  }

  return { kind: "config", config, warnings };
}

export function printVersion(): string {
  return `${APP_NAME} ${APP_VERSION}`;
}

export function printHelp(): string {
  return `${APP_NAME} ${APP_VERSION}

Usage:
  npm start -- [options]
  node apps/server/dist/index.js [options]

Options:
  -h, --help                 Show this help.
  -v, --version              Show the version.
      --host <host>          Bind host. Default: ${DEFAULT_HOST}
      --port <port>          HTTP + WebSocket port. Default: ${DEFAULT_PORT}
      --name <name>          Server name shown in the client. Default: ${DEFAULT_SERVER_NAME}
      --max-players <n>      Player cap, ${MIN_PLAYERS}-${ABSOLUTE_MAX_PLAYERS}. Default: ${DEFAULT_MAX_PLAYERS}
      --min-players <n>      Match start threshold. Default: ${MIN_PLAYERS}
      --bots <n>             Bots selected in the lobby by default. Default: 3 (capped to max players - 1)
      --password <password>  Optional join password. Default: disabled
      --seed <uint32>        Fixed match seed. Default: random
      --log-level <level>    fatal, error, warn, info, debug, trace, silent. Default: info
      --trust-proxy          Trust X-Forwarded-For from a local proxy.
      --allowed-origins <s>  Comma-separated origins, or '*'. Default: same-origin
      --client-dir <path>    Built client directory. Default: apps/client/dist

Environment:
  BRR_HOST, BRR_PORT, BRR_SERVER_NAME, BRR_MAX_PLAYERS, BRR_MIN_PLAYERS,
  BRR_BOTS, BRR_PASSWORD, BRR_SEED, BRR_LOG_LEVEL, BRR_TRUST_PROXY,
  BRR_ALLOWED_ORIGINS, BRR_CONNECTION_LIMIT, BRR_CLIENT_DIR, BRR_BUILD

Examples:
  npm start -- --port 8080 --max-players 16
  BRR_PASSWORD=secret npm start -- --host 0.0.0.0
  npm start -- --allowed-origins http://localhost:5173

Open the printed URL in a browser. For internet play, expose the single port
with a tunnel such as:
  cloudflared tunnel --url http://localhost:8080
`;
}
