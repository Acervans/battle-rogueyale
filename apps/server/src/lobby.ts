import { randomBytes } from "node:crypto";

import {
  PLAYER_COLORS,
  nameKey,
  uniqueName,
  validateName,
  type LobbyPlayerView,
  type LobbyState,
  type MatchState,
} from "@brr/shared";

export interface LobbyPlayer {
  id: number;
  name: string;
  colorIndex: number;
  sessionToken: string;
  joinedAt: number;
  connected: boolean;
}

export type AddPlayerResult =
  | { ok: true; player: LobbyPlayer }
  | { ok: false; code: "INVALID_NAME" | "SERVER_FULL"; message: string };

export type RenamePlayerResult =
  | { ok: true; player: LobbyPlayer }
  | { ok: false; code: "INVALID_NAME"; message: string };

export interface RemovePlayerResult {
  removed: LobbyPlayer | null;
  newHostId: number | null;
}

interface LobbyOptions {
  minPlayers: number;
  maxPlayers: number;
  bots?: number;
  now?: () => number;
}

export class Lobby {
  private readonly playersById = new Map<number, LobbyPlayer>();
  private readonly playersByToken = new Map<string, LobbyPlayer>();
  private readonly minPlayers: number;
  private readonly maxPlayers: number;
  private readonly now: () => number;
  private configuredBotCount: number;
  private nextPlayerId = 1;
  private currentHostId: number | null = null;
  private currentMatchState: MatchState = "lobby";
  private currentCountdownEndsAt: number | null = null;

  constructor(options: LobbyOptions) {
    this.minPlayers = options.minPlayers;
    this.maxPlayers = options.maxPlayers;
    this.configuredBotCount = options.bots ?? 0;
    this.now = options.now ?? Date.now;
  }

  get size(): number {
    return this.playersById.size;
  }

  get matchState(): MatchState {
    return this.currentMatchState;
  }

  get hostId(): number | null {
    return this.currentHostId;
  }

  get botCount(): number {
    return this.configuredBotCount;
  }

  get maxBots(): number {
    return Math.max(0, this.maxPlayers - 1);
  }

  get effectiveBotCount(): number {
    return Math.min(this.configuredBotCount, Math.max(0, this.maxPlayers - this.connectedCount()));
  }

  get canStart(): boolean {
    if (this.currentMatchState !== "lobby" || this.currentHostId === null) return false;
    return this.connectedCount() + this.effectiveBotCount >= this.minPlayers;
  }

  setBotCount(count: number): void {
    this.configuredBotCount = Math.max(0, Math.min(this.maxBots, Math.trunc(count)));
  }

  addPlayer(rawName: string): AddPlayerResult {
    if (this.playersById.size >= this.maxPlayers) {
      return {
        ok: false,
        code: "SERVER_FULL",
        message: `Server is full (${this.playersById.size}/${this.maxPlayers}).`,
      };
    }

    const validation = validateName(rawName);
    if (!validation.ok) {
      return { ok: false, code: "INVALID_NAME", message: validation.reason };
    }

    const name = uniqueName(
      validation.name,
      this.getPlayers().map((player) => player.name),
    );
    const id = this.nextPlayerId;
    this.nextPlayerId += 1;

    const player: LobbyPlayer = {
      id,
      name,
      colorIndex: this.pickColorIndex(),
      sessionToken: randomBytes(32).toString("base64url"),
      joinedAt: this.now(),
      connected: true,
    };

    this.playersById.set(id, player);
    this.playersByToken.set(player.sessionToken, player);

    if (this.currentHostId === null) this.currentHostId = id;

    return { ok: true, player };
  }

  removePlayer(id: number): RemovePlayerResult {
    const player = this.playersById.get(id);
    if (!player) return { removed: null, newHostId: this.currentHostId };

    this.playersById.delete(id);
    this.playersByToken.delete(player.sessionToken);

    if (this.currentHostId === id) {
      this.currentHostId = this.nextHostId();
    }

    return { removed: player, newHostId: this.currentHostId };
  }

  renamePlayer(id: number, rawName: string): RenamePlayerResult {
    const player = this.playersById.get(id);
    if (!player) {
      return { ok: false, code: "INVALID_NAME", message: "Player is not in the lobby." };
    }

    const validation = validateName(rawName);
    if (!validation.ok) {
      return { ok: false, code: "INVALID_NAME", message: validation.reason };
    }

    const taken = this.getPlayers()
      .filter((other) => other.id !== id)
      .map((other) => other.name);

    player.name = uniqueName(validation.name, taken);
    return { ok: true, player };
  }

  setConnected(id: number, connected: boolean): void {
    const player = this.playersById.get(id);
    if (player) player.connected = connected;
  }

  setMatchState(state: MatchState, countdownEndsAt: number | null = null): void {
    this.currentMatchState = state;
    this.currentCountdownEndsAt = state === "countdown" ? countdownEndsAt : null;
  }

  getPlayer(id: number): LobbyPlayer | undefined {
    return this.playersById.get(id);
  }

  getPlayerByToken(token: string): LobbyPlayer | undefined {
    return this.playersByToken.get(token);
  }

  hasName(rawName: string): boolean {
    const key = nameKey(rawName);
    return this.getPlayers().some((player) => nameKey(player.name) === key);
  }

  getPlayers(): LobbyPlayer[] {
    return Array.from(this.playersById.values()).sort(
      (left, right) => left.joinedAt - right.joinedAt || left.id - right.id,
    );
  }

  snapshot(serverTime = this.now()): LobbyState {
    const players: LobbyPlayerView[] = this.getPlayers().map((player) => ({
      id: player.id,
      name: player.name,
      isHost: player.id === this.currentHostId,
      connected: player.connected,
      colorIndex: player.colorIndex,
    }));

    return {
      serverTime,
      matchState: this.currentMatchState,
      hostId: this.currentHostId,
      minPlayers: this.minPlayers,
      maxPlayers: this.maxPlayers,
      bots: this.botCount,
      maxBots: this.maxBots,
      canStart: this.canStart,
      countdownEndsAt: this.currentCountdownEndsAt,
      players,
    };
  }

  clear(): void {
    this.playersById.clear();
    this.playersByToken.clear();
    this.currentHostId = null;
    this.currentMatchState = "lobby";
    this.currentCountdownEndsAt = null;
  }

  private connectedCount(): number {
    let count = 0;
    for (const player of this.playersById.values()) {
      if (player.connected) count += 1;
    }
    return count;
  }

  private nextHostId(): number | null {
    let candidate: LobbyPlayer | null = null;
    for (const player of this.playersById.values()) {
      if (!player.connected) continue;
      if (candidate === null || player.joinedAt < candidate.joinedAt) candidate = player;
    }
    return candidate?.id ?? null;
  }

  private pickColorIndex(): number {
    const counts = new Array<number>(PLAYER_COLORS.length).fill(0);
    for (const player of this.playersById.values()) {
      counts[player.colorIndex] = (counts[player.colorIndex] ?? 0) + 1;
    }

    let bestIndex = 0;
    for (let index = 1; index < counts.length; index += 1) {
      if ((counts[index] ?? 0) < (counts[bestIndex] ?? 0)) bestIndex = index;
    }
    return bestIndex;
  }
}
