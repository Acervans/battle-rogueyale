# Battle Rogueyale — Game & Product Specification

| | |
| --- | --- |
| **Status** | Implemented v0.1 |
| **Last updated** | 2026-12-05 |
| **Canonical for** | Gameplay, UX, content, functional and non-functional requirements |
| **Source material** | [`../BRAINSTORM.MD`](../BRAINSTORM.MD) (Spanish brainstorm; this spec supersedes it where they differ) |
| **Related** | [ARCHITECTURE.md](ARCHITECTURE.md), [PROTOCOL.md](PROTOCOL.md), [ROADMAP.md](ROADMAP.md) |

---

## 1. Overview

### 1.1 Summary

**Battle Rogueyale** is a top-down 2D, solo free-for-all battle royale for up to **16 players**, played in a desktop browser. A single self-hosted Node.js process serves the game client and the realtime WebSocket on one port. Players join by opening a direct URL such as `http://192.168.1.42:8080` or a tunnel URL; there is no account system, lobby service, or separate client download.

A match combines classic battle-royale pressure — a shrinking zone, contested loot, last player standing — with run-based roguelike progression: NPCs scale as the zone advances and drop powerups that grant a temporary active/passive ability loadout. All progression is reset when the match ends.

### 1.2 Design pillars

1. **Self-hosting is a first-class feature.** One command, one port, one URL. Direct-IP LAN play and single-port tunnels are supported by design, not as an afterthought.
2. **The server is authoritative.** Clients send inputs and receive filtered state. Movement speed, fire rate, ammo, cooldowns, pickups, and damage are validated server-side.
3. **Readable, fast top-down combat.** Twin-stick movement and aiming, short fights, clear weapon and rarity language, no hidden stats.
4. **The zone creates decisions.** Loot, NPC powerups, and the next safe circle compete for the player's time.
5. **Roguelike within a match, not across matches.** Powerups and NPC scaling create variety per run; no persistent upgrades.
6. **Small, understandable scope.** One lobby, one active match per server, 16-player target, in-memory state, no database.

### 1.3 Goals

- Deliver a complete playable match loop: join, lobby, spawn, loot, fight PvP and PvE, survive the zone, win or spectate, rematch.
- Make direct-IP and tunnel joining work without configuration beyond starting the server.
- Keep the client load small and the game playable at 60 FPS on integrated graphics.
- Make the game understandable within one match without a tutorial.
- Provide a spec that is implementation-ready: concrete numbers, tables, flows, and acceptance criteria.

### 1.4 Non-goals (v1)

- Accounts, login, profiles, persistent progression, or statistics storage.
- Matchmaking, server browser, or multiple concurrent matches per process.
- Teams/duos, revive/downed states, or friendly fire rules.
- Mobile/touch or gamepad support.
- A height/Z axis (jumping, platforms, vertical combat).
- Replays, killcams, or free-camera spectator tools.
- Built-in TLS certificate management (use a tunnel or reverse proxy).
- Binary or delta-encoded networking (JSON v1).
- Anti-cheat beyond server authority and validation.
- Localization, key remapping, or accessibility certifications.

---

## 2. Platform and requirements

| Area | Requirement |
| --- | --- |
| Client | Desktop browser, keyboard + mouse, WebGL 2 |
| Browsers | Latest two stable versions of Chrome/Edge, Firefox, and Safari |
| Display | Responsive canvas; minimum 960 × 540; target 1920 × 1080 |
| Client performance | 60 FPS target on integrated graphics at 1080p |
| Network | LAN, port-forwarded internet, or single-port tunnel |
| Latency | Playable up to ~150 ms RTT; ideal under 60 ms |
| Server | Node.js 22 LTS or newer; Linux/macOS/Windows; 2 vCPU / 2 GB recommended |
| Server performance | 30 Hz simulation for 16 players + 40 NPCs on the reference server |
| Install | No client install; browser only |
| Accounts | None |

The game is desktop-first. Mobile layouts may render but are unsupported in v1.

---

## 3. Core loop and match flow

### 3.1 Session flow

```
Open server URL
      |
      v
[Menu] name entry, server info, optional password
      |
      v
[Lobby] player list, host controls, chat
      |
      v
[Countdown 5 s] map generated from seed
      |
      v
[Active match] spawn -> loot -> PvP/PvE -> zone phases
      |
      +--> eliminated -> [Spectator] -> [Results]
      |
      +--> last player alive -> [Results]
      |
      v
[Results 15 s] placement, kills, damage, survival time
      |
      v
[Lobby] rematch or leave
```

