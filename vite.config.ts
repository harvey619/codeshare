import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { cloudflare } from "@cloudflare/vite-plugin";

/**
 * Stamps the production Service Worker (dist/client/sw.js) with a unique build
 * version and a precache list of the app shell + lightweight tool chunks so
 * /tools works completely offline right after install without pre-downloading
 * multi-megabyte bundles (those still cache automatically on first open).
 */
function pwaServiceWorkerPlugin(): Plugin {
  return {
    name: "harveys-pwa-sw",
    apply: "build",
    closeBundle() {
      const clientDir = join(process.cwd(), "dist", "client");
      const swPath = join(clientDir, "sw.js");
      let sw: string;
      try {
        sw = readFileSync(swPath, "utf8");
      } catch {
        return;
      }

      if (!sw.includes("__SW_VERSION__")) return;

      const CORE_ASSET = /^(index|ToolsPage|[A-Z][a-zA-Z]+Tool|Editor|PySyncDialog|pyProject|pygameView|buildHtml|handoff|extraLib|lib|markdownPage|marked\.esm|purify\.es|rolldown-runtime|shared|util|zip)-/;
      const assetsDir = join(clientDir, "assets");
      const precache: string[] = [];
      try {
        for (const name of readdirSync(assetsDir)) {
          if (!/\.(?:js|css)$/.test(name)) continue;
          if (!CORE_ASSET.test(name)) continue;
          const full = join(assetsDir, name);
          const bytes = statSync(full).size;
          if (bytes <= 250_000) precache.push(`/assets/${name}`);
        }
      } catch {
        // ignore if assets dir doesn't exist
      }

      const version = Date.now().toString(36);
      const next = sw
        .replaceAll("__SW_VERSION__", version)
        .replace("/*__PRECACHE_URLS__*/ []", JSON.stringify(precache));
      writeFileSync(swPath, next, "utf8");
    },
  };
}

export default defineConfig({
  plugins: [react(), cloudflare(), pwaServiceWorkerPlugin()],
  // The background remover's worker imports transformers.js, which needs ES module workers.
  worker: { format: "es" },
});
