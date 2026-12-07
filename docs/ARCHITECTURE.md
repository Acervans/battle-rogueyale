# Battle Rogueyale — System Architecture

| | |
| --- | --- |
| **Status** | Implemented v0.1 |
| **Last updated** | 2026-12-05 |
| **Scope** | Implemented v1 architecture |
| **Related** | [SPEC.md](SPEC.md), [PROTOCOL.md](PROTOCOL.md), [ROADMAP.md](ROADMAP.md) |

---

## 1. Scope

This document describes how the v1 game is built: the monorepo, server and client modules, the authoritative simulation, the networking model, single-port self-hosting, security, performance budgets, and testing strategy. Gameplay values and rules live in [SPEC.md](SPEC.md); wire messages live in [PROTOCOL.md](PROTOCOL.md).

The architecture is intentionally small: **one Node.js process, one port, one lobby, one active match, in-memory state**.

---

## 2. System context

```
┌───────────────────┐        HTTP GET / (client bundle)        ┌──────────────────────────────────┐
│ Browser player A  │ ───────────────────────────────────────> │ Node.js process                  │
│                   │ <─────────────────────────────────────── │                                  │
│ Phaser 3 canvas   │        WebSocket /ws (JSON v1)           │ Fastify HTTP server              │
│ DOM/CSS overlay   │ <──────────────────────────────────────> │  ├─ static client bundle         │
└───────────────────┘                                          │  ├─ lobby + host management      │
┌───────────────────┐                                          │  ├─ match simulation @ 30 Hz     │
│ Browser players   │ <──────────────────────────────────────> │  └─ snapshots @ 15 Hz            │
│ B .. N (max 16)   │                                          │                                  │
└───────────────────┘                                          │ In-memory state only             │
                                                               └──────────────────────────────────┘
                                                                            ▲
                                                                            │
                                          HTTPS/WSS single-port tunnel ─────┘
                                          (Cloudflare Tunnel, ngrok,
                                           VS Code port forwarding,
                                           or reverse proxy)
```

Key properties:

- The page origin and the WebSocket origin are identical. The client derives the socket URL from `location.host`, so direct-IP, LAN, and tunnel hosting need no client configuration.
- The server is the only source of truth. The client sends inputs and renders filtered state.
- The server holds all match state in memory. There is no database and no persistence.
- One process serves one lobby and at most one active match.

---

## 3. Architecture principles

1. **Single origin, single port.** HTTP assets and the WebSocket upgrade share one listener. This is the core of the self-hosting and tunneling story.
2. **Server authority.** Movement, damage, pickups, cooldowns, NPC behavior, and zone damage are simulated on the server.
3. **Shared deterministic core.** Map generation and player movement live in a shared package so the client can generate the map and predict movement from the same code.
4. **Filtered full snapshots.** V1 sends full JSON snapshots, filtered per client by interest radius. No delta encoding yet.
5. **One match per process.** Simplifies state ownership, resource limits, and self-hosting. Multiple rooms are a post-v1 concern.
6. **In-memory and disposable.** A server crash loses the current match; clients return to the menu. No recovery machinery is required.
7. **Boring, proven libraries.** Fastify, `ws`, Vite, Phaser 3, Zod, Vitest; cross-browser E2E uses Playwright, with a contract-free Firefox WebDriver BiDi smoke path.

---

## 4. Monorepo layout

The shipped implementation keeps shared deterministic code in one package and the authoritative simulation in a single `match.ts` module rather than splitting it into speculative subdirectories:

```
battle-rogueyale/
├── README.md
├── BRAINSTORM.MD
├── docs/{SPEC,ARCHITECTURE,PROTOCOL,ROADMAP}.md
├── package.json                  # npm workspaces, build/test/typecheck/load scripts
├── scripts/load-test.mjs         # multi-client snapshot/soak harness
├── Dockerfile                    # multi-stage, non-root, healthcheck
├── apps/
│   ├── server/src/
│   │   ├── index.ts              # environment load, listen, signals
│   │   ├── config.ts             # CLI/env parsing and validation
│   │   ├── app.ts                # Fastify, static, health/info, CSP, built server
│   │   ├── gateway.ts            # WebSocket lifecycle, handshake, chat, routing
│   │   ├── lobby.ts              # roster, host migration, match-state fan-out
│   │   ├── match.ts              # authoritative tick, combat, loot, NPCs,
│   │   │                         # abilities, zone, spectators, results
│   │   ├── origin.ts             # same-origin and allowlist checks
│   │   └── rate-limit.ts         # sliding-window limiters
│   └── server/test/              # config, lobby, origin, WebSocket integration
│   └── client/
│       ├── index.html
│       ├── vite.config.ts        # dev proxy for /api, /healthz, /ws
│       └── src/
│           ├── main.ts
│           ├── net.ts            # socket lifecycle, clock/ping, reconnect
│           ├── game.ts           # Phaser arena, prediction, rendering, VFX
│           ├── ui.ts             # screens, HUD, chat, results, settings
│           ├── background.ts     # menu background canvas
│           ├── audio.ts          # Web Audio synthesized SFX and volume/mute
│           └── styles.css        # responsive DOM overlay and reduced-motion CSS
├── packages/shared/src/
│   ├── constants.ts              # protocol/tick/network/gameplay limits
│   ├── protocol.ts               # message types, Zod control schemas
│   ├── mapgen.ts, hash.ts, rng.ts, math.ts
│   ├── movement.ts, combat.ts    # shared prediction and combat formulas
│   ├── items.ts, npc.ts, abilities.ts, zone.ts
│   ├── names.ts, colors.ts, http.ts
│   └── index.ts
└── packages/shared/test/         # deterministic unit tests
```

Build outputs are `packages/shared/dist`, `apps/server/dist`, and `apps/client/dist`. The server serves the client build from the same listener.

## 5. Technology stack