### 3.2 Rules

- **Mode:** solo free-for-all. No teams in v1.
- **Players:** 2 participants minimum to start (humans plus server bots); 16 default maximum including bots (server-configurable up to 32; 16 is the performance target).
- **Host:** the first connected player in the lobby. Host starts the match. If the host leaves, host passes to the next connected player.
- **Bots:** the server can fill empty slots with bot players. The default is 3 bots (`--bots` / `BRR_BOTS`), capped to `maxPlayers - 1`; the host can change the count from the web lobby with a stepper/input. Effective bots are clamped to `maxPlayers - connectedHumans`, so bots never take a human slot. Bots use normal spawns, movement, combat, loot, abilities, NPC interaction, zone rules, placement, and results, and are labeled `BOT <name>`.
- **Start:** the host may start once at least the minimum number of participants is present, counting bots. No ready-check gate in v1. Connected humans and the effective bots are included in the match; disconnected lobby players are removed when the match starts.
- **Countdown:** 5 seconds. The map is generated during the countdown from the match seed. Players cannot move or fire until the match starts.
- **Spawning:** each player spawns at a random POI inside the initial safe circle, at least 400 units from other players where the map allows.
- **Spawn protection:** 2 seconds of damage immunity at spawn, canceled early if the player fires.
- **No drop phase:** there is no parachute or skydiving sequence.
- **Elimination:** at 0 HP a player is eliminated. No downed state, no revive, no respawn. Bots are eliminated by the same rules.
- **Win condition:** last player alive, including bots. If all remaining players die in the same tick, the match is a draw.
- **Match cap:** the final zone closes to radius 0, forcing an end; no separate time limit.
- **Results:** 15 seconds, then the server returns everyone still connected to the lobby for a rematch with a new seed.
- **New joins during an active match:** rejected. Only reconnecting players with a valid session may resume.
- **Server lifetime:** one lobby and one active match per server process. The lobby persists across matches until the process stops.

### 3.3 Disconnects and reconnect

- A disconnected player remains in the match for **45 seconds**, vulnerable and without input.
- Reconnecting with the session token within the grace period resumes control and receives a full snapshot.
- If the player is eliminated while disconnected, the session cannot resume.
- If the host disconnects in the lobby, host transfers immediately.
- If the active match falls below one connected, living player, the match ends and the server returns to the lobby.
- A server restart invalidates all sessions; clients return to the menu.

---

## 4. World and map

### 4.1 Dimensions and generation

| Property | Value |
| --- | --- |
| World size | 3200 × 3200 world units |
| Tile size | 32 units (100 × 100 tiles) |
| Generation | Seeded, deterministic, procedural |
| Seed | 32-bit unsigned, server-generated per match, or fixed by `BRR_SEED` for testing |
| Map hash | SHA-256 of the canonical map descriptor, verified by clients |
| Shared code | Map generation lives in `packages/shared` so client and server produce the same map |

The server sends only the seed and map hash in `match_start`. The client regenerates the map locally during the countdown. A hash mismatch is a fatal protocol error.

### 4.2 Points of interest (POIs)

The generator places **8–12 POIs** with a minimum separation of 500 units, biased toward the map interior. POI types:

| POI | Character | Loot density | Notes |
| --- | --- | --- | --- |
| Warehouse | Rectangular building with interior walls and two entrances | High | Close-quarters fights |
| Camp | Tents, crates, low cover | Medium | Open sightlines |
| Ruins | Broken walls and pillars | Medium | Mixed cover |
| Gas station | Small building, pumps, forecourt | Medium | Chokepoint |
| Bunker | Compact fortified structure | Very high | Elite NPC spawn, high-risk loot |

Between POIs the generator scatters rocks, trees, fences, and small cover. All solid obstacles block movement and projectiles. Crates are destructible and drop loot.

### 4.3 Loot and spawn distribution

- Floor loot and crates are concentrated in POIs; low-value ammo and consumables are scattered between POIs.
- Weapon rarity weights shift toward higher tiers as zone phases advance (see §7.2).
- Player spawns are chosen from POIs inside the initial safe circle. Spawn points are not reused within a match.
- The map contains no vehicles, doors, or vertical traversal in v1.

### 4.4 Visibility and information

