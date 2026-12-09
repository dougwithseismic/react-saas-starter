/*
 * The production front door for recording (PRD 89), as deploy/Caddyfile
 * routes it: the API's paths go to the server; files the web build made
 * come from apps/web/dist; every other address goes to the server to
 * render, with the built index.html as the shell when it doesn't. It
 * answers HTTPS, as production does, on `port` with the recording's own
 * certificate, and plain HTTP on `plainPort` for the server's own reads
 * of the web build (WEB_TEMPLATE_URL). A short domain (`shortHost`, the
 * Caddyfile's SHORT_HOST) sends every path to the server, as there.
 */
import { createReadStream, existsSync, statSync } from "node:fs";
import {
  createServer,
  type IncomingMessage,
  type RequestListener,
  request,
  type Server,
  type ServerResponse,
} from "node:http";
import {
  createServer as createSecureServer,
  type Server as SecureServer,
} from "node:https";
import type { AddressInfo } from "node:net";
import { extname, join, normalize } from "node:path";

const backend =
  /^\/(api(\/|$)|r\/|go\/|l\/|media\/|feeds\/|docs\/api$|openapi\.json$|health(\/|$)|(answers|changelog|status|docs\/changes|newsletter)\/rss\.xml$|newsletter\/podcast(\.xml$|\/))/;

const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};

export function startProxy({
  port,
  upstream,
  root,
  tls,
  shortHost,
}: {
  /** HTTPS, the browser's way in. */
  port: number;
  /** The server, as host:port. */
  upstream: string;
  /** apps/web/dist. */
  root: string;
  /** The certificate and key the HTTPS side answers with (PEM). */
  tls: { cert: string; key: string };
  /** The short links' own domain (PRD 148, part C): all of it to the server. */
  shortHost?: string;
}) {
  const [host = "127.0.0.1", upstreamPort = "4301"] = upstream.split(":");
  const fileOf = (path: string) => {
    if (path === "/") return null;
    const file = normalize(join(root, decodeURIComponent(path)));
    if (!file.startsWith(root)) return null;
    return existsSync(file) && statSync(file).isFile() ? file : null;
  };
  const sendFile = (response: ServerResponse, file: string, status = 200) => {
    response.writeHead(status, {
      "content-type": types[extname(file)] ?? "application/octet-stream",
    });
    createReadStream(file).pipe(response);
  };
  const forward = (
    incoming: IncomingMessage,
    response: ServerResponse,
    render: boolean,
  ) => {
    const headers = {
      ...incoming.headers,
      "x-forwarded-for": incoming.socket.remoteAddress ?? "127.0.0.1",
      "x-forwarded-proto": "encrypted" in incoming.socket ? "https" : "http",
      "x-forwarded-host": incoming.headers.host ?? "",
      ...(render ? { "x-render-request": "1" } : {}),
    };
    const outgoing = request(
      {
        host,
        port: Number(upstreamPort),
        method: incoming.method,
        path: incoming.url,
        headers,
      },
      (answer) => {
        // The shell, when the server doesn't render this address.
        const mark = answer.headers["x-render"];
        if (render && (!mark || mark === "off")) {
          answer.resume();
          sendFile(response, join(root, "index.html"));
          return;
        }
        response.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(response);
      },
    );
    outgoing.on("error", () => {
      if (response.headersSent) return response.destroy();
      if (render) sendFile(response, join(root, "index.html"));
      else {
        response.writeHead(502);
        response.end();
      }
    });
    incoming.pipe(outgoing);
  };
  const route: RequestListener = (incoming, response) => {
    const path = new URL(incoming.url ?? "/", "http://localhost").pathname;
    const hostname = (incoming.headers.host ?? "").replace(/:\d+$/, "");
    if (shortHost && hostname.toLowerCase() === shortHost.toLowerCase())
      return forward(incoming, response, false);
    if (backend.test(path)) return forward(incoming, response, false);
    const file = fileOf(path);
    if (file) return sendFile(response, file);
    forward(incoming, response, true);
  };
  const listen = (server: Server | SecureServer, at: number) =>
    new Promise<number>((resolve, reject) => {
      server.once("error", reject);
      server.listen(at, "127.0.0.1", () =>
        resolve((server.address() as AddressInfo).port),
      );
    });
  const close = (server: Server | SecureServer) =>
    new Promise<void>((done) => {
      server.closeAllConnections();
      server.close(() => done());
    });
  const secure = createSecureServer(tls, route);
  const plain = createServer(route);
  return Promise.all([listen(secure, port), listen(plain, 0)]).then(
    ([, plainPort]) => ({
      plainPort,
      close: () => Promise.all([close(secure), close(plain)]).then(() => {}),
    }),
  );
}
