import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";

import type { FastifyInstance } from "fastify";
import { WebSocket } from "ws";
import { afterEach, describe, expect, it } from "vitest";

import {
  INTEREST_RADIUS,
  MESSAGE_RATE_LIMITS,
  PROTOCOL_VERSION,
  generateMap,
  mapHash,
  segmentCircleHit,
  segmentRectHit,
  type HealthResponse,
  type ServerInfoResponse,
  type ServerMessage,
} from "@brr/shared";

import { buildServer, type BuildServerOptions } from "../src/app.js";
import type { MatchTuning } from "../src/match.js";
import type { ServerConfig } from "../src/config.js";

interface TestServer {
  app: FastifyInstance;
  port: number;
  clients: TestClient[];
}

interface CloseInfo {
  code: number;
  reason: string;
}

interface MessageWaiter {
  predicate: (message: ServerMessage) => boolean;
  resolve: (message: ServerMessage) => void;
  timer: NodeJS.Timeout;
}

interface CloseWaiter {
  resolve: (info: CloseInfo) => void;
  timer: NodeJS.Timeout;
}

class TestClient {
  readonly socket: WebSocket;
  private readonly queue: ServerMessage[] = [];
  private readonly waiters: MessageWaiter[] = [];
  private readonly closeWaiters: CloseWaiter[] = [];
  private closeInfo: CloseInfo | null = null;
  readonly snapshotTimes: number[] = [];

  private constructor(url: string, origin?: string) {
    this.socket = new WebSocket(url, origin ? { origin } : undefined);

    this.socket.on("message", (data) => {
      try {
        this.deliver(JSON.parse(data.toString()) as ServerMessage);
      } catch {
        // Ignore non-JSON frames in tests.
      }
    });

    this.socket.on("close", (code, reason) => {
      this.closeInfo = { code, reason: reason.toString() };
      for (const waiter of this.closeWaiters.splice(0)) {
        clearTimeout(waiter.timer);
        waiter.resolve(this.closeInfo);
      }
    });

    this.socket.on("error", () => {
      // Close handling is asserted separately.
    });
  }

  static async connect(url: string, origin?: string): Promise<TestClient> {
    const client = new TestClient(url, origin);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("WebSocket connect timed out")), 3_000);
      client.socket.once("open", () => {
        clearTimeout(timer);
        resolve();
      });
      client.socket.once("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
    });
    return client;
  }

  hello(
    name: string,
    options: {
      protocol?: number;
      password?: string;
      sessionToken?: string;
      build?: string;
    } = {},
  ): void {
    this.send({
      type: "hello",
      protocol: options.protocol ?? PROTOCOL_VERSION,
      build: options.build ?? "test",
      name,
      ...(options.password !== undefined ? { password: options.password } : {}),
      ...(options.sessionToken !== undefined
        ? { sessionToken: options.sessionToken }
        : {}),
    });
  }

  send(message: object): void {
    this.socket.send(JSON.stringify(message));
  }

  sendRaw(text: string): void {
    this.socket.send(text);
  }

  waitFor(
    predicate: (message: ServerMessage) => boolean,
    timeoutMs = 3_000,
  ): Promise<ServerMessage> {
    const index = this.queue.findIndex(predicate);
    if (index !== -1) {
      const [message] = this.queue.splice(index, 1);
      if (message) return Promise.resolve(message);
    }

    return new Promise<ServerMessage>((resolve, reject) => {
      const timer = setTimeout(() => {
        const waiterIndex = this.waiters.findIndex((waiter) => waiter.timer === timer);
        if (waiterIndex !== -1) this.waiters.splice(waiterIndex, 1);
        reject(new Error("Timed out waiting for a server message"));
      }, timeoutMs);

      this.waiters.push({
        predicate,
        resolve: (message) => {
          clearTimeout(timer);
          resolve(message);
        },
        timer,
      });
    });
  }

  waitForType<T extends ServerMessage["type"]>(
    type: T,
    timeoutMs = 3_000,
  ): Promise<Extract<ServerMessage, { type: T }>> {
    return this.waitFor((message) => message.type === type, timeoutMs) as Promise<
      Extract<ServerMessage, { type: T }>
    >;
  }

  waitForClose(timeoutMs = 3_000): Promise<CloseInfo> {
    if (this.closeInfo) return Promise.resolve(this.closeInfo);

    return new Promise<CloseInfo>((resolve, reject) => {
      const timer = setTimeout(() => {
        const waiterIndex = this.closeWaiters.findIndex(
          (waiter) => waiter.timer === timer,
        );
        if (waiterIndex !== -1) this.closeWaiters.splice(waiterIndex, 1);
        reject(new Error("Timed out waiting for the socket to close"));
      }, timeoutMs);

      this.closeWaiters.push({
        resolve: (info) => {
          clearTimeout(timer);
          resolve(info);
        },
        timer,
      });
    });
  }

  close(): void {
    if (this.socket.readyState === WebSocket.OPEN) {
      this.socket.close(1000, "test complete");
    }
  }

  terminate(): void {
    if (this.socket.readyState !== WebSocket.CLOSED) this.socket.terminate();
  }

  resetSnapshotTimes(): void {
    this.snapshotTimes.length = 0;
  }

  drain(): void {
    this.queue.length = 0;
  }

  private deliver(message: ServerMessage): void {
    if (message.type === "snapshot") this.snapshotTimes.push(Date.now());

    for (let index = 0; index < this.waiters.length; index += 1) {
      const waiter = this.waiters[index];
      if (waiter?.predicate(message)) {
        this.waiters.splice(index, 1);
        clearTimeout(waiter.timer);
        waiter.resolve(message);
        return;
      }
    }

    this.queue.push(message);
  }
}

