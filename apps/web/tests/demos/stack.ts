/*
 * The app the clips are recorded from (PRD 89): the production builds of
 * the web app and the server, on a freshly staged local database, behind
 * a front door that routes like production's (proxy.ts). Its environment
 * is built here from nothing but the database's address, so no key, bucket
 * or Stripe account from a shell or .env file ever reaches it: uploads go
 * to a temporary folder, and email and payments are off.
 *
 * The clips show production's address (demosProductionSite), so the app
 * runs as https://starter.withseismic.com here: the recorder's browser
 * maps that name to this front door (record.ts), which answers with a
 * certificate made for the run, and nothing in the server can look up any
 * withseismic.com name (the guard below), so nothing reaches production.
 */
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { createHash, randomBytes, X509Certificate } from "node:crypto";
import { existsSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  open,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { demosProductionSite } from "@repo/contracts";
import { startProxy } from "./proxy";

export type Session = { name: string; value: string }[];
export type Stack = {
  origin: string;
  /**
   * The front door's certificate key, as a base64 SHA-256 of its SPKI, for
   * the browser to trust (--ignore-certificate-errors-spki-list).
   */
  certificateKey: string;
  sessions: { admin: Session; demo: Session };
  accounts: Record<"admin" | "demo", { name: string; email: string }>;
  stop: () => Promise<void>;
};

export function repoRoot() {
  let at = import.meta.dirname;
  while (!existsSync(join(at, "pnpm-workspace.yaml"))) {
    const up = dirname(at);
    if (up === at) throw new Error("Couldn't find the repository root");
    at = up;
  }
  return at;
}

const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** The address the clips show; the recorder's browser maps it here. */
export const demoSite = demosProductionSite;

/**
 * The database to reset and record from: never anything but local, and its
 * own (demos-stage.ts refuses one without "demo" in its name, or the one a
 * .env file gives the app).
 */
export function demosDatabase() {
  const url = process.env.DEMOS_RECORD_DATABASE_URL;
  if (!url)
    throw new Error(
      "Set DEMOS_RECORD_DATABASE_URL to a database of its own on this machine for the clips (it's reset), e.g. postgres://starter:<password>@127.0.0.1:5499/starter_demos",
    );
  const parsed = new URL(url);
  if (!localHosts.has(parsed.hostname))
    throw new Error(
      `DEMOS_RECORD_DATABASE_URL must be a database on this machine, not ${parsed.hostname}: recording resets it`,
    );
  return url;
}

/** A certificate for the recording's front door, made fresh for each run. */
function certificate(dir: string) {
  const cert = join(dir, "cert.pem");
  const key = join(dir, "key.pem");
  try {
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-days",
        "2",
        "-subj",
        `/CN=${demoSite}`,
        "-addext",
        `subjectAltName=DNS:${demoSite}`,
        "-keyout",
        key,
        "-out",
        cert,
      ],
      { stdio: "ignore" },
    );
  } catch {
    throw new Error(
      "Couldn't make the recording's certificate: openssl isn't installed (brew install openssl)",
    );
  }
  return { cert, key };
}

/**
 * Loaded into the server before anything else: any withseismic.com name
 * fails to resolve, so the app running as production's address can't
 * reach production.
 */
const lookupGuard = `
import dns from "node:dns";
const blocked = (host) => /(^|\\.)withseismic\\.com\\.?$/i.test(String(host));
const refusal = (host) => Object.assign(
  new Error(\`getaddrinfo ENOTFOUND \${host} (a demo recording never reaches production)\`),
  { code: "ENOTFOUND", errno: -3008, syscall: "getaddrinfo", hostname: host },
);
const lookup = dns.lookup;
dns.lookup = function (host, options, callback) {
  if (!blocked(host)) return lookup.apply(this, arguments);
  const done = typeof options === "function" ? options : callback;
  process.nextTick(done, refusal(host));
};
const lookupAsync = dns.promises.lookup;
dns.promises.lookup = (host, ...rest) =>
  blocked(host) ? Promise.reject(refusal(host)) : lookupAsync(host, ...rest);
`;