| Layer | Choice | Rationale |
| --- | --- | --- |
| Runtime | Node.js 22 LTS or newer | Stable WebSocket/HTTP performance, native `fetch`, wide hosting support |
| Language | TypeScript, strict mode | Shared types across client/server; protocol safety |
| Workspaces | npm workspaces | Zero extra tooling; predictable installs |
| HTTP server | Fastify 5 | Fast, schema-friendly, good plugin ecosystem |
| Static files | `@fastify/static` | Serve the Vite build from the same listener |
| WebSocket | `@fastify/websocket` (wraps `ws`) | Same-port upgrade, mature API |
| Validation | Zod for control messages; hand-written validators for the input hot path | Safety without per-tick allocation overhead |
| Compression | `@fastify/compress` for HTTP | Smaller initial payload; WebSocket compression disabled in v1 |
| Client bundler | Vite (current stable) | Fast dev server, small production bundles |
| Renderer | Phaser 3 (current stable) | Scenes, cameras, input, particles, WebGL canvas |
| UI | DOM + CSS overlay | Crisp text, accessible forms, easy HUD layout |
| Client state | Small typed store (no UI framework) | Few dependencies; state changes are snapshot-driven |
| Logging | pino via Fastify | Structured JSON logs, low overhead |
| Unit/integration tests | Vitest | Fast TS-native tests |
| Browser E2E | Playwright + Firefox WebDriver BiDi | Chromium/Firefox/WebKit join, settings, chat, movement, combat, results, resize, tab visibility |
| Load tests | Node + `ws` bot harness | Realistic 16-client simulation |
| Type safety | TypeScript strict across workspaces | Build-time contract enforcement; no separate lint gate in v0.1 |
| Container | Multi-stage Dockerfile | Single-port self-hosting |

Pin exact versions in `package.json` at scaffold time. Do not rely on floating majors in production.

---

## 6. Server architecture

### 6.1 Startup lifecycle

1. Parse configuration (CLI flags over environment variables over defaults).
2. Validate configuration with Zod; fail fast with a readable error.
3. Create the Fastify app, register static assets, compression, health, info, and the WebSocket gateway.
4. Create the lobby and match manager (idle).
5. Listen on `host:port`.
6. Discover LAN IPv4 addresses and print join URLs (and optional QR codes).
7. Install SIGINT/SIGTERM handlers for graceful shutdown.

### 6.2 HTTP surface

| Path | Method | Purpose | Notes |
| --- | --- | --- | --- |
| `/` | GET | `index.html` | No-cache |
| `/assets/*` | GET | Hashed Vite assets | Immutable long cache |
| `/ws` | GET + Upgrade | Game WebSocket | Same origin; JSON messages |
| `/healthz` | GET | Liveness/readiness | `{status, uptimeMs, players, matchState, tickOverruns, tickP95Ms, tickMaxMs, tickSamples}` |
| `/api/info` | GET | Non-secret server metadata | Name, version, protocol, max/min players, passwordRequired, matchState, player count |

Routing rules:

- `/ws`, `/healthz`, and `/api/*` are reserved.
- All other GET requests fall back to `index.html` for client-side routing (SPA fallback), except missing asset files, which return 404.
- The server sets a production Content-Security-Policy and security headers (see §14).
- There is no CORS configuration because the client and WebSocket are same-origin. A configurable origin allowlist exists for development and unusual proxies.
- Subpath hosting (for example `https://host/game/`) is not supported in v1. Tunnels and reverse proxies must map the root path.

### 6.3 WebSocket gateway

Responsibilities:

- Accept upgrades on `/ws`; reject other paths.
- Enforce connection caps (total and per IP).
- Enforce the initial handshake timeout (10 seconds to send `hello`).
- Validate the protocol version and build compatibility.
- Handle optional password authentication.
- Assign a player ID and a 128-bit session token.
- Dispatch messages to the lobby or match, including host-only lobby messages such as `set_bots`.
- Apply per-connection rate limits and invalid-message counters.
- Close connections with documented close codes.
- On disconnect, mark the player as disconnected and start the reconnect grace timer if in a match.

### 6.4 Lobby

- Tracks connected players, names, color indices, host, connection state, and the host-selected bot count.
- First connected player becomes host; host transfers to the next connected player on leave.
- Validates and applies in-lobby name changes, then rebroadcasts the roster.
- Broadcasts `lobby_state` on joins, leaves, host changes, name changes, bot-count changes, and match-state changes.
- Host may change bots with `set_bots` (0 to `maxPlayers - 1`); the value is clamped to the slots left after connected humans when the match starts.
- Host may start a match when `connected players + effective bots >= minPlayers` and the state is `lobby`.
- During `countdown`, new joins are rejected; disconnects below `minPlayers` (counting bots) cancel the countdown and return to `lobby`.
- During `active`, only reconnecting sessions are accepted.
- During `results`, all connected players wait for the 15-second timer, then return to `lobby`.

### 6.5 Match state machine

```
        host starts               5 s elapsed             last player alive
LOBBY ─────────────> COUNTDOWN ─────────────> ACTIVE ─────────────────────> RESULTS
  ▲                     │                        │                              │
  │                     │ < min incl. bots       │ no humans left               │ 15 s
  │                     └────────────────────────┤                              │
  └──────────────────────────────────────────────┴──────────────────────────────┘
```

- `COUNTDOWN` lasts 5 seconds. `match_start` carries `startsAt` and the seed; the simulation begins at `startsAt`.
- `ACTIVE` runs the fixed-tick simulation and broadcasts snapshots and events.
- `RESULTS` freezes the simulation, broadcasts `match_end` (including bot results), and starts the 15-second results timer.
- Returning to `LOBBY` keeps all connected humans and generates a new seed for the next match; bots are recreated from the host's lobby selection on the next start.

### 6.6 Tick loop

The server uses a fixed 30 Hz simulation with a drift-corrected accumulator.

```text
TICK_MS = 1000 / 30            // 33.333...
SNAPSHOT_EVERY = 2             // every 2 ticks -> 15 Hz

accumulator += min(frameDelta, 250)
while accumulator >= TICK_MS and catchUpTicks < 5:
    tick += 1
    updateBots()
    consumeInputs()
    stepMovement()
    stepCombat()
    stepAbilities()
    stepNpcs()
    stepLoot()
    stepZone()
    stepWinCheck()
    accumulator -= TICK_MS
    catchUpTicks += 1

if tick % SNAPSHOT_EVERY == 0:
    broadcastSnapshots()
    broadcastEvents()
```

Rules:

- Catch-up is capped at 5 ticks per wake-up. Excess time is discarded with a warning to avoid a death spiral.
- Each system is deterministic for a given tick and input set. `Math.random` is forbidden in simulation code; use the match RNG.
- Systems do not perform I/O. Snapshots and events are serialized after simulation.
- Bot decisions are generated before human input consumption and submitted through the same input/action validation path as socket inputs.
- Inputs are applied at most once per tick for movement/aim/fire; discrete actions from queued inputs are processed in order. The queue is capped to prevent memory growth.
- If a player sends no input for 500 ms, the server treats movement as neutral and releases fire.
- Tick timing and durations are measured; overruns are logged and counted in the `/healthz` `tickOverruns` field (no Prometheus endpoint in v1).

### 6.7 Server bots

Bots are ordinary match participants owned by the server, not clients or the load-test harness. They are created at `match_start` from the lobby's effective bot count and appear in the same roster, snapshots, kill feed, spectate list, and results as humans.

- IDs start at `900000` so they cannot collide with connection-assigned player IDs; names are unique `BOT <name>` variants.
- Bots count toward `minPlayers`, alive-player win checks, and placement. They do not count as connected humans for lobby capacity or the "no humans left" match-cancel check.
- Each bot keeps lightweight runtime state (strafe direction, target, loot target, next-goal timestamp, last-progress position). It emits movement, aim, fire, reload, interact, ability, and swap intent through the same `handleInput`/action path humans use.
- Decision priority: stay inside the zone and avoid zone damage; engage visible players or NPCs within range; move toward nearby loot when not under pressure; otherwise patrol toward the safe-zone center. Bots use line-of-sight checks before firing and add aim error/target leading rather than perfect aim.
- Bots are filtered from snapshot/event recipients but are included in `PlayerView`, `MatchResult`, and `MatchResume.players` with `bot: true`.
- The load-test harness remains separate: it exercises real WebSocket clients and does not create server bots.

### 6.8 Simulation systems

| System | Responsibilities |
| --- | --- |
| `movement` | Apply input acceleration/friction, clamp speed modifiers, resolve collisions against static geometry and crates, keep players inside world bounds |
| `combat` | Weapon state, fire-rate gating, reloads, projectile spawning, projectile movement/collision, separate always-ready melee, crate damage, damage and armor rules, deaths, loot drops |
| `abilities` | Active cooldowns and effects, passive modifiers, powerup pickup/upgrade rules |
| `npcs` | Spawning, scaling, AI state machines, attacks, drops, zone interaction |
| `bots` | Generate bot inputs/actions, target selection, zone/loot/combat priorities |
| `loot` | Spawn tables, crate destruction, pickup validation, pickup-lock timers |
| `zone` | Phase progression, opening inactive wait, circle interpolation, damage ticks, phase-change events |
| `stats` | Kills, NPC kills, damage, survival time, placements |

System order matters. Movement resolves before combat; combat and abilities resolve before death/win checks; the zone applies last. Any changes to order must be documented and tested.

### 6.9 Snapshot filtering

Each client receives a **per-client view**:

- Always included: `self` private state, `zone`, `match`, `serverTime`, `tick`, `ackSeq`.
- Included by distance from the client's player:
  - Players, NPCs, projectiles, crates: within **1200 units**.
  - Loot: within **900 units**.
- Public player state excludes health, ammo, cooldowns, and inventory.
- `self` includes health, armor, weapons, ammo, consumables, abilities, and personal stats.
- Entities absent from a snapshot are removed client-side. This is a full filtered state, not a delta.
- The client further applies an **800-unit vision radius** to entities for rendering and the minimap, fading them near the edge and hiding them beyond it.
- Events are filtered by relevance; global events (zone phase, kill feed) are always sent.

This filtering is also a lightweight anti-wallhack measure: clients never receive entities outside their interest radius.

### 6.10 Reconnect and session ownership

- Each successful `hello` issues a random session token (128 bits, base64url).
- The token is bound to one player ID and one active connection.
- A new connection presenting a valid token replaces the old connection; the old socket is closed with code 4004.
- During the 45-second grace period, the player remains in the match and is vulnerable.
- If the player is eliminated or the match ends, the token is invalidated.
- Tokens are held in browser `sessionStorage`, not `localStorage`, to avoid cross-tab sharing.

### 6.11 Graceful shutdown

On SIGINT/SIGTERM:

1. Stop accepting new connections.
2. Send a fatal `SERVER_SHUTTING_DOWN` error to connected clients.
3. Close sockets with code 4005.
4. Stop the tick loop and results timer.
5. Flush logs and exit with code 0 within 5 seconds.

If shutdown exceeds 5 seconds, force exit. No match state is saved.

---

## 7. Client architecture

### 7.1 Responsibilities

- Connect to `ws(s)://<location.host>/ws` and manage the handshake/reconnect lifecycle.
- Render the top-down world with Phaser 3 at 60 FPS.
- Render menus, lobby, HUD, scoreboard, chat, and results as a DOM overlay.
- Sample input at up to 60 FPS and send input commands at 30 Hz.
- Predict local movement; interpolate remote entities.
- Play synthesized SFX and maintain user settings.

### 7.2 Scene and screen flow

```
BootScene (procedural textures, fonts, settings)
   -> MenuScene + menu DOM overlay
   -> LobbyScene + lobby DOM overlay
   -> GameScene + HUD DOM overlay
   -> ResultsScene (frozen world) + results DOM overlay
   -> LobbyScene
```

- `MenuScene` shows an ambient background while the menu overlay handles name/password/join.
- `LobbyScene` shows a static map preview or ambient background; the lobby overlay owns the player list, chat, host controls, and the host-only bot stepper/input.
- `GameScene` owns the world camera, entity rendering, effects, and the minimap data source. The HUD overlay is DOM.
- `ResultsScene` keeps the final frame visible behind the results panel.
- Phaser's scene manager is not used for UI forms; DOM handles text inputs, buttons, and scrolling.

### 7.3 Network client

| Module | Responsibilities |
| --- | --- |
| `info.ts` | Fetch `GET /api/info` for server name, capacity, version, and password requirement before connecting |
| `connection.ts` | WebSocket open/close, `hello`, session token, reconnect with backoff (1, 2, 4, 8 s; up to 5 attempts within the grace window), fatal error routing |
| `clock.ts` | RTT samples via `ping`/`pong`, server clock offset (median of last 5 samples), `serverNow()` |
| `prediction.ts` | Local fixed-step movement from shared code, unacknowledged input history, replay on `ackSeq`, error smoothing |
| `interpolation.ts` | Snapshot buffer, render time at `serverNow() - 100 ms`, interpolation and limited extrapolation for remote entities |
| `store.ts` | Latest lobby state, self state, visible entities, zone, match, events, connection state |

