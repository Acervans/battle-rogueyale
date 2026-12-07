# Battle Rogueyale — Wire Protocol v1

| | |
| --- | --- |
| **Status** | Implemented v0.1 |
| **Last updated** | 2026-12-05 |
| **Protocol version** | `1` |
| **Transport** | WebSocket, UTF-8 JSON text frames |
| **Related** | [SPEC.md](SPEC.md), [ARCHITECTURE.md](ARCHITECTURE.md), [ROADMAP.md](ROADMAP.md) |

---

## 1. Scope

This document defines the client/server protocol for v1: connection lifecycle, handshake, lobby, match input, snapshots, events, chat, errors, reconnects, limits, and examples. It is the contract between `apps/client` and `apps/server`; message types and validators live in `packages/shared/src/protocol.ts`.

The protocol is intentionally simple: **WebSocket + JSON + full filtered snapshots**. Binary encoding, delta compression, and unreliable transports are post-v1.

---

## 2. Transport and connection

| Property | Value |
| --- | --- |
| URL | `ws://<host>/ws` or `wss://<host>/ws` |
| Derivation | Client uses `location.host` and `location.protocol` |
| Path | `/ws` only; other upgrade paths are rejected |
| Encoding | UTF-8 JSON text frames |
| Compression | `permessage-deflate` disabled in v1 |
| Max client message | 8 KB |
| Max server message | 64 KB |
| Handshake timeout | 10 seconds from socket open to valid `hello` |
| Ping interval | Client sends every 1–2 seconds |

The client and server are same-origin. The server accepts upgrades only on `/ws`, and by default only from its own origin. `BRR_ALLOWED_ORIGINS` may add origins for development or unusual proxies.

### 2.1 Connection states

```
CONNECTING -> HANDSHAKING -> LOBBY -> COUNTDOWN -> ACTIVE -> RESULTS -> LOBBY
                    |            |          |          |
                    +------------+----------+----------+--> CLOSED
```

A connection that fails the handshake is closed with an application close code and an `error` message where possible.

---

## 3. Encoding conventions

- All messages are JSON objects with a `type` string discriminator.
- Server-to-client messages include `serverTime`: Unix epoch milliseconds from the server clock.
- Match messages include `tick`: the simulation tick, starting at 0 when the match becomes active.
- Coordinates are world units. Snapshots round positions to 0.1 units, velocities to 0.1, and angles to 0.001 radians.
- Angles are radians in `[0, 2π)`.
- All match entities (players, NPCs, projectiles, loot) use one match-scoped numeric ID space, so an ID is unambiguous wherever it is referenced. Player IDs are assigned from this space, remain stable for the session and across reconnects, and are reused only by that player.
- Crate IDs come from the deterministic map and live in a separate namespace because crates are addressed only in the `crates` array.
- Names are 2–16 Unicode letters, numbers, spaces, underscores, or hyphens. Control characters are stripped. Duplicate names are suffixed by the server (`Name#2`).
- Chat text is 1–120 characters, plain text, control characters stripped.
- Unknown fields in known messages are ignored for forward compatibility.
- Unknown message `type` values are ignored with a warning. Malformed known messages count as invalid messages.
- `null` is explicit; absent optional fields should be treated as `null`.

---

## 4. Message envelope

There is no outer envelope. Every message is a flat object:

```json
{ "type": "input", "seq": 42, "...": "..." }
```

| Field | Direction | Required | Description |
| --- | --- | --- | --- |
| `type` | both | yes | Message discriminator |
| `serverTime` | server → client | yes | Server epoch milliseconds |
| `tick` | server → client (match) | yes | Simulation tick |
| `seq` | client → server (`input`) | yes | Monotonic input sequence |
| `ackSeq` | server → client (`snapshot`) | yes | Last processed input sequence |

---

## 5. Message catalog

| Type | Direction | State | Purpose |
| --- | --- | --- | --- |
| `hello` | C → S | handshake | Protocol, build, name, password, optional session token |
| `welcome` | S → C | handshake | Identity, server info, lobby, optional match resume info |
| `lobby_state` | S → C | lobby/countdown/results | Player list, host, match state, start eligibility |
| `set_name` | C → S | lobby | Change the player's display name |
| `set_bots` | C → S | lobby | Host changes how many server bots fill empty match slots |
| `start_match` | C → S | lobby | Host requests a match start |
| `match_start` | S → C | countdown | Seed, map hash, start time, roster, config |
| `input` | C → S | active | Movement, aim, fire, discrete actions |
| `snapshot` | S → C | active | Filtered world state |
| `events` | S → C | active | Transient VFX/SFX and feed events |
| `spectate` | C → S | active (eliminated) | Choose a living player to follow |
| `chat` | both | lobby/active/results | Text chat |
| `ping` / `pong` | both | any | RTT and clock sampling |
| `match_end` | S → C | results | Winner and result table |
| `error` | S → C | any | Recoverable or fatal protocol error |

