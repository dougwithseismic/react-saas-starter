/*
 * Publishes the recorded feature clips (PRD 89) to a site's media library:
 * each clip's MP4, WebM, poster and captions from demos/out/<feature>/,
 * under fixed ids (see modules/demo/clips.ts), with the video's poster,
 * captions and WebM linked. A dry run by default: it says what it would
 * upload, add, replace, rename or keep, and changes nothing.
 *
 *   railway run -s server -- pnpm demos:publish            # production, dry run
 *   railway run -s server -- pnpm demos:publish --apply    # publish
 *   … pnpm demos:publish affiliates ab-tests --apply       # these clips only
 *   pnpm demos:publish --apply                             # a local database
 *
 * It works in two halves (modules/demo/publish.ts). This machine uploads
 * the files to the storage in its variables (with `railway run -s server`,
 * production's bucket, whose keys are never printed). The server then
 * points the library at them, in its own container over `railway ssh`
 * when DATABASE_URL is on Railway's private network, so the database
 * never needs a public address; in this process when DATABASE_URL is on
 * this machine; or with DEMOS_APPLY_COMMAND, a command the plan is
 * appended to. The server refuses files that went anywhere but its own
 * storage, and a local database won't take a remote bucket's files.
 *
 * Publishing again keeps every id: changed bytes replace a file in place,
 * the same bytes are kept (and re-uploaded if storage lost them). A
 * replaced revision stays in storage for pages still loading it; the next
 * run removes it, ten minutes or more later (demos/out/.retired.json).
 *
 * With --apply it records what it published: production's clips in
 * demos/published.json (commit it; the docs check reads it), any other
 * site's in demos/out/published.<site>.json. --out <dir> reads clips from
 * elsewhere; --published <file> (or DEMOS_PUBLISHED_FILE) writes the record
 * elsewhere.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import {
  type DemoManifest,
  type DemoRole,
  type DemosPublished,
  demoManifestSchema,
  demoRoles,
  demosProductionSite,
  demosPublishedSchema,
  parseVtt,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import {
  demoMediaId,
  demoRevision,
  type PublishedDemoFile,
  publishedEntry,
} from "../src/modules/demo/clips.js";
import {
  type DemoApplyResult,
  type DemoPlan,
  DemoPublishError,
  demoSettings,
  describeStorage,
  encodePlan,
  isLocalHost,
  readOutcome,
  runDemoApply,
  type StorageTarget,
  sameStorage,
  storageIsLocal,
  storageTargetOf,
} from "../src/modules/demo/publish.js";
import {
  type MediaFileColumns,
  mediaFileColumns,
  mediaFilesOf,
  prepareMediaFile,
} from "../src/modules/media/service.js";
import {
  type MediaStorage,
  storageFromEnv,
} from "../src/modules/media/storage.js";

function repoRoot() {
  let at = import.meta.dirname;
  while (!existsSync(join(at, "pnpm-workspace.yaml"))) {
    const up = dirname(at);
    if (up === at)
      throw new DemoPublishError("Couldn't find the repository root");
    at = up;
  }
  return at;
}

const args = process.argv.slice(2);
const flagValue = (flag: string) => {
  const at = args.indexOf(flag);
  return at >= 0 ? args[at + 1] : undefined;
};
const apply = args.includes("--apply");
const features = args.filter(
  (arg, index) =>
    !arg.startsWith("--") &&
    !["--out", "--published"].includes(args[index - 1] ?? ""),
);
const root = repoRoot();
// Paths given on the command line are from where pnpm was run.
const fromCwd = (path: string) =>
  isAbsolute(path)
    ? path
    : resolve(process.env.INIT_CWD ?? process.cwd(), path);
const outDir = fromCwd(flagValue("--out") ?? join(root, "demos/out"));
const committedRecord = join(root, "demos/published.json");
const chosenRecord =
  flagValue("--published") ?? process.env.DEMOS_PUBLISHED_FILE;
const retiredFile = join(root, "demos/out/.retired.json");
/** How long a replaced revision stays for pages still loading it. */
const retireAfterMs = 10 * 60 * 1000;
/** The most plan a single command line carries (railway ssh takes ~90k). */
const batchLimit = 60_000;

type Clip = {
  manifest: DemoManifest;
  files: Record<DemoRole, { path: string; bytes: Uint8Array }>;
};

