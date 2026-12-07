# Battle Rogueyale

**Battle Rogueyale** is a top-down 2D battle royale with run-based roguelike progression, playable entirely in the browser. One self-hosted server process serves both the game client and the realtime WebSocket, so friends join by opening a direct IP or tunnel URL — no accounts, no matchmaking service, no separate client install.

> **Status:** v0.1.0 released; M0–M5 are implemented and release validation is recorded in [`RELEASE.md`](RELEASE.md). The current working tree adds post-release server-managed bots so a single host can play a full last-player-standing match; the host controls the bot count from the web lobby or via `--bots`. Players can self-host, join a lobby, fight through a complete match with loot, NPCs, abilities, a five-phase zone, spectator mode, results, and rematch. The canonical game design is [`docs/SPEC.md`](docs/SPEC.md). This README is the entry point and quick start.

## Design pillars

- **Drop-in self-hosting.** `npm start` prints a join URL. Open it on the LAN, forward the port, or expose it through a single-port tunnel such as Cloudflare Tunnel, ngrok, or VS Code port forwarding.
- **One port, one origin.** The server serves the built client and upgrades the same origin to WebSocket. HTTPS tunnels automatically become WSS with no mixed-content or CORS setup.
- **Server-authoritative fairness.** Clients send inputs only; the server owns movement, combat, loot, NPCs, and the zone.
- **Readable top-down combat.** Twin-stick movement and aiming, short time-to-kill, clear rarity and loot language.
- **Run-based roguelike.** NPCs scale with the shrinking zone and drop powerups that build a temporary ability loadout. Nothing persists between matches.
- **Small and self-contained.** 16-player free-for-all, one lobby and one active match per server, in-memory state, no database.

## Documentation

| Document | Contents |
| --- | --- |
| [`docs/SPEC.md`](docs/SPEC.md) | Product and game design: match flow, map, combat, loot, NPCs, abilities, zone, UI, requirements, acceptance criteria |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | System architecture: monorepo, server/client/shared modules, netcode, single-port hosting, security, performance, testing |
| [`docs/PROTOCOL.md`](docs/PROTOCOL.md) | WebSocket protocol v1: handshake, lobby, input, snapshots, events, errors, reconnects, limits |
| [`docs/ROADMAP.md`](docs/ROADMAP.md) | Milestones M0–M5 with deliverables, acceptance gates, and post-v1 backlog |
| [`RELEASE.md`](RELEASE.md) | v0.1.0 validation results, measurements, and release checklist |
| [`BRAINSTORM.MD`](BRAINSTORM.MD) | Original Spanish design brainstorm (source material; the spec supersedes it where they differ) |

## Stack

- **Monorepo:** npm workspaces + TypeScript (strict)
- **Server:** Node.js 22+ LTS, Fastify 5, `@fastify/static`, `@fastify/websocket`
- **Client:** Vite 7, Phaser 3 (Canvas renderer), DOM/CSS overlay UI
- **Shared:** protocol schemas, constants, validation helpers
- **Tests:** Vitest unit/integration tests; Playwright Chromium/Firefox/WebKit E2E; Firefox WebDriver BiDi smoke
- **Packaging:** multi-stage Dockerfile, single exposed port (default `8080`)

## What works today

