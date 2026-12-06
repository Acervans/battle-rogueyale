import WebSocket from "ws";

const args = new Map();
for (let index = 2; index < process.argv.length; index += 1) {
  const value = process.argv[index];
  if (!value?.startsWith("--")) continue;
  const [key, inline] = value.slice(2).split("=");
  const next = inline ?? process.argv[index + 1];
  if (inline === undefined && next && !next.startsWith("--")) index += 1;
  args.set(key, inline ?? next ?? "true");
}

const base = args.get("url") ?? "http://127.0.0.1:8080";
const connections = Number.parseInt(args.get("clients") ?? "16", 10);
const seconds = Number.parseInt(args.get("seconds") ?? "60", 10);
const password = args.get("password");
const autoRematch = args.get("rematch") !== "false";
const probeFull = args.has("probe-full");
const wsUrl = new URL("/ws", base);
wsUrl.protocol = wsUrl.protocol === "https:" ? "wss:" : "ws:";

const clients = [];
const activeWaiters = [];
let running = false;
let startedOnce = false;
let snapshotMessages = 0;
let events = 0;
let failed = 0;
let matches = 0;
let matchEnds = 0;
let hostId = null;
let matchStartCounted = false;
let matchEndCounted = false;
let bytesIn = 0;
let bytesOut = 0;
let lastStartAt = 0;
let lastActiveAt = 0;
let fullProbeResult = "not-run";

function connect(index, extra = false) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(wsUrl, {
      origin: new URL(base).origin,
      localAddress:
        wsUrl.hostname === "127.0.0.1" ? `127.0.0.${(index % 250) + 2}` : undefined,
    });
    const client = {
      socket,
      index,
      id: null,
      seq: 0,
      snapshots: 0,
      active: false,
      extra,
      name: extra ? "FullProbe" : `Load${index + 1}`,
      rejectedCode: null,
    };
    const timer = setTimeout(() => reject(new Error("connection timeout")), 10_000);
    socket.on("open", () => {
      socket.send(
        JSON.stringify({
          type: "hello",
          protocol: 1,
          build: "load-test",
          name: client.name,
          ...(password ? { password } : {}),
        }),
      );
    });
    socket.on("message", (data) => {
      bytesIn += data.length;
      const message = JSON.parse(data.toString());
      if (extra) {
        if (message.type === "error") client.rejectedCode = message.code;
        return;
      }
      if (message.type === "error" && message.code !== "WRONG_STATE") {
        console.error(`${client.name}: ${message.code} ${message.message}`);
      }
      if (message.type === "welcome") {
        clearTimeout(timer);
        client.id = message.playerId;
        hostId = message.lobby.hostId ?? hostId;
        clients.push(client);
        resolve(client);
      } else if (message.type === "match_start") {
        client.active = false;
        if (!matchStartCounted) {
          matches += 1;
          matchStartCounted = true;
          matchEndCounted = false;
        }
      } else if (message.type === "match_end") {
        client.active = false;
        if (!matchEndCounted) {
          matchEnds += 1;
          matchEndCounted = true;
          matchStartCounted = false;
        }
      } else if (message.type === "lobby_state") {
        hostId = message.hostId ?? hostId;
        if (
          autoRematch &&
          startedOnce &&
          message.hostId === client.id &&
          message.matchState === "lobby" &&
          Date.now() - lastStartAt > 3_000
        ) {
          lastStartAt = Date.now();
          socket.send(JSON.stringify({ type: "start_match" }));
        }
      } else if (message.type === "snapshot") {
        if (!client.active) {
          client.active = true;
          lastActiveAt = Date.now();
          activeWaiters.splice(0).forEach((resolve) => resolve());
        }
        if (running) {
          snapshotMessages += 1;
          client.snapshots += 1;
        }
      } else if (message.type === "events") {
        if (running) events += message.events.length;
      } else if (message.type === "error" && message.fatal) {
        failed += 1;
      }
    });
    socket.on("error", (error) => {
      clearTimeout(timer);
      failed += 1;
      reject(error);
    });
    socket.on("close", (code, reason) => {
      if (client.id === null) {
        clearTimeout(timer);
        if (extra) {
          resolve(client);
          return;
        }
        reject(new Error(`closed before welcome: ${code} ${reason.toString()}`));
      }
    });
  });
}