/** Each recorded clip's manifest and files, checked before anything else. */
async function readClips(): Promise<Clip[]> {
  if (!existsSync(outDir))
    throw new DemoPublishError(
      `No clips at ${outDir}. Record them first: pnpm demos:record`,
    );
  const folders = (await readdir(outDir, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .map((entry) => entry.name)
    .sort();
  const missing = features.filter((feature) => !folders.includes(feature));
  if (missing.length)
    throw new DemoPublishError(
      `Not recorded: ${missing.join(", ")}. Record with pnpm demos:record ${missing.join(" ")}`,
    );
  const clips: Clip[] = [];
  for (const folder of features.length ? features : folders) {
    const manifestPath = join(outDir, folder, "manifest.json");
    if (!existsSync(manifestPath)) continue;
    const parsed = demoManifestSchema.safeParse(
      JSON.parse(await readFile(manifestPath, "utf8")),
    );
    if (!parsed.success)
      throw new DemoPublishError(
        `${manifestPath} isn't a clip manifest: ${parsed.error.issues.map((issue) => `${issue.path.join(".")} ${issue.message}`).join("; ")}`,
      );
    const manifest = parsed.data;
    if (manifest.feature !== folder)
      throw new DemoPublishError(
        `${manifestPath} is for "${manifest.feature}", not "${folder}"`,
      );
    const files = {} as Clip["files"];
    for (const role of demoRoles) {
      const path = join(outDir, folder, manifest.files[role]);
      if (!existsSync(path))
        throw new DemoPublishError(
          `${folder}: ${manifest.files[role]} is missing`,
        );
      files[role] = { path, bytes: new Uint8Array(await readFile(path)) };
    }
    const vtt = parseVtt(new TextDecoder().decode(files.captions.bytes));
    if (!vtt.ok) throw new DemoPublishError(`${folder}: ${vtt.problem}`);
    clips.push({ manifest, files });
  }
  if (!clips.length)
    throw new DemoPublishError(
      `No clips at ${outDir}. Record them first: pnpm demos:record`,
    );
  return clips;
}

type PreparedFile = {
  role: DemoRole;
  id: string;
  filename: string;
  revision: string;
  columns: MediaFileColumns;
  uploads: { key: string; data: Uint8Array; type: string }[];
};

/** Each file as the library keeps it: its revision, its row, and its bytes by key. */
async function prepareClip(clip: Clip): Promise<PreparedFile[]> {
  const { manifest } = clip;
  return Promise.all(
    demoRoles.map(async (role) => {
      const { bytes } = clip.files[role];
      // From the file as recorded: preparing blanks an MP4's tags in place.
      const revision = demoRevision(bytes);
      const prepared = await prepareMediaFile(bytes).catch((error) => {
        throw error instanceof HTTPException
          ? new DemoPublishError(
              `${manifest.feature}: ${manifest.files[role]} won't go in the library: ${error.message}`,
            )
          : error;
      });
      const id = demoMediaId(manifest.feature, role);
      return {
        role,
        id,
        filename: manifest.files[role],
        revision,
        columns: mediaFileColumns(prepared),
        uploads: mediaFilesOf(id, revision, prepared),
      };
    }),
  );
}

/** Runs each job, a few at a time. */
async function inTurn<T, R>(items: T[], job: (item: T) => Promise<R>) {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(6, items.length) }, async () => {
      while (next < items.length) {
        const at = next++;
        results[at] = await job(items[at] as T);
      }
    }),
  );
  return results;
}

// ---- Where the library half runs -------------------------------------------

type Runner = {
  describe: string;
  run(encoded: string, apply: boolean): Promise<DemoApplyResult>;
};

/** A command that prints the library half's result line. */
function commandRunner(
  describe: string,
  command: string,
  commandArgs: (mode: string, encoded: string) => string[],
): Runner {
  return {
    describe,
    run: (encoded, applying) =>
      new Promise((done, failed) => {
        const child = spawn(
          command,
          commandArgs(applying ? "apply" : "dry-run", encoded),
          { stdio: ["ignore", "pipe", "inherit"] },
        );
        let output = "";
        child.stdout.setEncoding("utf8");
        child.stdout.on("data", (chunk: string) => {
          output += chunk;
        });
        child.on("error", (error: NodeJS.ErrnoException) =>
          failed(
            new DemoPublishError(
              error.code === "ENOENT"
                ? `${command} isn't installed or isn't on PATH.`
                : `Couldn't start ${command}: ${error.message}`,
            ),
          ),
        );
        child.on("close", (code) => {
          const outcome = readOutcome(output);
          // Whatever else it printed (a banner, a warning), as it was.
          const rest = output
            .split(/\r?\n/)
            .filter((line) => line.trim() && !/^DEMOS-/.test(line.trim()));
          for (const line of rest) console.log(`  │ ${line}`);
          if (outcome && "result" in outcome) return done(outcome.result);
          if (outcome) return failed(new DemoPublishError(outcome.error));
          failed(
            new DemoPublishError(
              `The library half didn't answer (exit ${code}). If the server hasn't been deployed since demos-apply.mjs was added, deploy it first.`,
            ),
          );
        });
      }),
  };
}