function step(
  command: string,
  args: string[],
  options: { cwd: string; env?: NodeJS.ProcessEnv; log?: string },
) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      stdio: ["ignore", "inherit", "inherit"],
    });
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`${command} ${args.join(" ")} exited with ${code}`)),
    );
  });
}

/** Builds the web app (client and server render) and the server. */
export async function build(root: string) {
  await step("pnpm", ["--filter", "@repo/web", "build"], { cwd: root });
  await step("pnpm", ["--filter", "@repo/server", "build"], { cwd: root });
}

async function waitForHealth(url: string, server: ChildProcess) {
  const until = Date.now() + 60_000;
  while (Date.now() < until) {
    if (server.exitCode !== null)
      throw new Error(`The server stopped (exit ${server.exitCode})`);
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // Not up yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`The server didn't answer ${url} within a minute`);
}

export async function startStack({
  root,
  webPort,
  apiPort,
  logs,
}: {
  root: string;
  webPort: number;
  apiPort: number;
  /** Where the server's log goes. */
  logs: string;
}): Promise<Stack> {
  const databaseUrl = demosDatabase();
  for (const built of [
    "apps/web/dist/index.html",
    "apps/web/dist-ssr/entry-server.js",
    "apps/server/dist/index.mjs",
  ])
    if (!existsSync(join(root, built)))
      throw new Error(`${built} is missing: run without --no-build`);
  const origin = `https://${demoSite}`;
  const media = await mkdtemp(join(tmpdir(), "demos-media-"));
  const work = await mkdtemp(join(tmpdir(), "demos-stack-"));
  const tls = certificate(work);
  const guard = join(work, "lookup-guard.mjs");
  await writeFile(guard, lookupGuard);
  const cert = await readFile(tls.cert, "utf8");
  const certificateKey = createHash("sha256")
    .update(
      new X509Certificate(cert).publicKey.export({
        type: "spki",
        format: "der",
      }),
    )
    .digest("base64");
  const proxy = await startProxy({
    port: webPort,
    upstream: `127.0.0.1:${apiPort}`,
    root: join(root, "apps/web/dist"),
    tls: { cert, key: await readFile(tls.key, "utf8") },
  });
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    TZ: "Europe/London",
    NODE_ENV: "production",
    LOG_LEVEL: "warn",
    DATABASE_URL: databaseUrl,
    BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
    BETTER_AUTH_URL: origin,
    APP_ORIGIN: origin,
    PORT: String(apiPort),
    TRUSTED_PROXY_IPS: "127.0.0.1,::1",
    WEB_TEMPLATE_URL: `http://127.0.0.1:${proxy.plainPort}`,
    MEDIA_DIR: media,
    // The admin's changes would ask for a passkey; there's no one to ask.
    ADMIN_PASSKEY_STEP_UP: "off",
  };

  // A fresh database with the sample data, and the two accounts' sessions.
  const staged = join(work, "sessions.json");
  await step(
    "pnpm",
    [
      "--filter",
      "@repo/server",
      "exec",
      "tsx",
      "scripts/demos-stage.ts",
      "--out",
      staged,
    ],
    { cwd: root, env },
  ).catch(async (error) => {
    await proxy.close();
    throw error;
  });
  const { sessions, accounts } = JSON.parse(await readFile(staged, "utf8"));

  await mkdir(logs, { recursive: true });
  const log = await open(join(logs, "server.log"), "w");
  const server = spawn(
    process.execPath,
    ["--import", pathToFileURL(guard).href, "dist/index.mjs"],
    {
      cwd: join(root, "apps/server"),
      env,
      stdio: ["ignore", log.fd, log.fd],
    },
  );
  try {
    await waitForHealth(`http://127.0.0.1:${apiPort}/health`, server);
  } catch (error) {
    server.kill();
    await proxy.close();
    throw error;
  }
  return {
    origin,
    certificateKey,
    sessions,
    accounts,
    async stop() {
      await proxy.close();
      if (server.exitCode === null) {
        server.kill("SIGTERM");
        await new Promise((resolve) => server.once("exit", resolve));
      }
      await log.close();
      await rm(media, { recursive: true, force: true });
      await rm(work, { recursive: true, force: true });
    },
  };
}