- The client renders only what its camera can see, plus a small margin.
- The server filters snapshots by interest radius (see ARCHITECTURE.md): **1200 units** for players, NPCs, projectiles, and crates; **900 units** for loot.
- The client applies an **800-unit vision radius** around the local player. Players, NPCs, loot, and crates fade out near the edge and are hidden beyond it; the minimap applies the same radius.
- The minimap shows the player, the current and next safe circles, and POI outlines. It does not reveal enemies outside the vision radius.
- A radial vignette frames the vision edge; the main camera still renders terrain beyond it.

---

## 5. Player

### 5.1 Base stats

| Stat | Value |
| --- | --- |
| Collision radius | 16 units |
| Base move speed | 220 units/s |
| Acceleration | 2000 units/s² |
| Max health | 100 |
| Max armor | 100 |
| Starting health / armor | 100 / 0 |
| Starting weapons | Common Pistol (gun slot 1), empty gun slot 2, Common Melee (separate always-ready slot) |
| Starting consumable | 1 Bandage |
| Starting ammo | 24 light reserve (12 loaded) |
| Respawn | None |

### 5.2 Movement and collision

- Movement is twin-stick: WASD moves, the mouse aims independently.
- The player collides with solid world geometry as a circle against axis-aligned rectangles and circles.
- Movement is server-simulated at a fixed 30 Hz timestep and client-predicted from the same shared code.
- There is no sprint, crouch, prone, or jump in v1.
- Movement speed modifiers stack additively and are capped at +30%.

### 5.3 Health, armor, and damage

- **Health** is the primary life pool. At 0 HP the player is eliminated.
- **Armor** absorbs **60%** of incoming damage until depleted; the remaining **40%** goes to health. Armor is depleted by the absorbed amount.
- **Overshield** from the Shield ability absorbs damage before armor and health, up to its pool.
- **Zone damage** bypasses armor and overshield and hits health directly.
- Healing cannot exceed 100 HP. Armor restoration cannot exceed 100 armor.
- Damage numbers and hit direction indicators are shown client-side; exact enemy health is not revealed.

### 5.4 Controls

| Input | Action |
| --- | --- |
| `W` `A` `S` `D` | Move |
| Mouse | Aim |
| Left mouse | Fire (held for automatic weapons) |
| `R` | Reload |
| `E` or right mouse | Interact / pick up / break crate |
| `F` | Melee attack |
| `Q` | Activate equipped active ability |
| `1` / `2` or mouse wheel | Equip gun slot 1 / 2 |
| `3` | Use consumable |
| `Tab` | Hold scoreboard |
| `Esc` | Menu (settings, leave match) |

Key remapping is not supported in v1.

---

## 6. Combat

### 6.1 Model

- All ranged weapons fire **server-simulated projectiles**; the client shows predicted muzzle flash and tracers, but hits are authoritative on the server.
- Melee is a short-range cone check on the server. It is always available on `F` and does not occupy a gun slot.
- The server enforces fire rate, magazine state, reload state, ammo reserves, and line of sight through projectile collision.
- There is no hitscan and no lag compensation in v1. High-ping players are at a disadvantage; the 100 ms interpolation buffer favors stability over peek advantage.
- Projectiles collide with players, NPCs, solid obstacles, and destructible crates.
- Damage is applied on the server tick. The client receives hit events for VFX/SFX.

### 6.2 Weapons

Lootable guns and melee upgrades can appear at any rarity. The starting Pistol and Melee are Common only; the Pistol is not part of the loot table.

| Weapon | Ammo | Base damage | Fire rate | Magazine | Reload | Range | Projectile speed | Spread | Pellets |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Pistol | Light | 18 | 4.0/s | 12 | 1.2 s | 600 | 900 | 3.0° | 1 |
| SMG | Light | 9 | 12.0/s | 30 | 1.6 s | 500 | 950 | 7.0° | 1 |
| Shotgun | Shells | 8 | 1.1/s | 6 | 2.2 s | 350 | 800 | 12.0° | 6 |
| Assault Rifle | Heavy | 14 | 8.0/s | 30 | 1.8 s | 750 | 1200 | 4.0° | 1 |
| Sniper Rifle | Heavy | 60 | 0.7/s | 5 | 2.5 s | 1200 | 2000 | 0.5° | 1 |
| Melee | None | 15 | 2.0/s | — | — | 60 | — | 60° cone | 1 |