/**
 * Where the library half runs, refused when the database and the storage
 * aren't the same site's: production's database with files on this
 * machine, or a local database with a remote bucket's.
 */
function chooseRunner(storage: StorageTarget): Runner {
  const command = process.env.DEMOS_APPLY_COMMAND?.trim();
  if (command) {
    if (storage.kind !== "s3")
      throw new DemoPublishError(
        `DEMOS_APPLY_COMMAND runs the library half somewhere else, which can't read ${describeStorage(storage)}. Set the S3_* variables to the bucket it uses.`,
      );
    return commandRunner(
      "the command in DEMOS_APPLY_COMMAND",
      "sh",
      (mode, encoded) => ["-c", `${command} ${mode} ${encoded}`],
    );
  }
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl)
    throw new DemoPublishError(
      "Set DATABASE_URL to a database on this machine, or run with the server's variables: railway run -s server -- pnpm demos:publish",
    );
  const host = new URL(databaseUrl).hostname;
  if (host.endsWith(".railway.internal")) {
    if (storageIsLocal(storage))
      throw new DemoPublishError(
        `The database is the server's on Railway, but the files would go to ${describeStorage(storage)} on this machine. Run with the server's variables (railway run -s server) so they go to its bucket.`,
      );
    const service = process.env.RAILWAY_SERVICE_NAME || "server";
    const where = [
      ...(process.env.RAILWAY_PROJECT_ID
        ? ["-p", process.env.RAILWAY_PROJECT_ID]
        : []),
      ...(process.env.RAILWAY_ENVIRONMENT_NAME
        ? ["-e", process.env.RAILWAY_ENVIRONMENT_NAME]
        : []),
      "-s",
      service,
    ];
    return commandRunner(
      `the ${service} service's container on Railway${process.env.RAILWAY_ENVIRONMENT_NAME ? ` (${process.env.RAILWAY_ENVIRONMENT_NAME})` : ""}, over railway ssh`,
      "railway",
      (mode, encoded) => [
        "ssh",
        ...where,
        "node",
        "/workspace/apps/server/dist/demos-apply.mjs",
        mode,
        encoded,
      ],
    );
  }
  if (isLocalHost(host)) {
    if (!storageIsLocal(storage))
      throw new DemoPublishError(
        `The database is on this machine (${host}), but the files would go to ${describeStorage(storage)}. A local library pointing at a remote bucket's files isn't a publish anyone can see: unset the S3_* variables, or run with the server's variables (railway run -s server).`,
      );
    return {
      describe: `the database at ${host}, from this process`,
      run: (encoded, applying) =>
        runDemoApply({ source: process.env, encoded, apply: applying }),
    };
  }
  throw new DemoPublishError(
    `DATABASE_URL is at ${host}, which is neither this machine nor Railway's private network. A remote library is only written from inside its server: run with the server's variables (railway run -s server), and no database proxy is needed.`,
  );
}

/** Splits the plan so each part fits on a command line. */
function batches(plan: DemoPlan) {
  const parts: DemoPlan[] = [];
  let current: DemoPlan = { ...plan, clips: [] };
  for (const clip of plan.clips) {
    const next = { ...current, clips: [...current.clips, clip] };
    if (current.clips.length && encodePlan(next).length > batchLimit) {
      parts.push(current);
      current = { ...plan, clips: [clip] };
    } else current = next;
  }
  parts.push(current);
  return parts.map(encodePlan);
}

async function runPlan(runner: Runner, plan: DemoPlan, applying: boolean) {
  const results: DemoApplyResult[] = [];
  for (const encoded of batches(plan))
    results.push(await runner.run(encoded, applying));
  const sites = [...new Set(results.map((result) => result.site))];
  if (sites.length !== 1)
    throw new DemoPublishError(
      `The library half answered as ${sites.join(" and ")}: run it again.`,
    );
  return {
    site: sites[0] as string,
    clips: results.flatMap((result) => result.clips),
  };
}

// ---- Replaced revisions ----------------------------------------------------

type Retired = { storage: StorageTarget; after: string; keys: string[] };

async function readRetired(): Promise<Retired[]> {
  if (!existsSync(retiredFile)) return [];
  try {
    return JSON.parse(await readFile(retiredFile, "utf8")).entries ?? [];
  } catch {
    return [];
  }
}
async function writeRetired(entries: Retired[]) {
  await mkdir(dirname(retiredFile), { recursive: true });
  await writeFile(
    retiredFile,
    `${JSON.stringify({ entries: entries.filter((each) => each.keys.length) }, null, 2)}\n`,
  );
}

