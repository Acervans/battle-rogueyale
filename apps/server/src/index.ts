import os from "node:os";

import { APP_NAME, APP_VERSION, PROTOCOL_VERSION } from "@brr/shared";

import { buildServer } from "./app.js";
import {
  ConfigError,
  parseServerConfig,
  printHelp,
  printVersion,
  type ServerConfig,
} from "./config.js";

function isWildcardHost(host: string): boolean {
  return host === "0.0.0.0" || host === "::" || host === "[::]";
}

function formatHostForUrl(host: string): string {
  if (host.includes(":") && !host.startsWith("[")) return `[${host}]`;
  return host;
}

function lanUrls(port: number): string[] {
  const urls: string[] = [];
  for (const addresses of Object.values(os.networkInterfaces())) {
    for (const address of addresses ?? []) {
      if (address.family === "IPv4" && !address.internal) {
        urls.push(`http://${address.address}:${port}`);
      }
    }
  }
  return Array.from(new Set(urls));
}

function printBanner(config: ServerConfig, port: number): void {
  const wildcard = isWildcardHost(config.host);
  const localHost = wildcard ? "localhost" : config.host;
  const localUrl = `http://${formatHostForUrl(localHost)}:${port}`;
  const networkUrls = wildcard
    ? lanUrls(port)
    : config.host === "localhost" ||
        config.host === "127.0.0.1" ||
        config.host === "::1" ||
        config.host === "[::1]"
      ? []
      : [`http://${formatHostForUrl(config.host)}:${port}`];

  console.log("");
  console.log(`  ${APP_NAME} v${APP_VERSION}`);
  console.log(`  protocol v${PROTOCOL_VERSION}  ·  build ${config.build}`);
  console.log(`  ${config.serverName}`);
  console.log("");
  console.log(`  Local:    ${localUrl}`);
  for (const url of networkUrls) {
    console.log(`  Network:  ${url}`);
  }
  console.log(
    `  Players:  0/${config.maxPlayers}  ·  min ${config.minPlayers}  ·  password ${
      config.password ? "on" : "off"
    }`,
  );
  console.log("");
  console.log("  Open the URL in a browser. For internet play, expose this single port");
  console.log("  with a tunnel, for example:");
  console.log("    cloudflared tunnel --url http://localhost:" + port);
  console.log("");
}

async function main(): Promise<void> {
  let parsed;
  try {
    parsed = parseServerConfig(process.argv.slice(2));
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(`Configuration error: ${error.message}`);
      console.error("Run with --help for usage.");
      process.exitCode = 1;
      return;
    }
    throw error;
  }

  if (parsed.kind === "help") {
    console.log(printHelp());
    return;
  }
  if (parsed.kind === "version") {
    console.log(printVersion());
    return;
  }

  const { config, warnings } = parsed;
  for (const warning of warnings) console.warn(`Warning: ${warning}`);

  const built = await buildServer(config);
  let shuttingDown = false;

  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) {
      console.error("Forced exit.");
      process.exit(1);
    }
    shuttingDown = true;
    console.log(`\n${signal} received; shutting down...`);

    try {
      await built.close();
    } catch (error) {
      console.error("Shutdown failed:", error);
      process.exitCode = 1;
    }
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("unhandledRejection", (reason) => {
    console.error("Unhandled rejection:", reason);
    process.exitCode = 1;
  });
  process.on("uncaughtException", (error) => {
    console.error("Uncaught exception:", error);
    process.exitCode = 1;
    void shutdown("uncaughtException");
  });

  try {
    await built.app.listen({ port: config.port, host: config.host });
  } catch (error) {
    console.error("Failed to listen:", error instanceof Error ? error.message : error);
    await built.close();
    process.exitCode = 1;
    return;
  }

  const address = built.app.server.address();
  const actualPort =
    typeof address === "object" && address !== null ? address.port : config.port;
  printBanner(config, actualPort);
}

void main().catch((error) => {
  console.error("Fatal startup error:", error);
  process.exitCode = 1;
});
