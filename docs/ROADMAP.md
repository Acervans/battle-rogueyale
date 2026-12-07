# Battle Rogueyale — Roadmap

| | |
| --- | --- |
| **Status** | Implemented through M5, plus post-v0.1.0 server bots |
| **Last updated** | 2026-12-06 |
| **Target release** | v0.1.0 |
| **Related** | [SPEC.md](SPEC.md), [ARCHITECTURE.md](ARCHITECTURE.md), [PROTOCOL.md](PROTOCOL.md) |

---

## 1. How to use this roadmap

- Each milestone is a **vertical slice** that ends in something playable and testable.
- A milestone is complete only when its exit criteria and the cross-cutting Definition of Done are met.
- Gameplay numbers are defaults from [SPEC.md](SPEC.md#17-default-balance-and-configuration) and may be tuned during playtests without changing scope.
- Protocol changes within v1 must remain backward compatible; breaking changes require a protocol version bump and updates to [PROTOCOL.md](PROTOCOL.md).
- Sizes are relative (S / M / L), not calendar commitments.

---

## 2. Milestone overview

| Milestone | Theme | Size | Depends on | Playable outcome |
| --- | --- | --- | --- | --- |
| M0 | Join by IP skeleton | M | — | Players open a URL and meet in a lobby |
| M1 | Movement and world | L | M0 | Two players move smoothly in the same seeded map |
| M2 | Combat and loot | L | M1 | Players fight, loot, and eliminate each other |
| M3 | Zone and match loop | M | M2 | A complete match runs to a winner and rematch |
| M4 | PvE and roguelike | L | M2 | NPCs scale and drop powerups; abilities work |
| M5 | Polish and self-host hardening | L | M3, M4 | Release candidate with docs, tests, and tunnels |

```
M0 ──> M1 ──> M2 ──> M3 ──┐
                 │         ├──> M5
                 └──> M4 ──┘
```

M3 (zone/match loop) and M4 (PvE/abilities) can proceed in parallel after M2, but M5 requires both.

---

## 3. M0 — Join by IP skeleton

**Goal:** prove the self-hosting and connection story before building the game.

### Deliverables

- npm workspaces monorepo: `apps/server`, `apps/client`, `packages/shared`.
- TypeScript strict config, Vitest, root scripts (v0.1 uses TypeScript and tests instead of a separate ESLint/Prettier gate).
- Fastify server with:
  - Static client serving and SPA fallback.
  - WebSocket upgrade on `/ws`.
  - `/healthz` and `/api/info`.
  - CLI/env configuration and validation.
  - LAN URL discovery and startup output.
  - Graceful shutdown.
- Protocol v1 handshake: `hello`, `welcome`, `lobby_state`, `error`.
- Lobby: player list, host assignment/transfer, join/leave broadcasts, name validation.
- Client:
  - Boot and menu screens.
  - Name entry, optional password field.
  - WebSocket connection and reconnect-on-menu.
  - Lobby overlay with player list and host marker.
  - Basic error modal.
- Dockerfile and `.dockerignore`.
- README quick start updated from "planned" to actual commands.

### Exit criteria

- `npm ci && npm run build && npm start` works from a clean checkout.
- The server prints local and LAN URLs.
- Two browsers on the LAN open the URL, enter names, and see each other in the lobby.
- Host leaves → host transfers to the next player.
- `/healthz` returns OK; `/api/info` returns server metadata.
- Docker image builds and serves the lobby.
- Handshake fuzz tests do not crash the server.

### Tests

- Unit: config precedence/validation, name validation, lobby host transfer.
- Integration: two headless clients join, receive `lobby_state`, see host changes.
- Manual: LAN URL join; port-in-use error.

### Risks

- Static/WS routing conflicts on `/ws` or `/api`; reserve paths early.
- LAN URL discovery on multi-interface machines; print all private IPv4s.
- Tunnel WebSocket upgrade failures; document proxy requirements now.

---

## 4. M1 — Movement and world

**Goal:** make the shared, server-authoritative world move convincingly.

### Deliverables

- Shared:
  - Constants from SPEC §17.
  - Seeded PRNG, math helpers.
  - Deterministic map generator: POIs, obstacles, crates, loot spawn points.
  - Canonical map serialization and SHA-256 hash.
  - Fixed-step player movement and collision helpers.
- Server:
  - Match state machine (`lobby → countdown → active`).
  - `match_start` with seed, map hash, `startsAt`, roster, config.
  - 30 Hz fixed tick loop with catch-up cap.
  - Input queue and validation.
  - Movement/collision system.
  - Interest-filtered snapshots at 15 Hz with `self`, `players`, `crates`, `zone` stub, `match`.
  - 5-second countdown and min-player cancellation.
- Client:
  - Map generation and hash verification.
  - Phaser `GameScene` with camera, world bounds, POI/obstacle/crate rendering.
  - Input sampling and 30 Hz send loop.
  - Local prediction and reconciliation.
  - Remote interpolation with 100 ms buffer.
  - Player rendering, name tags, aim indicator.
  - Basic HUD: health/armor placeholders, alive count, ping.
  - Minimap with self, POI outlines, zone placeholder.
- Debug tooling:
  - Optional FPS/ping/prediction overlay.
  - Artificial latency setting for local testing.

### Exit criteria

- Two players join, start a match, and move smoothly in the same map.
- Client and server map hashes match; a tampered seed/hash aborts cleanly.
- Movement is server-authoritative: impossible speed/teleport inputs are rejected.
- At 100 ms simulated latency, local movement feels responsive and remote players interpolate without visible snapping.
- Server holds 30 Hz with 16 idle clients; snapshots are 15 Hz.
- Minimap and camera behave at 960×540 and 1920×1080.

### Tests

- Unit: map determinism (same seed → same hash), movement/collision, interest filtering.
- Integration: join → start → move → snapshot; countdown cancellation; map hash mismatch.
- Manual: 100 ms latency, window blur (keys release), resize.

### Risks

- Prediction divergence; add correction smoothing and debug metrics early.
- Map generation fairness; review POI spacing and spawn placement.
- Snapshot filtering bugs; test entities entering/leaving radius.

---

## 5. M2 — Combat and loot

**Goal:** make the core PvP fight loop complete and authoritative.

### Deliverables

- Shared:
  - Weapon, rarity, ammo, consumable, and armor definitions.
  - Fire-rate, reload, and spread helpers.
  - Projectile and melee collision helpers.
- Server:
  - Weapons: pistol, SMG, shotgun, assault rifle, sniper, melee.
  - Projectile simulation, collision, damage, armor rules, deaths.
  - Fire-rate, ammo, reload, swap, and pickup validation.
  - Crates (destructible), floor loot, armor plates, rarity rolls, phase weighting stub.
  - Inventory: 2 weapons, 1 consumable stack, ammo reserves.
  - Instanced loot for 2 seconds; death drops.
  - Events: shot, hit, kill, pickup, crate break.
  - Stats: kills, damage, survival.
- Client:
  - Weapon rendering, tracers, muzzle flash, hit markers, damage numbers.
  - Loot beams by rarity and shape icons.
  - Inventory and pickup prompts.
  - HUD: weapon/ammo, reload progress, consumable, health/armor.
  - Kill feed.
  - Scoreboard (`Tab`).
  - Death screen and basic results stub.
- Audio: synthesized shot/reload/hit/pickup SFX (first pass).

### Exit criteria

- Two players can duel to elimination using all five ranged weapons and melee.
- Rarity modifiers apply correctly; loot beams are readable without color.
- Crates break and drop loot; death drops are pickupable.
- Server rejects rapid-fire, infinite-ammo, out-of-range pickup, and reload exploits.
- Damage, armor split, and elimination events match the spec.
- Results show placement, kills, damage, and survival time.

### Tests

- Unit: weapon state machines, rarity math, loot rolls, armor damage split.
- Integration: shoot/hit/kill flow; pickup validation; crate destruction; death drops.
- Manual: all weapons, all rarities, shotgun pellets, sniper range.

### Risks

- Combat feel and TTK; playtest early with placeholder art.
- Shotgun/projectile performance; cap projectiles and pool objects.
- Loot readability; test grayscale/colorblind simulation.

---

## 6. M3 — Zone and match loop

**Goal:** turn the sandbox into a complete battle royale match.

### Deliverables

- Server:
  - Zone phases from SPEC §10: wait/shrink, center sampling, interpolation, damage ticks.
  - Zone bypasses armor/overshield.
  - Win/draw detection and placement assignment.
  - Spectator target selection and interest filtering around the target.
  - `spectate` message handling.
  - `match_end` results table.
  - 15-second results timer and return to lobby.
  - Host migration, countdown cancellation, all-players-gone handling.
- Client:
  - Zone overlay, boundary, next-circle outline, phase timer, warnings.
  - Minimap zone circles.
  - Spectator UI with target cycling (`A`/`D`, click).
  - Results screen and rematch countdown.
  - Match state transitions and input lock.
- Server tests for full match lifecycle.

### Exit criteria

- A complete match runs through all five zone phases to a winner or draw.
- The final circle closes to radius 0 and forces an end.
- Eliminated players can spectate living players and cycle targets.
- Results appear for 15 seconds; everyone returns to the lobby; rematch uses a new seed.
- Host migration and countdown cancellation work.
- Zone damage and timings match the spec.

### Tests

- Unit: zone phase math, interpolation, damage ticks, placement ties.
- Integration: full match to `match_end`; spectator flow; rematch; disconnect during countdown.
- Manual: watch a full match at 1× and with shortened test timings.

### Risks

- Zone pacing; make timings configurable for playtests.
- Spectator filtering bugs; test target death and target disconnect.
- Match-end edge cases (simultaneous deaths, all disconnect).

---

## 7. M4 — PvE and roguelike

**Goal:** deliver the roguelike layer: scalable NPCs and powerup-driven abilities.

### Deliverables

- Server:
  - NPC archetypes: Grunt, Spitter, Brute.
  - AI state machines: idle, patrol, chase, attack, reposition.
  - Spawn population, phase scaling, elite cap, respawn checks, zone despawn.
  - NPC projectiles, melee, knockback, damage.
  - NPC drops: weapons, consumables, powerups.
  - Powerup pickup, slots, level-2 upgrades, duplicate rules.
  - V1 abilities:
    - Active: Blink, Heal, Shield, Shockwave.
    - Passive: Shield Regen, Swift, Overclock, Fast Hands.
  - Ability cooldowns, effects, modifiers, overshield rules.
  - Events: ability, npc_kill, powerup pickup.
- Client:
  - NPC rendering and health bars.
  - Powerup rendering and pickup prompts.
  - Ability HUD: active cooldown radial, passive icons, levels.
  - Ability VFX/SFX: blink trails, heal channel, shield bubble, shockwave ring.
  - Acquisition/upgrade toasts.
- Balance pass:
  - NPC density, scaling, drop rates.
  - Ability strength and cooldowns.
  - Zone pacing with PvE pressure.

### Exit criteria

- All three NPC archetypes spawn, scale by phase, chase/attack, and drop loot.
- Powerups drop only from NPCs; crates never drop them.
- All eight v1 abilities can be acquired, used, upgraded to level 2, and appear correctly in the HUD.
- Duplicate and full-slot rules behave as specified.
- NPCs outside the zone take damage and despawn.
- A match with NPCs and abilities completes without server errors or frame drops beyond budget.

### Tests

- Unit: NPC scaling, AI transitions, drop tables, ability cooldowns/levels, overshield.
- Integration: NPC combat, powerup pickup/upgrade, each ability effect, elite drops.
- Manual: play several full matches with PvE and abilities; verify readability.

### Risks

- Scope creep toward the full ability catalog; hold the 4+4 line.
- NPC AI quality and performance; cap population and use spatial hash queries.
- Balance snowballing; tune drop rates and elite caps.

---

## 8. M5 — Polish and self-host hardening

**Goal:** release candidate that a new user can self-host and play through a tunnel.

### Deliverables

- Client:
  - Final menu/lobby/results styling and responsive layout.
  - Settings: volume, mute, FPS/ping overlay, screen shake.
  - Lobby and match chat UI.
  - Reconnect UX with countdown and clear errors.
  - Accessibility pass: contrast, color-independent rarity, reduced motion option.
  - Spectator polish and scoreboard.
- Server:
  - Optional password flow and rate limits.
  - Max/min player configuration and full-server handling.
  - Reconnect grace and session replacement.
  - Origin allowlist and security headers/CSP.
  - Logging pass and graceful shutdown.
  - `/healthz` counters and `/api/info` final fields.
- Hosting:
  - Docker image finalized (non-root, healthcheck).
  - Tunnel guide: Cloudflare, ngrok, VS Code.
  - Reverse proxy example and troubleshooting table.
  - Public hosting warnings and password guidance.
- Quality:
  - [x] Playwright E2E suite (Chromium/Firefox/WebKit).
  - [x] 16-client load harness and 10-minute soak.
  - [x] Fuzzing for protocol/input validation.
  - [x] Automated browser/resize/tab matrix.
  - [x] Performance tuning against NFR budgets.
- Documentation:
  - README finalized; docs cross-checked; version/protocol updated.
  - Release checklist completed.

### Exit criteria

- [x] All acceptance criteria AC-01 through AC-11 in [SPEC.md](SPEC.md#16-acceptance-criteria) pass.
- [x] All NFR budgets in [SPEC.md](SPEC.md#15-non-functional-requirements) pass or have documented, accepted exceptions.
- [x] A new user can follow the README, start the server, and join over LAN. LAN URL path verified.
- [x] A remote player can join through an HTTPS tunnel and play without errors.
- [x] 16 headless clients + NPCs run for 10 minutes within tick, bandwidth, and memory budgets.
- [x] No known P0/P1 bugs; no unresolved placeholders in docs.
- [x] Version is tagged `v0.1.0`.

### Tests

- [x] Full E2E suite in Chromium, Firefox, and WebKit.
- [x] Load/soak: 16 clients, NPCs, full zone, reconnect churn.
- [x] Ten consecutive short matches with accelerated zone timings; verify memory returns to baseline.
- [x] Security: malformed messages, oversized payloads, rate-limit abuse, origin rejection.
- [x] Tunnel, password, server full, version mismatch, host migration, reconnect.
- [x] LAN URL join path verified; port-in-use error.

### Risks

- Late balance or netcode changes destabilizing release; freeze scope after M4.
- Tunnel provider quirks; keep the single-port design and document alternatives.
- Performance regressions; run the load harness on every netcode change.

---

## 9. Cross-cutting workstreams

| Workstream | M0 | M1 | M2 | M3 | M4 | M5 |
| --- | --- | --- | --- | --- | --- | --- |
| Netcode | Handshake/lobby | Input/snapshot, prediction | Combat events | Spectator filtering | Ability events | Reconnect, limits, load |
| Gameplay | — | Movement/map | Combat/loot | Zone/match loop | NPCs/abilities | Balance/polish |
| UI/UX | Menu/lobby | HUD/minimap | Inventory/kill feed | Spectator/results | Ability HUD | Settings/chat/accessibility |
| Content | — | POIs/props | Weapons/loot | Zone visuals | NPCs/abilities | VFX/SFX polish |
| Ops/security | Static/WS, Docker | Config/logs | Validation | State edge cases | Drop/cooldown authority | Password/CSP/rate limits, tunnels |
| QA | Handshake tests | Determinism/latency | Combat authority | Full-match tests | PvE/ability tests | E2E/load/fuzz/manual |

---

## 10. Definition of Done

A milestone or feature is done when:

- [ ] Code is implemented behind the documented protocol and shared constants.
- [ ] Unit tests cover new deterministic logic and edge cases.
- [ ] Integration or E2E tests cover the player-visible flow.
- [ ] `npm run typecheck && npm test && npm run build` passes.
- [ ] Performance budgets are measured and not regressed.
- [ ] Docs (SPEC, ARCHITECTURE, PROTOCOL, README) are updated for behavior changes.
- [ ] No secrets, debug logs, or placeholder TODOs remain in shipped paths.
- [ ] Manual QA for the milestone's exit criteria is recorded.
- [ ] No known P0/P1 bugs.

---

## 11. Release criteria for v0.1.0

- [x] All M0–M5 exit criteria met.
- [x] AC-01..AC-11 pass.
- [x] NFR-01..NFR-12 met or explicitly waived with rationale.
- [x] Docker image builds and runs as non-root with a passing healthcheck.
- [x] LAN and tunnel join paths verified.
- [x] 16-client soak test passes for 10 minutes.
- [x] Protocol version and client/server/shared versions are consistent.
- [x] README and docs contain no "planned" language for shipped features.
- [x] Git tag `v0.1.0` created with release notes in RELEASE.md.

### 11.1 Post-v0.1.0 additions

- [x] Server-managed bots that fill empty match slots, including solo starts.
- [x] Host-only web lobby bot control plus `--bots` / `BRR_BOTS` defaults and clamping.
- [x] Bots in movement, combat, loot, zone, NPC, placement, spectate, results, and reconnect roster paths.
- [x] Unit and integration coverage for bot configuration and solo matches.
- [x] Browser E2E coverage for the host bot control and non-host disablement.
- [ ] Playtest-driven bot difficulty and navigation tuning.

---

## 12. Post-v1 backlog

### Gameplay

- Full 10 active + 8 passive ability catalog.
- Z-axis: jumping, platforms, vertical combat, and the vertical abilities.
- Teams/duos with revive and friendly-fire rules.
- Smarter bot difficulty, personalities, and team-aware behavior.
- Additional weapons, NPC archetypes, elites, and map POIs.
- More consumables, armor tiers, and loot interactions.
- Match modifiers and daily seeds.
- Meta-progression or cosmetic unlocks (only if it does not compromise fairness).

### Netcode and platform

- Binary/delta snapshot encoding and snapshot prioritization.
- Lag compensation for hitscan or rewind-based weapons.
- WebTransport/UDP transport for competitive internet play.
- Multiple concurrent matches per process or worker pool.
- Server browser and matchmaking.
- Standalone client build with a server-address field.
- Replays, killcams, and improved spectator tools.
- Built-in TLS and certificate management.
- Admin console and moderation tools.
- Accounts, leaderboards, and persistent stats.
- Mobile/touch and gamepad support.
- Key remapping, localization, and deeper accessibility.
- Mod support and custom maps.

### Operations

- Prometheus metrics and dashboards.
- Structured match summaries and optional telemetry (opt-in).
- Autoscaling, CDN, and DDoS protection guidance.
- Anti-cheat and server-side anomaly detection.

---

## 13. Risks and mitigations

| Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- |
| Netcode feel misses the mark | Medium | High | Shared movement code, prediction/interpolation, latency simulation from M1, tunable constants |
| Bandwidth exceeds home uplink | Medium | High | Interest filtering, entity caps, compact snapshots, load tests; binary/delta in v2 |
| PvE/ability scope expands | High | Medium | Lock 4+4 abilities and three NPC archetypes for v1; backlog the rest |
| Balance snowballing | Medium | Medium | Phase scaling, elite caps, drop-rate tuning, playtests |
| Procedural maps feel unfair | Medium | Medium | POI spacing, spawn placement, fixed-seed tests, review |
| Tunnel/proxy issues | Medium | High | Single-port same-origin design, documented nginx/tunnel configs, manual checklist |
| Public server abuse | Medium | Medium | Password, rate limits, connection caps, WSS, hosting warnings |
| Performance regression late | Medium | High | Load harness in CI/nightly, budgets per milestone, profile early |
| Solo-developer timeline | High | Medium | Vertical slices, milestone gates, defer polish until M5 |
