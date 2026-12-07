import WebSocket from "ws";

const baseUrl = process.env.BRR_E2E_URL ?? "http://127.0.0.1:8080";
const bidiUrl = process.env.BRR_BIDI_URL ?? "ws://127.0.0.1:9222/session";
const socket = new WebSocket(bidiUrl);
const pending = new Map();
const logs = [];
let nextId = 0;

function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
}

socket.on("message", (data) => {
  const message = JSON.parse(data.toString());
  if (message.id && pending.has(message.id)) {
    const waiter = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) waiter.reject(new Error(`${message.error}: ${message.message ?? ""}`));
    else waiter.resolve(message.result);
    return;
  }
  if (message.method === "log.entryAdded") logs.push(message.params);
});

function popRemote(value) {
  if (!value || typeof value !== "object") return value;
  switch (value.type) {
    case "undefined":
      return undefined;
    case "null":
      return null;
    case "string":
    case "boolean":
      return value.value;
    case "number":
      return Number(value.value);
    case "array":
      return (value.value ?? []).map(popRemote);
    case "object":
      return Object.fromEntries((value.value ?? []).map(([key, inner]) => [key, popRemote(inner)]));
    default:
      return value.value;
  }
}

async function evaluate(context, expression, awaitPromise = true) {
  const result = await send("script.evaluate", {
    expression,
    target: { context },
    awaitPromise,
    resultOwnership: "none",
  });
  if (result.type !== "success") throw new Error(JSON.stringify(result));
  return popRemote(result.result);
}

