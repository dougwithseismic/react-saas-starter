/*
 * Docs as a feature (PRD 117): the docs history read from git, the coverage
 * report from the registries and the docs' declarations, its admin route,
 * the `docs_coverage` agent tool and the changes feed.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import {
  type DesignManifest,
  type DesignRecord,
  type DocsCoverage,
  docDeclarations,
  docsCoverageSchema,
  featureIndex,
  isLive,
} from "@repo/contracts";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../src/lib/context.js";
import { errorHandler } from "../../src/middleware/error-handler.js";
import { createRegistry } from "../../src/modules/agent-tools/registry.js";
import {
  type AgentToolServices,
  startingTools,
} from "../../src/modules/agent-tools/tools.js";
import type { Auth } from "../../src/modules/auth/auth.js";
import { docsAdminRoutes } from "../../src/modules/docs/admin-routes.js";
import {
  apiItems,
  coverageFailures,
  coverageReport,
  createDocsCoverage,
  type DeclaredDoc,
  type DocsRegistry,
  envItems,
  nextDocsWork,
  screenItems,
  settingsItems,
} from "../../src/modules/docs/coverage.js";
import {
  docFiles,
  gitIn,
  readDocsHistory,
} from "../../src/modules/docs/git-history.js";
import {
  blobHash,
  changeLine,
  emptyHistory,
  globPattern,
  matchesAny,
} from "../../src/modules/docs/history.js";
import { docsChangesFeed } from "../../src/modules/docs/rss.js";

const noKeys = () => docDeclarations({});

test("a commit's subject reads as what changed", () => {
  assert.equal(
    changeLine("Plans include usage, with a usage bar (PRD 70) (#213)"),
    "Plans include usage, with a usage bar",
  );
  assert.equal(changeLine("docs: record PRD 70 live"), "Record PRD 70 live");
  assert.equal(changeLine("fix(web): the header"), "The header");
  assert.equal(changeLine("(#12)"), "Updated");
});

test("source globs match like git's: ** crosses folders, * doesn't", () => {
  assert.ok(
    globPattern("apps/server/src/modules/billing/**").test(
      "apps/server/src/modules/billing/routes/webhook.ts",
    ),
  );
  assert.ok(
    matchesAny("packages/contracts/src/billing.ts", [
      "packages/contracts/src/*.ts",
    ]),
  );
  assert.ok(
    !matchesAny("packages/contracts/src/a/billing.ts", [
      "packages/contracts/src/*.ts",
    ]),
  );
  assert.ok(matchesAny("docs/x.md", ["docs/**/x.md"]));
  assert.ok(matchesAny("docs/a/b/x.md", ["docs/**/x.md"]));
  assert.ok(!matchesAny("docs/a.b", ["docs/a?c"]));
  // Dots and brackets are literal.
  assert.ok(!matchesAny("envXexample", ["env.example"]));
});

test("a blob hash is git's own", () => {
  const dir = mkdtempSync(join(tmpdir(), "docs-hash-"));
  const file = join(dir, "a.md");
  writeFileSync(file, "# Héllo\n");
  assert.equal(
    blobHash("# Héllo\n"),
    execFileSync("git", ["hash-object", file], { encoding: "utf8" }).trim(),
  );
});

