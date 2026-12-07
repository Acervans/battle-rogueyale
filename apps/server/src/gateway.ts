import { createHash, timingSafeEqual } from "node:crypto";

import type { FastifyInstance, FastifyRequest } from "fastify";
import { WebSocket, type RawData } from "ws";

import {
  APP_VERSION,
  CLOSE_CODES,
  ERROR_CLOSE_CODES,
  HANDSHAKE_TIMEOUT_MS,
  HELLO_WINDOW_MS,
  INVALID_MESSAGE_WINDOW_MS,
  MAX_CONNECTIONS_PER_IP,
  MAX_HELLO_ATTEMPTS,
  MAX_INVALID_MESSAGES,
  MAX_MESSAGE_BYTES,
  MESSAGE_RATE_LIMITS,
  PROTOCOL_VERSION,
  RECONNECT_GRACE_MS,
  SNAPSHOT_RATE,
  SOCKET_PING_INTERVAL_MS,
  SOCKET_PONG_TIMEOUT_MS,
  TICK_RATE,
  WORLD_SIZE,
  parseClientMessage,
  validateName,
  type ChatMessage,
  type ClientMessage,
  type ErrorCode,
  type ErrorMessage,
  type HelloMessage,
  type InputMessage,
  type LobbyStateMessage,
  type PongMessage,
  type RateLimitedMessageType,
  type WelcomeMessage,
} from "@brr/shared";

import type { ServerConfig } from "./config.js";
import type { Lobby, LobbyPlayer } from "./lobby.js";
import { Match, type MatchTuning } from "./match.js";
import { isOriginAllowed } from "./origin.js";
import { SlidingWindowLimiter } from "./rate-limit.js";

interface Session {
  id: number;
  socket: WebSocket;
  ip: string;
  origin: string | undefined;
  playerId: number | null;
  handshakeTimer: NodeJS.Timeout | null;
  pingTimer: NodeJS.Timeout | null;
  lastPongAt: number;
  closed: boolean;
  messageLimiter: SlidingWindowLimiter;
  invalidLimiter: SlidingWindowLimiter;
}

interface GatewayOptions {
  config: ServerConfig;
  lobby: Lobby;
  log: FastifyInstance["log"];
  reconnectGraceMs?: number;
  maxConnectionsPerIp?: number;
  maxHelloAttempts?: number;
  matchTuning?: MatchTuning;
}

function normalizeIp(ip: string | undefined): string {
  if (!ip) return "unknown";
  return ip.startsWith("::ffff:") ? ip.slice(7) : ip;
}

function safeEqual(left: string, right: string): boolean {
  const leftHash = createHash("sha256").update(left).digest();
  const rightHash = createHash("sha256").update(right).digest();
  return timingSafeEqual(leftHash, rightHash);
}

function rawByteLength(data: RawData): number {
  if (typeof data === "string") return Buffer.byteLength(data);
  if (Array.isArray(data)) {
    return data.reduce((total, chunk) => total + chunk.byteLength, 0);
  }
  return data.byteLength;
}

function rawToString(data: RawData): string {
  if (typeof data === "string") return data;
  if (Array.isArray(data)) return Buffer.concat(data).toString("utf8");
  return Buffer.from(data as ArrayBuffer).toString("utf8");
}

export class Gateway {
  private readonly config: ServerConfig;
  private readonly lobby: Lobby;
  private readonly log: FastifyInstance["log"];
  readonly match: Match;
  private readonly sessions = new Set<Session>();
  private readonly sessionsByPlayerId = new Map<number, Session>();
  private readonly reconnectTimers = new Map<number, NodeJS.Timeout>();
  private readonly reconnectGraceMs: number;
  private readonly maxConnectionsPerIp: number;
  private readonly maxHelloAttempts: number;
  private readonly ipCounts = new Map<string, number>();
  private readonly helloLimiter = new SlidingWindowLimiter();
  private totalSockets = 0;
  private nextSessionId = 1;
  private shuttingDown = false;