async function waitFor(context, expression, timeoutMs = 10_000, label = expression) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    last = await evaluate(context, expression, true);
    if (last) return last;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out waiting for ${label}; last=${JSON.stringify(last)}`);
}

async function createTab(url) {
  const tab = await send("browsingContext.create", { type: "tab" });
  await send("browsingContext.navigate", { context: tab.context, url, wait: "complete" });
  await waitFor(tab.context, 'document.readyState === "complete"');
  return tab.context;
}

async function click(context, selector) {
  await evaluate(
    context,
    `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) throw new Error('missing ${selector}'); el.click(); return true; })()`,
  );
}

async function join(context, name) {
  await waitFor(context, 'Boolean(document.querySelector("#name-input"))');
  await evaluate(
    context,
    `(() => {
      const input = document.querySelector('#name-input');
      input.value = ${JSON.stringify(name)};
      input.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#join-button').click();
      return true;
    })()`,
  );
  await waitFor(
    context,
    '!document.querySelector("#lobby-screen").classList.contains("hidden")',
    10_000,
    `${name} lobby`,
  );
}

async function setInput(context, selector, value) {
  await evaluate(
    context,
    `(() => {
      const input = document.querySelector(${JSON.stringify(selector)});
      input.value = ${JSON.stringify(value)};
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`,
  );
}

async function submitChat(context, selector, text) {
  await setInput(context, selector, text);
  await evaluate(
    context,
    `(() => {
      const form = document.querySelector(${JSON.stringify(selector)}).form;
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      return true;
    })()`,
  );
}

async function main() {
  await new Promise((resolve, reject) => {
    socket.once("open", resolve);
    socket.once("error", reject);
  });
  await send("session.new", { capabilities: {} });
  await send("session.subscribe", { events: ["log.entryAdded"] });

  const host = await createTab(`${baseUrl}/?debug=1`);
  const guest = await createTab(`${baseUrl}/?debug=1`);

  await join(host, "Ada");
  await join(guest, "Bob");

  await click(host, ".settings-menu summary");
  await click(host, "#settings-motion");
  await waitFor(host, 'document.documentElement.classList.contains("reduce-motion")', 3_000, "reduced motion");
  await click(host, "#settings-fps");
  await waitFor(host, 'localStorage.getItem("brr.showFps") === "1"', 3_000, "fps preference");
  await click(host, "#settings-shake");
  await waitFor(host, 'localStorage.getItem("brr.screenShake") === "0"', 3_000, "shake preference");
  await click(host, ".settings-menu summary");

  await submitChat(host, "#lobby-chat-input", "lobby hello");
  await waitFor(
    guest,
    'document.querySelector("#lobby-chat-log")?.textContent.includes("lobby hello")',
    5_000,
    "lobby chat",
  );

  await waitFor(host, '!document.querySelector("#bot-count").disabled', 5_000, "host bot control");
  await evaluate(
    host,
    `(() => {
      const input = document.querySelector("#bot-count");
      input.value = "0";
      input.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    })()`,
  );
  await waitFor(
    host,
    'document.querySelector("#bot-hint")?.textContent.includes("0/15 selected")',
    5_000,
    "bots disabled",
  );
  await waitFor(host, '!document.querySelector("#start-button").disabled', 5_000, "start enabled");
  await click(host, "#start-button");

  await waitFor(host, '!document.querySelector("#game-screen").classList.contains("hidden")', 10_000, "host game");
  await waitFor(guest, '!document.querySelector("#game-screen").classList.contains("hidden")', 10_000, "guest game");
  await waitFor(host, "Boolean(window.__brrDebug?.scene?.snapshot)", 10_000, "host snapshot");
  await waitFor(guest, "Boolean(window.__brrDebug?.scene?.snapshot)", 10_000, "guest snapshot");
  await waitFor(
    host,
    "window.__brrDebug.scene.snapshot.match.elapsedMs > 1200",
    10_000,
    "active match",
  );

  await submitChat(host, "#game-chat-input", "match hello");
  await waitFor(
    guest,
    'document.querySelector("#game-chat-log")?.textContent.includes("match hello")',
    5_000,
    "match chat",
  );

  const before = await evaluate(
    host,
    "({ x: window.__brrDebug.scene.snapshot.self.x, y: window.__brrDebug.scene.snapshot.self.y })",
  );

  await send("browsingContext.activate", { context: host });
  await send("input.performActions", {
    context: host,
    actions: [
      {
        type: "key",
        id: "keyboard",
        actions: [
          { type: "keyDown", value: "w" },
          { type: "pause", duration: 700 },
          { type: "keyUp", value: "w" },
        ],
      },
    ],
  });
  await send("input.releaseActions", { context: host });
  await new Promise((resolve) => setTimeout(resolve, 900));

  const after = await evaluate(
    host,
    "({ x: window.__brrDebug.scene.snapshot.self.x, y: window.__brrDebug.scene.snapshot.self.y })",
  );
  const moved = Math.hypot(after.x - before.x, after.y - before.y);
  console.log("moved", moved.toFixed(1));
  if (moved < 20) throw new Error("Movement did not register");

  const aim = await evaluate(
    host,
    `(() => {
      const scene = window.__brrDebug.scene;
      const snapshot = scene.snapshot;
      const target = snapshot.players.find((player) => player.id === 2);
      if (!target) return null;
      const camera = scene.cameras.main;
      const zoom = camera.zoom;
      return {
        x: (target.x - camera.worldView.x) * zoom,
        y: (target.y - camera.worldView.y) * zoom,
        width: window.innerWidth,
        height: window.innerHeight,
      };
    })()`,
  );
  if (!aim) throw new Error("Guest is outside interest radius");

  const x = Math.max(2, Math.min(aim.width - 2, Math.round(aim.x)));
  const y = Math.max(2, Math.min(aim.height - 2, Math.round(aim.y)));
  const pointerActions = [{ type: "pointerMove", x, y, origin: "viewport" }];
  for (let index = 0; index < 36; index += 1) {
    pointerActions.push({ type: "pointerDown", button: 0 });
    pointerActions.push({ type: "pause", duration: 60 });
    pointerActions.push({ type: "pointerUp", button: 0 });
    pointerActions.push({ type: "pause", duration: 170 });
  }
  await send("input.performActions", {
    context: host,
    actions: [
      {
        type: "pointer",
        id: "mouse",
        parameters: { pointerType: "mouse" },
        actions: pointerActions,
      },
    ],
  });
  await send("input.releaseActions", { context: host });

  const guestHit = await waitFor(
    guest,
    "window.__brrDebug.scene.snapshot.self.hp < 100 || !window.__brrDebug.scene.snapshot.self.alive",
    8_000,
    "guest damage",
  );
  const hostStats = await evaluate(host, "({ ...window.__brrDebug.scene.snapshot.self.stats })");
  const ping = await evaluate(host, 'document.querySelector("#game-ping").textContent');
  if (hostStats.damage <= 0) throw new Error("No authoritative damage recorded");
  if (ping === "-- ms") throw new Error("Latency HUD did not update");

  const resultsVisible = await evaluate(
    host,
    '!document.querySelector("#game-results").classList.contains("hidden")',
  );
  if (resultsVisible) {
    const title = await evaluate(host, 'document.querySelector("#game-results-title").textContent');
    console.log("results", title);
  } else {
    console.log("guest still alive", await evaluate(guest, "window.__brrDebug.scene.snapshot.self.hp"));
  }

  const errors = logs.filter(
    (entry) => entry.level === "error" && /uncaught|exception|game|combat/i.test(entry.text ?? ""),
  );
  if (errors.length > 0) throw new Error(`Console errors: ${JSON.stringify(errors)}`);

  console.log("E2E BiDi OK", { guestHit, hostStats, ping, resultsVisible });
  socket.close();
}

main().catch((error) => {
  console.error(error);
  socket.close();
  process.exitCode = 1;
});