function inputPayload(client) {
  const angle = Math.random() * Math.PI * 2;
  const actions = [];
  if (Math.random() < 0.012) actions.push("interact");
  if (Math.random() < 0.008) actions.push("ability");
  if (Math.random() < 0.006) actions.push("consumable");
  if (Math.random() < 0.006) actions.push("reload");
  if (Math.random() < 0.003) actions.push(Math.random() < 0.5 ? "swap1" : "swap2");
  client.seq += 1;
  return JSON.stringify({
    type: "input",
    seq: client.seq,
    clientTick: client.seq,
    moveX: Math.cos(angle),
    moveY: Math.sin(angle),
    aim: angle,
    buttons: Math.random() < 0.3 ? 1 : 0,
    actions: actions.slice(0, 4),
  });
}

async function health() {
  try {
    const response = await fetch(new URL("/healthz", base));
    return await response.json();
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

async function main() {
  console.log(`Connecting ${connections} clients to ${wsUrl}...`);
  console.log("health before", await health());
  await Promise.all(Array.from({ length: connections }, (_, index) => connect(index)));
  await new Promise((resolve) => setTimeout(resolve, 200));
  const host = clients.find((client) => client.id === hostId) ?? clients[0];
  if (!host) throw new Error("No clients connected");
  hostId = host.id;
  if (probeFull) {
    const probe = await connect(connections + 1, true);
    setTimeout(() => probe.socket.close(), 1_000);
    await new Promise((resolve) => setTimeout(resolve, 1_200));
    fullProbeResult = probe.rejectedCode ?? "unexpected-accept";
  }
  lastStartAt = Date.now();
  host.socket.send(JSON.stringify({ type: "start_match" }));
  console.log("Connected. Waiting for the match to become active...");
  await Promise.race([
    new Promise((resolve) => activeWaiters.push(resolve)),
    new Promise((_, reject) => setTimeout(() => reject(new Error("match did not become active")), 20_000)),
  ]);
  startedOnce = true;
  running = true;
  console.log(`Active. Running for ${seconds}s; press Ctrl+C to stop.`);

  const startedAt = Date.now();

  const inputTimer = setInterval(() => {
    for (const client of clients) {
      if (!client.active) continue;
      if ((client.socket.readyState ?? WebSocket.OPEN) !== WebSocket.OPEN) continue;
      const payload = inputPayload(client);
      client.socket.send(payload);
      bytesOut += Buffer.byteLength(payload);
    }
  }, 1_000 / 30);

  const sampleTimer = setInterval(() => {
    const elapsed = (Date.now() - startedAt) / 1_000;
    const perClient = snapshotMessages / Math.max(1, clients.length) / Math.max(1, elapsed);
    const downKBps = bytesIn / 1_024 / Math.max(1, elapsed);
    console.log(
      `${elapsed.toFixed(0)}s matches=${matches} active=${clients.filter((client) => client.active).length} ` +
        `snapshots=${snapshotMessages} (${perClient.toFixed(1)}/client/s) events=${events} ` +
        `down=${downKBps.toFixed(0)} KB/s harnessRss=${(process.memoryUsage().rss / 1_048_576).toFixed(0)} MB`,
    );
  }, 10_000);

  await new Promise((resolve) => setTimeout(resolve, seconds * 1_000));
  clearInterval(inputTimer);
  clearInterval(sampleTimer);

  console.log("health after", await health());
  const elapsed = (Date.now() - startedAt) / 1_000;
  const perClient = snapshotMessages / Math.max(1, clients.length) / Math.max(1, elapsed);
  const downPerClient = bytesIn / 1_024 / Math.max(1, clients.length) / Math.max(1, elapsed);
  const upTotal = bytesOut / 1_024 / Math.max(1, elapsed);
  console.log(
    `Done: ${clients.length} clients, ${matches} matches, ${matchEnds} match ends, ` +
      `${snapshotMessages} snapshots (${perClient.toFixed(1)}/client/s), ${events} events, ` +
      `${failed} failures.`,
  );
  console.log(
    `Traffic: down ${(bytesIn / 1_048_576).toFixed(1)} MiB total, ` +
      `${downPerClient.toFixed(1)} KB/s per client; up ${upTotal.toFixed(1)} KB/s total.`,
  );
  if (probeFull) console.log(`Full-server probe: ${fullProbeResult}`);
  if (failed > 0) process.exitCode = 1;
  if (probeFull && fullProbeResult !== "SERVER_FULL") process.exitCode = 1;
  for (const client of clients) client.socket.close(1000, "load test complete");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
  for (const client of clients) client.socket.terminate();
});