---

## 6. Handshake

### 6.1 `hello` (client → server)

```json
{
  "type": "hello",
  "protocol": 1,
  "build": "0.1.0",
  "name": "Ada",
  "password": "optional-server-password",
  "sessionToken": "optional-reconnect-token"
}
```

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `protocol` | integer | yes | Must equal 1 |
| `build` | string | yes | Client build identifier, max 32 chars |
| `name` | string | yes | Display name, 2–16 allowed characters |
| `password` | string | no | Required only when the server is password-protected |
| `sessionToken` | string | no | Present when resuming after a disconnect |

Validation order: protocol → origin → connection limits → password → name → session token → capacity. A reconnect with a valid token bypasses the full-server check.

### 6.2 `welcome` (server → client)

```json
{
  "type": "welcome",
  "protocol": 1,
  "serverTime": 1790000000000,
  "playerId": 7,
  "sessionToken": "9f2c4a...",
  "resumed": false,
  "server": {
    "name": "Ada's Server",
    "version": "0.1.0",
    "build": "0.1.0",
    "maxPlayers": 16,
    "minPlayers": 2,
    "passwordRequired": false,
    "tickRate": 30,
    "snapshotRate": 15,
    "worldSize": 3200
  },
  "lobby": { "...": "LobbyState, see §7.1" },
  "match": null
}
```

When resuming a countdown or active match, `resumed` is `true` and `match` is present:

```json
{
  "match": {
    "seed": 123456789,
    "mapHash": "sha256:ab12...",
    "startsAt": 1790000015000,
    "tickRate": 30,
    "snapshotRate": 15,
    "worldSize": 3200,
    "players": [
      { "id": 7, "name": "Ada", "colorIndex": 0, "bot": false },
      { "id": 900000, "name": "BOT Astra", "colorIndex": 1, "bot": true }
    ]
  }
}
```

`match.players` includes humans and server bots so a reconnecting client can rebuild the roster and bot labels. The server sends an immediate full snapshot after a resumed `welcome`. The client resets its input sequence to 0 on every `welcome`.

### 6.3 Handshake failures

Failures send an `error` and then close the socket with the matching application close code:

| Condition | Error code | Close code |
| --- | --- | --- |
| Protocol version mismatch | `PROTOCOL_MISMATCH` | 4000 |
| Server at capacity | `SERVER_FULL` | 4001 |
| Missing or wrong password | `PASSWORD_REQUIRED` / `INVALID_PASSWORD` | 4002 |
| Invalid name | `INVALID_NAME` | 4009 |
| Match active and no valid session | `MATCH_IN_PROGRESS` | 4007 |
| Invalid/expired session token | `SESSION_EXPIRED` | 4006 |
| Origin rejected | `ORIGIN_REJECTED` | 4008 |
| No `hello` within 10 s | `HANDSHAKE_TIMEOUT` | 4010 |

The client may correct the name or password and reconnect. Password attempts are rate-limited per IP.

---

## 7. Lobby

### 7.1 `lobby_state` (server → client)

Sent on join, leave, host change, name change, bot-count change, match-state change, and reconnect. Also included in `welcome`.

