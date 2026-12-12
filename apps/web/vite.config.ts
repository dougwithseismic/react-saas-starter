import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";

/**
 * Code variants (PRD 109, part B) in development: Vite watches the app's
 * own folder, so a file an agent adds to the UI kit's `<name>.variants/`
 * reaches the glob in features/design/code-variants.ts only once the UI
 * kit's folder is watched too.
 */
function watchUiKit(): Plugin {
  return {
    name: "watch-ui-kit",
    apply: "serve",
    configureServer(server) {
      server.watcher.add(resolve(import.meta.dirname, "../../packages/ui/src"));
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
    plugins: [react(), tailwindcss(), watchUiKit()],
    server: {
      host: "127.0.0.1",
      // WEB_PORT lets parallel worktrees run side by side.
      port: Number(env.WEB_PORT) || 4300,
      strictPort: true,
      // Node's own file watching, not the fsevents module: on a busy Mac
      // fsevents held events back for 10 seconds or more and merged an add
      // with its delete, so a code variant an agent wrote (or removed)
      // often never reached the view. fs.watch reports it in a tenth of a
      // second.
      watch: { useFsEvents: false },
      proxy: {
        "/api": {
          target: env.API_URL || "http://localhost:4301",
          changeOrigin: false,
        },
        // The API reference; the rest of /docs is the site's.
        "^/docs/api/?$": { target: env.API_URL || "http://localhost:4301" },
        "^/docs/api-v1/?$": { target: env.API_URL || "http://localhost:4301" },
        // Affiliate short links redirect from the API, cookie and all.
        "/r/": { target: env.API_URL || "http://localhost:4301" },
        // Short links and QR codes (PRD 148).
        "/go/": { target: env.API_URL || "http://localhost:4301" },
        // Files uploaded to the media library.
        "/media/": { target: env.API_URL || "http://localhost:4301" },
        // Product feeds ad platforms fetch (PRD 103).
        "/feeds/": { target: env.API_URL || "http://localhost:4301" },
        "/openapi.json": { target: env.API_URL || "http://localhost:4301" },
        "/health": { target: env.API_URL || "http://localhost:4301" },
        // The answers feed is served by the API at the site's address.
        "/answers/rss.xml": { target: env.API_URL || "http://localhost:4301" },
        "/changelog/rss.xml": {
          target: env.API_URL || "http://localhost:4301",
        },
        // The status page's incidents (PRD 72).
        "/status/rss.xml": { target: env.API_URL || "http://localhost:4301" },
        // What changed in the docs (PRD 117).
        "/docs/changes/rss.xml": {
          target: env.API_URL || "http://localhost:4301",
        },
        // The newsletter's feed, and its tracked links and open pixel.
        "/newsletter/rss.xml": {
          target: env.API_URL || "http://localhost:4301",
        },
        // The podcast's feeds, audio and artwork (PRD 122). Only the
        // folder, so a post whose address starts "podcast" stays a page.
        "/newsletter/podcast.xml": {
          target: env.API_URL || "http://localhost:4301",
        },
        "/newsletter/podcast/": {
          target: env.API_URL || "http://localhost:4301",
        },
        "/l/": { target: env.API_URL || "http://localhost:4301" },
        // The web app manifest, for installing the site (PRD 102, part D).
        "/manifest.webmanifest": {
          target: env.API_URL || "http://localhost:4301",
        },
      },
    },
    preview: { host: "127.0.0.1", port: 4300, strictPort: true },
    // The server render bundle (PRD 33) carries its dependencies, so the
    // server image needs none of the web app's packages installed.
    ssr: { noExternal: true, target: "node" },
    build: {
      // The client build writes a manifest so the server can link its
      // stylesheets on server-rendered pages.
      manifest: true,
    },
  };
});