Inbound messages are parsed and validated with shared schemas. Unknown message types are ignored with a warning; malformed known messages are fatal for the connection.

### 7.4 Input and sending

- The client samples keyboard and pointer state every animation frame.
- Input commands are sent at a fixed 30 Hz using an accumulator, independent of render FPS.
- `seq` increments per command; `clientTick` is derived from the client's fixed-step clock.
- Held fire is represented by a button bit; discrete actions (`reload`, `melee`, `interact`, `ability`, `swap1`, `swap2`, `consumable`) are edge-triggered and included once.
- On window blur, all held keys and buttons are released locally and a neutral input is sent to avoid stuck movement.
- The client never sends positions, damage, or pickup claims.

### 7.5 Prediction and reconciliation

1. Each fixed client step (30 Hz) applies the local input to the predicted player state using the shared movement code.
2. The command is stored in a ring buffer with its `seq`.
3. On `snapshot`, the client removes acknowledged commands (`seq <= ackSeq`), sets the player to the server position, and replays remaining commands.
4. If the correction is under 2 units, the visual offset is smoothed over 100 ms. If larger, the player snaps to the corrected state.
5. Remote players, NPCs, and projectiles are never predicted; they are interpolated.
6. Shooting VFX plays immediately for responsiveness, but damage, hit markers, and kills come from server events.

### 7.6 Interpolation

- Snapshots are buffered with their `serverTime`.
- Remote entities render at `serverNow() - 100 ms`.
- Position, aim, and velocity are interpolated between the two surrounding snapshots.
- If the buffer is starved, extrapolate for at most 100 ms, then hold the last state.
- Entities that disappear from snapshots fade out or are removed immediately (loot) based on type.
- The local player is rendered from the predicted state, not interpolated.

### 7.7 Rendering

- Top-down orthographic camera; no rotation; slight look-ahead toward the mouse, clamped.
- View approximately 1600 × 900 world units at 1080p; responsive scaling with a minimum 960 × 540.
- Device pixel ratio capped at 2.
- Procedural Phaser textures generated at boot (player circles, NPC shapes, projectiles, loot beams, particles).
- Object pooling for projectiles, particles, damage numbers, and loot sprites.
- Culling by camera bounds; the server already filters by interest radius.
- Client-side vision radius (`800`) fades players, NPCs, loot, and crates near the edge and hides them beyond it; a radial vignette marks the boundary.
- Projectile tracers are clipped at walls and crates so visuals do not pass through cover.
- Crate health bars appear above damaged crates and stay hidden at full health; crate visuals are created client-side from the map, reconciled against snapshots, and filtered by vision.
- Optional screen shake capped and disabled by a setting.
- The minimap is a separate 2D canvas overlay drawn from state; it shows self, zone circles, POI outlines, and enemies only within the vision radius.

### 7.8 DOM UI

- `UIRoot` owns overlay visibility and routes store updates to screens.
- Screens: menu, lobby, HUD, scoreboard, spectator bar, results, settings, chat, error modal.
- The HUD uses a top status bar, health/shield bars, and a centered loadout with two gun slots, always-ready melee, consumable, ability, and passives. Inactive-zone countdowns replace the outside-zone warning until the first circle forms.
- HUD updates are batched to animation frames; text nodes are reused where practical.
- Names and chat use `textContent`, never `innerHTML`.
- Settings persisted in `localStorage`: volume, mute, FPS/ping overlay, screen shake.
- Name changes are allowed only in the lobby; the server validates and broadcasts the new name.

### 7.9 Audio

- Small synthesized Web Audio effects (oscillator/noise envelopes) for shots, reloads, hits, pickups, ability activation, zone warnings, and UI clicks.
- Audio is initialized after the first user gesture to satisfy autoplay policies.
- Master volume and mute are user settings; no positional audio in v1.

---

## 8. Shared package

### 8.1 Contents

| Module | Contents |
| --- | --- |
| `constants.ts` | Tick rates, world size, interest/vision radii, movement constants, zone table, crate health, weapon/rarity/NPC/ability definitions |
| `protocol.ts` | TypeScript message types and Zod schemas for control messages; snapshot types and code enums |
| `types.ts` | Entity kinds, match states, loot kinds, ability IDs, result types |
| `rng.ts` | Seeded PRNG (mulberry32 or equivalent) with explicit state |
| `math.ts` | Vec2 helpers, clamp, lerp, angle normalization, circle/rect intersection |
| `mapgen.ts` | Deterministic map descriptor from a seed: POIs, obstacles, crates, loot spawn points; canonical serialization and SHA-256 hash |
| `sim/movement.ts` | Fixed-step player movement and speed-modifier application |
| `sim/collision.ts` | Circle vs AABB/circle collision, swept projectile helpers |

### 8.2 Determinism strategy

- **Map generation:** integer-only operations and the seeded PRNG. Same seed and same shared build produce the same descriptor and hash. The client verifies the hash from `match_start` and aborts on mismatch.
- **Player prediction:** the same fixed-step movement code runs on both sides. Minor floating-point divergence is corrected by server reconciliation; prediction does not need to be bit-exact, only close.
- **Server simulation:** uses only the match RNG for gameplay randomness (loot rolls, spawns, zone centers, NPC decisions). `Math.random` is avoided in shared simulation code and checked in review.
- **Version coupling:** map generation and movement changes can break prediction or map hashes. The client and server must be built from the same commit; the handshake exposes build and protocol versions.

### 8.3 Protocol schemas

- Control messages (hello, lobby, start, chat, ping) are validated with Zod.
- Input messages use a hand-written validator to avoid per-tick schema overhead.
- Snapshot serialization uses compact keys and rounded numbers; types are shared with the client.
- Protocol version is an integer in `hello`; incompatible changes bump it.

---

## 9. Networking model

### 9.1 Rates and direction