- **Ammo types:** Light, Heavy, Shells. Reserves are capped at 180 / 120 / 60 respectively.
- **Ammo pickups:** 30 light, 20 heavy, or 8 shells.
- **Reloading** can be canceled by swapping weapons or firing a different weapon; the reload restarts when the weapon is equipped again.
- **Auto-reload** starts 0.3 s after a shot empties the magazine, if reserve ammo exists.
- **Shotgun** pellets are independently simulated with the listed spread.
- **Melee** hits valid targets inside the cone, including crates, only when no wall blocks the line to the target; it has no ammo and cannot be reloaded. Its rarity can be upgraded by picking up a better melee weapon, which drops the old one.
- **Weapon swapping** takes 0.25 s; firing is disabled during the swap.
- **Drop on death:** equipped guns, non-common melee upgrades, reserve ammo, and consumables drop as loot. Abilities are lost.

### 6.3 Rarity modifiers

Rarity applies to a weapon's damage, magazine size, reload time, and spread.

| Rarity | Color | Damage | Magazine | Reload | Spread | Base spawn weight |
| --- | --- | --- | --- | --- | --- | --- |
| Common | Gray `#9CA3AF` | ×1.00 | +0% | −0% | −0% | 50 |
| Uncommon | Green `#22C55E` | ×1.10 | +10% | −5% | −5% | 28 |
| Rare | Blue `#3B82F6` | ×1.20 | +20% | −10% | −10% | 14 |
| Epic | Purple `#A855F7` | ×1.35 | +30% | −15% | −15% | 6 |
| Legendary | Gold `#F59E0B` | ×1.50 | +50% | −20% | −20% | 2 |

Magazine sizes round to the nearest integer. Rarity is always indicated by color **and** a shape/icon on the loot beam and inventory slot for colorblind readability.

### 6.4 Consumables

| Consumable | Effect | Use time | Interrupts | Stack |
| --- | --- | --- | --- | --- |
| Bandage | Restore 15 HP, up to 75 HP | 3 s | Damage, firing | 3 |
| Medkit | Restore 50 HP, up to 100 HP | 5 s | Damage, firing | 3 |
| Shield Cell | Restore 25 armor, up to 100 | 2 s | Damage, firing | 3 |

- Using a consumable slows movement to 50% and is canceled if the player takes damage or fires.
- A canceled use consumes the item only if the effect had started; partial healing is applied proportionally to elapsed channel time.
- Only one consumable type occupies the consumable slot at a time; picking up a different type swaps it and drops the old stack.

---

## 7. Loot and inventory

### 7.1 Inventory

| Slot | Capacity | Rules |
| --- | --- | --- |
| Gun slots | 2 | A better copy of an equipped gun replaces that slot; otherwise pickups fill an empty slot, then replace the active slot. The replaced weapon drops |
| Melee slot | Always available | Separate from gun slots; a better melee pickup replaces it and drops the old melee |
| Consumable slot | 1 type, up to 3 | Picking a different type swaps; the old stack drops |
| Active ability | 1 | Filled by powerup drops |
| Passive abilities | 2 | Filled by powerup drops |
| Ammo | Light 180 / Heavy 120 / Shells 60 | Auto-pickup within 48 units |

### 7.2 Loot sources

- **Floor loot:** weapons, ammo, consumables, and armor plates at POIs. Armor plates restore 25 armor instantly on pickup and do not use the consumable slot.
- **Crates:** destructible containers with 100 HP. Breaking one drops 1–2 items. Crates never drop powerups.
- **NPC drops:** weapons, consumables, and powerups. Powerups originate from NPCs (see §8); swapping an ability drops the old one.
- **Player deaths:** equipped weapons, ammo, and consumables drop; abilities do not.

### 7.3 Pickup rules

- Ammo and armor plates are picked up automatically within 48 units if the player can benefit from them.
- Weapons, consumables, and powerups require `E` (or right mouse) within 48 units.
- Dropped loot (from crates, NPCs, or player deaths) is pickup-locked to the player who caused the drop for the first 2 seconds, preventing instant theft; after that it is free-for-all. Floor loot is not locked.
- Weapons fill an empty slot first; when both are full, a pickup replaces the active slot. Upgrading a non-active same-weapon slot does not switch the active slot.

### 7.4 Rarity distribution by phase

Base weights from §6.3 are adjusted per zone phase. Later phases bias toward higher tiers:

| Phase | Common | Uncommon | Rare | Epic | Legendary |
| --- | --- | --- | --- | --- | --- |
| 1 | 50 | 28 | 14 | 6 | 2 |
| 2 | 40 | 30 | 18 | 9 | 3 |
| 3 | 30 | 30 | 22 | 13 | 5 |
| 4 | 20 | 28 | 26 | 18 | 8 |
| 5 | 12 | 24 | 28 | 24 | 12 |

Weights are relative; the server rolls each loot spawn independently.

---