- One-command local development with the server and Vite client running together.
- Built client and WebSocket served from one origin and one port.
- Name entry, optional server password, join/leave, live roster, host marker, host migration, rename, invite-link copy, and reconnect-with-grace UX.
- Host-started matches with a shared seed, map-hash verification, countdown cancellation, results, and rematch.
- Server-managed bot players for solo and mixed lobbies: host-configurable count in the web lobby, `--bots` / `BRR_BOTS` defaults, normal spawns/loot/combat/zone behavior, bot labels in scoreboards/results, and last-player-standing wins.
- Deterministic 3200×3200 arena with POIs, cover, crates, loot spawns, and proximity-filtered snapshots.
- Server-authoritative 30 Hz movement and combat: six weapons, five rarities, armor/overshield, projectile and melee collision, reload/swap state, and crate destruction. Melee is always available on `F` and does not consume a weapon slot.
- Loot and inventory: floor/crate/NPC/death drops, two gun slots plus a separate melee tier, ammo reserves, armor plates, three channeled consumables, rarity beams, pickup prompts, and 2-second drop locks. Picking a better copy of an equipped weapon replaces it and drops the old one.
- PvE: Grunt, Spitter, and Brute archetypes with scaling health/damage, patrol/chase/attack behavior, cap/respawn rules, zone despawn, and weapon/consumable/powerup drops.
- Roguelike abilities: Blink, Heal, Shield, Shockwave, Shield Regen, Swift, Overclock, and Fast Hands, with level-2 upgrades and HUD feedback.
- Five-phase shrinking zone with interpolation, escalating damage, next-circle rendering, phase HUD, and outside-zone warning. The zone stays inactive during the opening wait so spawns are safe.
- Spectator mode with target following/cycling/click selection, results with placement/kills/NPC kills/damage/survival, and automatic return to lobby.
- Lobby and match chat with sanitization and rate limits; scoreboard on `Tab`.
- Client polish: health/shield bars, centered loadout with key hints, crate health bars, visible vision radius with smooth entity fade, wall-clipped tracers, on-character consumable progress, kill feed, damage numbers, hit flash, zone/NPC/projectile visuals, ability VFX, synthesized Web Audio SFX, responsive layout, and color-independent loot shapes.
- Settings menu for volume, mute, reduced motion, FPS overlay, and screen shake. Preferences persist in local storage.
- M1/M3 hardening: map-tamper abort, impossible-input clamp, interest filtering, active-match reconnect grace, 16-client snapshot coverage, full-match lifecycle tests, and `?lag=100` / `?debug=1` diagnostics.
- `/healthz` and `/api/info`, tick-overrun reporting, security headers/CSP, origin allowlist, optional password, rate limits, and graceful shutdown.
- Docker image runs as non-root with a healthcheck and serves the built client on port `8080`.
- Release validation: 10-minute 16-client soak, LAN and Cloudflare Tunnel browser sessions, three-browser E2E, resize/tab-visibility checks, and measured tick/bandwidth/memory budgets.

Controls: **WASD / arrow keys** move, **mouse** aims, **left mouse** fires, **mouse wheel** or **1/2** swaps guns, **F** swings the always-ready melee, **R** reloads, **E** or **right mouse** interacts, **Q** activates an ability, **3** uses a consumable, **Tab** shows scores, **Enter** focuses match chat, **A/D** cycles spectator targets (or click a player). **Esc** closes an open overlay where available.

For latency testing, append `?lag=100` to add 100 ms in each direction. Append `?debug=1` for the scene debug hook and FPS overlay.

## Quick start

```bash
npm install
npm run build
npm start -- --host 0.0.0.0 --port 8080
```

The server prints:

```
Local:  http://localhost:8080
LAN:    http://192.168.1.42:8080
```

The default `--bots 3` fills empty slots so a solo host can start immediately. Set `--bots 0` for human-only matches, or change the count in the lobby as the host.

Open the LAN URL on another device on the same network, or expose the same port through a tunnel:

```bash
# Cloudflare quick tunnel
cloudflared tunnel --url http://localhost:8080

# ngrok
ngrok http 8080

# VS Code Live Share: Ports panel -> forward 8080 -> set visibility to Public -> copy URL
```

For development, run the shared watcher, server, and Vite client together:

```bash
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api`, `/healthz`, and `/ws` to the game server on `8080`, preserving the browser origin for the server's same-origin check.

Useful checks:

```bash
npm test
npm run typecheck
npm run build
```

Load harness (use `127.0.0.1` so each local client uses a distinct loopback source address):

```bash
npm start -- --host 127.0.0.1 --port 8080
npm run load-test -- --url http://127.0.0.1:8080 --clients 16 --seconds 600
```

The harness starts a match, drives 30 Hz inputs, automatically rematches, reports snapshots and traffic per client, and reads `/healthz` at the end. Use `--seconds 600` for the ten-minute soak and `--probe-full` to verify the 17th connection is rejected with `SERVER_FULL`.

Cross-browser E2E (Playwright; the script starts its own fixed-seed server):

```bash
npx playwright install chromium firefox webkit
npm run e2e:browsers
```

On Linux distributions that differ from Playwright's supported Ubuntu builds, install the browser dependencies with `npx playwright install-deps`, or provide the missing libraries and set `PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1`.

Browser smoke test (fixed seed, headless Firefox with WebDriver BiDi):

```bash
npm start -- --host 127.0.0.1 --port 8080 --seed 1
MOZ_HEADLESS=1 firefox --headless --remote-debugging-port 9222 \
  --profile /tmp/brr-firefox-e2e about:blank
npm run e2e
```

The BiDi script opens two tabs, checks settings persistence, lobby/match chat, movement, combat, HUD, and the results overlay, and fails on browser runtime errors. `BRR_E2E_URL` and `BRR_BIDI_URL` override the defaults. The Playwright suite covers Chromium, Firefox, and WebKit, 2560×1440/1920×1080/960×540 resize behavior, and background-tab resume.