| Direction | Message | Rate | Notes |
| --- | --- | --- | --- |
| Client → server | `input` | 30 Hz | Move, aim, fire held, discrete actions |
| Client → server | `ping` | 0.5–1 Hz | Clock/RTT |
| Client → server | `chat` | ≤ 2 / 2 s | Lobby and match |
| Client → server | `set_bots` | 3 / s | Host-only lobby preference |
| Server → client | `snapshot` | 15 Hz | Filtered full state |
| Server → client | `events` | 15 Hz | Batched transient VFX/SFX events |
| Server → client | `lobby_state` | On change | Joins, leaves, host, match state |
| Server → client | `chat` | On send | Rate-limited |

### 9.2 Transport trade-offs

- WebSocket over TCP is reliable and ordered, which simplifies the protocol and works with every tunnel and reverse proxy.
- Head-of-line blocking can cause a brief stall on packet loss. For LAN and friend-group internet play this is acceptable; prediction and a 100 ms interpolation buffer hide normal latency.
- UDP/WebTransport is a post-v1 consideration if the game targets competitive internet play or larger player counts.

### 9.3 Bandwidth estimate

Assumptions: 16 players, up to 40 NPCs, up to 60 projectiles, visible loot within 900 units.

| Component | Approx. bytes per snapshot |
| --- | --- |
| Self private state | 250–400 |
| Visible players (average 6–10) | 500–900 |
| NPCs (average 10–20) | 600–1,200 |
| Projectiles (average 10–30) | 300–900 |
| Loot (average 20–40) | 600–1,200 |
| Zone, match, crates, overhead | 300–600 |
| **Total** | **~2.5–5 KB** |

At 15 Hz, typical downstream is **~40–75 KB/s** per client; worst case is capped by interest filtering and entity limits at roughly **150 KB/s**. Server uplink for 16 clients is roughly **0.6–1.2 MB/s** typical.

The v0.1.0 10-minute soak (16 clients, local loopback) measured 15.0 snapshots/client/s while active, 46.7 KB/s per client averaged across active play and intermissions, about 54 KB/s during active play, and 0.73 MB/s server egress. Tick p95 was 0.48 ms with a 1.93 ms maximum and zero overruns. Server RSS was 91.7 MB cold, 129.7 MB peak, and 111.8 MB after 10 minutes. Chromium reported a 17.4 MiB client JS heap; the gzip client payload is 0.35 MiB. LAN and Cloudflare HTTPS/WSS browser matches completed with normal combat/results behavior.

### 9.4 Interest management

- Filtering is per client and per snapshot (see §6.9).
- Players outside the interest radius are not sent, so they cannot be rendered or targeted by client-side cheats.
- Global information (zone, match state, kill feed) is always sent.
- The minimap intentionally does not show enemies.

### 9.5 No lag compensation (v1)

- Projectiles are simulated from the server's current state; there is no rewind of player hitboxes.
- This is fair for LAN and low-latency play and avoids a large complexity/exploit surface.
- High-ping players must lead targets. This limitation is documented in the README/spec.
- Lag compensation is a post-v1 feature if competitive internet play becomes a goal.

### 9.6 Clock synchronization

- `welcome` and every `pong` include the server's Unix epoch milliseconds.
- The client computes RTT and a server-clock offset from the median of the last five samples.
- Snapshots carry `serverTime`; the client maps it onto `performance.now()` for interpolation.
- The server does not depend on client clocks.

---

## 10. Data flows

### 10.1 Join and lobby

```
Browser                      Server
   |  GET /  ------------------>|  static index.html + assets
   |  WS upgrade /ws ---------->|  accept, await hello
   |  hello {protocol, name} -->|  validate, assign playerId/token
   |  <---------------- welcome |  server info + lobby state
   |  <------------- lobby_state|  broadcasts to all
   |  set_bots (host) --------->|  validate host, clamp to maxPlayers - humans
   |  start_match (host) ------>|  validate host/min participants (humans + bots)
   |  <----------- match_start  |  seed, mapHash, startsAt
   |  (client generates map)    |
```

### 10.2 Active match

```
Client                                  Server
  |  input {seq, move, aim, buttons} ---->|  queue
  |                                      |  30 Hz simulation
  |  <---------------- snapshot {ackSeq} |  15 Hz, filtered
  |  <---------------- events            |  VFX/SFX batches
  |  input ...                           |
```

### 10.3 Elimination and results

```
Server detects 0 HP
  -> mark eliminated, drop loot, event "kill"
  -> client enters spectator mode
  -> when one player remains:
       freeze simulation
       send match_end with results
       wait 15 s
       send lobby_state, state = lobby
```

---

## 11. HTTP surface and single-port hosting

### 11.1 Why one port

- A single listener is the simplest thing to expose through a firewall, Docker port mapping, or a tunnel.
- Same-origin HTTP and WebSocket eliminate CORS and mixed-content problems.
- The client derives `ws` vs `wss` from `location.protocol`; no configuration is needed for LAN or HTTPS tunnels.
- The startup output can print one URL per LAN interface.

### 11.2 Development mode

- Vite dev server runs on port 5173.
- The Vite config proxies `/ws` (with `ws: true`) and `/api` to `http://localhost:8080`.
- The client connects to the Vite origin; the proxy upgrades the WebSocket.
- The server can run with `tsx watch` for fast restarts.
- `npm run dev` starts both processes.

### 11.3 Production mode

- `npm run build` builds shared, client, then server.
- `npm start` runs the compiled server, which serves `apps/client/dist`.
- Static assets are compressed by `@fastify/compress` and cached with immutable headers; `index.html` is no-cache.
- A production CSP restricts scripts to self, connections to self (HTTP/WS/WSS), and images to self/data.
- `BRR_CLIENT_DIR` can point to a different client build directory for packaging experiments.

### 11.4 Reverse proxy and tunnel requirements

- Proxy must forward WebSocket upgrades (`Upgrade` and `Connection` headers).
- Proxy must preserve the root path; subpath hosting is unsupported in v1.
- TLS terminates at the tunnel/proxy; the Node process serves plain HTTP on localhost.
- Set `BRR_TRUST_PROXY=true` when behind a trusted proxy so client IPs are read from `X-Forwarded-For` for rate limits.
- Example nginx location:

```nginx
location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

### 11.5 Tunnels

| Tool | Command / action | Notes |
| --- | --- | --- |
| Cloudflare Tunnel | `cloudflared tunnel --url http://localhost:8080` | Gives an HTTPS URL; WSS works automatically |
| ngrok | `ngrok http 8080` | Free tier URLs change per session |
| VS Code / Live Share | Ports panel → forward 8080 → visibility Public → copy URL | Useful when the server runs in a remote workspace/container |
| Tailscale | Serve or expose the LAN IP | Private network alternative; no public exposure |