## 8. PvE NPCs

### 8.1 Archetypes

| NPC | HP | Damage | Speed | Attack | Aggro radius | Spawns from |
| --- | --- | --- | --- | --- | --- | --- |
| Grunt | 40 | 8 melee | 140 | 0.8 s cooldown, 50 range | 300 | Phase 1 |
| Spitter | 30 | 6 projectile | 100 | 1.5 s cooldown, 450 range | 350 | Phase 1 |
| Brute (elite) | 150 | 20 melee + knockback | 90 | 1.2 s cooldown, 60 range | 250 | Phase 2 |

### 8.2 Scaling

- NPC health scales as `HP × (1 + 0.25 × (phase − 1))`.
- NPC damage scales as `damage × (1 + 0.20 × (phase − 1))`.
- Scaling caps at phase 5 (2.0× health, 1.8× damage).
- Elite NPCs additionally gain +10% speed per phase after phase 2.

### 8.3 Population and spawning

- 24 NPCs at match start.
- +8 NPCs when each new zone phase begins, up to a living cap of 40.
- At most 3 Brutes alive at once.
- A respawn check runs every 20 seconds to maintain the target population, spawning at POIs away from players.
- NPCs outside the safe zone take zone damage and despawn after 10 seconds outside.
- NPCs do not attack during the countdown.
- NPC kills count toward scoreboard and results but never affect placement.

### 8.4 AI behavior

NPCs use a server-side state machine: idle → patrol → chase → attack → reposition.

- **Grunt:** chases the nearest player within aggro range, attacks in melee only with line of sight, avoids solid obstacles with simple steering.
- **Spitter:** maintains range, strafes, fires projectiles with a short telegraph.
- **Brute:** slow chase, heavy melee with knockback, briefly winds up before attacking; losing line of sight cancels the windup.
- NPCs do not coordinate, flank, or use abilities.
- NPCs prefer players over other NPCs and do not fight each other.
- NPCs use the same collision and projectile rules as players.

### 8.5 Drops

| NPC | Weapon drop | Consumable drop | Powerup drop |
| --- | --- | --- | --- |
| Grunt | 10% | 20% | 8% |
| Spitter | 10% | 20% | 8% |
| Brute | 40% | 50% | 35% |

Each roll is independent. Powerup drops are the only source of abilities.

---

## 9. Powerups and abilities

### 9.1 Loadout rules

- **Slots:** 1 active ability, 2 passive abilities.
- **Acquisition:** pressing `E` within 48 units of a powerup. Powerups drop from NPCs; a swapped-out ability is also dropped for pickup.
- **Auto-fill:** a powerup fills a matching empty slot.
- **Duplicates:** picking up a duplicate upgrades the ability from level 1 to level 2. A level-2 duplicate cannot be picked up.
- **Full slots:** a different active ability replaces the current active; a different passive replaces the lowest-level passive (oldest on a tie). The replaced ability drops with its level preserved.
- **HUD:** the ability panel shows the active ability's level; passive labels include their levels.
- **Persistence:** abilities last until the match ends or the player is eliminated. They are not dropped on death.
- **Presentation:** active powerups glow cyan; passive powerups glow amber. Icons and labels accompany color.

### 9.2 V1 active abilities

| Ability | Effect (L1) | Effect (L2) | Cooldown | Notes |
| --- | --- | --- | --- | --- |
| Blink | Teleport up to 250 units toward aim | 350 units | 8 s | Cannot land inside solid geometry; brief pre/post effect |
| Heal | Channel 3 s, restore 40 HP | 60 HP | 20 s | Interrupted by damage or firing; move at 50% |
| Shield | Gain a 60-point overshield for 3 s | 90 points | 25 s | Absorbs damage before armor/health |
| Shockwave | 200-unit radius, 10 damage, push 350; self-push 150 toward aim | 300 radius, 15 damage, push 500; self-push 250 | 12 s | Also usable as a short mobility burst |

### 9.3 V1 passive abilities

| Ability | Effect (L1) | Effect (L2) | Notes |
| --- | --- | --- | --- |
| Shield Regen | After 5 s without damage, restore 8 armor/s | 12 armor/s | Stops at max armor |
| Swift | +10% move speed | +18% move speed | Stacks with other speed modifiers to the +30% cap |
| Overclock | −15% active ability cooldowns | −25% | Applies to the equipped active ability |
| Fast Hands | −25% reload time | −40% | Stacks multiplicatively with weapon rarity reload bonus |

### 9.4 Post-v1 catalog

