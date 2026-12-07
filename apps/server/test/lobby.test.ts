import { describe, expect, it } from "vitest";

import { Lobby } from "../src/lobby.js";

function createLobby(maxPlayers = 4) {
  let now = 1_000;
  const lobby = new Lobby({
    minPlayers: 2,
    maxPlayers,
    now: () => {
      now += 1;
      return now;
    },
  });
  return lobby;
}

describe("Lobby", () => {
  it("adds players with numeric IDs, unique names, colors, and tokens", () => {
    const lobby = createLobby();

    const first = lobby.addPlayer("Ada");
    const second = lobby.addPlayer("Bob");
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (!first.ok || !second.ok) return;

    expect(first.player.id).toBe(1);
    expect(second.player.id).toBe(2);
    expect(first.player.colorIndex).toBe(0);
    expect(second.player.colorIndex).toBe(1);
    expect(first.player.sessionToken).toHaveLength(43);
    expect(lobby.hostId).toBe(1);
    expect(lobby.size).toBe(2);
  });

  it("auto-suffixes duplicate names case-insensitively", () => {
    const lobby = createLobby();
    lobby.addPlayer("Ada");
    const duplicate = lobby.addPlayer("ada");
    expect(duplicate.ok).toBe(true);
    if (duplicate.ok) expect(duplicate.player.name).toBe("ada#2");
  });

  it("rejects invalid names and enforces capacity", () => {
    const lobby = createLobby(2);
    expect(lobby.addPlayer("A").ok).toBe(false);
    expect(lobby.addPlayer("Ada").ok).toBe(true);
    expect(lobby.addPlayer("Bob").ok).toBe(true);

    const full = lobby.addPlayer("Cid");
    expect(full.ok).toBe(false);
    if (!full.ok) expect(full.code).toBe("SERVER_FULL");
  });

  it("renames players and auto-suffixes collisions", () => {
    const lobby = createLobby();
    lobby.addPlayer("Ada");
    lobby.addPlayer("Bob");

    const renamed = lobby.renamePlayer(2, "Ada");
    expect(renamed.ok).toBe(true);
    if (renamed.ok) expect(renamed.player.name).toBe("Ada#2");

    expect(lobby.renamePlayer(2, "A").ok).toBe(false);
  });

  it("migrates the host when the host leaves", () => {
    const lobby = createLobby();
    lobby.addPlayer("Ada");
    lobby.addPlayer("Bob");
    lobby.addPlayer("Cid");

    const result = lobby.removePlayer(1);
    expect(result.removed?.name).toBe("Ada");
    expect(result.newHostId).toBe(2);
    expect(lobby.hostId).toBe(2);

    lobby.removePlayer(2);
    lobby.removePlayer(3);
    expect(lobby.hostId).toBeNull();
  });

  it("canStart requires the minimum connected players", () => {
    const lobby = createLobby();
    lobby.addPlayer("Ada");
    expect(lobby.canStart).toBe(false);

    lobby.addPlayer("Bob");
    expect(lobby.canStart).toBe(true);

    lobby.setConnected(2, false);
    expect(lobby.canStart).toBe(false);
  });

  it("lets the host add bots to fill the minimum and clamps to available slots", () => {
    const lobby = createLobby(4);
    lobby.addPlayer("Ada");
    expect(lobby.canStart).toBe(false);
    expect(lobby.botCount).toBe(0);
    expect(lobby.maxBots).toBe(3);

    lobby.setBotCount(2);
    expect(lobby.botCount).toBe(2);
    expect(lobby.canStart).toBe(true);

    lobby.addPlayer("Bob");
    lobby.addPlayer("Cid");
    lobby.addPlayer("Dee");
    expect(lobby.effectiveBotCount).toBe(0);

    lobby.setBotCount(99);
    expect(lobby.botCount).toBe(3);
    expect(lobby.snapshot(1_000).bots).toBe(3);
    expect(lobby.snapshot(1_000).maxBots).toBe(3);

    lobby.setBotCount(-4);
    expect(lobby.botCount).toBe(0);
  });

  it("uses the configured bot count and fills remaining match slots", () => {
    const lobby = new Lobby({ minPlayers: 2, maxPlayers: 4, bots: 3 });
    expect(lobby.botCount).toBe(3);
    expect(lobby.canStart).toBe(false);

    lobby.addPlayer("Ada");
    expect(lobby.canStart).toBe(true);
    expect(lobby.effectiveBotCount).toBe(3);

    lobby.addPlayer("Bob");
    expect(lobby.effectiveBotCount).toBe(2);

    lobby.addPlayer("Cid");
    expect(lobby.effectiveBotCount).toBe(1);

    lobby.addPlayer("Dee");
    expect(lobby.effectiveBotCount).toBe(0);
  });

  it("finds players by session token and removes tokens on leave", () => {
    const lobby = createLobby();
    const added = lobby.addPlayer("Ada");
    if (!added.ok) throw new Error("expected player");

    expect(lobby.getPlayerByToken(added.player.sessionToken)?.id).toBe(1);
    lobby.removePlayer(1);
    expect(lobby.getPlayerByToken(added.player.sessionToken)).toBeUndefined();
  });

  it("produces a complete lobby snapshot", () => {
    const lobby = createLobby();
    lobby.addPlayer("Ada");
    lobby.addPlayer("Bob");

    const snapshot = lobby.snapshot(5_000);
    expect(snapshot.serverTime).toBe(5_000);
    expect(snapshot.matchState).toBe("lobby");
    expect(snapshot.hostId).toBe(1);
    expect(snapshot.minPlayers).toBe(2);
    expect(snapshot.maxPlayers).toBe(4);
    expect(snapshot.bots).toBe(0);
    expect(snapshot.maxBots).toBe(3);
    expect(snapshot.canStart).toBe(true);
    expect(snapshot.countdownEndsAt).toBeNull();
    expect(snapshot.players).toEqual([
      { id: 1, name: "Ada", isHost: true, connected: true, colorIndex: 0 },
      { id: 2, name: "Bob", isHost: false, connected: true, colorIndex: 1 },
    ]);
  });

  it("reuses the least-used color index", () => {
    const lobby = createLobby(20);
    for (let index = 0; index < 18; index += 1) lobby.addPlayer(`Player ${index}`);

    const players = lobby.getPlayers();
    expect(players[16]?.colorIndex).toBe(0);
    expect(players[17]?.colorIndex).toBe(1);
  });
});