All tunnels must expose the single game port; no second port is needed.

---

## 12. Build and development workflow

| Command | Purpose |
| --- | --- |
| `npm install` | Install workspace dependencies |
| `npm run dev` | Vite client + server watch mode |
| `npm run build` | Build shared, client, and server |
| `npm start` | Run the production server |
| `npm run typecheck` | TypeScript across workspaces |
| `npm test` | Unit + WebSocket integration tests (Vitest) |
| `npm run e2e` | Headless Firefox BiDi smoke against a running server |
| `npm run e2e:browsers` | Playwright Chromium/Firefox/WebKit E2E; starts its own server |
| `npm run load-test` | 16-client snapshot/soak harness |
| `npm run build` | Production build; `npm start` after it |

Build order is enforced by root scripts: `shared` → `server` → `client`. Tests and builds are run manually or by any external CI wrapper; Playwright is a dev dependency used by `npm run e2e:browsers`.

---

## 13. Configuration and self-hosting

### 13.1 Configuration precedence

CLI flags override environment variables, which override defaults. Unknown flags or invalid values fail fast with a readable message.

### 13.2 Configuration reference

| Setting | CLI | Environment | Default | Notes |
| --- | --- | --- | --- | --- |
| Bind host | `--host` | `BRR_HOST` | `0.0.0.0` | Use `127.0.0.1` behind a local proxy |
| Port | `--port` | `BRR_PORT` | `8080` | Single port for HTTP + WS |
| Server name | `--name` | `BRR_SERVER_NAME` | `Rogueyale Server` | Shown in the client |
| Max players | `--max-players` | `BRR_MAX_PLAYERS` | `16` | Soft cap 32; 16 is the performance target |
| Min players | `--min-players` | `BRR_MIN_PLAYERS` | `2` | Match start threshold; bots count toward it |
| Bots | `--bots` | `BRR_BOTS` | `3` (capped to `maxPlayers - 1`) | Default bot count; host may change it in the lobby (0 to `maxPlayers - 1`) |
| Password | `--password` | `BRR_PASSWORD` | empty | Empty disables the password |
| Seed | `--seed` | `BRR_SEED` | empty | Empty = random per match; fixed for tests |
| Log level | `--log-level` | `BRR_LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error` |
| Trust proxy | `--trust-proxy` | `BRR_TRUST_PROXY` | `false` | For correct client IPs behind a proxy |
| Allowed origins | `--allowed-origins` | `BRR_ALLOWED_ORIGINS` | empty | Comma-separated; empty = same-origin only |
| Connection cap | — | `BRR_CONNECTION_LIMIT` | `64` | Total concurrent sockets |
| Per-IP cap | — | `BRR_CONNECTIONS_PER_IP` | `4` | Includes lobby and reconnects |
| QR output | `--qr` | — | off | Prints a terminal QR code for the LAN URL |
| Help/version | `--help`, `--version` | — | — | Prints and exits |

### 13.3 Startup output

```
Battle Rogueyale server v0.1.0
Protocol v1 | Node 22.x | pid 12345
Listening on 0.0.0.0:8080

Local:  http://localhost:8080
LAN:    http://192.168.1.42:8080
LAN:    http://10.0.0.7:8080

Max players: 16 | Min players: 2 | Bots: 3 | Password: no
Share a LAN URL on your network, or expose port 8080 through a tunnel.
```

Only private/LAN IPv4 addresses are printed; public addresses are not guessed. If no LAN interface is found, only the local URL is shown.

### 13.4 Docker

- Multi-stage build: builder installs dependencies and builds; runtime copies `node_modules` (production only), `apps/server/dist`, `apps/client/dist`, and `packages/shared/dist`.
- Base image: `node:22-alpine` (or newer LTS).
- Runs as the non-root `node` user.
- Exposes `8080`; includes a `HEALTHCHECK` against `/healthz`.
- Configuration via environment variables.

```bash
docker build -t battle-rogueyale .
docker run --rm -p 8080:8080 \
  -e BRR_SERVER_NAME="My BR" \
  -e BRR_MAX_PLAYERS=16 \
  battle-rogueyale
```

### 13.5 Public hosting guidance

- LAN: plain `http://` and `ws://` are acceptable.
- Internet: use an HTTPS/WSS tunnel or reverse proxy. The password is sent in the WebSocket handshake; plain HTTP on the public internet exposes it.
- Do not expose the server publicly without a password unless you accept uninvited players and load.
- The server has no accounts or moderation tools; it is designed for friend groups.
- Rate limits and connection caps reduce accidental or trivial abuse but are not a DDoS defense. Use a tunnel/proxy provider with its own protections if needed.

### 13.6 Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Page loads, socket fails | Proxy/tunnel not forwarding `Upgrade` | Enable WebSocket support; check `Upgrade`/`Connection` headers |
| Works on LAN, fails via tunnel | Mixed content or wrong scheme | Use the HTTPS tunnel URL; client derives WSS automatically |
| `404` on refresh | SPA fallback missing in a custom proxy | Route unknown paths to `index.html` |
| `PROTOCOL_MISMATCH` | Client/server builds differ | Rebuild and restart; do not mix cached assets |
| `MAP_HASH_MISMATCH` | Shared map code differs between builds | Rebuild all workspaces from the same commit |
| Connection closes immediately | Wrong password, server full, or origin rejected | Read the error modal and server logs |
| Choppy movement at high ping | TCP head-of-line blocking or packet loss | Prefer wired/LAN; expect degradation above ~150 ms |
| Port already in use | Another process on 8080 | Change `--port` or stop the process |

---

## 14. Security model

### 14.1 Threat model

The primary threats are cheating clients, malformed messages, name/chat injection, password guessing, and accidental public exposure. The server is designed for friend-group self-hosting, not as a hardened public game service.

### 14.2 Controls