```json
{
  "type": "lobby_state",
  "serverTime": 1790000001000,
  "matchState": "lobby",
  "hostId": 7,
  "minPlayers": 2,
  "maxPlayers": 16,
  "bots": 3,
  "maxBots": 15,
  "canStart": true,
  "countdownEndsAt": null,
  "players": [
    { "id": 7, "name": "Ada", "isHost": true, "connected": true, "colorIndex": 0 },
    { "id": 8, "name": "Bob", "isHost": false, "connected": true, "colorIndex": 1 }
  ]
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `matchState` | `"lobby"` \| `"countdown"` \| `"active"` \| `"results"` | Current server state |
| `hostId` | number \| null | Null only if the lobby is empty |
| `minPlayers` / `maxPlayers` | number | Server configuration; bots count toward `minPlayers` and the match participant cap |
| `bots` | number | Host-selected bot count for the next match, before clamping |
| `maxBots` | number | Highest selectable bot count, `maxPlayers - 1` |
| `canStart` | boolean | True when connected humans plus effective bots meet `minPlayers`; clients enable Start only if `hostId` equals their own player ID |
| `countdownEndsAt` | number \| null | Server epoch ms during countdown |
| `players[].connected` | boolean | False while a player is in the reconnect grace window |
| `players[].colorIndex` | number | Palette index 0–15; may repeat above 16 players |

During `active`, the lobby state is only sent to reconnecting players as part of `welcome`; active players receive snapshots instead. During `results`, it includes the final roster and `matchState: "results"`.

### 7.2 `start_match` (client → server)

```json
{ "type": "start_match" }
```

Valid only from the host in `lobby` when connected humans plus effective bots meet `minPlayers`.

| Failure | Error code |
| --- | --- |
| Sender is not host | `NOT_HOST` |
| Below minimum players, even with bots | `NOT_ENOUGH_PLAYERS` |
| Wrong state | `WRONG_STATE` |

### 7.3 `set_bots` (client → server)

Allowed only from the host in `lobby`.

```json
{ "type": "set_bots", "count": 3 }
```

- `count` is an integer from `0` to `MAX_BOTS` (31), but the lobby clamps the effective value to `maxPlayers - 1`.
- The selected count is a lobby preference. At `match_start`, the server creates `min(count, maxPlayers - connectedHumans)` bots, so human slots are never taken by bots.
- Bots count toward `minPlayers`, last-player-standing checks, placement, snapshots, spectate targets, and results. They are not WebSocket connections and do not occupy connection slots.
- Bots use IDs starting at `900000`, unique `BOT <name>` names, and `bot: true` in roster/results views.
- On success, the server broadcasts `lobby_state` with the new `bots` and `canStart`.
- Rate limit: 3 requests per second.
- Outside `lobby`, the server returns `WRONG_STATE`; a non-host receives `NOT_HOST`; an out-of-range count is an invalid message.

### 7.4 `match_start` (server → client)

Sent to all connected lobby players when the host starts. The simulation begins at `startsAt`.

```json
{
  "type": "match_start",
  "serverTime": 1790000010000,
  "startsAt": 1790000015000,
  "seed": 123456789,
  "mapHash": "sha256:ab12...",
  "players": [
    { "id": 7, "name": "Ada", "colorIndex": 0, "bot": false },
    { "id": 8, "name": "Bob", "colorIndex": 1, "bot": false },
    { "id": 900000, "name": "BOT Astra", "colorIndex": 2, "bot": true }
  ],
  "config": {
    "tickRate": 30,
    "snapshotRate": 15,
    "worldSize": 3200,
    "interestRadius": 1200,
    "lootInterestRadius": 900
  }
}
```

`seed` is an unsigned 32-bit integer. `players` includes humans and server bots; bots are match participants but do not receive this message.

Client behavior:

1. Generate the map from `seed` using the shared generator.
2. Compute the map hash and compare with `mapHash`.
3. On mismatch, leave the match and show `MAP_HASH_MISMATCH` (client-local; no match starts).
4. Show the 5-second countdown; enable input at `startsAt`.

### 7.5 `set_name` (client → server)

Allowed only in `lobby`.

```json
{ "type": "set_name", "name": "Ada" }
```

- The server validates the name with the same rules as `hello`.
- On success, it updates the player and broadcasts `lobby_state` to everyone.
- Duplicate names receive a numeric suffix (`Name#2`).
- Rate limit: 1 request per 5 seconds.
- Outside `lobby`, the server returns `WRONG_STATE`; an invalid name returns `INVALID_NAME`.

---

## 8. Active match

### 8.1 `input` (client → server)

Sent at 30 Hz. The client sends state, never positions or damage.

```json
{
  "type": "input",
  "seq": 1234,
  "clientTick": 1233,
  "moveX": 1,
  "moveY": -0.5,
  "aim": 1.57,
  "buttons": 1,
  "actions": ["reload"]
}
```

| Field | Type | Rules |
| --- | --- | --- |
| `seq` | integer | Starts at 1; strictly increasing; reset on every `welcome` |
| `clientTick` | integer | Client fixed-step tick; informational, used for diagnostics |
| `moveX`, `moveY` | number | Finite, clamped to `[-1, 1]`; normalized server-side |
| `aim` | number | Finite radians; normalized server-side |
| `buttons` | integer bitmask | `1` = fire held. Other bits reserved and ignored |
| `actions` | string[] | At most 4 per message; ordered |

Allowed actions:

| Action | Effect |
| --- | --- |
| `reload` | Start reloading the equipped weapon |
| `melee` | Swing the always-equipped melee weapon |
| `interact` | Pick up loot, use a crate, or acquire a powerup within range |
| `ability` | Activate the equipped active ability |
| `swap1` | Equip weapon slot 1 |
| `swap2` | Equip weapon slot 2 |
| `consumable` | Use the equipped consumable |

Server processing:

- Inputs are queued per player. The newest command drives movement, aim, and held fire for the tick. Discrete actions from queued commands are processed in order.
- Commands with `seq <= lastProcessedSeq` are ignored.
- The queue is capped (8 commands); excess commands are dropped with a warning.
- If no input arrives for 500 ms, the server treats movement as neutral and releases fire.
- Inputs before `startsAt` or while eliminated are ignored.
- Unknown actions or invalid values count as invalid messages.

### 8.2 `snapshot` (server → client)

