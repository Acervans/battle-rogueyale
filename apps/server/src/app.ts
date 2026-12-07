import { existsSync } from "node:fs";
import path from "node:path";

import fastifyCompress from "@fastify/compress";
import fastifyStatic from "@fastify/static";
import fastifyWebsocket from "@fastify/websocket";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";

import {
  APP_NAME,
  APP_VERSION,
  MAX_MESSAGE_BYTES,
  PROTOCOL_VERSION,
  SNAPSHOT_RATE,
  TICK_RATE,
  WORLD_SIZE,
  type HealthResponse,
  type ServerInfoResponse,
} from "@brr/shared";

import type { ServerConfig } from "./config.js";
import { Gateway } from "./gateway.js";
import type { MatchTuning } from "./match.js";
import { Lobby } from "./lobby.js";

export interface BuildServerOptions {
  reconnectGraceMs?: number;
  maxConnectionsPerIp?: number;
  maxHelloAttempts?: number;
  matchTuning?: MatchTuning;
}

export interface BuiltServer {
  app: FastifyInstance;
  lobby: Lobby;
  gateway: Gateway;
  close: () => Promise<void>;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function placeholderPage(clientDir: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${APP_NAME} - client build missing</title>
  <style>
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #070a12; color: #dbe7ff; font: 16px/1.6 ui-monospace, monospace; }
    main { max-width: 42rem; padding: 2rem; border: 1px solid #26344f; border-radius: 12px; background: #0c1220; }
    h1 { margin-top: 0; color: #6ee7ff; font-size: 1.4rem; }
    code { color: #ffd166; }
  </style>
</head>
<body>
  <main>
    <h1>Client build not found</h1>
    <p>The server is running, but there is no built client at <code>${escapeHtml(clientDir)}</code>.</p>
    <p>Run <code>npm run build</code> from the project root, then reload this page.</p>
  </main>
</body>
</html>`;
}

export async function buildServer(
  config: ServerConfig,
  options: BuildServerOptions = {},
): Promise<BuiltServer> {
  const app = Fastify({
    logger: config.logLevel === "silent" ? false : { level: config.logLevel },
    trustProxy: config.trustProxy,
    bodyLimit: MAX_MESSAGE_BYTES,
  });

  const startedAt = Date.now();
  const lobby = new Lobby({
    minPlayers: config.minPlayers,
    maxPlayers: config.maxPlayers,
    bots: config.bots,
  });

  app.addHook("onSend", async (request, reply, payload) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("X-Frame-Options", "DENY");
    reply.header("Referrer-Policy", "no-referrer");
    reply.header("Cross-Origin-Opener-Policy", "same-origin");
    reply.header("Cross-Origin-Resource-Policy", "same-origin");
    reply.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    reply.header(
      "Content-Security-Policy",
      [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self' data:",
        "media-src 'self' blob:",
        "worker-src 'self' blob:",
        "connect-src 'self' ws: wss:",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'none'",
        "frame-ancestors 'none'",
      ].join("; "),
    );

    if (request.url.startsWith("/api/") || request.url === "/healthz") {
      reply.header("Cache-Control", "no-store");
    }

    return payload;
  });

  await app.register(fastifyCompress, {
    global: true,
    threshold: 1_024,
  });

  app.get("/healthz", async (): Promise<HealthResponse> => ({
    status: "ok",
    uptimeMs: Date.now() - startedAt,
    players: lobby.size,
    matchState: lobby.matchState,
    tickOverruns: gateway.match.tickOverruns,
    tickP95Ms: gateway.match.tickP95Ms,
    tickMaxMs: gateway.match.tickMaxMs,
    tickSamples: gateway.match.tickSamples,
  }));

  app.get("/api/info", async (): Promise<ServerInfoResponse> => ({
    name: config.serverName,
    version: APP_VERSION,
    build: config.build,
    protocol: PROTOCOL_VERSION,
    serverTime: Date.now(),
    maxPlayers: config.maxPlayers,
    minPlayers: config.minPlayers,
    passwordRequired: config.password !== null,
    players: lobby.size,
    matchState: lobby.matchState,
    tickRate: TICK_RATE,
    snapshotRate: SNAPSHOT_RATE,
    worldSize: WORLD_SIZE,
  }));

  await app.register(fastifyWebsocket, {
    options: {
      maxPayload: MAX_MESSAGE_BYTES,
      clientTracking: false,
    },
  });

  const gateway = new Gateway({
    config,
    lobby,
    log: app.log,
    reconnectGraceMs: options.reconnectGraceMs,
    maxConnectionsPerIp: options.maxConnectionsPerIp,
    maxHelloAttempts: options.maxHelloAttempts,
    matchTuning: options.matchTuning,
  });
  gateway.attach(app);

  const indexPath = path.join(config.clientDir, "index.html");
  if (existsSync(indexPath)) {
    await app.register(fastifyStatic, {
      root: config.clientDir,
      prefix: "/",
      index: ["index.html"],
      setHeaders(response, filePath) {
        if (filePath.endsWith("index.html")) {
          response.header("Cache-Control", "no-cache");
        } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          response.header("Cache-Control", "public, max-age=31536000, immutable");
        }
      },
    });
    app.log.info({ clientDir: config.clientDir }, "serving built client");
  } else {
    app.log.warn(
      { clientDir: config.clientDir },
      "client build not found; serving a placeholder page",
    );
    app.get("/", async (_request, reply) => {
      return reply
        .code(503)
        .type("text/html; charset=utf-8")
        .send(placeholderPage(config.clientDir));
    });
  }

  app.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith("/api/") || request.url === "/healthz") {
      return reply.code(404).send({ error: "Not found" });
    }
    return reply.code(404).type("text/plain; charset=utf-8").send("Not found");
  });

  app.setErrorHandler((error: FastifyError, request, reply) => {
    request.log.error({ err: error }, "request failed");
    if (reply.sent) return;

    const statusCode = error.statusCode ?? 500;
    return reply.code(statusCode).send({
      error: statusCode >= 500 ? "Internal server error" : error.message,
    });
  });

  app.addHook("onClose", async () => {
    await gateway.shutdown();
    lobby.clear();
  });

  return {
    app,
    lobby,
    gateway,
    close: () => app.close(),
  };
}