The full brainstorm catalog remains design intent for later milestones:

- **Active:** Invisibility, Barrier, Mine, Mobility Sphere, Platform, Impact Jump.
- **Passive:** Quick Recovery, Improved Jump, Nearby Detection, Resistance.
- Vertical abilities (Platform, Impact Jump, Improved Jump) require the Z-axis backlog item.

### 9.5 Ability HUD

- Active ability icon with cooldown radial and keybind (`Q`).
- Two passive ability icons.
- Level indicator (1 or 2) on each icon.
- A brief toast when an ability is acquired or upgraded.

---

## 10. The zone

### 10.1 Phase table

| Phase | Wait | Shrink | Radius from → to | Damage/s outside |
| --- | --- | --- | --- | --- |
| 1 | 120 s | 60 s | 1600 → 1250 | 1 |
| 2 | 75 s | 50 s | 1250 → 900 | 2 |
| 3 | 60 s | 45 s | 900 → 600 | 4 |
| 4 | 45 s | 35 s | 600 → 350 | 7 |
| 5 | 30 s | 30 s | 350 → 0 | 12 |

Total zone schedule: **550 seconds** (about 9 minutes 10 seconds), plus the 5-second countdown. All values are server-configurable defaults.

### 10.2 Rules

- The initial center is randomly placed in the central 50% of the map. Each next circle is sampled so it lies fully inside the previous circle.
- The zone is inactive during the opening 120-second wait: no boundary is shown, no damage is applied, and bots ignore it. The first circle becomes active when phase 1 shrinking starts.
- During the wait phase the current safe circle is static and the next circle is shown as an outline.
- During the shrink phase the safe circle interpolates linearly to the next circle.
- Damage ticks once per second while outside the safe circle.
- Zone damage bypasses armor and overshield.
- The final circle closes to radius 0; there is no safe ground.
- Players and NPCs outside the zone take damage; NPCs despawn after 10 seconds outside.
- Zone state is global and always included in snapshots.

### 10.3 Presentation

- Outside-zone screen tint and edge warning.
- Safe-circle boundary visible in the world and on the minimap.
- Next-circle outline and countdown timer.
- Phase-change announcement and audio cue.

---

## 11. Match results, spectator, and chat

### 11.1 Spectator

- Eliminated players become spectators and follow a living player.
- `A` / `D` or clicking cycles between living players.
- Spectators see the followed player's public state, the zone, and the kill feed; they do not see private inventories.
- Spectators cannot send match chat while the match is active.
- If all players are eliminated, the match ends immediately.

### 11.2 Results

Shown for 15 seconds after the match ends:

| Field | Description |
| --- | --- |
| Placement | 1..N, ties share placement if simultaneous |
| Kills | Player eliminations |
| NPC kills | PvE eliminations |
| Damage dealt | Total damage to players and NPCs |
| Survival time | Time from match start to elimination or win |
| Abilities collected | Active/passive powerups acquired |
| Winner banner | Winner name and color |

After 15 seconds, all connected players return to the lobby. The host may start a rematch with a new seed.

### 11.3 Chat

- Channels: lobby and match. One text channel at a time.
- Lobby chat: all connected players.
- Match chat: living players may send; spectators and eliminated players may read but not send until the results screen.
- Limit: 120 characters, 2 messages per 2 seconds, plain text only.
- Chat is not persisted.
- Names and chat are rendered with `textContent`; HTML is never interpreted.

---

## 12. UX and UI

### 12.1 Screens

| Screen | Contents |
| --- | --- |
| Menu | Game title, server name, player count, name field, optional password field, Join button, server version, connection status |
| Lobby | Player list with host marker and colors, host Start button, seed display, chat, settings, leave |
| Countdown | Map loading progress, 5-second countdown, controls reminder |
| Game HUD | Health/shield bars, centered loadout with gun slots, melee, consumable, ability, passives, minimap, zone timer, players alive, kill feed, ping/FPS, vision-limited entities, crate health |
| Scoreboard | Hold `Tab`: name, kills, NPC kills, damage, alive/spectating |
| Spectator | Followed player, cycle controls, match state, chat read-only |
| Results | Winner, placement table, stats, rematch countdown |
| Settings | Volume, mute, FPS/ping overlay, name change (lobby only) |
| Error modal | Version mismatch, server full, wrong password, connection lost, session expired |

### 12.2 Join flow