| Threat | Mitigation |
| --- | --- |
| Client-side stat manipulation | Server-authoritative simulation; clients send inputs only |
| Impossible movement/fire rate | Server validates speed, fire rate, ammo, reloads, cooldowns, pickup range |
| Wallhack / ESP | Interest-radius filtering; clients never receive off-screen entities |
| Malformed or oversized messages | Schema validation, 8 KB client message cap, invalid-message counter and disconnect |
| Message flooding | Per-connection rate limits; connection caps per IP and total |
| Password brute force | Constant-time comparison; per-IP join attempt limits; optional WSS |
| XSS via names/chat | Length limits, control-character stripping, `textContent` rendering, CSP |
| Session hijack/replay | Random 128-bit tokens, single active connection, `sessionStorage`, invalidation on elimination/match end |
| Cross-origin abuse | Same-origin default; optional allowlist; Origin header check on upgrade |
| Clickjacking | `X-Frame-Options: DENY` / CSP `frame-ancestors 'none'` |
| Accidental public exposure | Docs recommend password + tunnel; startup output prints LAN URLs only |

### 14.3 Server-side validation examples

- Clamp `moveX`/`moveY` to `[-1, 1]`; reject non-finite values.
- Normalize aim angle; reject NaN/Infinity.
- Enforce monotonic input `seq`; ignore duplicates and stale commands.
- Fire only if the weapon's cooldown has elapsed, the magazine has ammo, and the player is not reloading/swapping.
- Reload only if reserve ammo exists and the magazine is not full.
- Pick up only within 48 units and only if the item exists and is available.
- Apply abilities only when off cooldown and the slot is equipped.
- Apply damage only from server-simulated projectiles/melee.
- Reject chat from dead players during an active match.
- Reject `start_match` from non-hosts and when below the minimum player count.

### 14.4 Known limitations

- No aimbot or triggerbot detection.
- No built-in TLS; use a tunnel or reverse proxy.
- No account identity, bans, or moderation tools.
- TCP/WebSocket is not a competitive-grade transport for high packet loss.
- A determined attacker on the same LAN can sniff plain HTTP/WS traffic; use WSS for untrusted networks.

---

## 15. Performance and scalability

### 15.1 Budgets

| Metric | Target |
| --- | --- |
| Server tick rate | 30 Hz fixed |
| Server tick p95 | < 8 ms (16 players + 40 NPCs, reference 2 vCPU / 2 GB) |
| Snapshot rate | 15 Hz |
| Snapshot size | ~2.5–5 KB typical; < 16 KB soft cap |
| Per-client downstream | < 100 KB/s typical; < 250 KB/s worst case |
| Per-client upstream | < 5 KB/s |
| Client FPS | 60 at 1080p on integrated graphics |
| Client memory | < 150 MB after a match |
| Initial payload | < 3 MB compressed |
| Server memory | < 256 MB steady state |
| Reconnect grace | 45 s |

### 15.2 Server optimizations

- Uniform spatial hash (128-unit cells) for player/NPC/projectile collision queries.
- Object pools for projectiles, events, and snapshot DTOs; avoid per-tick allocations in hot paths.
- Interest filtering before serialization; serialize only visible entities.
- Short snapshot keys and rounded numbers.
- No WebSocket compression in v1 (CPU vs. bandwidth trade-off; measure in M5).
- One match per process; no cross-room state.
- Cap catch-up ticks; drop stale inputs; cap queues and entity counts.
- Profile with Node's built-in profiler and the load harness before optimizing further.

### 15.3 Client optimizations

- Procedural textures generated once; no per-frame texture allocation.
- Object pooling for projectiles, particles, damage numbers, and loot.
- Camera culling; only render entities in the viewport.
- DPR capped at 2; HUD updates batched to animation frames.
- DOM text nodes reused; no full-screen innerHTML updates.
- Interpolation buffer sized for 100 ms; avoid unbounded snapshot history.
- Optional FPS/ping overlay for debugging and user diagnostics.

### 15.4 Scaling path (post-v1)

- **More players per match:** binary/delta snapshots, tighter interest management, snapshot prioritization, and lag compensation. The 16-player target is deliberate for v1.
- **Multiple matches:** worker processes or a room manager; each match remains single-threaded.
- **Public servers:** accounts, moderation, anti-cheat, TLS termination, DDoS protection, and observability.

---

## 16. Observability

- Structured pino logs: startup config (without secrets), listen URLs, connections, handshakes, lobby changes, match start/end, disconnects, rate-limit hits, invalid messages, tick overruns, and errors with stack traces.
- Passwords and session tokens are never logged.
- `/healthz` returns status, uptime, connected players, match state, and a `tickOverruns` counter.
- `/api/info` returns non-secret metadata for the client menu and diagnostics.
- An optional client debug overlay shows FPS, RTT, snapshot rate, entity counts, and prediction corrections.
- No analytics, telemetry, or third-party calls at runtime.
- A Prometheus `/metrics` endpoint and structured match summaries are post-v1.

---

## 17. Failure handling

| Failure | Behavior |
| --- | --- |
| Client socket drops | Reconnect attempts with backoff; player remains vulnerable for 45 s; token resumes if valid |
| Reconnect after elimination/match end | `SESSION_EXPIRED`; client returns to menu/lobby |
| Host leaves lobby | Host transfers to next connected player |
| Lobby drops below minimum during countdown (bots included) | Countdown cancels; return to lobby |
| All humans leave an active match | Match ends; return to lobby (bots do not keep it alive) |
| Tick overrun | Cap catch-up at 5 ticks, log warning, continue; never spiral |
| Uncaught server exception | Log, send fatal error to clients, close sockets, exit non-zero; process manager restarts |
| Server crash/restart | All matches lost; clients show connection lost and return to menu |
| Map hash mismatch | Fatal match-start error; client returns to menu with a clear message |
| Version mismatch | Reject handshake with close code 4000 and an explanatory error |
| Server full | Reject with `SERVER_FULL`; client shows capacity |
| Wrong password | Reject with `PASSWORD_REQUIRED`/`INVALID_PASSWORD`; allow retry with rate limiting |
| Graceful shutdown | Notify clients, close with 4005, stop timers, flush logs, exit |

---

## 18. Testing strategy

### 18.1 Unit tests (Vitest)

- Seeded map generation: same seed → identical descriptor and hash; different seeds differ.
- Movement/collision: acceleration, friction, wall sliding, world bounds.
- Zone math: phase timings, interpolation, damage ticks.
- Loot rolls: rarity weights, phase weighting, drop tables.
- Weapon fire-rate/reload/ammo state machines.
- Ability cooldowns, levels, stacking caps.
- Protocol schema validation (valid and invalid payloads).
- Snapshot filtering by interest radius.

