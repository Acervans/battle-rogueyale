import { spawn } from "node:child_process";
import net from "node:net";
import { chromium, firefox, webkit } from "playwright";

const browserTypes = {
  chromium,
  firefox,
  webkit,
};
const selected = (process.env.BRR_BROWSERS ?? "chromium,firefox,webkit")
  .split(",")
  .map((name) => name.trim())
  .filter(Boolean);
const password = "test-password";
const timeoutMs = 15_000;

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

async function waitForServer(url) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${url}/healthz`);
      if (response.ok) return;
    } catch {
      // Retry until the process starts listening.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Server did not become ready");
}

async function waitForPage(page, expression, label = expression, timeout = timeoutMs) {
  try {
    await page.waitForFunction(expression, undefined, { timeout });
  } catch {
    throw new Error(`Timed out waiting for ${label}`);
  }
}

async function join(page, name) {
  await page.goto(page.__baseUrl, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#name-input");
  await page.waitForFunction(
    () => !document.querySelector("#password-field").classList.contains("hidden"),
    undefined,
    { timeout: timeoutMs },
  );
  await page.fill("#name-input", name);
  await page.fill("#password-input", password);
  await page.click("#join-button");
  await page.waitForFunction(
    () =>
      !document.querySelector("#lobby-screen").classList.contains("hidden") ||
      Boolean(document.querySelector("#join-error")?.textContent?.trim()),
    undefined,
    { timeout: timeoutMs },
  );
  const error = await page.locator("#join-error").textContent();
  if (error?.trim()) throw new Error(`${name} join failed: ${error.trim()}`);
}

async function submitChat(page, selector, text) {
  await page.fill(selector, text);
  await page.evaluate((target) => {
    document.querySelector(target).form.requestSubmit();
  }, selector);
}

async function runBrowser(name) {
  const browserType = browserTypes[name];
  if (!browserType) throw new Error(`Unknown browser ${name}`);
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const server = spawn(
    process.execPath,
    ["apps/server/dist/index.js", "--host", "127.0.0.1", "--port", String(port), "--seed", "1", "--password", password, "--bots", "0", "--log-level", "warn"],
    { cwd: process.cwd(), stdio: ["ignore", "pipe", "pipe"] },
  );
  let serverOutput = "";
  server.stdout.on("data", (data) => {
    serverOutput += data.toString();
  });
  server.stderr.on("data", (data) => {
    serverOutput += data.toString();
  });

  let browser;
  try {
    await waitForServer(baseUrl);
    browser = await browserType.launch({ headless: true });
    const hostContext = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    const guestContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const host = await hostContext.newPage();
    const guest = await guestContext.newPage();
    const errors = [];
    for (const page of [host, guest]) {
      page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(`console: ${message.text()}`);
      });
    }
    host.__baseUrl = `${baseUrl}/?debug=1`;
    guest.__baseUrl = `${baseUrl}/?debug=1`;

    await join(host, "Ada");
    await join(guest, "Bob");

    await host.click(".settings-menu summary");
    await host.click("#settings-motion");
    await host.click("#settings-fps");
    await host.click("#settings-shake");
    await host.evaluate(() => {
      const slider = document.querySelector("#settings-volume");
      slider.value = "0.4";
      slider.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await waitForPage(host, () => localStorage.getItem("brr.reducedMotion") === "1", "settings persistence");

    await submitChat(host, "#lobby-chat-input", "lobby hello");
    await waitForPage(
      guest,
      () => document.querySelector("#lobby-chat-log")?.textContent.includes("lobby hello"),
      "lobby chat",
    );

    if (!(await guest.locator("#bot-count").isDisabled())) {
      throw new Error("Non-host bot control should be disabled");
    }
    await host.click("#bot-plus");
    await waitForPage(
      host,
      () => document.querySelector("#bot-hint")?.textContent.includes("1/15 selected"),
      "host bot control",
    );
    await host.click("#bot-minus");
    await waitForPage(
      host,
      () => document.querySelector("#bot-hint")?.textContent.includes("0/15 selected"),
      "host bot reset",
    );

    await host.waitForSelector("#start-button:not([disabled])");
    await host.click("#start-button");
    await waitForPage(
      host,
      () => !document.querySelector("#game-screen").classList.contains("hidden"),
      "host game",
    );
    await waitForPage(
      guest,
      () => !document.querySelector("#game-screen").classList.contains("hidden"),
      "guest game",
    );
    await waitForPage(
      host,
      () => window.__brrDebug?.scene?.snapshot?.match?.elapsedMs > 1200,
      "active match",
    );

    await submitChat(host, "#game-chat-input", "match hello");
    await waitForPage(
      guest,
      () => document.querySelector("#game-chat-log")?.textContent.includes("match hello"),
      "match chat",
    );

    const before = await host.evaluate(() => ({
      x: window.__brrDebug.scene.snapshot.self.x,
      y: window.__brrDebug.scene.snapshot.self.y,
    }));
    await host.evaluate(() => document.activeElement?.blur());
    let moved = 0;
    for (const key of ["w", "d", "s", "a"]) {
      await host.keyboard.down(key);
      await host.waitForTimeout(550);
      await host.keyboard.up(key);
      await host.waitForTimeout(500);
      const current = await host.evaluate(() => ({
        x: window.__brrDebug.scene.snapshot.self.x,
        y: window.__brrDebug.scene.snapshot.self.y,
      }));
      moved = Math.max(moved, Math.hypot(current.x - before.x, current.y - before.y));
    }
    if (moved < 10) throw new Error(`Movement did not register (${moved.toFixed(1)})`);

    const layout = [];
    for (const [width, height] of [
      [2560, 1440],
      [960, 540],
      [1920, 1080],
    ]) {
      await host.setViewportSize({ width, height });
      await host.waitForTimeout(350);
      const state = await host.evaluate(() => {
        const canvas = document.querySelector("#game-canvas canvas");
        return {
          width: window.innerWidth,
          height: window.innerHeight,
          canvasWidth: canvas?.clientWidth ?? 0,
          canvasHeight: canvas?.clientHeight ?? 0,
          overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
        };
      });
      if (
        state.width !== width ||
        state.height !== height ||
        state.canvasWidth < 1 ||
        state.canvasHeight < 1 ||
        state.overflow
      ) {
        throw new Error(`Layout failed at ${width}x${height}: ${JSON.stringify(state)}`);
      }
      layout.push(`${width}x${height}`);
    }

    const elapsedBefore = await host.evaluate(
      () => window.__brrDebug.scene.snapshot.match.elapsedMs,
    );
    await guest.bringToFront();
    await host.waitForTimeout(1_500);
    await host.bringToFront();
    try {
      await host.waitForFunction(
        (before) => window.__brrDebug.scene.snapshot.match.elapsedMs > before,
        elapsedBefore,
        { timeout: 5_000 },
      );
    } catch {
      const elapsedAfter = await host.evaluate(
        () => window.__brrDebug.scene.snapshot.match.elapsedMs,
      );
      throw new Error(
        `Background tab did not resume updates (${elapsedBefore} -> ${elapsedAfter})`,
      );
    }

    const aim = await host.evaluate(() => {
      const scene = window.__brrDebug.scene;
      const target = scene.snapshot.players.find((player) => player.id === 2);
      if (!target) return null;
      const camera = scene.cameras.main;
      return {
        x: (target.x - camera.worldView.x) * camera.zoom,
        y: (target.y - camera.worldView.y) * camera.zoom,
        width: window.innerWidth,
        height: window.innerHeight,
      };
    });
    if (!aim) throw new Error("Guest is outside interest radius");
    const x = Math.max(2, Math.min(aim.width - 2, Math.round(aim.x)));
    const y = Math.max(2, Math.min(aim.height - 2, Math.round(aim.y)));
    await host.mouse.move(x, y);
    for (let index = 0; index < 36; index += 1) {
      await host.mouse.down();
      await host.waitForTimeout(60);
      await host.mouse.up();
      await host.waitForTimeout(170);
    }

    await waitForPage(
      guest,
      () =>
        window.__brrDebug.scene.snapshot.self.hp < 100 ||
        !window.__brrDebug.scene.snapshot.self.alive,
      "guest damage",
      8_000,
    );
    const stats = await host.evaluate(() => ({ ...window.__brrDebug.scene.snapshot.self.stats }));
    const ping = await host.locator("#game-ping").textContent();
    if (stats.damage <= 0) throw new Error("No authoritative damage recorded");
    if (ping === "-- ms") throw new Error("Latency HUD did not update");

    const heap = await host.evaluate(
      () => performance.memory?.usedJSHeapSize ?? null,
    );

    const actionableErrors = errors.filter(
      (entry) => !/WebGL|GPU stall|Failed to load resource.*favicon/i.test(entry),
    );
    if (actionableErrors.length > 0) throw new Error(`Console errors: ${actionableErrors.join(" | ")}`);

    console.log(`${name}: ok`, {
      moved: moved.toFixed(1),
      damage: stats.damage,
      ping,
      layout: layout.join(","),
      heapMiB: heap === null ? null : Number((heap / 1_048_576).toFixed(1)),
    });
    await hostContext.close();
    await guestContext.close();
  } catch (error) {
    const tail = serverOutput.split("\n").filter(Boolean).slice(-8).join(" | ");
    throw new Error(`${name}: ${error instanceof Error ? error.message : String(error)}${tail ? `\nserver: ${tail}` : ""}`);
  } finally {
    await browser?.close();
    if (!server.killed) {
      server.kill("SIGTERM");
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 2_000);
        server.once("exit", () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }
}

async function main() {
  const failures = [];
  for (const name of selected) {
    try {
      await runBrowser(name);
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error));
      console.error(error instanceof Error ? error.message : error);
    }
  }
  if (failures.length > 0) {
    console.error(`Browser E2E failures: ${failures.length}`);
    process.exitCode = 1;
    return;
  }
  console.log("Browser E2E OK", selected.join(", "));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