  constructor(options: GatewayOptions) {
    this.config = options.config;
    this.lobby = options.lobby;
    this.log = options.log;
    this.reconnectGraceMs = options.reconnectGraceMs ?? RECONNECT_GRACE_MS;
    this.maxConnectionsPerIp =
      options.maxConnectionsPerIp ?? MAX_CONNECTIONS_PER_IP;
    this.maxHelloAttempts = options.maxHelloAttempts ?? MAX_HELLO_ATTEMPTS;
    this.match = new Match({
      config: this.config,
      lobby: this.lobby,
      log: this.log,
      send: (playerId, message) => this.sendToPlayer(playerId, message),
      broadcastLobby: () => this.broadcastLobbyState(),
      tuning: options.matchTuning,
    });
  }

  attach(app: FastifyInstance): void {
    app.get("/ws", { websocket: true }, (socket, request) => {
      this.handleConnection(socket, request);
    });
  }

  async shutdown(): Promise<void> {
    if (this.shuttingDown) return;
    this.shuttingDown = true;
    this.match.stop();
    for (const timer of this.reconnectTimers.values()) clearTimeout(timer);
    this.reconnectTimers.clear();

    for (const session of this.sessions) {
      if (session.playerId === null) {
        this.closeSocket(session, CLOSE_CODES.SERVER_SHUTTING_DOWN, "Server shutting down");
      } else {
        this.sendError(
          session,
          "SERVER_SHUTTING_DOWN",
          "The server is shutting down.",
          true,
          CLOSE_CODES.SERVER_SHUTTING_DOWN,
        );
      }
    }

    const deadline = Date.now() + 1_000;
    while (this.sessions.size > 0 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }

    for (const session of this.sessions) {
      session.socket.terminate();
    }

    this.sessions.clear();
    this.sessionsByPlayerId.clear();
    this.ipCounts.clear();
    this.helloLimiter.clear();
  }

  private handleConnection(socket: WebSocket, request: FastifyRequest): void {
    const origin = typeof request.headers.origin === "string" ? request.headers.origin : undefined;
    const host = request.headers.host;
    const ip = normalizeIp(request.ip || request.socket.remoteAddress);

    if (this.shuttingDown) {
      this.reject(socket, "SERVER_SHUTTING_DOWN", "The server is shutting down.", CLOSE_CODES.SERVER_SHUTTING_DOWN);
      return;
    }

    if (!isOriginAllowed(origin, host, this.config.allowedOrigins)) {
      this.log.warn({ ip, origin }, "rejected WebSocket origin");
      this.reject(socket, "ORIGIN_REJECTED", "This origin is not allowed.", CLOSE_CODES.ORIGIN_REJECTED);
      return;
    }

    if (this.totalSockets >= this.config.connectionLimit) {
      this.reject(socket, "SERVER_FULL", "The server is full.", CLOSE_CODES.SERVER_FULL);
      return;
    }

    const ipCount = this.ipCounts.get(ip) ?? 0;
    if (ipCount >= this.maxConnectionsPerIp) {
      this.reject(socket, "RATE_LIMITED", "Too many connections from this address.", CLOSE_CODES.RATE_LIMITED);
      return;
    }

    this.totalSockets += 1;
    this.ipCounts.set(ip, ipCount + 1);

    const session: Session = {
      id: this.nextSessionId,
      socket,
      ip,
      origin,
      playerId: null,
      handshakeTimer: null,
      pingTimer: null,
      lastPongAt: Date.now(),
      closed: false,
      messageLimiter: new SlidingWindowLimiter(),
      invalidLimiter: new SlidingWindowLimiter(),
    };
    this.nextSessionId += 1;
    this.sessions.add(session);

    socket.on("message", (data) => this.handleMessage(session, data));
    socket.on("pong", () => {
      session.lastPongAt = Date.now();
    });
    socket.on("error", (error) => {
      this.log.debug({ err: error, sessionId: session.id }, "WebSocket error");
    });
    socket.on("close", (code, reason) => {
      this.handleClose(session, code, reason.toString());
    });

    const handshakeTimer = setTimeout(() => {
      if (session.playerId === null) {
        this.fail(session, "HANDSHAKE_TIMEOUT", "No hello received in time.");
      }
    }, HANDSHAKE_TIMEOUT_MS);
    handshakeTimer.unref();
    session.handshakeTimer = handshakeTimer;

    const pingTimer = setInterval(() => {
      if (session.closed) return;
      if (Date.now() - session.lastPongAt > SOCKET_PONG_TIMEOUT_MS) {
        this.log.debug({ sessionId: session.id }, "terminating unresponsive socket");
        socket.terminate();
        return;
      }
      try {
        socket.ping();
      } catch (error) {
        this.log.debug({ err: error, sessionId: session.id }, "failed to ping socket");
      }
    }, SOCKET_PING_INTERVAL_MS);
    pingTimer.unref();
    session.pingTimer = pingTimer;

    this.log.info({ sessionId: session.id, ip, origin }, "socket connected");
  }

