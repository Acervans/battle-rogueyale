import { readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";

const packageJson = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf8"),
) as { version?: string };

const buildId = (
  process.env.BRR_BUILD ??
  (process.env.NODE_ENV === "production" ? new Date().toISOString() : "dev")
).slice(0, 32);

const serverTarget = "http://127.0.0.1:8080";
const websocketTarget = "ws://127.0.0.1:8080";

function stripPhaserGlobalEval(): Plugin {
  return {
    name: "strip-phaser-global-eval",
    enforce: "post",
    renderChunk(code) {
      const replaced = code.replace(/new Function\((['"])return this\1\)\(\)/g, "globalThis");
      return replaced === code ? null : { code: replaced, map: null };
    },
  };
}

export default defineConfig({
  plugins: [stripPhaserGlobalEval()],
  define: {
    __BUILD_ID__: JSON.stringify(buildId),
    __APP_VERSION__: JSON.stringify(packageJson.version ?? "0.1.0"),
  },
  server: {
    host: "0.0.0.0",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": {
        target: serverTarget,
        changeOrigin: false,
      },
      "/healthz": {
        target: serverTarget,
        changeOrigin: false,
      },
      "/ws": {
        target: websocketTarget,
        ws: true,
        changeOrigin: false,
      },
    },
  },
  preview: {
    host: "0.0.0.0",
    port: 4173,
  },
  build: {
    target: "es2022",
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: true,
  },
  optimizeDeps: {
    include: ["phaser"],
  },
});
