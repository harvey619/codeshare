import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import esbuild from "esbuild";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { cloudflare } from "@cloudflare/vite-plugin";

const CPP_VIRTUAL_ID = "virtual:cpp-worker-source";
const CPP_RESOLVED_ID = "\0" + CPP_VIRTUAL_ID;

/**
 * Bundles src/run/cpp.worker.ts into a standalone classic-worker IIFE string so
 * Runner can execute JSCPP inside its opaque-origin sandboxed srcdoc iframe
 * (never same-origin), lazy-loaded only when a user runs C++.
 */
function cppWorkerSourcePlugin(): Plugin {
  let cached: string | null = null;
  return {
    name: "harveys-cpp-worker-source",
    resolveId(id) {
      if (id === CPP_VIRTUAL_ID) return CPP_RESOLVED_ID;
    },
    async load(id) {
      if (id !== CPP_RESOLVED_ID) return null;
      if (!cached) {
        const res = await esbuild.build({
          entryPoints: [join(process.cwd(), "src", "run", "cpp.worker.ts")],
          bundle: true,
          format: "iife",
          platform: "browser",
          minify: true,
          write: false,
          plugins: [
            {
              name: "empty-node-builtins",
              setup(b) {
                b.onResolve({ filter: /^(util|stream)$/ }, (args) => ({ path: args.path, namespace: "empty-shim" }));
                b.onLoad({ filter: /.*/, namespace: "empty-shim" }, () => ({
                  contents: "export default {}; export const inspect = (v) => String(v);",
                  loader: "js",
                }));
              },
            },
          ],
        });
        cached = res.outputFiles[0].text;
      }
      return `export default ${JSON.stringify(cached)};`;
    },
  };
}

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
  plugins: [
    cppWorkerSourcePlugin(),
    react(),
    // Workers AI has no local version, so dev proxies it to Cloudflare and needs a login. CI has none,
    // so there Explain just answers "unavailable" and everything else runs locally.
    cloudflare({ remoteBindings: !process.env.CI }),
    pwaServiceWorkerPlugin(),
  ],
  // The background remover's worker imports transformers.js, which needs ES module workers.
  worker: { format: "es" },
});