Sent at 15 Hz, filtered per client (see ARCHITECTURE.md §6.8). Full filtered state; entities absent from a snapshot are removed client-side.

```json
{
  "type": "snapshot",
  "serverTime": 1790000020000,
  "tick": 150,
  "ackSeq": 1234,
  "self": {
    "id": 7,
    "x": 1600.2,
    "y": 1600.9,
    "vx": 0,
    "vy": 0,
    "a": 1.571,
    "hp": 87,
    "ar": 40,
    "os": 0,
    "alive": true,
    "slot": 1,
    "spectating": null,
    "weapons": [
      { "id": "smg", "r": "rare", "ammo": 24, "reserve": 90, "reloadEnd": null },
      null
    ],
    "melee": "common",
    "cons": { "id": "bandage", "count": 2 },
    "use": { "id": "bandage", "startedAt": 1790000018000, "endsAt": 1790000021000, "effect": "heal" },
    "ab": {
      "active": { "id": "blink", "lvl": 1, "cdEnd": 1790000026000 },
      "passives": [
        { "id": "swift", "lvl": 1 },
        { "id": "fast_hands", "lvl": 2 }
      ]
    },
    "stats": { "kills": 1, "npcKills": 2, "damage": 145 },
    "place": null
  },
  "players": [
    {
      "id": 8,
      "x": 1700.5,
      "y": 1550.1,
      "a": 0.2,
      "ci": 3,
      "name": "Bob",
      "bot": false,
      "alive": true,
      "w": "ar",
      "stats": { "kills": 0, "npcKills": 1, "damage": 42 },
      "place": null
    }
  ],
  "npcs": [
    { "id": 101, "k": "grunt", "x": 1500.0, "y": 1500.0, "a": 0.1, "hp": 40, "mhp": 40 }
  ],
  "projectiles": [
    { "id": 201, "x": 1610.0, "y": 1600.0, "vx": 900.0, "vy": 0.0, "o": 8, "w": "smg" }
  ],
  "crates": [
    { "id": 12, "hp": 100 }
  ],
  "loot": [
    { "id": 301, "k": "weapon", "item": "shotgun", "r": "rare", "n": null, "lvl": null, "x": 1550.0, "y": 1600.0 }
  ],
  "zone": {
    "phase": 2,
    "mode": "shrink",
    "active": true,
    "cx": 1600,
    "cy": 1600,
    "r": 1100.5,
    "ncx": 1580,
    "ncy": 1590,
    "nr": 900,
    "nextAt": 1790000060000,
    "dps": 2
  },
  "match": {
    "alive": 12,
    "npcs": 23,
    "elapsedMs": 45000
  }
}
```

#### 8.2.1 Snapshot top-level fields

| Field | Type | Notes |
| --- | --- | --- |
| `serverTime` | number | Server epoch ms |
| `tick` | number | Simulation tick |
| `ackSeq` | number | Last processed input sequence for this client |
| `self` | `SelfState` | Private state; always present |
| `players` | `PlayerView[]` | Other players within interest radius; may be empty |
| `npcs` | `NpcView[]` | NPCs within interest radius |
| `projectiles` | `ProjectileView[]` | Projectiles within interest radius |
| `crates` | `CrateView[]` | Crates within interest radius |
| `loot` | `LootView[]` | Loot within loot interest radius |
| `zone` | `ZoneView` | Global |
| `match` | `MatchView` | Global counters |

#### 8.2.2 `SelfState`

| Field | Type | Notes |
| --- | --- | --- |
| `id` | number | Player ID |
| `x`, `y` | number | Position |
| `vx`, `vy` | number | Velocity |
| `a` | number | Aim radians |
| `hp` | number | 0–100 |
| `ar` | number | Armor, 0–100 |
| `os` | number | Overshield points |
| `alive` | boolean | False when eliminated |
| `slot` | 1 \| 2 | Equipped weapon slot |
| `spectating` | number \| null | Followed player ID when eliminated |
| `weapons` | `[WeaponState \| null, WeaponState \| null]` | Two gun slots; never contains melee |
| `melee` | `Rarity` \| null | Always-equipped melee rarity; null while spectating |
| `cons` | `{id, count}` \| null | Consumable slot |
| `use` | `{id, startedAt, endsAt, effect}` \| null | Active consumable or ability channel |
| `ab` | `{active, passives}` | Ability loadout: one active (or null) and up to two passives |
| `stats` | `{kills, npcKills, damage}` | Personal match stats |
| `place` | number \| null | Final placement after elimination; null while alive |

`WeaponState`:

| Field | Type | Notes |
| --- | --- | --- |
| `id` | `WeaponId` | `pistol`, `smg`, `shotgun`, `ar`, `sniper`, `melee` |
| `r` | `Rarity` | `common`, `uncommon`, `rare`, `epic`, `legendary` |
| `ammo` | number \| null | Magazine; null for melee |
| `reserve` | number \| null | Reserve ammo; null for melee |
| `reloadEnd` | number \| null | Server epoch ms when reload completes |

