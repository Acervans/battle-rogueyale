import type { MatchState } from "./constants.js";

export interface ServerInfoResponse {
  name: string;
  version: string;
  build: string;
  protocol: number;
  serverTime: number;
  maxPlayers: number;
  minPlayers: number;
  passwordRequired: boolean;
  players: number;
  matchState: MatchState;
  tickRate: number;
  snapshotRate: number;
  worldSize: number;
}

export interface HealthResponse {
  status: "ok" | "degraded";
  uptimeMs: number;
  players: number;
  matchState: MatchState;
  tickOverruns: number;
  tickP95Ms: number;
  tickMaxMs: number;
  tickSamples: number;
}