  private handleMessage(session: Session, data: RawData): void {
    if (session.closed) return;

    if (rawByteLength(data) > MAX_MESSAGE_BYTES) {
      this.fail(session, "INVALID_MESSAGE", "Message is too large.");
      return;
    }

    let value: unknown;
    try {
      value = JSON.parse(rawToString(data));
    } catch {
      this.invalidMessage(session, "Malformed JSON.");
      return;
    }

    const parsed = parseClientMessage(value);
    if (!parsed.ok) {
      this.invalidMessage(session, parsed.error);
      return;
    }

    const message = parsed.message;
    if (message.type === "hello") {
      this.handleHello(session, message);
      return;
    }

    if (session.playerId === null) {
      this.sendError(session, "WRONG_STATE", "Send hello first.", false);
      return;
    }

    if (this.isRateLimited(session, message)) return;

    switch (message.type) {
      case "set_name":
        this.handleSetName(session, message.name);
        break;
      case "start_match":
        this.handleStartMatch(session);
        break;
      case "set_bots":
        this.handleSetBots(session, message.count);
        break;
      case "ping":
        this.handlePing(session, message);
        break;
      case "input":
        this.handleInput(session, message);
        break;
      case "spectate":
        if (
          session.playerId === null ||
          !this.match.setSpectator(session.playerId, message.targetId)
        ) {
          this.sendError(session, "WRONG_STATE", "That spectator target is not available.", false);
        }
        break;
      case "chat":
        this.handleChat(session, message.text);
        break;
    }
  }

  private handleHello(session: Session, message: HelloMessage): void {
    if (session.playerId !== null) {
      this.sendError(session, "WRONG_STATE", "Already joined.", false);
      return;
    }

    if (!this.helloLimiter.consume(session.ip, this.maxHelloAttempts, HELLO_WINDOW_MS)) {
      this.fail(session, "RATE_LIMITED", "Too many handshake attempts.");
      return;
    }

    if (message.protocol !== PROTOCOL_VERSION) {
      this.fail(session, "PROTOCOL_MISMATCH", `Protocol ${PROTOCOL_VERSION} is required.`);
      return;
    }

    if (this.config.password !== null) {
      if (message.password === undefined) {
        this.fail(session, "PASSWORD_REQUIRED", "A server password is required.");
        return;
      }
      if (!safeEqual(message.password, this.config.password)) {
        this.fail(session, "INVALID_PASSWORD", "The server password is incorrect.");
        return;
      }
    }

    const validation = validateName(message.name);
    if (!validation.ok) {
      this.fail(session, "INVALID_NAME", validation.reason);
      return;
    }

    if (message.sessionToken !== undefined) {
      const existing = this.lobby.getPlayerByToken(message.sessionToken);
      if (!existing) {
        this.fail(session, "SESSION_EXPIRED", "The session token is invalid or expired.");
        return;
      }
      this.bindPlayer(session, existing, true);
      return;
    }

    if (this.lobby.matchState !== "lobby") {
      this.fail(session, "MATCH_IN_PROGRESS", "A match is already in progress.");
      return;
    }

    if (this.lobby.size >= this.config.maxPlayers) {
      this.fail(session, "SERVER_FULL", `Server is full (${this.lobby.size}/${this.config.maxPlayers}).`);
      return;
    }

    const result = this.lobby.addPlayer(validation.name);
    if (!result.ok) {
      this.fail(session, result.code, result.message);
      return;
    }

    this.bindPlayer(session, result.player, false);
  }