Ability state:

```json
{
  "active": { "id": "blink", "lvl": 1, "cdEnd": 1790000026000 },
  "passives": [
    { "id": "swift", "lvl": 1 },
    { "id": "fast_hands", "lvl": 2 }
  ]
}
```

`active` is `null` when no active ability is equipped. `cdEnd` is server epoch ms. Passive IDs: `shield_regen`, `swift`, `overclock`, `fast_hands`. Active IDs: `blink`, `heal`, `shield`, `shockwave`.

#### 8.2.3 `PlayerView`

Public state only; no health, ammo, or cooldowns.

| Field | Type | Notes |
| --- | --- | --- |
| `id` | number | Player ID |
| `x`, `y` | number | Position |
| `a` | number | Aim radians |
| `ci` | number | Color palette index |
| `name` | string | Display name |
| `bot` | boolean | True for server-managed bot players |
| `alive` | boolean | Living state |
| `w` | `WeaponId` \| null | Equipped weapon family, for visuals |
| `stats` | `{kills, npcKills, damage}` | Public match stats |
| `place` | number \| null | Final placement after elimination; null while alive |

#### 8.2.4 `NpcView`

| Field | Type | Notes |
| --- | --- | --- |
| `id` | number | NPC ID |
| `k` | `"grunt"` \| `"spitter"` \| `"brute"` | Archetype |
| `x`, `y` | number | Position |
| `a` | number | Aim/facing radians |
| `hp`, `mhp` | number | Current and max health |

#### 8.2.5 `ProjectileView`

| Field | Type | Notes |
| --- | --- | --- |
| `id` | number | Projectile ID |
| `x`, `y` | number | Position |
| `vx`, `vy` | number | Velocity |
| `o` | number | Owner entity ID (player or NPC) |
| `w` | `WeaponId` | Source weapon, for visuals |

#### 8.2.6 `CrateView`

| Field | Type | Notes |
| --- | --- | --- |
| `id` | number | Map crate ID |
| `hp` | number | 0–100; 0 means destroyed |

Crate positions come from the shared map generated from the seed.

#### 8.2.7 `LootView`

| Field | Type | Notes |
| --- | --- | --- |
| `id` | number | Loot ID |
| `k` | `"weapon"` \| `"consumable"` \| `"armor"` \| `"ammo"` \| `"powerup"` | Loot kind |
| `item` | string | Weapon ID, consumable ID, armor plate, ammo type, or ability ID |
| `r` | `Rarity` \| null | Rarity for weapons and armor; null otherwise |
| `n` | number \| null | Stack count for consumables/ammo; null for weapons, armor, powerups |
| `lvl` | number \| null | Level for dropped powerups; null for other loot |
| `x`, `y` | number | Position |

Powerups are only present as NPC drops or when a player swaps out an ability. Replaced abilities are dropped with their level preserved in `lvl`. Dropped loot (from crates, NPCs, player deaths, or ability swaps) is pickup-locked to the player who caused the drop for the first 2 seconds; other players can see it but cannot pick it up during that window. Floor loot is not locked.

#### 8.2.8 `ZoneView`

| Field | Type | Notes |
| --- | --- | --- |
| `phase` | number | 1–5 |
| `mode` | `"wait"` \| `"shrink"` \| `"closed"` | Current state |
| `active` | boolean | False during the opening wait; clients hide the zone and suppress damage until true |
| `cx`, `cy` | number | Current center |
| `r` | number | Current radius |
| `ncx`, `ncy` | number | Next center |
| `nr` | number | Next radius |
| `nextAt` | number \| null | Server epoch ms of the next transition; null when closed |
| `dps` | number | Damage per second outside the circle |

#### 8.2.9 `MatchView`

| Field | Type | Notes |
| --- | --- | --- |
| `alive` | number | Living players |
| `npcs` | number | Living NPCs |
| `elapsedMs` | number | Time since match start |

### 8.3 `events` (server → client)

Sent with snapshots at 15 Hz. Events drive VFX, SFX, the kill feed, and toasts; they are not authoritative state. If a batch exceeds 64 events, non-critical events are dropped.

```json
{
  "type": "events",
  "serverTime": 1790000020000,
  "tick": 150,
  "events": [
    { "k": "shot", "p": 7, "w": "smg", "x": 1600.0, "y": 1600.0, "a": 1.57 },
    { "k": "hit", "t": 8, "dmg": 9, "src": "projectile", "x": 1700.5, "y": 1550.1 },
    { "k": "pickup", "p": 7, "item": "bandage", "kind": "consumable" }
  ]
}
```