1. Player opens `http://<server-ip>:<port>` or a tunnel URL.
2. The client loads, fetches `GET /api/info` for the server name, capacity, version, and password requirement, then connects to `ws(s)://<same-host>/ws` when the player joins.
3. The menu shows server name, current players, and whether a password is required.
4. Player enters a display name (2–16 characters) and optional password.
5. On success, the player enters the lobby. On failure, the error modal explains why.
6. There is no manual server-address field: the page URL is the server address.

### 12.3 HUD details

- Health bar: 0–100, red.
- Armor bar: 0–100, blue; overshield shown as a lighter overlay.
- Weapon panel: name, rarity color/icon, magazine / reserve, reload progress.
- Consumable panel: icon, count, use progress.
- Ability panel: active cooldown radial and two passive icons.
- Minimap: top-right, player arrow, safe/next circles, POI outlines.
- Zone panel: phase, state (waiting/shrinking), timer.
- Alive counter: players and NPCs separately.
- Kill feed: last 5 events.
- Ping and optional FPS in a corner.
- Damage vignette and hit-direction indicators.

### 12.4 Visual style

- Clean top-down flat-color rendering with strong silhouettes.
- Player: colored circle with a directional barrel/aim indicator and name tag.
- NPCs: distinct shapes and colors per archetype; health bar when damaged.
- Loot: colored beams by rarity plus shape icons.
- Procedural vector graphics in v1; no external art dependency.
- Screen shake and particles are optional polish, capped for readability.

### 12.5 Accessibility

- Rarity is never conveyed by color alone.
- HUD text is high-contrast and scalable via browser zoom.
- Mute and volume controls.
- No flashing content above 3 Hz.
- Key remapping, colorblind modes, and screen-reader support are post-v1.

---

## 13. Audio

- Synthesized Web Audio SFX in v1: shots, reloads, hits, eliminations, pickups, ability activation, zone warnings, UI clicks.
- Optional ambient music is post-v1.
- Master volume and mute persisted in browser local storage.
- Audio is cosmetic; no gameplay-critical audio-only information in v1.

---

## 14. Functional requirements

| ID | Requirement |
| --- | --- |
| FR-01 | The server serves the built client and the WebSocket on a single HTTP port. |
| FR-02 | Players join by opening the server URL; no manual server-address entry is required. |
| FR-03 | The lobby lists connected players, marks the host, and lets the host start a match when the minimum participant count (humans plus bots) is met. |
| FR-04 | A match supports up to the configured maximum (default 16, including bots) in solo free-for-all. |
| FR-05 | The server is authoritative for movement, combat, loot, NPCs, abilities, and the zone. |
| FR-06 | The map is generated deterministically from a seed shared by server and client; a hash mismatch aborts the match with a clear error. |
| FR-07 | The zone advances through five configured phases with shrinking circles and escalating damage. |
| FR-08 | NPCs spawn, scale with the zone phase, fight players, and drop weapons, consumables, and powerups. |
| FR-09 | Four active and four passive abilities are acquirable from NPC powerups, with level-2 upgrades. |
| FR-10 | Eliminated players can spectate living players and see results. |
| FR-11 | The server returns players to the lobby for a rematch after results. |
| FR-12 | An optional server password can be required before joining. |
| FR-13 | Disconnected players can reconnect within 45 seconds using a session token. |
| FR-14 | Lobby and match chat are available with rate limits and sanitization. |
| FR-15 | The server can be configured by CLI flags and environment variables, and prints joinable URLs at startup. |
| FR-16 | A Docker image and documented tunnel/port-forward paths exist for self-hosting. |
| FR-17 | `/healthz` and `/api/info` expose liveness and non-secret server metadata. |
| FR-18 | The client shows clear errors for version mismatch, full server, wrong password, session expiry, and lost connection. |
| FR-19 | The server shuts down gracefully on SIGINT/SIGTERM, closing sockets with a reason. |
| FR-20 | No accounts, database, or persistent player data exist in v1. |
| FR-21 | The host can set the bot count from the web lobby, and the server fills available slots with AI-controlled players that count toward the minimum, win condition, and results. |

---

## 15. Non-functional requirements

