import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
    plugins: [react(), tailwindcss()],
    server: {
      host: "127.0.0.1",
      // WEB_PORT lets parallel worktrees run side by side.
      port: Number(env.WEB_PORT) || 4300,
      strictPort: true,
      proxy: {
        "/api": {
          target: env.API_URL || "http://localhost:4301",
          changeOrigin: false,
        },
        // The API reference; the rest of /docs is the site's.
        "^/docs/api/?$": { target: env.API_URL || "http://localhost:4301" },
        // Affiliate short links redirect from the API, cookie and all.
        "/r/": { target: env.API_URL || "http://localhost:4301" },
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
        // The newsletter's feed, and its tracked links and open pixel.
        "/newsletter/rss.xml": {
          target: env.API_URL || "http://localhost:4301",
        },
        "/l/": { target: env.API_URL || "http://localhost:4301" },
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
