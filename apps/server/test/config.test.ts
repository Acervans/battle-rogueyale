import { describe, expect, it } from "vitest";

import { ConfigError, parseServerConfig } from "../src/config.js";

function configFrom(argv: string[] = [], env: NodeJS.ProcessEnv = {}) {
  const result = parseServerConfig(argv, env);
  if (result.kind !== "config") throw new Error(`Expected config, got ${result.kind}`);
  return result;
}

describe("parseServerConfig", () => {
  it("uses documented defaults", () => {
    const { config, warnings } = configFrom();

    expect(config.host).toBe("0.0.0.0");
    expect(config.port).toBe(8080);
    expect(config.serverName).toBe("Rogueyale Server");
    expect(config.maxPlayers).toBe(16);
    expect(config.minPlayers).toBe(2);
    expect(config.bots).toBe(3);
    expect(config.password).toBeNull();
    expect(config.seed).toBeNull();
    expect(config.logLevel).toBe("info");
    expect(config.trustProxy).toBe(false);
    expect(config.allowedOrigins).toEqual([]);
    expect(config.connectionLimit).toBe(64);
    expect(config.build).toBe("dev");
    expect(config.clientDir.endsWith("apps/client/dist")).toBe(true);
    expect(warnings.some((warning) => warning.includes("No password"))).toBe(true);
  });

  it("caps the default bot count to the available match slots", () => {
    const { config } = configFrom(["--max-players", "2"]);
    expect(config.bots).toBe(1);
  });

  it("reads environment variables", () => {
    const { config } = configFrom(
      [],
      {
        BRR_HOST: "127.0.0.1",
        BRR_PORT: "9000",
        BRR_SERVER_NAME: "Test Server",
        BRR_MAX_PLAYERS: "8",
        BRR_MIN_PLAYERS: "3",
        BRR_BOTS: "3",
        BRR_PASSWORD: "secret",
        BRR_SEED: "42",
        BRR_LOG_LEVEL: "debug",
        BRR_TRUST_PROXY: "true",
        BRR_ALLOWED_ORIGINS: "http://localhost:5173",
        BRR_CONNECTION_LIMIT: "12",
        BRR_CLIENT_DIR: "/tmp/client",
        BRR_BUILD: "abc123",
      },
    );

    expect(config.host).toBe("127.0.0.1");
    expect(config.port).toBe(9000);
    expect(config.serverName).toBe("Test Server");
    expect(config.maxPlayers).toBe(8);
    expect(config.minPlayers).toBe(3);
    expect(config.bots).toBe(3);
    expect(config.password).toBe("secret");
    expect(config.seed).toBe(42);
    expect(config.logLevel).toBe("debug");
    expect(config.trustProxy).toBe(true);
    expect(config.allowedOrigins).toEqual(["http://localhost:5173"]);
    expect(config.connectionLimit).toBe(12);
    expect(config.clientDir).toBe("/tmp/client");
    expect(config.build).toBe("abc123");
  });

  it("lets CLI flags override environment variables", () => {
    const { config } = configFrom(["--port", "7000", "--name", "CLI", "--bots", "2"], {
      BRR_PORT: "9000",
      BRR_SERVER_NAME: "ENV",
      BRR_BOTS: "5",
    });

    expect(config.port).toBe(7000);
    expect(config.serverName).toBe("CLI");
    expect(config.bots).toBe(2);
  });

  it("normalizes and validates allowed origins", () => {
    const { config } = configFrom([
      "--allowed-origins",
      "http://localhost:5173/, https://example.com",
    ]);
    expect(config.allowedOrigins).toEqual([
      "http://localhost:5173",
      "https://example.com",
    ]);

    const wildcard = configFrom(["--allowed-origins", "*"]);
    expect(wildcard.config.allowedOrigins).toBe("*");
    expect(wildcard.warnings.some((warning) => warning.includes("any website"))).toBe(true);

    expect(() => configFrom(["--allowed-origins", "http://example.com/path"])).toThrow(
      ConfigError,
    );
    expect(() => configFrom(["--allowed-origins", "* , http://localhost"])).toThrow(
      ConfigError,
    );
  });

  it("parses help and version flags", () => {
    expect(parseServerConfig(["--help"], {}).kind).toBe("help");
    expect(parseServerConfig(["-h"], {}).kind).toBe("help");
    expect(parseServerConfig(["--version"], {}).kind).toBe("version");
    expect(parseServerConfig(["-v"], {}).kind).toBe("version");
  });

  it("rejects invalid values", () => {
    expect(() => configFrom(["--port", "70000"])).toThrow(ConfigError);
    expect(() => configFrom(["--max-players", "33"])).toThrow(ConfigError);
    expect(() => configFrom(["--max-players", "2", "--min-players", "3"])).toThrow(
      ConfigError,
    );
    expect(() => configFrom(["--bots", "-1"])).toThrow(ConfigError);
    expect(() => configFrom(["--max-players", "4", "--bots", "4"])).toThrow(
      ConfigError,
    );
    expect(() => configFrom(["--seed", "4294967296"])).toThrow(ConfigError);
    expect(() => configFrom(["--log-level", "verbose"])).toThrow(ConfigError);
    expect(() => configFrom(["--name", ""])).toThrow(ConfigError);
    expect(() => configFrom(["--unknown"])).toThrow(ConfigError);
  });

  it("supports a fixed seed and proxy trust flag", () => {
    const { config, warnings } = configFrom([
      "--seed",
      "123",
      "--trust-proxy",
      "--host",
      "127.0.0.1",
    ]);
    expect(config.seed).toBe(123);
    expect(config.trustProxy).toBe(true);
    expect(warnings.some((warning) => warning.includes("Fixed seed"))).toBe(true);
  });

  it("treats an empty password as disabled", () => {
    expect(configFrom(["--password", ""]).config.password).toBeNull();
    expect(configFrom([], { BRR_PASSWORD: "" }).config.password).toBeNull();
  });

  it("resolves relative client directories", () => {
    const { config } = configFrom(["--client-dir", "custom/dist"]);
    expect(config.clientDir).toBe(`${process.cwd()}/custom/dist`);
  });
});