  private bindPlayer(session: Session, player: LobbyPlayer, resumed: boolean): void {
    const reconnectTimer = this.reconnectTimers.get(player.id);
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      this.reconnectTimers.delete(player.id);
    }

    const previous = this.sessionsByPlayerId.get(player.id);
    this.sessionsByPlayerId.set(player.id, session);
    session.playerId = player.id;
    this.lobby.setConnected(player.id, true);

    if (session.handshakeTimer) {
      clearTimeout(session.handshakeTimer);
      session.handshakeTimer = null;
    }

    if (previous && previous !== session) {
      this.closeSocket(previous, CLOSE_CODES.CONNECTION_REPLACED, "Connection replaced");
    }

    const now = Date.now();
    const welcome: WelcomeMessage = {
      type: "welcome",
      protocol: PROTOCOL_VERSION,
      serverTime: now,
      playerId: player.id,
      sessionToken: player.sessionToken,
      resumed,
      server: {
        name: this.config.serverName,
        version: APP_VERSION,
        build: this.config.build,
        maxPlayers: this.config.maxPlayers,
        minPlayers: this.config.minPlayers,
        passwordRequired: this.config.password !== null,
        tickRate: TICK_RATE,
        snapshotRate: SNAPSHOT_RATE,
        worldSize: WORLD_SIZE,
      },
      lobby: this.lobby.snapshot(now),
      match: this.match.resumeInfoFor(player.id),
    };

    this.send(session, welcome);
    if (this.match.matchState === "active") {
      this.match.queueEvent({ k: "player_resumed", p: player.id, name: player.name });
      this.match.sendSnapshotTo(player.id);
    } else if (this.match.matchState === "results") {
      const results = this.match.resultsMessage();
      if (results) this.send(session, results);
    }
    this.broadcastLobbyState();