| Event kind | Fields | Notes |
| --- | --- | --- |
| `shot` | `p`, `w`, `x`, `y`, `a` | Muzzle flash/tracer/SFX |
| `hit` | `t`, `dmg`, `src`, `x`, `y` | Hit marker and damage number |
| `kill` | `by`, `victim`, `place`, `src` | Player elimination; `src` is `player`, `npc`, or `zone`; `by` may be null |
| `npc_kill` | `by`, `npc`, `kind` | NPC elimination |
| `pickup` | `p`, `item`, `kind`, `r?`, `lvl?` | Loot acquired; `lvl` is the resulting powerup level |
| `ability` | `p`, `id`, `x`, `y` | Ability activation VFX |
| `zone_phase` | `phase` | Phase announcement |
| `crate_break` | `id`, `x`, `y` | Crate destroyed |
| `player_left` | `p`, `name`, `graceEndsAt` | Disconnect; player remains vulnerable |
| `player_resumed` | `p`, `name` | Reconnect resumed |

Events are filtered by relevance, except kill feed and zone events, which are global.

### 8.4 `spectate` (client → server)

Allowed only when the requesting player is eliminated.

```json
{ "type": "spectate", "targetId": 8 }
```

- `targetId` must be a living player ID, or `null` to let the server choose.
- The server validates the target, switches the client's interest-filter center to the target, and reports `self.spectating` in subsequent snapshots.
- If the target dies, the server selects the next living player and updates `spectating`.
- Spectators do not receive the target's private state.
- Spectators can read but not send `chat` during an active match; chat becomes writable again in results.

### 8.5 `chat`

Client → server:

```json
{ "type": "chat", "text": "gg" }
```

Server → client:

```json
{
  "type": "chat",
  "channel": "match",
  "fromId": 7,
  "name": "Ada",
  "text": "gg",
  "serverTime": 1790000020000
}
```

Rules:

- Channels: `lobby` and `match`; the server chooses based on state. Lobby/countdown use `lobby`; active matches and results use `match`.
- Alive players may send during `active`; eliminated players and spectators may read but not send until `results`.
- Rate limit: 2 messages per 2 seconds per connection.
- Max 120 characters; control characters stripped.
- System messages use `fromId: null` and `name: "System"`.
- Chat is not persisted.

### 8.6 `ping` / `pong`

Client → server:

```json
{ "type": "ping", "id": 17, "clientTime": 123456.789 }
```

Server → client:

```json
{
  "type": "pong",
  "id": 17,
  "clientTime": 123456.789,
  "serverTime": 1790000020000
}
```

- `clientTime` is echoed unchanged; the client computes RTT from its own clock.
- Rate limit: 1 per second.
- The client samples RTT and server offset from the last five pongs.

### 8.7 `match_end` (server → client)

```json
{
  "type": "match_end",
  "serverTime": 1790000480000,
  "winnerId": 7,
  "draw": false,
  "resultsMs": 15000,
  "results": [
    {
      "playerId": 7,
      "name": "Ada",
      "bot": false,
      "placement": 1,
      "kills": 3,
      "npcKills": 5,
      "damage": 420,
      "survivalMs": 480000,
      "abilitiesCollected": 2
    },
    {
      "playerId": 900000,
      "name": "BOT Astra",
      "bot": true,
      "placement": 2,
      "kills": 1,
      "npcKills": 2,
      "damage": 180,
      "survivalMs": 470000,
      "abilitiesCollected": 0
    }
  ]
}
```

- `winnerId` is null on a draw.
- `placement` is 1..N; simultaneous deaths share placement.
- `results` includes server bots with `bot: true`; `winnerId` may be a bot ID.
- `resultsMs` is the server-configured results duration; production defaults to 15 seconds.
- After `match_end`, the server waits `resultsMs`, then broadcasts `lobby_state` with `matchState: "lobby"`.

---

## 9. Errors and close codes

### 9.1 `error` message

```json
{
  "type": "error",
  "code": "SERVER_FULL",
  "message": "Server is full (16/16).",
  "fatal": true,
  "retryAfterMs": null
}
```