### 18.2 Integration tests

- Start a real server on an ephemeral port.
- Connect two or more headless `ws` clients.
- Join, start, move, shoot, take damage, die, spectate, receive results.
- Verify host transfer, min-player cancellation, full-server rejection, password flow, reconnect within/after grace, and version mismatch.
- Fuzz malformed messages and assert the server stays alive and disconnects abusers.

### 18.3 Browser E2E

`scripts/e2e-playwright.mjs` launches Chromium, Firefox, and WebKit, starts a fresh fixed-seed server per browser, and exercises two-player matches:

- Join with a password, verify settings persistence, lobby chat, and start flow.
- Enter an active match, verify match chat, prediction movement, combat damage, HUD, and console/runtime cleanliness.
- Resize through 2560×1440, 1920×1080, and 960×540; verify the canvas fills the viewport without horizontal overflow.
- Background the host tab, restore it, and verify snapshots resume.
- Report Chromium JS heap when available.

`scripts/e2e-bidi.mjs` remains a dependency-light Firefox WebDriver BiDi smoke path against an already running server. It covers settings, chat, movement, combat, and results, and was also run through the LAN URL and a Cloudflare HTTPS/WSS tunnel during release validation.

### 18.4 Load tests

- 16 headless WebSocket clients with randomized but valid input for 10 minutes; these are harness clients, not server bots.
- Bot integration coverage: host-only `set_bots`, clamping, solo start, bot movement, bot results, and return-to-lobby; browser E2E covers the host bot control and non-host disablement.
- Automatic rematches after `match_end`, with per-client snapshot and traffic accounting.
- Measure tick p95/max, snapshots per client, downstream/upstream bandwidth, server RSS, failures, and `/healthz` counters.
- Probe the 17th lobby connection with `--probe-full` and assert `SERVER_FULL`.
- Include NPCs and zone progression.
- Run before releases and after netcode changes. The release run is recorded in [RELEASE.md](../RELEASE.md).

### 18.5 Browser/device QA matrix

- Automated: Chromium, Firefox, WebKit; 960×540, 1920×1080, 2560×1440; window resize; tab background/foreground.
- Automated: LAN URL and Cloudflare Tunnel browser sessions; password, server-full, version mismatch, host migration, reconnect, spectator, rematch via integration tests.
- Environment-gated: real Safari/Edge hardware.
- Not supported in v1: mobile/touch layouts.

---

## 19. Deployment checklist

- [x] `npm ci && npm run build` succeeds from a clean checkout.
- [x] `npm run typecheck && npm test` passes.
- [x] Playwright Chromium/Firefox/WebKit, Firefox BiDi, and the 10-minute load harness pass.
- [x] Version and protocol are updated and consistent in client/server/shared.
- [x] `npm start` prints expected local/LAN URLs and `/healthz` is OK.
- [x] LAN URL join path verified.
- [x] Tunnel join works over HTTPS/WSS.
- [x] Password is set for any public exposure.
- [x] Firewall/port forwarding is documented for the target host.
- [x] Docker image builds, runs as non-root, and passes its healthcheck.
- [x] Logs contain no secrets; log level is appropriate.
- [x] No telemetry or external runtime dependencies are introduced.

---

## 20. Key decisions

| Decision | Choice | Rationale |
| --- | --- | --- |
| Hosting model | Server serves client + WS on one port | Best direct-IP/tunnel experience; no CORS/mixed content |
| Process model | One lobby + one match per process | Simple ownership, resource limits, and self-hosting |
| Authority | Server-authoritative, client prediction | Fairness without sacrificing responsiveness |
| Snapshot model | Full filtered JSON snapshots at 15 Hz | Simple, debuggable, sufficient for 16 players |
| Transport | WebSocket/TCP | Universal tunnel/proxy support; reliability over raw latency |
| Map generation | Seeded and shared | Tiny match-start payload; client-side rendering; hash verification |
| Simulation rate | 30 Hz fixed | Predictable CPU and netcode; adequate for top-down movement |
| Z-axis | Deferred | Keeps v1 flat and shippable; abilities chosen accordingly |
| Ability scope | 4 active + 4 passive | Representative roguelike system without full-catalog scope creep |
| Bots | Server-owned virtual players | Enables solo play and fills small lobbies without separate bot clients; reuse the same input/action path as humans |
| Persistence | None | No accounts or database; matches are disposable |
| Client UI | DOM overlay + Phaser canvas | Crisp UI and simple forms without a UI framework |
| Packaging | npm workspaces + Docker | Minimal tooling; one-command self-hosting |

---

## 21. Risks and mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Netcode feels laggy or jittery | Poor game feel | Shared movement code, prediction/reconciliation, 100 ms interpolation, latency simulation in tests, tunable constants |
| Bandwidth too high on home uplink | Unplayable internet matches | Interest filtering, compact keys, entity caps, load testing; binary/delta in v2 if needed |
| Scope creep from the full ability catalog | v1 slips | Lock 4+4 abilities; full catalog documented as backlog |
| PvE and PvP balance | Snowballing or trivial NPCs | Data-driven tables, phase scaling, playtesting, elite caps, drop-rate tuning |
| Procedural maps feel unfair | Bad matches | POI spacing rules, spawn selection inside the first circle, fixed-seed tests, playtest review |
| Tunnel/proxy edge cases | Players cannot join | Single-port same-origin design, documented nginx/tunnel configs, manual tunnel checklist |
| Browser performance with many entities | Frame drops | Interest filtering, object pools, culling, DPR cap, profiling |
| Bots feel unfair or get stuck | Poor solo matches | Simple zone/loot/combat priorities, line-of-sight fire checks, aim error, stuck-progress detection, integration tests; tune after playtests |
| Public server abuse | Griefing/DoS | Password, rate limits, connection caps, WSS via tunnel, docs warning |
| Determinism drift between builds | Map hash mismatch/prediction errors | Shared package, version handshake, hash verification, rebuild-from-same-commit policy |
| Solo-developer timeline | Missed milestones | Milestone gates, vertical slices, defer non-essential polish |
| TCP head-of-line blocking | Stalls on lossy networks | Documented limitation; WebTransport post-v1 if competitive internet play is pursued |