## Release validation

Measured on the release machine (CachyOS, Node 26.14, 16 headless clients, local loopback):

| Check | Result |
| --- | --- |
| Tests / build | 87 Vitest tests, typecheck, production build |
| Browsers | Chromium 159, Firefox 159, WebKit 27.2 |
| 10-minute soak | 15.0 snapshots/client/s while active, 0 tick overruns |
| Tick time | p95 0.48 ms, max 1.93 ms |
| Server memory | 91.7 MB cold → 111.8 MB after 10 min, 129.7 MB peak |
| Downstream | 46.7 KB/s per client averaged, about 54 KB/s active; 0.73 MB/s server total |
| Tunnel | Cloudflare HTTPS/WSS browser match, 23 ms ping in test |
| Initial payload | 0.35 MiB gzip |

The post-v0.1.0 bot addition is covered by 93 Vitest tests plus Chromium/Firefox/WebKit browser E2E; the release measurements above predate bots and have not been re-baselined as a tagged release.

See [`RELEASE.md`](RELEASE.md) for the full checklist and environment-gated items.

## Docker

```bash
docker build -t brr .
docker run --rm -p 8080:8080 \
  -e BRR_SERVER_NAME="Friday Night" \
  -e BRR_PASSWORD=secret \
  brr
```

Open `http://localhost:8080`. The runtime image installs only server/shared production dependencies, runs as the non-root `node` user, and includes a `/healthz` container healthcheck. The multi-stage build produces the client bundle first.

### Tunnel troubleshooting

| Symptom | Check |
| --- | --- |
| Page loads but WebSocket fails | Ensure the tunnel forwards WebSocket upgrades on the same port; do not mix an HTTPS page with `ws://`. |
| 403 / connection rejected | The browser origin must match the served host, or the host must be listed in `--allowed-origins`. |
| Assets load from an old build | Rebuild the client and restart the server; use a hard refresh if a service worker or proxy cached assets. |
| LAN works but internet join does not | Forward the single HTTP port (not a separate WebSocket port) and confirm the tunnel URL uses `https://`. |
| Password prompt loops | Verify `BRR_PASSWORD` is set on the server process; trailing whitespace counts. |

Exposing a server publicly without a password is not recommended. Use `--password`, keep the host patched, and place public tunnels behind provider access controls when possible.

## Configuration

Common flags and environment variables:

| Flag | Environment | Default |
| --- | --- | --- |
| `--host` | `BRR_HOST` | `0.0.0.0` |
| `--port` | `BRR_PORT` | `8080` |
| `--name` | `BRR_SERVER_NAME` | `Rogueyale Server` |
| `--max-players` | `BRR_MAX_PLAYERS` | `16` |
| `--min-players` | `BRR_MIN_PLAYERS` | `2` |
| `--bots` | `BRR_BOTS` | `3` (capped to `maxPlayers - 1`) |
| `--password` | `BRR_PASSWORD` | off |
| `--seed` | `BRR_SEED` | random |
| `--log-level` | `BRR_LOG_LEVEL` | `info` |
| `--allowed-origins` | `BRR_ALLOWED_ORIGINS` | same-origin |
| `--client-dir` | `BRR_CLIENT_DIR` | `apps/client/dist` |

Run `npm start -- --help` for the full list. A server exposed beyond loopback without a password prints a warning.

## Core defaults

| Setting | Default |
| --- | --- |
| Participants per match | 16 including bots (configurable up to 32; 16 is the performance target) |
| Bots | 3 selected by default; host can set 0–`maxPlayers - 1` in the web lobby |
| Mode | Solo free-for-all, last player standing |
| Server tick / snapshots | 30 Hz / 15 Hz |
| World | 3200 × 3200 units, seeded procedural map |
| Match length | ~10 minutes including zone phases |
| Accounts / persistence | None; ephemeral in-memory matches |
| Port | 8080 |
| Password | Optional, off by default |

## Scope boundaries (v1)

Included: direct-IP joining, lobby and rematch, server-authoritative PvP, shrinking zone, rarity loot, three NPC archetypes, four active and four passive abilities, spectator mode, results, optional password, Docker and tunnel hosting, and server-managed bots with host lobby controls.

Deferred: accounts, meta-progression, matchmaking, multiple concurrent matches, teams, smarter/team-aware bots, mobile/touch, Z-axis verticality, replays, binary/delta protocol, built-in TLS.

## License

Not chosen yet.