| Code | Meaning | Typical handling |
| --- | --- | --- |
| `PROTOCOL_MISMATCH` | Client protocol version differs | Show reload/update message; fatal |
| `SERVER_FULL` | Capacity reached | Show capacity; fatal |
| `PASSWORD_REQUIRED` | Server requires a password | Prompt; reconnect |
| `INVALID_PASSWORD` | Wrong password | Prompt; reconnect; rate-limited |
| `INVALID_NAME` | Name failed validation | Edit name; reconnect |
| `MATCH_IN_PROGRESS` | Active match; no valid session | Wait for lobby; fatal |
| `NOT_HOST` | Non-host tried to start | Ignore/show message |
| `NOT_ENOUGH_PLAYERS` | Below minimum | Show required count |
| `WRONG_STATE` | Action invalid in current state | Ignore/show message |
| `SESSION_EXPIRED` | Reconnect token invalid or player eliminated | Clear token; return to menu |
| `ORIGIN_REJECTED` | Origin not allowed | Show error; check hosting/proxy |
| `HANDSHAKE_TIMEOUT` | No valid `hello` within 10 s | Reconnect |
| `MAP_HASH_MISMATCH` | Client-generated map differs from `match_start` | Client-local; leave match/show error |
| `RATE_LIMITED` | Too many messages | Slow down; repeated abuse closes |
| `INVALID_MESSAGE` | Malformed known message | Counter; repeated abuse closes |
| `UNSUPPORTED` | Valid but unsupported action | Ignore/show message |
| `SERVER_SHUTTING_DOWN` | Graceful shutdown | Show disconnect; return to menu |
| `INTERNAL` | Unexpected server error | Show generic error |

Non-fatal errors keep the connection open. Fatal errors are followed by a close.

### 9.2 Close codes

| Code | Reason | Notes |
| --- | --- | --- |
| 1000 | Normal closure | Client left |
| 1001 | Going away | Fallback only |
| 4000 | Protocol mismatch | See `PROTOCOL_MISMATCH` |
| 4001 | Server full | See `SERVER_FULL` |
| 4002 | Authentication failed | Password required/wrong |
| 4003 | Rate limited / invalid message flood | Repeated violations |
| 4004 | Connection replaced | A newer connection resumed the session |
| 4005 | Server shutting down | Graceful shutdown |
| 4006 | Session expired | Reconnect token invalid |
| 4007 | Match in progress | No valid session during active match |
| 4008 | Origin rejected | Origin allowlist |
| 4009 | Invalid name | Name validation |
| 4010 | Handshake timeout | No valid `hello` in 10 s |

Clients should display a user-friendly message for every close code and offer a reconnect where it makes sense.

---

## 10. Reconnect

1. The client stores the `sessionToken` from `welcome` in `sessionStorage`.
2. On an unexpected close during a match, the client retries with backoff: 1 s, 2 s, 4 s, 8 s, up to 5 attempts within the 45-second grace window.
3. Each retry sends `hello` with the token and the same name.
4. If valid, the server responds `welcome` with `resumed: true`, includes `match` info, and immediately sends a full snapshot.
5. The client regenerates the map from the seed (if needed), verifies the hash, resets input `seq` to 0, and resumes.
6. The server clears any queued inputs for that player and resets its input-sequence baseline.
7. If the token is invalid, eliminated, or expired, the server returns `SESSION_EXPIRED` and closes with 4006.
8. A new connection with a valid token closes the old socket with 4004.
9. While disconnected, the player remains in the match, vulnerable, with neutral input.

Reconnect during `countdown`: the player is restored to the countdown roster if the match has not started. Reconnect during `results`: the player sees results and returns to the lobby with everyone else.

---

## 11. Rate limits and validation

### 11.1 Rate limits

| Message | Limit | Enforcement |
| --- | --- | --- |
| `input` | 40 per second | Excess dropped; repeated abuse closes |
| `chat` | 2 per 2 seconds | Excess rejected with `RATE_LIMITED` |
| `ping` | 1 per second | Excess dropped |
| `spectate` | 5 per second | Excess dropped |
| `start_match` | 2 per 5 seconds | Excess rejected |
| `set_name` | 1 per 5 seconds | Excess rejected |
| `set_bots` | 3 per second | Excess rejected with `RATE_LIMITED` |
| `hello` | 3 per 10 seconds per IP | Excess closes |
| Invalid messages | 5 per 10 seconds | Excess closes with 4003 |
| Connections per IP | 4 concurrent | Excess upgrades rejected |
| Total connections | 64 | Excess upgrades rejected |

### 11.2 Validation rules

- Reject non-finite numbers, out-of-range movement, and invalid angles.
- Ignore stale/duplicate input sequences; never process a sequence twice.
- Enforce fire rate, magazine, reserve, reload, swap, and cooldown state server-side.
- Enforce pickup and interaction range (48 units) and item existence.
- Reject actions from eliminated players.
- Enforce chat length, rate, and alive/spectator rules.
- Enforce name and chat character sets; strip control characters.
- Enforce host-only, lobby-only bot changes; clamp effective bots to available human slots.
- Enforce the 8 KB client message cap before parsing.
- Unknown top-level `type` values are ignored; malformed known types count as invalid.

---

## 12. Versioning and compatibility

- `protocol` is an integer. Incompatible changes bump it.
- Adding optional fields or new message types is backward compatible within a protocol version.
- Removing, renaming, or changing the semantics of a field requires a protocol bump.
- `build` is informational. A build mismatch is allowed only if the protocol and map hash match; the map hash is the hard guard for shared simulation changes.
- The server rejects clients with a different protocol version with `PROTOCOL_MISMATCH` and close 4000.
- The client shows the server version and its own version in the menu for troubleshooting.
- Protocol v1 uses JSON and full filtered snapshots. Binary/delta encoding will be a new protocol version.