    this.log.info(
      { sessionId: session.id, playerId: player.id, name: player.name, resumed },
      resumed ? "player resumed" : "player joined",
    );
  }

  private handleSetName(session: Session, rawName: string): void {
    if (session.playerId === null) return;

    const result = this.lobby.renamePlayer(session.playerId, rawName);
    if (!result.ok) {
      this.sendError(session, "INVALID_NAME", result.message, false);
      return;
    }

    this.match.renamePlayer(result.player.id, result.player.name);
    this.broadcastLobbyState();
    this.log.info(
      { sessionId: session.id, playerId: result.player.id, name: result.player.name },
      "player renamed",
    );
  }

  private handleStartMatch(session: Session): void {
    if (session.playerId === null) return;

    if (session.playerId !== this.lobby.hostId) {
      this.sendError(session, "NOT_HOST", "Only the host can start a match.", false);
      return;
    }

    if (this.lobby.matchState !== "lobby") {
      this.sendError(session, "WRONG_STATE", "A match is already running.", false);
      return;
    }

    if (!this.lobby.canStart) {
      this.sendError(
        session,
        "NOT_ENOUGH_PLAYERS",
        `At least ${this.config.minPlayers} players are required. Connect another player or add bots.`,
        false,
      );
      return;
    }

    const result = this.match.start();
    if (!result.ok) {
      this.sendError(session, result.code, result.message, false);
    }
  }

  private handleSetBots(session: Session, count: number): void {
    if (session.playerId === null) return;

    if (session.playerId !== this.lobby.hostId) {
      this.sendError(session, "NOT_HOST", "Only the host can change bots.", false);
      return;
    }

    if (this.lobby.matchState !== "lobby") {
      this.sendError(session, "WRONG_STATE", "Bots can only be changed in the lobby.", false);
      return;
    }

    this.lobby.setBotCount(count);
    this.broadcastLobbyState();
    this.log.info(
      { playerId: session.playerId, bots: this.lobby.botCount },
      "lobby bot count changed",
    );
  }

  private handleChat(session: Session, rawText: string): void {
    if (session.playerId === null) return;
    const player = this.lobby.getPlayer(session.playerId);
    if (!player) return;

    const text = rawText.trim().replace(/[\u0000-\u001f\u007f]/g, "");
    if (text.length === 0) return;

    const state = this.lobby.matchState;
    const channel = state === "active" || state === "results" ? "match" : "lobby";
    if (channel === "match" && state === "active" && !this.match.isPlayerAlive(player.id)) {
      this.sendError(
        session,
        "WRONG_STATE",
        "Eliminated players can read match chat but cannot send.",
        false,
      );
      return;
    }

    const message: ChatMessage = {
      type: "chat",
      channel,
      fromId: player.id,
      name: player.name,
      text: text.slice(0, 120),
      serverTime: Date.now(),
    };
    for (const target of this.sessions) {
      if (target.playerId !== null) this.send(target, message);
    }
  }

  private handleInput(session: Session, message: InputMessage): void {
    if (session.playerId === null) return;

    if (this.match.matchState !== "active") {
      this.sendError(session, "WRONG_STATE", "The match is not active.", false);
      return;
    }

    this.match.handleInput(session.playerId, message);
  }

  private handlePing(session: Session, message: { id: number; clientTime: number }): void {
    const pong: PongMessage = {
      type: "pong",
      id: message.id,
      clientTime: message.clientTime,
      serverTime: Date.now(),
    };
    this.send(session, pong);
  }

  private isRateLimited(session: Session, message: ClientMessage): boolean {
    if (message.type === "hello") return false;

    const limit = MESSAGE_RATE_LIMITS[message.type as RateLimitedMessageType];
    if (!limit) return false;

    if (session.messageLimiter.consume(message.type, limit.limit, limit.windowMs)) {
      return false;
    }

    if (message.type === "input" || message.type === "ping" || message.type === "spectate") {
      return true;
    }

    this.sendError(session, "RATE_LIMITED", "Too many messages. Slow down.", false);
    return true;
  }

  private invalidMessage(session: Session, reason: string): void {
    if (
      !session.invalidLimiter.consume(
        "invalid",
        MAX_INVALID_MESSAGES,
        INVALID_MESSAGE_WINDOW_MS,
      )
    ) {
      this.fail(session, "INVALID_MESSAGE", "Too many invalid messages.");
      return;
    }

    this.sendError(session, "INVALID_MESSAGE", reason, false);
  }

  private fail(session: Session, code: ErrorCode, message: string): void {
    this.sendError(session, code, message, true);
  }

  private sendError(
    session: Session,
    code: ErrorCode,
    message: string,
    fatal: boolean,
    closeCode?: number,
  ): void {
    const error: ErrorMessage = {
      type: "error",
      code,
      message,
      fatal,
      retryAfterMs: null,
    };
    this.send(session, error);

    if (fatal) {
      this.closeSocket(
        session,
        closeCode ?? ERROR_CLOSE_CODES[code] ?? CLOSE_CODES.NORMAL,
        message,
      );
    }
  }

  private send(session: Session, message: object): boolean {
    if (session.socket.readyState !== WebSocket.OPEN) return false;
    try {
      session.socket.send(JSON.stringify(message));
      return true;
    } catch (error) {
      this.log.debug({ err: error, sessionId: session.id }, "failed to send message");
      return false;
    }
  }

  private sendRaw(socket: WebSocket, message: object): void {
    if (socket.readyState !== WebSocket.OPEN) return;
    try {
      socket.send(JSON.stringify(message));
    } catch {
      // The socket is already going away.
    }
  }

  private sendToPlayer(playerId: number, message: object): void {
    const session = this.sessionsByPlayerId.get(playerId);
    if (session) this.send(session, message);
  }

  private broadcastLobbyState(): void {
    const now = Date.now();
    const message: LobbyStateMessage = {
      type: "lobby_state",
      ...this.lobby.snapshot(now),
    };

    for (const session of this.sessions) {
      if (session.playerId !== null) this.send(session, message);
    }
  }

  private handleClose(session: Session, code: number, reason: string): void {
    if (session.closed) return;
    session.closed = true;

    if (session.handshakeTimer) clearTimeout(session.handshakeTimer);
    if (session.pingTimer) clearInterval(session.pingTimer);

    this.sessions.delete(session);
    this.totalSockets = Math.max(0, this.totalSockets - 1);

    const remainingForIp = Math.max(0, (this.ipCounts.get(session.ip) ?? 1) - 1);
    if (remainingForIp === 0) this.ipCounts.delete(session.ip);
    else this.ipCounts.set(session.ip, remainingForIp);

    if (session.playerId !== null) {
      const mapped = this.sessionsByPlayerId.get(session.playerId);
      if (mapped === session) {
        this.sessionsByPlayerId.delete(session.playerId);

        const intentionalLeave = code === 1000 && reason === "leaving";
        if (
          this.match.matchState === "active" &&
          !intentionalLeave &&
          !this.shuttingDown
        ) {
          this.lobby.setConnected(session.playerId, false);
          const disconnected = this.lobby.getPlayer(session.playerId);
          if (disconnected) {
            this.match.queueEvent({
              k: "player_left",
              p: disconnected.id,
              name: disconnected.name,
              graceEndsAt: Date.now() + this.reconnectGraceMs,
            });
          }
          this.scheduleReconnectCleanup(session.playerId);
          this.broadcastLobbyState();
          this.log.info(
            {
              playerId: session.playerId,
              graceMs: this.reconnectGraceMs,
              code,
              reason,
            },
            "player disconnected during active match; reconnect grace started",
          );
        } else {
          this.removePlayerNow(session.playerId, code, reason);
        }
      }
    }

    this.log.info({ sessionId: session.id, ip: session.ip, code, reason }, "socket closed");
  }

  private scheduleReconnectCleanup(playerId: number): void {
    const existing = this.reconnectTimers.get(playerId);
    if (existing) clearTimeout(existing);

    const timer = setTimeout(() => {
      this.reconnectTimers.delete(playerId);
      if (this.shuttingDown) return;
      if (this.sessionsByPlayerId.has(playerId)) return;
      this.removePlayerNow(playerId, 1006, "reconnect grace expired");
    }, this.reconnectGraceMs);
    timer.unref();
    this.reconnectTimers.set(playerId, timer);
  }

  private removePlayerNow(playerId: number, code: number, reason: string): void {
    const timer = this.reconnectTimers.get(playerId);
    if (timer) {
      clearTimeout(timer);
      this.reconnectTimers.delete(playerId);
    }

    this.match.removePlayer(playerId);
    const result = this.lobby.removePlayer(playerId);
    if (result.removed) {
      if (!this.shuttingDown) this.broadcastLobbyState();
      this.log.info(
        { playerId: result.removed.id, name: result.removed.name, code, reason },
        "player left",
      );
    }
  }

  private closeSocket(session: Session, code: number, reason: string): void {
    const { socket } = session;
    if (socket.readyState !== WebSocket.OPEN && socket.readyState !== WebSocket.CONNECTING) {
      return;
    }

    try {
      socket.close(code, reason.slice(0, 120));
    } catch {
      socket.terminate();
      return;
    }

    const timer = setTimeout(() => {
      if (socket.readyState !== WebSocket.CLOSED) socket.terminate();
    }, 500);
    timer.unref();
  }

  private reject(socket: WebSocket, code: ErrorCode, message: string, closeCode: number): void {
    const error: ErrorMessage = {
      type: "error",
      code,
      message,
      fatal: true,
      retryAfterMs: null,
    };
    this.sendRaw(socket, error);

    try {
      socket.close(closeCode, message.slice(0, 120));
    } catch {
      socket.terminate();
      return;
    }

    const timer = setTimeout(() => {
      if (socket.readyState !== WebSocket.CLOSED) socket.terminate();
    }, 500);
    timer.unref();
  }
}
