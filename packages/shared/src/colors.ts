import { PLAYER_COLORS } from "./constants.js";

export function colorForIndex(index: number): string {
  const normalized = ((index % PLAYER_COLORS.length) + PLAYER_COLORS.length) % PLAYER_COLORS.length;
  return PLAYER_COLORS[normalized] ?? PLAYER_COLORS[0];
}