// ---- What it says ----------------------------------------------------------

/** "1 file", "3 files". */
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

const sizeOf = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
const verbs = {
  create: "add",
  replace: "replace",
  rename: "rename",
  keep: "keep",
} as const;

function describe(
  clips: Clip[],
  prepared: Map<string, PreparedFile[]>,
  outcome: DemoApplyResult["clips"],
  missing: Set<string>,
) {
  return outcome
    .map((result) => {
      const clip = clips.find(
        (each) => each.manifest.feature === result.feature,
      );
      const files = prepared.get(result.feature) ?? [];
      const lines = result.files.map((file) => {
        const mine = files.find((each) => each.role === file.role);
        const absent =
          mine?.uploads.filter((each) => missing.has(each.key)).length ?? 0;
        const upload = absent
          ? `, upload ${absent === mine?.uploads.length ? "it" : `${absent} of its ${mine?.uploads.length} files`}`
          : "";
        return `  ${verbs[file.action].padEnd(8)} ${file.role.padEnd(9)} ${mine?.filename ?? file.id} (${sizeOf(mine?.columns.bytes ?? 0)})${upload}`;
      });
      const changes = result.files.filter(
        (file) =>
          file.action !== "keep" ||
          files
            .find((each) => each.role === file.role)
            ?.uploads.some((each) => missing.has(each.key)),
      );
      const summary =
        changes.length || result.relink
          ? `${changes.length} of 4 files to write${result.relink ? ", and the video's poster, captions and WebM to link" : ""}`
          : "unchanged";
      return [
        `${result.feature}: “${clip?.manifest.title}” (${clip?.manifest.duration.toFixed(1)} s), ${summary}`,
        ...lines,
      ].join("\n");
    })
    .join("\n\n");
}

// ---- Publishing ------------------------------------------------------------

/** Where this site's record goes: production's is committed, the rest aren't. */
function recordFor(site: string) {
  const production = site === demosProductionSite;
  const file = chosenRecord
    ? fromCwd(chosenRecord)
    : production
      ? committedRecord
      : join(
          root,
          `demos/out/published.${site.replace(/[^a-z0-9.-]/gi, "_")}.json`,
        );
  if (resolve(file) === committedRecord && !production)
    throw new DemoPublishError(
      `demos/published.json lists ${demosProductionSite}'s clips only, and this is ${site}. Leave --published and DEMOS_PUBLISHED_FILE unset to record it in demos/out/.`,
    );
  return file;
}

async function readRecord(file: string): Promise<DemosPublished> {
  if (!existsSync(file)) return {};
  return demosPublishedSchema.parse(JSON.parse(await readFile(file, "utf8")));
}