---

## 13. End-to-end examples

### 13.1 Join and start

```
C -> S  hello {protocol:1, build:"0.1.0", name:"Ada"}
S -> C  welcome {playerId:7, sessionToken:"...", lobby:{...}, match:null}
S -> C  lobby_state {hostId:7, matchState:"lobby", players:[Ada], bots:3}
C -> S  set_bots {count:1}                    (optional; host only)
S -> C  lobby_state {hostId:7, matchState:"lobby", bots:1, canStart:true}
C -> S  start_match (after Bob joins, or immediately with bots)
S -> C  lobby_state {matchState:"countdown", countdownEndsAt:...}
S -> C  match_start {seed:123456789, mapHash:"sha256:...", startsAt:..., players:[Ada,Bob,bots]}
C        generate map, verify hash, countdown
```

### 13.2 Input and snapshot

```
C -> S  input {seq:1, moveX:1, moveY:0, aim:1.57, buttons:1, actions:[]}
C -> S  input {seq:2, moveX:1, moveY:0, aim:1.60, buttons:1, actions:["reload"]}
S -> C  snapshot {tick:150, ackSeq:2, self:{...}, players:[...], ...}
S -> C  events {events:[{k:"shot",...},{k:"hit",...}]}
```

### 13.3 Elimination, spectate, results

```
S -> C  events {events:[{k:"kill", by:8, victim:7, place:5, src:"player"}]}
S -> C  snapshot {self:{alive:false, spectating:8}, ...}
C -> S  spectate {targetId:9}
S -> C  snapshot {self:{alive:false, spectating:9}, players:[...], ...}
S -> C  match_end {winnerId:8, results:[...]}   (bots included with bot:true)
S -> C  lobby_state {matchState:"results", ...}
S -> C  lobby_state {matchState:"lobby", ...}   (15 s later)
```

### 13.4 Reconnect

```
C -> S  hello {protocol:1, name:"Ada", sessionToken:"..."}
S -> C  welcome {resumed:true, match:{seed, mapHash, startsAt, players:[...]}, ...}
S -> C  snapshot {self:{...}, ...}
```

---

## 14. Security notes

- Passwords are sent only in `hello`; use `wss://` for any untrusted network. There is no password hashing over the wire — TLS is the protection.
- Session tokens are bearer credentials for reconnect only. Store them in `sessionStorage`, never in URLs or logs.
- The server never logs passwords or tokens.
- The client never sends positions, damage, or pickup claims; all authority is server-side.
- Snapshot filtering prevents off-screen entity leaks.
- Names and chat are rendered with `textContent` and constrained to safe character sets.
- Origin checking and CSP reduce cross-site abuse; they are not a substitute for network-level protection on public servers.
- The protocol is designed for friend-group self-hosting. It does not provide accounts, moderation, or competitive anti-cheat.

---

## 15. HTTP metadata endpoints

The client fetches server metadata over HTTP before opening the WebSocket. These endpoints are same-origin, read-only, and contain no secrets.

### 15.1 `GET /api/info`

Used by the menu to show the server name, capacity, version, and password requirement before the player joins.

```json
{
  "name": "Ada's Server",
  "version": "0.1.0",
  "build": "0.1.0",
  "protocol": 1,
  "maxPlayers": 16,
  "minPlayers": 2,
  "passwordRequired": false,
  "matchState": "lobby",
  "players": 2,
  "worldSize": 3200,
  "tickRate": 30,
  "snapshotRate": 15
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `name` | string | Server display name |
| `version` | string | Server release version |
| `build` | string | Build identifier |
| `protocol` | number | Must equal the client's protocol |
| `maxPlayers` / `minPlayers` | number | Match limits |
| `passwordRequired` | boolean | Whether `hello` must include a password |
| `matchState` | string | `lobby`, `countdown`, `active`, or `results` |
| `players` | number | Currently connected players |
| `worldSize` | number | 3200 |
| `tickRate` / `snapshotRate` | number | 30 / 15 |

Response headers: `Cache-Control: no-store`, `Content-Type: application/json`.

### 15.2 `GET /healthz`

Liveness/readiness probe for operators and containers.

```json
{
  "status": "ok",
  "uptimeMs": 3600000,
  "players": 2,
  "matchState": "lobby",
  "tickOverruns": 0,
  "tickP95Ms": 0.34,
  "tickMaxMs": 0.53,
  "tickSamples": 1098
}
```

Returns HTTP 200 while healthy. During graceful shutdown, it may return 503 with `status: "shutting_down"`. No authentication and no secrets.