| ID | Requirement |
| --- | --- |
| NFR-01 | Server simulation runs at 30 Hz; snapshots are sent at 15 Hz; inputs are accepted at up to 30 Hz. |
| NFR-02 | With 16 players and 40 NPCs, server tick p95 is under 8 ms on the reference server (2 vCPU / 2 GB). |
| NFR-03 | The client targets 60 FPS at 1080p on integrated graphics and uses under 150 MB RAM after a match. |
| NFR-04 | Initial client payload is under 3 MB compressed, excluding the browser cache. |
| NFR-05 | Typical per-client downstream bandwidth is under 100 KB/s; worst case is under 250 KB/s at 16 players. |
| NFR-06 | Gameplay remains responsive at 150 ms RTT through prediction and interpolation. |
| NFR-07 | The server validates all client input and rejects malformed or impossible actions without crashing. |
| NFR-08 | Rate limits cap inputs, chat, pings, and connection attempts per IP. |
| NFR-09 | The client works in the latest two stable versions of Chrome/Edge, Firefox, and Safari. |
| NFR-10 | The server logs match lifecycle and errors but collects no telemetry and stores no personal data. |
| NFR-11 | The spec, hosting guide, and protocol are sufficient for a new user to self-host and join by IP. |
| NFR-12 | The server remains stable for at least 10 consecutive matches without memory growth beyond a documented bound. |

---

## 16. Acceptance criteria

| ID | Criterion |
| --- | --- |
| AC-01 | A fresh checkout can run `npm ci && npm run build && npm start`; the server prints local and LAN join URLs; two browsers on the LAN open the URL, join the lobby, start a match, play to a winner, and rematch. |
| AC-02 | A player can join through a single-port HTTPS tunnel (Cloudflare quick tunnel or VS Code port forwarding) and play without mixed-content or CORS errors. |
| AC-03 | 16 headless clients plus NPCs sustain 30 Hz ticks and 15 Hz snapshots within NFR-02 and NFR-05 for 10 minutes. |
| AC-04 | The map generated by the client matches the server's hash for the same seed; a mismatch produces a clear fatal error. |
| AC-05 | All five zone phases trigger in order, deal the configured damage, and end the match by closure. |
| AC-06 | All three NPC archetypes spawn, scale, fight, and drop loot; powerups drop only from NPCs. |
| AC-07 | All eight v1 abilities can be acquired, used, upgraded to level 2, and are visible with cooldowns in the HUD. |
| AC-08 | Malformed messages, impossible fire rates, out-of-range pickups, and invalid actions are rejected; fuzzing does not crash the server. |
| AC-09 | Version mismatch, server full, wrong password, session expiry, and host migration all show correct UI and recover without a restart. |
| AC-10 | A player can disconnect mid-match and reconnect within 45 seconds to resume; after elimination, resume is refused. |
| AC-11 | The README, SPEC, ARCHITECTURE, and PROTOCOL documents are mutually consistent, all cross-links resolve, and open questions are explicitly listed. |
| AC-12 | A solo host can set a bot count in the lobby, start a match at the minimum, see bots move/fight/loot/enter the zone, and receive bot-labeled results; non-hosts cannot change the bot count. |

---

## 17. Default balance and configuration

These values are the starting point for playtesting and live in server/shared config.

| Parameter | Default |
| --- | --- |
| Max players | 16 (includes bots) |
| Min players | 2 (includes bots) |
| Bots | 3 default (capped to `maxPlayers - 1`; host-adjustable 0 to `maxPlayers - 1`) |
| Countdown | 5 s |
| Results duration | 15 s |
| Reconnect grace | 45 s |
| Server tick | 30 Hz |
| Snapshot rate | 15 Hz |
| Input rate | 30 Hz |
| World size | 3200 × 3200 |
| Interest radius (players/NPCs/projectiles/crates) | 1200 |
| Interest radius (loot) | 900 |
| Player speed | 220 units/s |
| Player health / armor | 100 / 100 max |
| Starting kit | Common Pistol, Common Melee, 1 Bandage, 24 light reserve (12 loaded) |
| NPC start population | 24 |
| NPC population cap | 40 |
| NPC population gain per phase | +8 |
| Zone schedule total | 550 s |
| Chat rate | 2 messages / 2 s |
| Max message size (client → server) | 8 KB |

Server CLI/environment configuration is documented in [ARCHITECTURE.md](ARCHITECTURE.md#13-configuration-and-self-hosting).

---

## 18. Open questions and future work

Non-blocking for v1:

- Final game name and branding.
- Art direction beyond procedural vector shapes.
- Whether teams/duos become the primary mode after v1.
- Timing and design of the Z-axis (jumping, platforms, vertical abilities).
- Bot difficulty, personality, and navigation tuning after playtests.
- Multiple concurrent matches and a server browser.
- Binary/delta networking and lag compensation for larger player counts.
- Meta-progression or cosmetic unlocks.
- License choice.

Deferred catalog, modes, and platform work are tracked in [ROADMAP.md](ROADMAP.md#12-post-v1-backlog).
