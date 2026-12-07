import { describe, expect, it } from "vitest";

import { MAX_CHAT_LENGTH, PROTOCOL_VERSION } from "../src/constants.js";
import { parseClientMessage } from "../src/protocol.js";

describe("parseClientMessage", () => {
  it("parses a hello message", () => {
    const result = parseClientMessage({
      type: "hello",
      protocol: PROTOCOL_VERSION,
      build: "dev",
      name: "Ada",
    });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.message.type).toBe("hello");
  });

  it("rejects malformed hello messages", () => {
    expect(parseClientMessage({ type: "hello" }).ok).toBe(false);
    expect(
      parseClientMessage({ type: "hello", protocol: 1, build: "dev", name: "A".repeat(65) })
        .ok,
    ).toBe(false);
  });

  it("parses set_name, start_match, and set_bots", () => {
    expect(parseClientMessage({ type: "set_name", name: "Ada" }).ok).toBe(true);
    expect(parseClientMessage({ type: "start_match" }).ok).toBe(true);
    expect(parseClientMessage({ type: "set_bots", count: 0 }).ok).toBe(true);
    expect(parseClientMessage({ type: "set_bots", count: 3 }).ok).toBe(true);
    expect(parseClientMessage({ type: "set_bots", count: 31 }).ok).toBe(true);
    expect(parseClientMessage({ type: "set_bots", count: -1 }).ok).toBe(false);
    expect(parseClientMessage({ type: "set_bots", count: 32 }).ok).toBe(false);
    expect(parseClientMessage({ type: "set_bots", count: 1.5 }).ok).toBe(false);
    expect(parseClientMessage({ type: "set_bots", count: "3" }).ok).toBe(false);
  });

  it("parses a valid input command", () => {
    const result = parseClientMessage({
      type: "input",
      seq: 1,
      clientTick: 10,
      moveX: 1,
      moveY: -1,
      aim: 1.57,
      buttons: 1,
      actions: ["reload", "interact", "melee"],
    });
    expect(result.ok).toBe(true);
  });

  it("rejects unknown actions and too many actions", () => {
    expect(
      parseClientMessage({
        type: "input",
        seq: 1,
        clientTick: 10,
        moveX: 0,
        moveY: 0,
        aim: 0,
        buttons: 0,
        actions: ["teleport"],
      }).ok,
    ).toBe(false);

    expect(
      parseClientMessage({
        type: "input",
        seq: 1,
        clientTick: 10,
        moveX: 0,
        moveY: 0,
        aim: 0,
        buttons: 0,
        actions: ["reload", "reload", "reload", "reload", "reload"],
      }).ok,
    ).toBe(false);
  });

  it("parses ping and spectate messages", () => {
    expect(parseClientMessage({ type: "ping", id: 1, clientTime: 12.5 }).ok).toBe(true);
    expect(parseClientMessage({ type: "spectate", targetId: null }).ok).toBe(true);
    expect(parseClientMessage({ type: "spectate", targetId: 8 }).ok).toBe(true);
  });

  it("enforces the chat length", () => {
    expect(parseClientMessage({ type: "chat", text: "gg" }).ok).toBe(true);
    expect(
      parseClientMessage({ type: "chat", text: "x".repeat(MAX_CHAT_LENGTH + 1) }).ok,
    ).toBe(false);
  });

  it("rejects unknown message types", () => {
    expect(parseClientMessage({ type: "dance" }).ok).toBe(false);
    expect(parseClientMessage(null).ok).toBe(false);
  });
});