let current: TestServer | null = null;

function testConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  return {
    host: "127.0.0.1",
    port: 0,
    serverName: "Test Server",
    maxPlayers: 16,
    minPlayers: 2,
    bots: 0,
    password: null,
    seed: null,
    logLevel: "silent",
    trustProxy: false,
    allowedOrigins: [],
    connectionLimit: 64,
    clientDir: path.join(os.tmpdir(), "brr-test-missing-client"),
    build: "test",
    ...overrides,
  };
}

async function startServer(
  overrides: Partial<ServerConfig> = {},
  options: BuildServerOptions = {},
): Promise<TestServer> {
  if (current) await stopServer();

  const built = await buildServer(testConfig(overrides), options);
  await built.app.listen({ port: 0, host: "127.0.0.1" });
  const address = built.app.server.address() as AddressInfo;

  current = { app: built.app, port: address.port, clients: [] };
  return current;
}

async function stopServer(): Promise<void> {
  if (!current) return;

  for (const client of current.clients) client.terminate();
  await current.app.close();
  current = null;
}

function clearSpawnSeed(): number {
  for (let seed = 1; seed < 10_000; seed += 1) {
    const map = generateMap(seed);
    const first = map.spawns[0];
    const second = map.spawns[1];
    if (!first || !second) continue;
    if (Math.hypot(first.x - second.x, first.y - second.y) > 500) continue;

    let blocked = false;
    for (const crate of map.crates) {
      if (segmentCircleHit(first.x, first.y, second.x, second.y, crate.x, crate.y, 20)) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;

    for (const obstacle of map.obstacles) {
      const hit =
        obstacle.kind === "rect"
          ? segmentRectHit(first.x, first.y, second.x, second.y, obstacle.x, obstacle.y, obstacle.w, obstacle.h)
          : segmentCircleHit(first.x, first.y, second.x, second.y, obstacle.x, obstacle.y, obstacle.r);
      if (hit) {
        blocked = true;
        break;
      }
    }
    if (!blocked) return seed;
  }
  throw new Error("Could not find a seed with a clear duel spawn");
}

function farSpawnSeed(): number {
  for (let seed = 1; seed < 10_000; seed += 1) {
    const map = generateMap(seed);
    const first = map.spawns[0];
    const second = map.spawns[1];
    if (!first || !second) continue;
    if (Math.hypot(first.x - second.x, first.y - second.y) > INTEREST_RADIUS + 100) {
      return seed;
    }
  }
  throw new Error("Could not find a seed with distant spawns");
}

async function connect(origin?: string): Promise<TestClient> {
  if (!current) throw new Error("Start the test server first");
  const client = await TestClient.connect(`ws://127.0.0.1:${current.port}/ws`, origin);
  current.clients.push(client);
  return client;
}

async function fetchJson<T>(pathname: string): Promise<{ response: Response; body: T }> {
  if (!current) throw new Error("Start the test server first");
  const response = await fetch(`http://127.0.0.1:${current.port}${pathname}`);
  return { response, body: (await response.json()) as T };
}

afterEach(async () => {
  await stopServer();
});

describe("HTTP endpoints", () => {
  it("serves info, health, security headers, and a placeholder client", async () => {
    await startServer();

    const { response: infoResponse, body: info } =
      await fetchJson<ServerInfoResponse>("/api/info");
    expect(infoResponse.status).toBe(200);
    expect(infoResponse.headers.get("cache-control")).toBe("no-store");
    expect(infoResponse.headers.get("content-security-policy")).toContain(
      "default-src 'self'",
    );
    expect(info.name).toBe("Test Server");
    expect(info.protocol).toBe(PROTOCOL_VERSION);
    expect(info.maxPlayers).toBe(16);
    expect(info.minPlayers).toBe(2);
    expect(info.passwordRequired).toBe(false);
    expect(info.players).toBe(0);
    expect(info.matchState).toBe("lobby");

    const { response: healthResponse, body: health } =
      await fetchJson<HealthResponse>("/healthz");
    expect(healthResponse.status).toBe(200);
    expect(health.status).toBe("ok");
    expect(health.players).toBe(0);
    expect(health.matchState).toBe("lobby");
    expect(health.tickOverruns).toBe(0);
    expect(health.tickSamples).toBe(0);

    const root = await fetch(`http://127.0.0.1:${current?.port}/`);
    expect(root.status).toBe(503);
    expect(await root.text()).toContain("Client build not found");

    const missing = await fetch(`http://127.0.0.1:${current?.port}/api/nope`);
    expect(missing.status).toBe(404);
  });
});

describe("WebSocket lobby", () => {
  it("joins, lists players, renames, validates host actions, and migrates the host", async () => {
    await startServer();

    const ada = await connect();
    ada.hello("Ada");
    const welcomeAda = await ada.waitForType("welcome");
    expect(welcomeAda.playerId).toBe(1);
    expect(welcomeAda.resumed).toBe(false);
    expect(welcomeAda.protocol).toBe(PROTOCOL_VERSION);
    expect(welcomeAda.server.name).toBe("Test Server");
    expect(welcomeAda.lobby.players).toHaveLength(1);
    expect(welcomeAda.lobby.hostId).toBe(welcomeAda.playerId);
    await ada.waitForType("lobby_state");

    const health = await fetchJson<HealthResponse>("/healthz");
    expect(health.body.players).toBe(1);

    const bob = await connect();
    bob.hello("Bob");
    const welcomeBob = await bob.waitForType("welcome");
    expect(welcomeBob.lobby.players).toHaveLength(2);

    const lobbyAda = await ada.waitForType("lobby_state");
    expect(lobbyAda.players).toHaveLength(2);
    expect(lobbyAda.hostId).toBe(welcomeAda.playerId);
    await bob.waitForType("lobby_state");

    ada.send({ type: "set_name", name: "Ada L" });
    const renamed = await bob.waitForType("lobby_state");
    expect(renamed.players.find((player) => player.id === welcomeAda.playerId)?.name).toBe(
      "Ada L",
    );

    bob.send({ type: "start_match" });
    const notHost = await bob.waitForType("error");
    expect(notHost.code).toBe("NOT_HOST");
    expect(notHost.fatal).toBe(false);

    ada.send({ type: "start_match" });
    const matchStart = await ada.waitForType("match_start");
    expect(matchStart.players).toHaveLength(2);
    const countdown = await ada.waitFor(
      (message) => message.type === "lobby_state" && message.matchState === "countdown",
    );
    if (countdown.type !== "lobby_state") throw new Error("unreachable");
    expect(countdown.countdownEndsAt).toBe(matchStart.startsAt);
    await bob.waitForType("match_start");

    ada.close();
    const afterLeave = await bob.waitFor((message) =>
      message.type === "lobby_state" && message.players.length === 1,
    );
    expect(afterLeave.type).toBe("lobby_state");
    if (afterLeave.type !== "lobby_state") throw new Error("unreachable");
    expect(afterLeave.matchState).toBe("lobby");
    expect(afterLeave.hostId).toBe(welcomeBob.playerId);
  });

  it("lets the host configure bots and rejects non-host changes", async () => {
    await startServer();

    const ada = await connect();
    ada.hello("Ada");
    const welcomeAda = await ada.waitForType("welcome");
    expect(welcomeAda.lobby.bots).toBe(0);
    expect(welcomeAda.lobby.maxBots).toBe(15);
    expect(welcomeAda.lobby.canStart).toBe(false);

    const bob = await connect();
    bob.hello("Bob");
    await bob.waitForType("welcome");
    await ada.waitForType("lobby_state");

    bob.send({ type: "set_bots", count: 2 });
    const notHost = await bob.waitForType("error");
    expect(notHost.code).toBe("NOT_HOST");

    ada.send({ type: "set_bots", count: 2 });
    const updated = await ada.waitFor(
      (message) => message.type === "lobby_state" && message.bots === 2,
    );
    if (updated.type !== "lobby_state") throw new Error("unreachable");
    expect(updated.canStart).toBe(true);
    expect(updated.maxBots).toBe(15);

    ada.send({ type: "set_bots", count: 99 });
    expect((await ada.waitForType("error")).code).toBe("INVALID_MESSAGE");
  });

  it("starts a solo match with host-configured bots that move", async () => {
    const seed = clearSpawnSeed();
    await startServer({ seed });

    const ada = await connect();
    ada.hello("Ada");
    const welcome = await ada.waitForType("welcome");
    expect(welcome.lobby.canStart).toBe(false);

    ada.send({ type: "set_bots", count: 1 });
    const ready = await ada.waitFor(
      (message) => message.type === "lobby_state" && message.bots === 1,
    );
    expect(ready.type).toBe("lobby_state");
    if (ready.type !== "lobby_state") throw new Error("unreachable");
    expect(ready.canStart).toBe(true);

    ada.send({ type: "start_match" });
    const start = await ada.waitForType("match_start");
    expect(start.players).toHaveLength(2);
    const human = start.players.find((player) => player.id === welcome.playerId);
    const bot = start.players.find((player) => player.bot);
    expect(human?.bot).toBe(false);
    expect(bot?.name.startsWith("BOT ")).toBe(true);
    if (!bot) throw new Error("Missing bot player");

    const first = await ada.waitFor(
      (message) =>
        message.type === "snapshot" && message.players.some((player) => player.id === bot.id),
      8_000,
    );
    if (first.type !== "snapshot") throw new Error("unreachable");
    const firstBot = first.players.find((player) => player.id === bot.id);
    if (!firstBot) throw new Error("Missing bot in first snapshot");

    const moved = await ada.waitFor(
      (message) => {
        if (message.type !== "snapshot") return false;
        const current = message.players.find((player) => player.id === bot.id);
        return current !== undefined && Math.hypot(current.x - firstBot.x, current.y - firstBot.y) > 2;
      },
      3_000,
    );
    if (moved.type !== "snapshot") throw new Error("unreachable");
    expect(moved.match.alive).toBe(2);
  });

  it("includes bots in results and returns the solo host to the lobby", async () => {
    await startServer(
      { seed: clearSpawnSeed() },
      {
        matchTuning: {
          countdownMs: 50,
          resultsMs: 50,
          zonePhases: [
            { waitMs: 50, shrinkMs: 50, fromRadius: 2200, toRadius: 0, dps: 500 },
          ],
        },
      },
    );

    const ada = await connect();
    ada.hello("Ada");
    await ada.waitForType("welcome");
    ada.send({ type: "set_bots", count: 1 });
    await ada.waitFor((message) => message.type === "lobby_state" && message.bots === 1);
    ada.send({ type: "start_match" });
    await ada.waitForType("match_start");

    const ended = await ada.waitForType("match_end", 5_000);
    expect(ended.results).toHaveLength(2);
    expect(ended.results.filter((result) => result.bot)).toHaveLength(1);
    expect(ended.results.filter((result) => !result.bot)).toHaveLength(1);

    const returned = await ada.waitFor(
      (message) => message.type === "lobby_state" && message.matchState === "lobby",
      3_000,
    );
    expect(returned.type).toBe("lobby_state");
  });

  it("auto-suffixes duplicate names", async () => {
    await startServer();

    const ada = await connect();
    ada.hello("Ada");
    await ada.waitForType("welcome");

    const bob = await connect();
    bob.hello("ada");
    const welcomeBob = await bob.waitForType("welcome");
    const bobPlayer = welcomeBob.lobby.players.find(
      (player) => player.id === welcomeBob.playerId,
    );
    expect(bobPlayer?.name).toBe("ada#2");
  });

  it("answers ping and rejects malformed messages without closing", async () => {
    await startServer();

    const ada = await connect();
    ada.hello("Ada");
    await ada.waitForType("welcome");

    ada.send({ type: "ping", id: 7, clientTime: 123.5 });
    const pong = await ada.waitForType("pong");
    expect(pong.id).toBe(7);
    expect(pong.clientTime).toBe(123.5);
    expect(pong.serverTime).toBeTypeOf("number");

    ada.sendRaw("{not json");
    const invalid = await ada.waitForType("error");
    expect(invalid.code).toBe("INVALID_MESSAGE");
    expect(invalid.fatal).toBe(false);
    expect(ada.socket.readyState).toBe(WebSocket.OPEN);
  });

  it("rejects input outside an active match and broadcasts lobby chat", async () => {
    await startServer();

    const ada = await connect();
    ada.hello("Ada");
    await ada.waitForType("welcome");
    const bob = await connect();
    bob.hello("Bob");
    await bob.waitForType("welcome");

    ada.send({
      type: "input",
      seq: 1,
      clientTick: 1,
      moveX: 0,
      moveY: 0,
      aim: 0,
      buttons: 0,
      actions: [],
    });
    expect((await ada.waitForType("error")).code).toBe("WRONG_STATE");

    ada.send({ type: "chat", text: "gg" });
    const chat = await bob.waitForType("chat");
    expect(chat.channel).toBe("lobby");
    expect(chat.name).toBe("Ada");
    expect(chat.text).toBe("gg");
  });

  it("starts a seeded match, ticks snapshots, and moves players", async () => {
    await startServer({ seed: 123456 });

    const ada = await connect();
    ada.hello("Ada");
    await ada.waitForType("welcome");

    const bob = await connect();
    bob.hello("Bob");
    await bob.waitForType("welcome");

    ada.send({ type: "start_match" });
    const startAda = await ada.waitForType("match_start");
    const startBob = await bob.waitForType("match_start");
    expect(startAda.seed).toBe(123456);
    expect(startBob.seed).toBe(123456);
    expect(startBob.mapHash).toBe(startAda.mapHash);
    expect(startAda.config.tickRate).toBe(30);
    expect(startAda.config.snapshotRate).toBe(15);

    const first = await ada.waitForType("snapshot", 8_000);
    expect(first.self.alive).toBe(true);
    expect(first.self.melee).toBe("common");
    expect(first.zone.active).toBe(false);
    const startX = first.self.x;

    ada.send({
      type: "input",
      seq: 1,
      clientTick: 1,
      moveX: 1,
      moveY: 0,
      aim: 0,
      buttons: 0,
      actions: [],
    });

    const moved = await ada.waitFor(
      (message) => message.type === "snapshot" && message.self.x > startX + 1,
      3_000,
    );
    expect(moved.type).toBe("snapshot");
    if (moved.type !== "snapshot") throw new Error("unreachable");
    expect(moved.ackSeq).toBe(1);
    expect(moved.players).toHaveLength(1);
    expect(moved.players[0]?.id).toBe(2);

    ada.send({
      type: "input",
      seq: 2,
      clientTick: 2,
      moveX: 1_000_000,
      moveY: -1_000_000,
      aim: 0,
      buttons: 0,
      actions: [],
    });

    const afterHuge = await ada.waitFor(
      (message) => message.type === "snapshot" && message.ackSeq === 2,
      3_000,
    );
    if (afterHuge.type !== "snapshot") throw new Error("unreachable");
    expect(Math.abs(afterHuge.self.x - moved.self.x)).toBeLessThan(100);
    expect(Math.abs(afterHuge.self.y - moved.self.y)).toBeLessThan(100);
  });

  it("keeps an active player seat during the reconnect grace", async () => {
    await startServer({ seed: 123456 }, { reconnectGraceMs: 400 });

    const ada = await connect();
    ada.hello("Ada");
    const welcomeAda = await ada.waitForType("welcome");
    const bob = await connect();
    bob.hello("Bob");
    await bob.waitForType("welcome");

    ada.send({ type: "start_match" });
    await ada.waitForType("match_start");
    await bob.waitForType("match_start");
    await ada.waitForType("snapshot", 8_000);

    ada.terminate();
    const disconnected = await bob.waitFor(
      (message) =>
        message.type === "lobby_state" &&
        message.players.length === 2 &&
        message.players.some((player) => !player.connected),
      3_000,
    );
    expect(disconnected.type).toBe("lobby_state");

    const resumed = await connect();
    resumed.hello("Ada", { sessionToken: welcomeAda.sessionToken });
    const welcomeResumed = await resumed.waitForType("welcome");
    expect(welcomeResumed.resumed).toBe(true);
    expect(welcomeResumed.playerId).toBe(welcomeAda.playerId);
    expect(welcomeResumed.match).not.toBeNull();
    const snapshot = await resumed.waitForType("snapshot", 3_000);
    expect(snapshot.self.alive).toBe(true);
  });

  it("removes an active player after the reconnect grace expires", async () => {
    await startServer({ seed: 123456 }, { reconnectGraceMs: 150 });

    const ada = await connect();
    ada.hello("Ada");
    await ada.waitForType("welcome");
    const bob = await connect();
    bob.hello("Bob");
    await bob.waitForType("welcome");

    ada.send({ type: "start_match" });
    await ada.waitForType("match_start");
    await bob.waitForType("match_start");
    await ada.waitForType("snapshot", 8_000);

    ada.terminate();
    await bob.waitFor(
      (message) =>
        message.type === "lobby_state" &&
        message.players.length === 2 &&
        message.players.some((player) => !player.connected),
      3_000,
    );

    const expired = await bob.waitFor(
      (message) => message.type === "lobby_state" && message.players.length === 1,
      3_000,
    );
    expect(expired.type).toBe("lobby_state");
    const snapshot = await bob.waitFor(
      (message) => message.type === "snapshot" && message.match.alive === 1,
      3_000,
    );
    expect(snapshot.type).toBe("snapshot");
  });

  it("supports sixteen idle clients at the configured snapshot rate", async () => {
    await startServer(
      { maxPlayers: 16 },
      { maxConnectionsPerIp: 32, maxHelloAttempts: 32 },
    );

    const clients: TestClient[] = [];
    for (let index = 0; index < 16; index += 1) {
      const client = await connect();
      client.hello(`Player${index + 1}`);
      await client.waitForType("welcome");
      clients.push(client);
    }

    const host = clients[0];
    if (!host) throw new Error("Missing host");
    host.send({ type: "start_match" });
    await Promise.all(clients.map((client) => client.waitForType("match_start")));
    await host.waitForType("snapshot", 8_000);

    for (const client of clients) client.resetSnapshotTimes();
    await new Promise((resolve) => setTimeout(resolve, 1_000));

    for (const client of clients) {
      expect(client.snapshotTimes.length).toBeGreaterThanOrEqual(8);
      expect(client.snapshotTimes.length).toBeLessThanOrEqual(25);
    }

    const health = await fetchJson<HealthResponse>("/healthz");
    expect(health.body.tickOverruns).toBe(0);
    expect(health.body.tickSamples).toBeGreaterThan(0);
    expect(health.body.tickP95Ms).toBeLessThan(20);
    expect(health.body.tickMaxMs).toBeGreaterThanOrEqual(health.body.tickP95Ms);
  });

  it("fires projectiles, applies damage, and reports eliminations", async () => {
    const seed = clearSpawnSeed();
    await startServer({ seed });

    const ada = await connect();
    ada.hello("Ada");
    await ada.waitForType("welcome");
    const bob = await connect();
    bob.hello("Bob");
    await bob.waitForType("welcome");

    ada.send({ type: "start_match" });
    await ada.waitForType("match_start");
    await bob.waitForType("match_start");
    const first = await ada.waitForType("snapshot", 8_000);
    const target = first.players.find((player) => player.id === 2);
    expect(target).toBeDefined();
    if (!target) throw new Error("Missing target");

    await new Promise((resolve) => setTimeout(resolve, 2_100));
    const aim = Math.atan2(target.y - first.self.y, target.x - first.self.x);
    let seq = 0;

    for (let index = 0; index < 28; index += 1) {
      seq += 1;
      ada.send({
        type: "input",
        seq,
        clientTick: seq,
        moveX: 0,
        moveY: 0,
        aim,
        buttons: index % 2 === 0 ? 1 : 0,
        actions: [],
      });
      await new Promise((resolve) => setTimeout(resolve, 120));
    }

    const events = await ada.waitFor(
      (message) =>
        message.type === "events" &&
        message.events.some((event) => event.k === "kill" && event.victim === 2),
      4_000,
    );
    if (events.type !== "events") throw new Error("unreachable");
    expect(events.events.some((event) => event.k === "hit" && event.t === 2)).toBe(true);

    const dead = await ada.waitFor(
      (message) => message.type === "snapshot" && message.match.alive === 1,
      3_000,
    );
    if (dead.type !== "snapshot") throw new Error("unreachable");
    expect(dead.self.stats.kills).toBe(1);
    expect(dead.self.stats.damage).toBeGreaterThan(0);
  });

  it("advances zone phases, ends the match, and returns to the lobby after results", async () => {
    await startServer(
      { seed: 123456 },
      {
        matchTuning: {
          countdownMs: 50,
          resultsMs: 250,
          zonePhases: [
            { waitMs: 50, shrinkMs: 50, fromRadius: 2200, toRadius: 800, dps: 500 },
            { waitMs: 50, shrinkMs: 50, fromRadius: 800, toRadius: 0, dps: 500 },
          ],
        },
      },
    );

    const ada = await connect();
    ada.hello("Ada");
    await ada.waitForType("welcome");
    const bob = await connect();
    bob.hello("Bob");
    await bob.waitForType("welcome");

    ada.send({ type: "start_match" });
    await ada.waitForType("match_start");
    await bob.waitForType("match_start");

    const phaseEvent = await ada.waitFor(
      (message) =>
        message.type === "events" &&
        message.events.some((event) => event.k === "zone_phase" && event.phase === 2),
      4_000,
    );
    expect(phaseEvent.type).toBe("events");

    const activeZone = await ada.waitFor(
      (message) => message.type === "snapshot" && message.zone.active,
      2_000,
    );
    expect(activeZone.type).toBe("snapshot");

    const ended = await ada.waitForType("match_end", 5_000);
    expect(ended.results).toHaveLength(2);
    expect(ended.resultsMs).toBe(250);
    expect(ended.draw).toBe(true);
    expect(ended.results.map((result) => result.placement)).toEqual([1, 1]);
    expect(ended.results.every((result) => result.placement > 0)).toBe(true);

    const resultsLobby = await ada.waitFor(
      (message) => message.type === "lobby_state" && message.matchState === "results",
      2_000,
    );
    expect(resultsLobby.type).toBe("lobby_state");

    const returned = await ada.waitFor(
      (message) => message.type === "lobby_state" && message.matchState === "lobby",
      3_000,
    );
    if (returned.type !== "lobby_state") throw new Error("unreachable");
    expect(returned.players.every((player) => player.connected)).toBe(true);
  });

  it("runs ten consecutive accelerated matches without unbounded heap growth", async () => {
    await startServer(
      { seed: 123456 },
      {
        matchTuning: {
          countdownMs: 50,
          resultsMs: 50,
          zonePhases: [
            { waitMs: 50, shrinkMs: 50, fromRadius: 2200, toRadius: 0, dps: 500 },
          ],
        },
      },
    );

    const originalStartLimit = MESSAGE_RATE_LIMITS.start_match;
    MESSAGE_RATE_LIMITS.start_match = { limit: 100, windowMs: 5_000 };
    try {
      const ada = await connect();
      ada.hello("Ada");
      await ada.waitForType("welcome");
      const bob = await connect();
      bob.hello("Bob");
      await bob.waitForType("welcome");

      const heapBefore = process.memoryUsage().heapUsed;
      for (let index = 0; index < 10; index += 1) {
        ada.drain();
        bob.drain();
        try {
          ada.send({ type: "start_match" });
          await Promise.all([
            ada.waitForType("match_start"),
            bob.waitForType("match_start"),
          ]);
          await Promise.all([
            ada.waitForType("match_end", 5_000),
            bob.waitForType("match_end", 5_000),
          ]);
          await Promise.all([
            ada.waitFor(
              (message) =>
                message.type === "lobby_state" && message.matchState === "lobby",
              3_000,
            ),
            bob.waitFor(
              (message) =>
                message.type === "lobby_state" && message.matchState === "lobby",
              3_000,
            ),
          ]);
        } catch (error) {
          throw new Error(
            `match ${index + 1} failed: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
      const health = await fetchJson<HealthResponse>("/healthz");
      expect(health.body.matchState).toBe("lobby");
      expect(health.body.tickOverruns).toBe(0);
      expect(process.memoryUsage().heapUsed - heapBefore).toBeLessThan(64 * 1024 * 1024);
    } finally {
      MESSAGE_RATE_LIMITS.start_match = originalStartLimit;
    }
  }, 30_000);

  it("spawns scaled NPCs into active matches", async () => {
    await startServer({ seed: 123456 });

    const ada = await connect();
    ada.hello("Ada");
    await ada.waitForType("welcome");
    const bob = await connect();
    bob.hello("Bob");
    await bob.waitForType("welcome");

    ada.send({ type: "start_match" });
    await ada.waitForType("match_start");
    await bob.waitForType("match_start");

    const snapshot = await ada.waitForType("snapshot", 8_000);
    expect(snapshot.match.npcs).toBeGreaterThanOrEqual(20);
    expect(snapshot.match.npcs).toBeLessThanOrEqual(40);
    for (const npc of snapshot.npcs) {
      expect(["grunt", "spitter", "brute"]).toContain(npc.k);
      expect(npc.hp).toBeGreaterThan(0);
      expect(npc.hp).toBeLessThanOrEqual(npc.mhp);
    }
  });

  it("switches dead players into spectating and validates spectator targets", async () => {
    const seed = clearSpawnSeed();
    await startServer({ seed });

    const ada = await connect();
    ada.hello("Ada");
    const welcomeAda = await ada.waitForType("welcome");
    const bob = await connect();
    bob.hello("Bob");
    const welcomeBob = await bob.waitForType("welcome");
    const charlie = await connect();
    charlie.hello("Charlie");
    await charlie.waitForType("welcome");

    ada.send({ type: "start_match" });
    await ada.waitForType("match_start");
    await bob.waitForType("match_start");
    await charlie.waitForType("match_start");

    const first = await ada.waitForType("snapshot", 8_000);
    const target = first.players.find((player) => player.id === welcomeBob.playerId);
    if (!target) throw new Error("Missing duel target");

    await new Promise((resolve) => setTimeout(resolve, 2_100));
    const aim = Math.atan2(target.y - first.self.y, target.x - first.self.x);
    let seq = 0;
    for (let index = 0; index < 28; index += 1) {
      seq += 1;
      ada.send({
        type: "input",
        seq,
        clientTick: seq,
        moveX: 0,
        moveY: 0,
        aim,
        buttons: index % 2 === 0 ? 1 : 0,
        actions: [],
      });
      await new Promise((resolve) => setTimeout(resolve, 120));
    }

    const dead = await bob.waitFor(
      (message) => message.type === "snapshot" && !message.self.alive,
      4_000,
    );
    if (dead.type !== "snapshot") throw new Error("unreachable");
    expect(dead.self.place).toBe(3);
    expect(dead.self.spectating).toBe(welcomeAda.playerId);
    expect(dead.self.weapons).toEqual([null, null]);
    expect(dead.self.cons).toBeNull();

    bob.send({ type: "spectate", targetId: welcomeAda.playerId });
    const switched = await bob.waitFor(
      (message) =>
        message.type === "snapshot" &&
        message.self.spectating === welcomeAda.playerId,
      3_000,
    );
    expect(switched.type).toBe("snapshot");

    bob.send({ type: "spectate", targetId: welcomeBob.playerId });
    const invalid = await bob.waitForType("error", 2_000);
    expect(invalid.code).toBe("WRONG_STATE");
  });

  it("filters distant players out of snapshots", async () => {
    const seed = farSpawnSeed();
    await startServer({ seed });

    const ada = await connect();
    ada.hello("Ada");
    await ada.waitForType("welcome");
    const bob = await connect();
    bob.hello("Bob");
    await bob.waitForType("welcome");

    ada.send({ type: "start_match" });
    const start = await ada.waitForType("match_start");
    expect(start.mapHash).toBe(mapHash(generateMap(seed)));
    await bob.waitForType("match_start");

    const snapshot = await ada.waitForType("snapshot", 8_000);
    expect(snapshot.players).toHaveLength(0);
    expect(snapshot.self.alive).toBe(true);
  });
});

describe("WebSocket handshake failures", () => {
  it("requires the correct password", async () => {
    await startServer({ password: "secret" });

    const info = await fetchJson<ServerInfoResponse>("/api/info");
    expect(info.body.passwordRequired).toBe(true);

    const missing = await connect();
    missing.hello("Ada");
    const missingError = await missing.waitForType("error");
    expect(missingError.code).toBe("PASSWORD_REQUIRED");
    expect(missingError.fatal).toBe(true);
    expect((await missing.waitForClose()).code).toBe(4002);

    const wrong = await connect();
    wrong.hello("Bob", { password: "wrong" });
    expect((await wrong.waitForType("error")).code).toBe("INVALID_PASSWORD");
    expect((await wrong.waitForClose()).code).toBe(4002);

    const correct = await connect();
    correct.hello("Cid", { password: "secret" });
    const welcome = await correct.waitForType("welcome");
    expect(welcome.playerId).toBeTypeOf("number");
  });

  it("rejects protocol mismatches, invalid names, and expired sessions", async () => {
    await startServer();

    const mismatch = await connect();
    mismatch.hello("Ada", { protocol: PROTOCOL_VERSION + 1 });
    expect((await mismatch.waitForType("error")).code).toBe("PROTOCOL_MISMATCH");
    expect((await mismatch.waitForClose()).code).toBe(4000);

    const invalidName = await connect();
    invalidName.hello("A");
    expect((await invalidName.waitForType("error")).code).toBe("INVALID_NAME");
    expect((await invalidName.waitForClose()).code).toBe(4009);

    const expired = await connect();
    expired.hello("Ada", { sessionToken: "expired-token" });
    expect((await expired.waitForType("error")).code).toBe("SESSION_EXPIRED");
    expect((await expired.waitForClose()).code).toBe(4006);
  });

  it("rejects the server when full", async () => {
    await startServer({ maxPlayers: 2 });

    const ada = await connect();
    ada.hello("Ada");
    await ada.waitForType("welcome");

    const bob = await connect();
    bob.hello("Bob");
    await bob.waitForType("welcome");

    const cid = await connect();
    cid.hello("Cid");
    expect((await cid.waitForType("error")).code).toBe("SERVER_FULL");
    expect((await cid.waitForClose()).code).toBe(4001);
  });

  it("rejects disallowed origins", async () => {
    await startServer({ allowedOrigins: [] });

    const rejected = await connect("http://evil.example");
    expect((await rejected.waitForType("error")).code).toBe("ORIGIN_REJECTED");
    expect((await rejected.waitForClose()).code).toBe(4008);
  });

  it("resumes a session and closes the replaced socket", async () => {
    await startServer();

    const first = await connect();
    first.hello("Ada");
    const firstWelcome = await first.waitForType("welcome");

    const second = await connect();
    second.hello("Ada", { sessionToken: firstWelcome.sessionToken });
    const secondWelcome = await second.waitForType("welcome");
    expect(secondWelcome.resumed).toBe(true);
    expect(secondWelcome.playerId).toBe(firstWelcome.playerId);

    expect((await first.waitForClose()).code).toBe(4004);

    const lobby = await second.waitForType("lobby_state");
    expect(lobby.players).toHaveLength(1);
    expect(lobby.hostId).toBe(firstWelcome.playerId);
  });
});