// A repo with a main branch and a feature branch off it, at known dates.
function repo() {
  const root = mkdtempSync(join(tmpdir(), "docs-history-"));
  const run = (args: string[], env: Record<string, string> = {}) =>
    execFileSync("git", args, {
      cwd: root,
      env: { ...process.env, ...env },
      stdio: "ignore",
    });
  const write = (path: string, content: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  };
  const commit = (message: string, date: string) => {
    run(["add", "-A"]);
    run(
      [
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@example.com",
        "commit",
        "-q",
        "-m",
        message,
      ],
      { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
    );
  };
  run(["init", "-q", "-b", "main"]);
  const a = "---\ntitle: A\nsources: src/a/**\n---\n\nA.\n";
  write("docs/public/01-a.md", a);
  write("src/a/x.ts", "export const x = 1;\n");
  commit("Add the A doc (PRD 1) (#1)", "2026-11-01T10:00:00Z");
  // What A declares changes, which readers don't see.
  write(
    "docs/public/01-a.md",
    a.replace("title: A\n", "title: A\ncovers-env: X\n"),
  );
  commit("docs: declare A's settings", "2026-11-03T10:00:00Z");
  write("src/a/x.ts", "export const x = 2;\n");
  commit("feat: change A", "2026-11-05T10:00:00Z");
  write("docs/public/02-b.md", "---\ntitle: B\nsources: src/b.ts\n---\n\nB.\n");
  write("src/b.ts", "export const b = 1;\n");
  commit("Add B (#3)", "2026-11-10T10:00:00Z");
  run(["checkout", "-q", "-b", "feature"]);
  write(
    "docs/public/02-b.md",
    "---\ntitle: B\nsources: src/b.ts\n---\n\nB, better.\n",
  );
  commit("docs: tweak B", "2026-11-12T10:00:00Z");
  return { root, write };
}

const filesIn = docFiles;

test("the docs history dates each doc by main and finds the stale ones", () => {
  const { root, write } = repo();
  const git = gitIn(root);
  // main: add A, declare A's settings, change A's source, add B.
  const now = new Date("2026-11-15T00:00:00Z");
  const history = readDocsHistory({ git, files: filesIn(root), now });

  // Read where the branch left main.
  assert.equal(history.base?.date, "2026-11-10T10:00:00.000Z");
  // A's date is its last change readers see; its declarations' commit
  // isn't one, but staleness counts from it.
  const a = history.pages["docs/public/01-a.md"];
  assert.equal(a?.date, "2026-11-01T10:00:00.000Z");
  assert.equal(
    a?.commit,
    execFileSync("git", ["rev-parse", "--short=10", "main~2"], {
      cwd: root,
      encoding: "utf8",
    }).trim(),
  );
  // B changed on this branch: its commit here, until main has it.
  assert.deepEqual(
    { ...history.pages["docs/public/02-b.md"], hash: "" },
    { hash: "", date: "2026-11-12T10:00:00.000Z", commit: null },
  );
  assert.deepEqual(
    history.changes.map((change) => [change.file, change.line, change.added]),
    [
      ["docs/public/02-b.md", "Tweak B", false],
      ["docs/public/02-b.md", "Add B", true],
      ["docs/public/01-a.md", "Add the A doc", true],
    ],
  );
  // A's source changed on main after A did; B is being changed already.
  assert.deepEqual(Object.keys(history.stale), ["docs/public/01-a.md"]);
  const [change] = history.stale["docs/public/01-a.md"] ?? [];
  assert.equal(change?.line, "Change A");
  assert.deepEqual(change?.files, ["src/a/x.ts"]);
  assert.equal(change?.date, "2026-11-05T10:00:00.000Z");

  // Read live, an uncommitted change to a source counts too.
  write("src/a/y.ts", "export const y = 1;\n");
  const live = readDocsHistory({ git, files: filesIn(root), now, live: true });
  const [mine] = live.stale["docs/public/01-a.md"] ?? [];
  assert.deepEqual(mine, {
    commit: null,
    date: now.toISOString(),
    line: "Changed on this branch",
    files: ["src/a/y.ts"],
    more: 0,
  });
  // A change to what it declares alone keeps main's date, and adds no
  // change.
  write(
    "docs/public/01-a.md",
    "---\ntitle: A\ncovers-env: X, Y\nsources: src/a/**\n---\n\nA.\n",
  );
  const declared = readDocsHistory({ git, files: filesIn(root), now });
  assert.equal(
    declared.pages["docs/public/01-a.md"]?.date,
    "2026-11-01T10:00:00.000Z",
  );
  assert.equal(declared.changes.length, history.changes.length);
  // An uncommitted doc is dated now.
  write(
    "docs/public/01-a.md",
    "---\ntitle: A\nsources: src/a/**\n---\n\nA2.\n",
  );
  const edited = readDocsHistory({ git, files: filesIn(root), now });
  assert.equal(edited.pages["docs/public/01-a.md"]?.date, now.toISOString());
  assert.equal(edited.stale["docs/public/01-a.md"], undefined);
});

const record = (path: string, group: string, extra = {}) =>
  ({
    id: `route:${path}`,
    kind: "route",
    name: path,
    group,
    path,
    module: "apps/web/src/x.tsx",
    parent: null,
    renders: [],
    ...extra,
  }) as unknown as DesignRecord;

test("the screens are the app's, sign-in's and admin's routes, once each", () => {
  const manifest = {
    records: [
      record("/admin/store", "Admin"),
      record("/admin/store/", "Admin"),
      record("/dashboard", "Signed in"),
      record("/sign-in", "Sign-in"),
      record("/pricing", "Site and public"),
      record("/admin/{workshop}", "Admin"),
      record("/admin/layout", "Admin", { module: null }),
      { id: "block:x", kind: "block", group: "Admin", path: "/x" },
    ],
  } as unknown as DesignManifest;
  assert.deepEqual(
    screenItems(manifest).map((item) => [item.key, item.group]),
    [
      ["/admin/store", "Admin"],
      ["/dashboard", "Signed in"],
      ["/sign-in", "Sign-in"],
    ],
  );
});

test("settings, API areas and env vars are read from the code", () => {
  assert.deepEqual(
    settingsItems({
      storeSettingsSchema: {},
      storeSettingsInputSchema: {},
      ssoSettingsSchema: {},
      eventPlatformSettingsSchema: {},
      settingsSchema: {},
      storeSchema: {},
    }),
    [
      { key: "event-platform", label: "Event platform settings" },
      { key: "sso", label: "Sso settings" },
      { key: "store", label: "Store settings" },
    ],
  );
  // The real contracts have some.
  assert.ok(settingsItems().some((item) => item.key === "store"));
  assert.deepEqual(
    apiItems({
      paths: {
        "/a": { get: { tags: ["Billing"] }, post: { tags: ["Billing"] } },
        "/b": { get: { tags: ["Admin", 3] } },
        "/c": { get: {} },
      },
    }).map((item) => item.key),
    ["Admin", "Billing"],
  );
  assert.deepEqual(
    envItems(z.object({ APP_NAME: z.string(), PORT: z.number() })).map(
      (item) => item.key,
    ),
    ["APP_NAME", "PORT"],
  );
});

const declared = (
  slug: string,
  covers: Partial<DeclaredDoc["declares"]["covers"]>,
  sources: string[] = [],
  updatedAt = "2026-11-20T00:00:00.000Z",
): DeclaredDoc => ({
  doc: {
    slug,
    title: slug.toUpperCase(),
    source: `docs/public/10-${slug}.md`,
    updatedAt,
  },
  declares: { covers: { ...noKeys().covers, ...covers }, sources },
});

const registry: DocsRegistry = {
  features: [
    { key: "billing", label: "Billing" },
    { key: "store", label: "Store" },
  ],
  screens: [
    { key: "/admin/store", label: "/admin/store", group: "Admin" },
    { key: "/dashboard", label: "/dashboard", group: "Signed in" },
  ],
  settings: [{ key: "store", label: "Store settings" }],
  tools: [{ key: "docs_coverage", label: "Docs coverage", group: "admin" }],
  api: [{ key: "Billing", label: "Billing" }],
  env: [
    { key: "STRIPE_SECRET_KEY", label: "STRIPE_SECRET_KEY" },
    { key: "APP_NAME", label: "APP_NAME" },
  ],
};

test("the report counts what the docs cover, what they don't and what's wrong", () => {
  const report = coverageReport({
    registry,
    declared: [
      declared(
        "billing",
        {
          features: ["billing"],
          env: ["STRIPE_SECRET_KEY", "STRIPE_TYPO"],
          api: ["Billing"],
        },
        ["src/billing/**"],
      ),
      declared("store", { features: ["store"], screens: ["/admin/store"] }),
      // Two docs may cover the same key; it counts once.
      declared(
        "intro",
        { features: ["billing"] },
        [],
        "2026-11-25T00:00:00.000Z",
      ),
      declared("empty", {}),
    ],
    stale: {
      "docs/public/10-billing.md": [
        {
          commit: "c2",
          date: "2026-11-22T00:00:00.000Z",
          line: "Refunds",
          files: ["src/billing/refund.ts"],
          more: 0,
        },
      ],
      "docs/public/10-store.md": [
        {
          commit: "c1",
          date: "2026-11-21T00:00:00.000Z",
          line: "Orders",
          files: ["src/store/orders.ts"],
          more: 0,
        },
      ],
      // A doc that's gone isn't listed.
      "docs/public/10-gone.md": [
        {
          commit: "c0",
          date: "2026-11-01T00:00:00.000Z",
          line: "x",
          files: [],
          more: 0,
        },
      ],
    },
    staleAsOf: "2026-11-30T00:00:00.000Z",
    baseline: { features: 2, env: 1 },
  });
  docsCoverageSchema.parse(report);
  const by = Object.fromEntries(report.kinds.map((each) => [each.kind, each]));
  assert.equal(by.features?.covered, 2);
  assert.equal(by.features?.total, 2);
  assert.equal(by.features?.baseline, 2);
  assert.deepEqual(
    by.screens?.uncovered.map((item) => item.key),
    ["/dashboard"],
  );
  assert.deepEqual(
    by.env?.uncovered.map((item) => item.key),
    ["APP_NAME"],
  );
  assert.equal(by.settings?.baseline, null);
  assert.equal(report.pages, 4);
  assert.equal(report.updatedAt, "2026-11-25T00:00:00.000Z");
  assert.deepEqual(report.problems, [
    { slug: "billing", title: "BILLING", kind: "env", keys: ["STRIPE_TYPO"] },
  ]);
  // The stalest first: the one waiting longest on a change.
  assert.deepEqual(
    report.stale.map((page) => page.slug),
    ["store", "billing"],
  );
  assert.deepEqual(report.undeclared, [{ slug: "empty", title: "EMPTY" }]);

  // Without the design manifest, a screen key can't be called wrong.
  const unread = coverageReport({
    registry: { ...registry, screens: null },
    declared: [declared("store", { screens: ["/nowhere"] })],
    stale: {},
    staleAsOf: null,
  });
  assert.deepEqual(unread.problems, []);
  assert.equal(unread.kinds.find((each) => each.kind === "screens")?.total, 0);
});

test("the check fails on a live feature no doc declares, as on a missing page, a wrong key or a drop", () => {
  const features = [
    { key: "billing", docs: "billing" },
    // Its page is there but doesn't declare it (#219's events, 47/48).
    { key: "store", docs: "store" },
    { key: "events", docs: "events" },
  ];
  const report = (docs: DeclaredDoc[], baseline = {}) =>
    coverageReport({
      registry: {
        ...registry,
        features: [...(registry.features ?? []), { key: "events", label: "E" }],
      },
      declared: docs,
      stale: {},
      staleAsOf: null,
      baseline,
    });
  const slugs = new Set(["billing", "store"]);
  assert.deepEqual(
    coverageFailures(
      report([
        declared("billing", { features: ["billing"], env: ["NOPE"] }),
        declared("store", {}),
      ]),
      { slugs, features },
    ),
    [
      `The live feature "store" isn't declared by any doc. Add it to covers-features in "store".`,
      `The live feature "events" names the doc "events", which isn't in docs/public.`,
      "billing: covers-env names what isn't there: NOPE",
    ],
  );
  // Declared by its own page or another doc, it passes; a drop below the
  // baseline still fails, and stale docs never do.
  const covered = report(
    [
      declared("billing", { features: ["billing", "events"] }),
      declared("store", { features: ["store"] }),
    ],
    { features: 3, env: 1 },
  );
  assert.deepEqual(
    coverageFailures(covered, {
      slugs: new Set([...slugs, "events"]),
      features,
    }),
    [
      "Server settings: 0 covered, below the baseline of 1. Cover them again, or run pnpm docs:coverage --write-baseline if the drop is meant.",
    ],
  );
});

test("the autopilot's next work: fix, then undeclared features, then the stalest doc, then a doc declaring nothing, then the largest gap, then done", () => {
  const kind = (
    k: DocsCoverage["kinds"][number]["kind"],
    uncovered: string[],
  ) => ({
    kind: k,
    covered: 1,
    total: uncovered.length + 1,
    uncovered: uncovered.map((key) => ({ key, label: key })),
    baseline: null,
  });
  const stalePage = (slug: string) => ({
    slug,
    title: slug,
    updatedAt: "2026-11-20T00:00:00.000Z",
    changes: [
      {
        commit: "c1",
        date: "2026-11-21T00:00:00.000Z",
        line: "X",
        files: ["a"],
        more: 0,
      },
    ],
  });
  const done: DocsCoverage = {
    pages: 2,
    updatedAt: null,
    staleAsOf: null,
    kinds: [kind("features", []), kind("env", [])],
    stale: [],
    problems: [],
    undeclared: [],
  };
  const gaps = {
    ...done,
    kinds: [kind("tools", ["a_tool"]), kind("env", ["PORT", "NODE_ENV"])],
  };
  const declare = { ...gaps, undeclared: [{ slug: "new", title: "New" }] };
  const stale = { ...declare, stale: [stalePage("oldest"), stalePage("b")] };
  const problems = [
    { slug: "x", title: "X", kind: "env" as const, keys: ["NOPE"] },
  ];
  assert.deepEqual(nextDocsWork({ ...stale, problems }), {
    work: "fix",
    problems,
  });
  assert.deepEqual(nextDocsWork(stale), {
    work: "refresh",
    ...stalePage("oldest"),
  });
  assert.deepEqual(nextDocsWork(declare), {
    work: "declare",
    slug: "new",
    title: "New",
  });
  assert.deepEqual(nextDocsWork(gaps), {
    work: "cover",
    kind: "env",
    total: 3,
    uncovered: [
      { key: "PORT", label: "PORT" },
      { key: "NODE_ENV", label: "NODE_ENV" },
    ],
  });
  // A live feature no doc declares fails the check, so it goes before
  // stale docs.
  assert.deepEqual(
    nextDocsWork({ ...stale, kinds: [kind("features", ["events"])] }),
    {
      work: "cover",
      kind: "features",
      total: 2,
      uncovered: [{ key: "events", label: "events" }],
    },
  );
  assert.deepEqual(nextDocsWork(done), { work: "done" });
});

function coverageFor(
  overrides: Partial<Parameters<typeof createDocsCoverage>[0]> = {},
) {
  return createDocsCoverage({
    docs: {
      declared: async () => [
        declared("plans-and-billing", {
          features: ["billing"],
          env: ["APP_NAME"],
        }),
      ],
    },
    openApi: async () => ({ paths: { "/x": { get: { tags: ["Billing"] } } } }),
    environment: z.object({ APP_NAME: z.string() }),
    tools: () => [
      { name: "docs_coverage", title: "Docs coverage", audience: "admin" },
    ],
    manifest: async () => null,
    history: {
      ...emptyHistory,
      base: { commit: "abc", date: "2026-11-30T00:00:00.000Z" },
      stale: {
        "docs/public/10-plans-and-billing.md": [
          {
            commit: "c1",
            date: "2026-11-29T00:00:00.000Z",
            line: "X",
            files: ["a"],
            more: 0,
          },
        ],
      },
    },
    baseline: { env: 1 },
    ...overrides,
  });
}

test("the coverage service reads the live registries and the committed history", async () => {
  const report = await coverageFor().report();
  const by = Object.fromEntries(report.kinds.map((each) => [each.kind, each]));
  assert.equal(by.features?.total, featureIndex.filter(isLive).length);
  assert.equal(by.features?.covered, 1);
  assert.equal(by.env?.covered, 1);
  assert.equal(by.env?.baseline, 1);
  assert.equal(by.api?.total, 1);
  assert.equal(by.tools?.total, 1);
  assert.equal(by.screens?.total, 0);
  assert.equal(report.staleAsOf, "2026-11-30T00:00:00.000Z");
  assert.deepEqual(
    report.stale.map((page) => page.slug),
    ["plans-and-billing"],
  );
  // A live reading replaces the committed staleness.
  const live = await coverageFor().report({
    stale: {},
    asOf: "2026-12-04T00:00:00.000Z",
  });
  assert.deepEqual(live.stale, []);
  assert.equal(live.staleAsOf, "2026-12-04T00:00:00.000Z");
});

const fakeAuth = (role: string | null) =>
  ({
    api: {
      getSession: async () =>
        role === null
          ? null
          : {
              user: { id: "user_1", role },
              session: { id: "session_1", userId: "user_1" },
            },
    },
  }) as unknown as Auth;

test("Admin → Docs → Coverage is for admins and read-only accounts", async () => {
  const appFor = (role: string | null) => {
    const app = new Hono<AppEnv>();
    app.onError(errorHandler({ error() {} } as never));
    app.route("/api", docsAdminRoutes(fakeAuth(role), coverageFor()));
    return app;
  };
  const get = (role: string | null) =>
    appFor(role).request("/api/admin/docs/coverage", {
      headers: { cookie: "session=1" },
    });
  assert.equal((await get(null)).status, 401);
  assert.equal((await get("user")).status, 403);
  const viewer = await get("viewer");
  assert.equal(viewer.status, 200);
  docsCoverageSchema.parse(await viewer.json());
  assert.equal((await get("admin")).status, 200);
});

test("the docs_coverage tool lists the gaps and the stale docs for admins' agents", async () => {
  const tools = createRegistry(
    startingTools({
      docsCoverage: coverageFor(),
    } as unknown as AgentToolServices),
  );
  const tool = tools.get("docs_coverage");
  assert.ok(tool);
  assert.equal(tool.audience, "admin");
  assert.equal(tool.annotations.readOnlyHint, true);
  const context = {
    session: { user: { id: "admin-1" } },
    headers: new Headers(),
  } as never;
  const result = (await tool.handler(
    tool.input.parse({ kind: "features", limit: 2 }),
    context,
  )) as {
    kinds: {
      kind: string;
      frontmatter: string;
      uncovered: unknown[];
      more: number;
    }[];
    stale: { slug: string; path: string }[];
  };
  assert.deepEqual(
    result.kinds.map((each) => each.kind),
    ["features"],
  );
  assert.equal(result.kinds[0]?.frontmatter, "covers-features");
  assert.equal(result.kinds[0]?.uncovered.length, 2);
  assert.equal(
    result.kinds[0]?.more,
    featureIndex.filter(isLive).length - 1 - 2,
  );
  assert.deepEqual(result.stale, [
    {
      ...result.stale[0],
      slug: "plans-and-billing",
      path: "/docs/plans-and-billing",
    },
  ]);
  assert.throws(() => tool.input.parse({ kind: "nope" }));
  // Without the docs on the server, it says so.
  const bare = createRegistry(startingTools({} as AgentToolServices));
  await assert.rejects(
    bare.get("docs_coverage")?.handler({}, context) ?? Promise.resolve(),
    /docs aren't loaded/,
  );
});

test("the changes feed is RSS with an item per change, linking to the doc", () => {
  const feed = docsChangesFeed(
    {
      updatedAt: "2026-11-28T16:30:00.000Z",
      changes: [
        {
          slug: "plans-and-billing",
          title: "Plans & billing",
          section: "Billing",
          date: "2026-11-28T16:30:00.000Z",
          line: "Explain <refunds>",
          added: false,
        },
        {
          slug: "forms",
          title: "Forms",
          section: "Site",
          date: "2026-11-20T10:00:00.000Z",
          line: "Add the forms doc",
          added: true,
        },
      ],
    },
    { origin: "https://example.com", siteName: "Acme" },
  );
  assert.match(feed, /^<\?xml version="1.0"/);
  assert.match(feed, /<title>Acme: what changed in the docs<\/title>/);
  assert.match(feed, /<link>https:\/\/example.com\/docs\/changes<\/link>/);
  assert.match(
    feed,
    /href="https:\/\/example.com\/docs\/changes\/rss.xml" rel="self"/,
  );
  assert.equal(feed.match(/<item>/g)?.length, 2);
  assert.match(feed, /<title>Plans &amp; billing<\/title>/);
  assert.match(feed, /<description>Explain &lt;refunds&gt;<\/description>/);
  assert.match(feed, /<title>New: Forms<\/title>/);
  assert.match(feed, /<link>https:\/\/example.com\/docs\/forms<\/link>/);
  assert.match(feed, /<pubDate>Sat, 28 Nov 2026 16:30:00 GMT<\/pubDate>/);
});