async function main() {
  const clips = await readClips();
  const env = demoSettings({
    // Only the storage variables matter here; the database is the
    // library half's.
    DATABASE_URL: "postgres://unused@localhost/unused",
    ...process.env,
  });
  const { storage, status } = storageFromEnv(env);
  if (!status.ready)
    throw new DemoPublishError(`Media storage isn't ready: ${status.problem}`);
  const target = storageTargetOf(env);
  const runner = chooseRunner(target);
  console.log(`Files: ${describeStorage(target)}, from this machine.`);
  console.log(`Library: ${runner.describe}.`);

  const prepared = new Map<string, PreparedFile[]>();
  for (const clip of clips)
    prepared.set(clip.manifest.feature, await prepareClip(clip));
  const uploads = [...prepared.values()].flat().flatMap((file) => file.uploads);
  const present = await inTurn(uploads, (each) => storage.head(each.key));
  const missing = new Set(
    uploads.filter((_, at) => !present[at]).map((each) => each.key),
  );
  const plan: DemoPlan = {
    version: 1,
    storage: target,
    clips: clips.map(({ manifest }) => ({
      feature: manifest.feature,
      alt: manifest.alt,
      files: (prepared.get(manifest.feature) ?? []).map(
        ({ uploads: _, ...file }) => file,
      ),
    })),
  };

  // What it would do, checked by the library half: the same storage, and
  // every file the kind it was.
  const preview = await runPlan(runner, plan, false);
  console.log(`Site: ${preview.site}.`);
  console.log("");
  console.log(describe(clips, prepared, preview.clips, missing));
  console.log("");
  const record = recordFor(preview.site);
  const planned = new Set(uploads.map((each) => each.key));
  const retired = await readRetired();
  const due = retired.filter(
    (each) =>
      sameStorage(each.storage, target) && Date.parse(each.after) <= Date.now(),
  );
  const dueKeys = due
    .flatMap((each) => each.keys)
    .filter((key) => !planned.has(key));
  if (!apply) {
    if (dueKeys.length)
      console.log(
        `${count(dueKeys.length, "replaced file")} from an earlier publish would be removed from storage.`,
      );
    console.log(
      `Dry run: nothing was uploaded or changed. Pass --apply to publish${missing.size ? ` (${count(missing.size, "file")} to upload, ${sizeOf(uploads.filter((each) => missing.has(each.key)).reduce((sum, each) => sum + each.data.length, 0))})` : ""}.`,
    );
    return;
  }

  // Old revisions whose pages are done with them.
  if (dueKeys.length) {
    await storage.remove(dueKeys);
    console.log(
      `Removed ${count(dueKeys.length, "replaced file")} from an earlier publish.`,
    );
  }
  await uploadMissing(storage, uploads, missing);
  const done = await runPlan(runner, plan, true);
  if (done.site !== preview.site)
    throw new DemoPublishError(
      `The library half answered as ${done.site}, not ${preview.site}: check the Railway link, then run it again.`,
    );

  // Replaced revisions go on a later run; any this run uses again stay.
  const replaced = done.clips.flatMap((clip) => clip.retired);
  const kept = retired
    .filter((each) => !due.includes(each) || !sameStorage(each.storage, target))
    .map((each) => ({
      ...each,
      keys: each.keys.filter((key) => !planned.has(key)),
    }));
  const after = new Date(Date.now() + retireAfterMs).toISOString();
  await writeRetired([
    ...kept,
    ...(replaced.length ? [{ storage: target, after, keys: replaced }] : []),
  ]);

  // The record of what this site has.
  const published = await readRecord(record);
  for (const [feature, entry] of Object.entries(published))
    if (entry.site !== done.site) {
      console.log(
        `Dropped ${feature} from ${record}: it was ${entry.site}'s, not ${done.site}'s.`,
      );
      delete published[feature];
    }
  for (const result of done.clips) {
    const clip = clips.find((each) => each.manifest.feature === result.feature);
    const files = prepared.get(result.feature);
    if (!clip || !files) continue;
    const changed =
      result.relink || result.files.some((file) => file.action !== "keep");
    const before = published[result.feature];
    const byRole = Object.fromEntries(
      files.map((file) => [
        file.role,
        { id: file.id, revision: file.revision, bytes: file.columns.bytes },
      ]),
    ) as Record<DemoRole, PublishedDemoFile>;
    // An unchanged clip keeps its date, so the record only changes with it.
    published[result.feature] = publishedEntry(clip.manifest, byRole, {
      site: done.site,
      publishedAt:
        before && !changed ? before.publishedAt : new Date().toISOString(),
    });
  }
  const sorted = Object.fromEntries(
    Object.entries(published).sort(([a], [b]) => a.localeCompare(b)),
  );
  await mkdir(dirname(record), { recursive: true });
  await writeFile(record, `${JSON.stringify(sorted, null, 2)}\n`);
  console.log(
    `Published ${count(done.clips.length, "clip")} to ${done.site}. Recorded in ${record}${record === committedRecord ? " (commit it)" : ""}.`,
  );
  if (replaced.length)
    console.log(
      `${count(replaced.length, "replaced file")} ${replaced.length === 1 ? "stays" : "stay"} in storage for pages still loading ${replaced.length === 1 ? "it" : "them"}; the next publish after ${new Date(after).toLocaleTimeString()} removes ${replaced.length === 1 ? "it" : "them"}.`,
    );
}

async function uploadMissing(
  storage: MediaStorage,
  uploads: PreparedFile["uploads"],
  missing: Set<string>,
) {
  const wanted = uploads.filter((each) => missing.has(each.key));
  if (!wanted.length) return;
  const total = wanted.reduce((sum, each) => sum + each.data.length, 0);
  console.log(`Uploading ${count(wanted.length, "file")}, ${sizeOf(total)}…`);
  await inTurn(wanted, async (each) => {
    await storage.put(each.key, each.data, each.type);
    console.log(`  uploaded ${each.key} (${sizeOf(each.data.length)})`);
  });
}

main().catch((error: unknown) => {
  if (error instanceof DemoPublishError) {
    console.error(error.message);
    process.exitCode = 1;
    return;
  }
  // Errors from the database or bucket name what failed, not credentials;
  // only the message is shown.
  console.error(
    `Publishing failed: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
});
