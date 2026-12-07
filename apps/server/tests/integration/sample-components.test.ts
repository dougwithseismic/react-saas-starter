// The site template's sample components (PRD 78, part A2) against new
// databases, through the real writes: the site patch, Install site
// template, site:reset and the demo stage add them once, as the site patch
// actor or the admin, audited in the same transaction. They never replace
// a person's work (saved or not, audited or not), never come back once an
// admin deleted or purged one, and the about page is built from plain
// layers for any sample that isn't the template's, so it always shows the
// template's cards. An older template's copy used on the site's own pages
// is brought up only if the template's keeps everything those instances
// may set, and one a person published back is theirs. A server that cached
// the components before the patch still draws the new about's cards, and
// doesn't read them again for every visitor. Notes pinned on them in Admin
// → Design (PRD 111) stay on them through an update and on the demo.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  type ComponentData,
  componentInstanceBlock,
  componentTarget,
  countInstances,
  expandInstances,
  type PageContent,
  publishedCopy,
  sameTree,
  sampleComponentIds,
  templateComponents,
  withSampleComponents,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAudit } from "../../src/modules/audit/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { withLiveComponents } from "../../src/modules/components/live.js";
import {
  installSampleComponents,
  sitePatchComponents,
} from "../../src/modules/components/samples.js";
import { createComponents } from "../../src/modules/components/service.js";
import { createPages } from "../../src/modules/pages/service.js";
import {
  componentFingerprint,
  type PatchAction,
  runSitePatch,
  sitePatchActor,
  type TemplatePageRow,
  templatePagesNow,
  templatePoint,
  templateRows,
} from "../../src/modules/pages/template-patch.js";
import { dropDatabase, emptyDatabases } from "./databases.js";

const run = promisify(execFile);
const serverDir = fileURLToPath(new URL("../..", import.meta.url));
const feature = templateComponents.find(
  (component) => component.id === sampleComponentIds.featureCard,
);
const stat = templateComponents.find(
  (component) => component.id === sampleComponentIds.statCard,
);
if (!feature || !stat) throw new Error("The template has no sample components");
const sampleIds = [feature.id, stat.id];
/** Every sample's id, in the order the audit log's entries for them sort. */
const allSampleIds = templateComponents.map((component) => component.id).sort();
const templateData = new Map(
  templateComponents.map((component) => [component.id, component.data]),
);
const aboutTemplate = templateRows().find((page) => page.slug === "about");
if (!aboutTemplate) throw new Error("The template has no about page");
/** The template with a newer about: as the next release that changes it. */
const newerTemplate: TemplatePageRow[] = templateRows().map((page) =>
  page.slug === "about" ? { ...page, title: `${page.title} today` } : page,
);
/** Every background a tree's layers have, sorted: the stats' variants show here. */
const fills = (content: PageContent) =>
  Object.values(content)
    .map(
      (node) =>
        (node.props.style as { desktop?: { background?: unknown } } | undefined)
          ?.desktop?.background,
    )
    .filter((fill): fill is string => typeof fill === "string")
    .sort();
/** Every text a tree draws, sorted: the about page's 8 cards' and 4 stats'. */
const texts = (content: PageContent) =>
  Object.values(content)
    .map((node) => node.props.text)
    .filter((text): text is string => typeof text === "string")
    .sort();
const templateTexts = texts(
  expandInstances(aboutTemplate.content, templateData, { drafts: false }),
);
/**
 * Pricing, which ends with the stock Let's talk (part B3). Its hero has had
 * Get the code and Open the demo since PRD 133, and the Page hero component
 * carries only a title and an intro, so it's a plain hero, not an instance
 * (withSampleSections); about's hero is the instance these tests follow.
 */
const pricingTemplate = templateRows().find((page) => page.slug === "pricing");
if (!pricingTemplate) throw new Error("The template has no pricing page");
const pricingTexts = texts(
  expandInstances(pricingTemplate.content, templateData, { drafts: false }),
);
/** A tree's Let's talk and Page hero instances. */
const sections = (content: PageContent) => [
  countInstances(content, sampleComponentIds.letsTalk),
  countInstances(content, sampleComponentIds.pageHero),
];
const environment = (url: string) => ({
  DATABASE_URL: url,
  BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
  BETTER_AUTH_URL: "http://localhost:4300",
  APP_ORIGIN: "http://localhost:4300",
  NODE_ENV: "test",
  LOG_LEVEL: "silent",
});

const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
const names = [
  "patch",
  "install",
  "room",
  "clash",
  "skip",
  "reset",
  "cache",
  "used",
].map((name) => `sample_components_${name}_${suffix}`);
const demoName = `sample_components_demo_${suffix}`;
let made: Awaited<ReturnType<typeof emptyDatabases>> = null;
const urlOf = (name: string) => {
  const url = made?.urls[names.indexOf(`sample_components_${name}_${suffix}`)];
  assert.ok(url, name);
  return url;
};

before(async () => {
  if (process.env.TEST_DATABASE_URL) made = await emptyDatabases(names);
});
after(async () => {
  if (!made) return;
  const server = createDatabase(process.env.TEST_DATABASE_URL ?? "");
  await dropDatabase(server.pool, demoName);
  await server.pool.end();
  await made.drop();
});

/** Where a note is pinned on a component's card, at desktop width. */
const notePin = {
  state: null,
  width: 1280,
  theme: "light",
  element: { name: "Card", path: "0" },
  x: 0.5,
  y: 0.5,
  frameX: 120,
  frameY: 48,
  view: "workshop",
};

/** A site on one of the new databases, with its app and readers. */
function site(url: string) {
  const env = readEnvironment(environment(url));
  const { db, pool } = createDatabase(url);
  const auth = createAuth(db, env, {
    capture() {},
    identify() {},
    async shutdown() {},
  });
  const app = createApp(db, auth, env);
  const call = (
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
  ) =>
    app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const ok = async <T = Record<string, unknown>>(response: Response) => {
    assert.equal(response.status, 200, await response.clone().text());
    return (await response.json()) as T;
  };
  /** A signed-up person with `role`, past the passkey check. */
  async function person(name: string, role: "admin" | "viewer") {
    const response = await auth.api.signUpEmail({
      body: {
        email: `${name}-${suffix}@example.com`,
        name,
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const { user } = (await response.json()) as { user: { id: string } };
    await db
      .update(schema.user)
      .set({ role })
      .where(eq(schema.user.id, user.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, user.id));
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { id: user.id, email: `${name}-${suffix}@example.com`, cookie };
  }
  const samples = () =>
    db
      .select()
      .from(schema.siteComponents)
      .where(inArray(schema.siteComponents.id, sampleIds))
      .orderBy(schema.siteComponents.id);
  const versions = async (id: string) =>
    db
      .select({
        number: schema.siteComponentVersions.number,
        publishedBy: schema.siteComponentVersions.publishedBy,
      })
      .from(schema.siteComponentVersions)
      .where(eq(schema.siteComponentVersions.componentId, id))
      .orderBy(schema.siteComponentVersions.number);
  const entries = async (actorId: string) =>
    db
      .select({
        action: schema.auditLog.action,
        targetId: schema.auditLog.targetId,
        details: schema.auditLog.details,
      })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.targetType, "component"),
          eq(schema.auditLog.actorId, actorId),
        ),
      )
      .orderBy(schema.auditLog.createdAt, schema.auditLog.targetId);
  const about = async (slug = "about") => {
    const [row] = await db
      .select({
        id: schema.pages.id,
        content: schema.pages.content,
        published: schema.pages.published,
      })
      .from(schema.pages)
      .where(eq(schema.pages.slug, slug));
    assert.ok(row?.published);
    return {
      id: row.id,
      content: row.content as PageContent,
      published: row.published.content as PageContent,
    };
  };
  /** A page's live copy (about's) as visitors see it, through the public route. */
  const shown = async (path = "/about") => {
    const { page } = await ok<{ page: { content: PageContent } }>(
      await call("GET", `/api/pages?path=${path}`),
    );
    assert.ok(
      !Object.values(page.content).some(
        (node) => node.type.resolvedName === componentInstanceBlock,
      ),
    );
    return page.content;
  };
  const patch = (
    options: { apply: boolean; template?: TemplatePageRow[] } = {
      apply: true,
    },
  ) => runSitePatch(db, { ...options, components: sitePatchComponents });
  /** Pins a note on a component in Admin → Design (PRD 111), as `cookie`. */
  const pin = async (
    cookie: string,
    id: string,
    variant: string | null,
    body: string,
  ) => {
    const response = await call(
      "POST",
      "/api/admin/design/annotations",
      cookie,
      {
        component: componentTarget(id),
        variant,
        pin: notePin,
        body,
      },
    );
    assert.equal(response.status, 201, await response.clone().text());
  };
  /** A component's notes, as `cookie` lists them: variant, words, status. */
  const notes = async (cookie: string, id: string) => {
    const { annotations } = await ok<{
      annotations: {
        variant: string | null;
        comments: { body: string }[];
        status: string;
      }[];
    }>(
      await call(
        "GET",
        `/api/admin/design/annotations?component=${encodeURIComponent(componentTarget(id))}`,
        cookie,
      ),
    );
    return annotations
      .map((note) => [note.variant, note.comments[0]?.body, note.status])
      .sort();
  };
  return {
    db,
    pool,
    call,
    ok,
    person,
    samples,
    versions,
    entries,
    about,
    shown,
    patch,
    pin,
    notes,
    components: createComponents(db),
  };
}

const aboutKind = (actions: PatchAction[]) =>
  actions.find((action) => action.slug === "about")?.kind;
const instances = (content: PageContent) => [
  countInstances(content, sampleIds[0] as string),
  countInstances(content, sampleIds[1] as string),
];
/** The Feature card with its title layer's words changed, as an admin's edit. */
function retitled(data: ComponentData, words: string): ComponentData {
  const copy = structuredClone(data);
  const title = copy.props.find((prop) => prop.key === "title");
  assert.ok(title);
  const layer = copy.tree[title.layer] as { props: Record<string, unknown> };
  layer.props.text = words;
  return copy;
}

test("the site patch adds the sample components once, keeps a person's work whatever the audit log says, and builds about from plain layers for a changed or deleted one", async (t) => {
  if (!made) return t.skip("the test database's user can't create databases");
  const s = site(urlOf("patch"));
  try {
    const admin = await s.person("samples-admin", "admin");

    // A dry run says it adds both, and writes nothing.
    const dry = await s.patch({ apply: false });
    assert.equal(
      dry.components,
      "Components: Adds the sample Feature card, Stat card, Let's talk and Page hero, published, which the template's pages use. Insert → Components in the page editor shows them.",
    );
    assert.equal(aboutKind(dry.actions), "add");
    assert.deepEqual(await s.samples(), []);

    // Added, published, each with its first version and an entry made in
    // the same transaction; about is their instances, drawing the
    // template's cards.
    const at = new Date();
    const applied = await runSitePatch(s.db, {
      apply: true,
      at,
      components: sitePatchComponents,
    });
    assert.match(applied.components ?? "", /^Components: Added the sample/);
    const added = await s.samples();
    assert.deepEqual(
      added.map((row) => [row.id, row.name]),
      [
        [feature.id, "Feature card"],
        [stat.id, "Stat card"],
      ],
    );
    for (const row of added) {
      const data = templateData.get(row.id) as ComponentData;
      assert.ok(sameTree(row.draft, data), row.name);
      assert.ok(sameTree(row.published, publishedCopy(data)), row.name);
      assert.equal(row.publishedAt?.getTime(), at.getTime());
      assert.equal(row.createdBy, null);
      assert.deepEqual(await s.versions(row.id), [
        { number: 1, publishedBy: null },
      ]);
    }
    const created = await s.entries(sitePatchActor.actorId);
    assert.deepEqual(
      created.map((entry) => [entry.action, entry.targetId]),
      allSampleIds.map((id) => ["component.created", id]),
    );
    assert.deepEqual(created[0]?.details, {
      sitePatch: true,
      templatePoint,
      sample: true,
    });
    const page = await s.about();
    assert.deepEqual(instances(page.published), [8, 4]);
    assert.deepEqual(sections(page.published), [1, 1]);
    assert.ok(sameTree(page.content, page.published));
    assert.deepEqual(texts(await s.shown()), templateTexts);
    // Every page's stock Let's talk and plain hero are instances (part B3),
    // drawn whole for visitors. Pricing's hero has buttons (PRD 133), which
    // the Page hero can't set, so it stays a plain hero.
    assert.deepEqual(sections((await s.about("pricing")).published), [1, 0]);
    assert.deepEqual(texts(await s.shown("/pricing")), pricingTexts);

    // Again: nothing to do, and nothing written.
    const again = await s.patch();
    assert.equal(
      again.components,
      "Components: the sample components are up to date.",
    );
    assert.equal(aboutKind(again.actions), "current");
    assert.equal(
      (await s.entries(sitePatchActor.actorId)).length,
      templateComponents.length,
    );
    assert.deepEqual(
      (await s.samples()).map((row) => row.updatedAt.getTime()),
      added.map((row) => row.updatedAt.getTime()),
    );

    // Unpublished changes with no audit entry (the component service,
    // without the route's audit): the admin's new words on the Feature
    // card, and an agent's draft variant on the Stat card (PRD 109's
    // save_component_variants). Both are kept, and about, whose live
    // copies are still the template's, keeps its instances.
    const theirs = retitled(feature.data, "Our own title");
    await s.components.update(admin.id, feature.id, { tree: theirs.tree });
    const agentVariant = {
      id: "agent-1",
      name: "Agent's take",
      overrides: [],
      draft: true,
    };
    await s.components.update(admin.id, stat.id, {
      variants: [...stat.data.variants, agentVariant],
    });
    assert.deepEqual(await s.entries(admin.id), []);
    const drafts = await s.patch();
    assert.equal(
      drafts.components,
      "Components: Left Feature card and Stat card alone, because they have unpublished changes (their live copies are still the template's, so pages keep using them).",
    );
    const [keptFeature, keptStat] = await s.samples();
    assert.ok(sameTree(keptFeature?.draft, theirs));
    assert.ok(
      (keptStat?.draft as ComponentData | undefined)?.variants.some(
        (variant) => variant.id === agentVariant.id,
      ),
    );
    assert.deepEqual(
      (await s.versions(feature.id)).map((row) => row.number),
      [1],
    );
    assert.equal(aboutKind(drafts.actions), "current");
    assert.deepEqual(instances((await s.about()).published), [8, 4]);

    // The admin takes the Title prop off the Feature card and publishes.
    // The about page already shows it (Publish named it), and the patch
    // leaves it: the page is the template's, and the change is theirs.
    await s.components.update(admin.id, feature.id, {
      tree: feature.data.tree,
      props: feature.data.props.filter((prop) => prop.key !== "title"),
    });
    await s.components.publish(admin.id, feature.id, []);
    const changed = await s.patch();
    assert.equal(
      changed.components,
      "Components: Left Feature card alone, because an admin changed it, so the template's pages draw it as plain layers instead; left Stat card alone, because it has unpublished changes (its live copy is still the template's, so pages keep using it).",
    );
    assert.equal(aboutKind(changed.actions), "current");

    // The admin deletes the Stat card through the route: its instances on
    // about become the layers they drew, which is still the template's
    // about, and it isn't added again.
    assert.equal(
      (await s.call("DELETE", `/api/admin/components/${stat.id}`, admin.cookie))
        .status,
      200,
    );
    const detached = await s.about();
    assert.deepEqual(instances(detached.published), [8, 0]);
    const deleted = await s.patch();
    assert.equal(
      deleted.components,
      "Components: Left Feature card alone, because an admin changed it, so the template's pages draw it as plain layers instead; left Stat card alone, because an admin deleted it.",
    );
    assert.equal(aboutKind(deleted.actions), "current");
    assert.ok((await s.samples())[1]?.deletedAt);

    // Deleting Let's talk turns its instances on every page into the layers
    // they drew, in one go, and pricing still draws the same.
    const started = Date.now();
    assert.equal(
      (
        await s.call(
          "DELETE",
          `/api/admin/components/${sampleComponentIds.letsTalk}`,
          admin.cookie,
        )
      ).status,
      200,
    );
    const took = Date.now() - started;
    assert.ok(took < 10_000, `deleting Let's talk took ${took} ms`);
    assert.deepEqual(sections((await s.about("pricing")).published), [0, 0]);
    assert.deepEqual(texts(await s.shown("/pricing")), pricingTexts);
    const talkGone = await s.patch();
    assert.match(
      talkGone.components ?? "",
      /left Stat card and Let's talk alone, because an admin deleted them\.$/,
    );

    // Purged a week later, once no page version holds it either (as when
    // they've been pruned), its row gone: still not added again, by the
    // patch or by Install site template.
    await s.db
      .delete(schema.pageVersions)
      .where(sql`${schema.pageVersions.snapshot}::text like ${`%${stat.id}%`}`);
    await s.db
      .update(schema.siteComponents)
      .set({ deletedAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000) })
      .where(eq(schema.siteComponents.id, stat.id));
    const purged = await createComponents(s.db, {
      audit: createAudit(s.db),
    }).purge();
    assert.deepEqual(
      purged?.map((each) => each.id),
      [stat.id],
    );
    const afterPurge = await s.patch();
    assert.equal(afterPurge.components, talkGone.components);
    assert.equal(aboutKind(afterPurge.actions), "current");
    await s.ok(await s.call("POST", "/api/admin/pages/template", admin.cookie));
    assert.deepEqual(
      (await s.samples()).map((row) => row.id),
      [feature.id],
    );
    assert.equal(
      (await s.entries(sitePatchActor.actorId)).length,
      templateComponents.length,
    );

    // The next release changes about: it's replaced, and as neither card
    // is the template's any more, its cards are plain layers drawing the
    // template's words, not the admin's Feature card (which would show its
    // default title on all 8). So is its Let's talk; its hero is still an
    // instance.
    const newer = await s.patch({ apply: true, template: newerTemplate });
    assert.equal(aboutKind(newer.actions), "replace");
    const rebuilt = await s.about();
    assert.deepEqual(instances(rebuilt.published), [0, 0]);
    assert.ok(
      sameTree(
        rebuilt.published,
        withSampleComponents(
          newerTemplate.find((each) => each.slug === "about")
            ?.content as PageContent,
          new Set([sampleComponentIds.pageHero]),
        ),
      ),
    );
    assert.deepEqual(texts(await s.shown()), templateTexts);
  } finally {
    await s.pool.end();
  }
});

test("Install site template adds the sample components as the admin, a viewer can look but not change them, and an older template's copy is brought up with an entry", async (t) => {
  if (!made) return t.skip("the test database's user can't create databases");
  const s = site(urlOf("install"));
  try {
    const admin = await s.person("install-admin", "admin");
    const viewer = await s.person("install-viewer", "viewer");
    const installed = await s.ok<{ created: string[] }>(
      await s.call("POST", "/api/admin/pages/template", admin.cookie),
    );
    assert.ok(installed.created.includes("about"));

    // Theirs, published, each recorded as theirs in the transaction, and
    // named in the install's entry.
    const added = await s.samples();
    assert.equal(added.length, 2);
    for (const row of added) {
      assert.equal(row.createdBy, admin.id);
      assert.equal(row.publishedBy, admin.id);
      assert.ok(
        sameTree(
          row.published,
          publishedCopy(templateData.get(row.id) as ComponentData),
        ),
      );
      assert.deepEqual(await s.versions(row.id), [
        { number: 1, publishedBy: admin.id },
      ]);
    }
    assert.deepEqual(
      (await s.entries(admin.id)).map((entry) => [
        entry.action,
        entry.targetId,
        entry.details,
      ]),
      allSampleIds.map((id) => [
        "component.created",
        id,
        { templateInstall: true, templatePoint, sample: true },
      ]),
    );
    const [install] = await s.db
      .select({ details: schema.auditLog.details })
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, "page.template_installed"));
    assert.deepEqual(
      install?.details.components,
      templateComponents.map((component) => component.name),
    );
    const page = await s.about();
    assert.deepEqual(instances(page.published), [8, 4]);
    assert.deepEqual(texts(await s.shown()), templateTexts);

    // The read-only viewer (the demo account's role) finds both, used on
    // about, and opens one and the page; any change is refused.
    const list = await s.ok<{
      components: {
        id: string;
        name: string;
        usage: { path: string | null; instances: number; live: boolean }[];
      }[];
    }>(await s.call("GET", "/api/admin/components", viewer.cookie));
    assert.deepEqual(
      list.components
        .filter((each) => sampleIds.includes(each.id))
        .map((each) => [
          each.name,
          each.usage.map((use) => [use.path, use.instances, use.live]),
        ]),
      [
        ["Feature card", [["/about", 8, true]]],
        ["Stat card", [["/about", 4, true]]],
      ],
    );
    await s.ok(
      await s.call("GET", `/api/admin/components/${stat.id}`, viewer.cookie),
    );
    const opened = await s.ok<{ content: PageContent }>(
      await s.call("GET", `/api/admin/pages/${page.id}`, viewer.cookie),
    );
    assert.deepEqual(instances(opened.content), [8, 4]);
    // The admin pins notes on both (PRD 111), one on the Feature card's
    // Highlighted variant. The viewer sees the note but not the admin's
    // words (PRD 114), and can't pin one.
    await s.pin(admin.cookie, feature.id, "highlighted", "Softer border");
    await s.pin(admin.cookie, stat.id, null, "Bigger number");
    assert.deepEqual(await s.notes(viewer.cookie, feature.id), [
      ["highlighted", "Hidden in the demo", "open"],
    ]);
    assert.deepEqual(await s.notes(admin.cookie, feature.id), [
      ["highlighted", "Softer border", "open"],
    ]);
    for (const [method, path, body] of [
      ["PATCH", `/api/admin/components/${stat.id}`, { name: "Mine" }],
      ["POST", `/api/admin/components/${stat.id}/publish`, {}],
      ["DELETE", `/api/admin/components/${stat.id}`, undefined],
      ["POST", "/api/admin/pages/template", undefined],
      [
        "POST",
        "/api/admin/design/annotations",
        {
          component: componentTarget(stat.id),
          pin: notePin,
          body: "Mine",
        },
      ],
    ] as const)
      assert.equal(
        (await s.call(method, path, viewer.cookie, body)).status,
        403,
        `${method} ${path}`,
      );

    // Only a copy on record as an older template's is brought up to the
    // template (here the Stat card without its Dark variant), by the admin
    // who installed, with a version and an entry. The same copy unknown is
    // someone's, and left alone.
    const older = {
      ...stat.data,
      variants: stat.data.variants.filter((variant) => variant.id !== "dark"),
    };
    await s.db
      .update(schema.siteComponents)
      .set({ draft: older, published: older })
      .where(eq(schema.siteComponents.id, stat.id));
    const audit = {
      actorId: admin.id,
      actorEmail: admin.email,
      details: { templateInstall: true },
    };
    const unknown = await installSampleComponents(s.db, {
      apply: false,
      audit,
      actorId: admin.id,
    });
    assert.deepEqual(unknown.kept, [{ name: "Stat card", reason: "changed" }]);
    assert.ok(!unknown.ready.has(stat.id));
    const brought = await s.db.transaction((tx) =>
      installSampleComponents(tx, {
        apply: true,
        audit,
        actorId: admin.id,
        known: { [stat.id]: [componentFingerprint(older)] },
      }),
    );
    assert.deepEqual(brought.updated, ["Stat card"]);
    // Called with no pages of the template's own, about's stats are the
    // site's: named, as the template's copy keeps everything they may set.
    assert.deepEqual(brought.elsewhere, [
      { name: "Stat card", places: ["/about"] },
    ]);
    assert.ok(brought.ready.has(stat.id));
    const [, current] = await s.samples();
    assert.ok(sameTree(current?.draft, stat.data));
    assert.equal(current?.publishedBy, admin.id);
    assert.equal(current?.updatedBy, admin.id);
    assert.deepEqual(await s.versions(stat.id), [
      { number: 1, publishedBy: admin.id },
      { number: 2, publishedBy: admin.id },
    ]);
    assert.deepEqual((await s.entries(admin.id)).at(-1), {
      action: "component.published",
      targetId: stat.id,
      details: { templateInstall: true, sample: true },
    });
    // Its note stays pinned on it, on the template's copy.
    assert.deepEqual(await s.notes(admin.cookie, stat.id), [
      [null, "Bigger number", "open"],
    ]);

    // An admin who puts the older copy back and publishes it (restoring a
    // version, say) chose it: it's theirs now, though it's on record.
    await s.ok(
      await s.call("PATCH", `/api/admin/components/${stat.id}`, admin.cookie, {
        variants: older.variants,
      }),
    );
    await s.ok(
      await s.call(
        "POST",
        `/api/admin/components/${stat.id}/publish`,
        admin.cookie,
        {},
      ),
    );
    const [, restored] = await s.samples();
    assert.ok(restored);
    assert.deepEqual(
      restored.published?.variants.map((variant) => variant.id),
      older.variants.map((variant) => variant.id),
    );
    const chosen = await installSampleComponents(s.db, {
      apply: false,
      audit,
      actorId: admin.id,
      known: {
        [stat.id]: [
          componentFingerprint(restored.draft),
          componentFingerprint(restored.published),
        ],
      },
    });
    assert.deepEqual(chosen.updated, []);
    assert.deepEqual(chosen.kept, [{ name: "Stat card", reason: "changed" }]);

    // Deleted through the route, Install doesn't bring it back.
    assert.equal(
      (
        await s.call(
          "DELETE",
          `/api/admin/components/${feature.id}`,
          admin.cookie,
        )
      ).status,
      200,
    );
    await s.ok(await s.call("POST", "/api/admin/pages/template", admin.cookie));
    const [gone] = await s.samples();
    assert.ok(gone?.deletedAt);
    const installs = await s.db
      .select({ details: schema.auditLog.details })
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, "page.template_installed"))
      .orderBy(schema.auditLog.createdAt);
    assert.equal(installs.length, 2);
    assert.equal(installs[1]?.details.components, undefined);
  } finally {
    await s.pool.end();
  }
});

test("a site with no room gets about as plain layers, then the samples once there's room, and about's instances at the next release", async (t) => {
  if (!made) return t.skip("the test database's user can't create databases");
  const s = site(urlOf("room"));
  try {
    const at = new Date();
    const own = Array.from({ length: 200 }, (_, index) => ({
      id: `own_${index}`,
      name: `Own ${index}`,
      draft: { tree: feature.data.tree, props: [], variants: [] },
      createdAt: at,
      updatedAt: at,
    }));
    await s.db.insert(schema.siteComponents).values(own);
    const full = await s.patch();
    assert.equal(
      full.components,
      "Components: Left Feature card, Stat card, Let's talk and Page hero out, because the site has 200 components, the most it can, so the template's pages draw them as plain layers.",
    );
    assert.deepEqual(await s.samples(), []);
    assert.deepEqual(instances((await s.about()).published), [0, 0]);
    assert.deepEqual(texts(await s.shown()), templateTexts);

    // Room for them: added, and about, plain but the template's, isn't
    // taken for an edit.
    await s.db
      .update(schema.siteComponents)
      .set({ deletedAt: new Date() })
      .where(inArray(schema.siteComponents.id, ["own_0", "own_1"]));
    const roomy = await s.patch();
    assert.match(roomy.components ?? "", /^Components: Added the sample/);
    assert.equal(aboutKind(roomy.actions), "current");
    // The next release that changes about makes it their instances.
    const newer = await s.patch({ apply: true, template: newerTemplate });
    assert.equal(aboutKind(newer.actions), "replace");
    assert.deepEqual(instances((await s.about()).published), [8, 4]);
    assert.deepEqual(texts(await s.shown()), templateTexts);
  } finally {
    await s.pool.end();
  }
});

test("a name an admin takes while the patch runs leaves that sample out, not the whole patch", async (t) => {
  if (!made) return t.skip("the test database's user can't create databases");
  const url = urlOf("clash");
  const s = site(url);
  const other = createDatabase(url);
  const client = await other.pool.connect();
  try {
    // The admin's "Feature card", saved but not yet committed: the patch
    // doesn't see it when it picks names, and waits on it to insert.
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO site_components (id, name, draft) VALUES ('theirs', 'Feature card', $1)`,
      [JSON.stringify({ tree: feature.data.tree, props: [], variants: [] })],
    );
    const running = s.patch();
    for (let tries = 0; ; tries++) {
      const { rows } = await other.pool.query<{ waiting: number }>(
        `SELECT count(*)::int AS waiting FROM pg_stat_activity
         WHERE datname = current_database() AND wait_event_type = 'Lock'`,
      );
      if (rows[0]?.waiting) break;
      assert.ok(tries < 200, "the patch never waited on the name");
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    await client.query("COMMIT");
    const patched = await running;
    assert.equal(
      patched.components,
      "Components: Added the sample Stat card, Let's talk and Page hero, published, which the template's pages use; left Feature card out, because a component took its name while the patch ran, so the template's pages draw it as plain layers. Insert → Components in the page editor shows them.",
    );
    assert.deepEqual(
      (await s.samples()).map((row) => row.id),
      [stat.id],
    );
    assert.equal(aboutKind(patched.actions), "add");
    assert.deepEqual(instances((await s.about()).published), [0, 4]);
    assert.deepEqual(texts(await s.shown()), templateTexts);
  } finally {
    client.release();
    await other.pool.end();
    await s.pool.end();
  }
});

/** One of the server's scripts, run as it's run, on `url`. */
async function script(file: string, url: string, args: string[] = []) {
  const { stdout } = await run(
    process.execPath,
    ["--import", "tsx", file, ...args],
    {
      cwd: serverDir,
      env: { ...process.env, ...environment(url) },
      maxBuffer: 16 * 1024 * 1024,
    },
  );
  return stdout;
}

test("--skip sample-components leaves them out, and about's cards are plain layers", async (t) => {
  if (!made) return t.skip("the test database's user can't create databases");
  const url = urlOf("skip");
  const s = site(url);
  try {
    const skipped = await script("src/site-patch.ts", url, [
      "--apply",
      "--skip",
      "sample-components",
    ]);
    assert.match(
      skipped,
      /\nComponents: sample components left out, as --skip sample-components asks\.\n/,
    );
    assert.deepEqual(await s.samples(), []);
    assert.deepEqual(instances((await s.about()).published), [0, 0]);
    assert.deepEqual(texts(await s.shown()), templateTexts);
    // Without it, the next run adds them.
    assert.match(
      await script("src/site-patch.ts", url),
      /\nComponents: Adds the sample Feature card, Stat card, Let's talk and Page hero, published/,
    );
  } finally {
    await s.pool.end();
  }
});

test("site:reset and demos:stage add the sample components and build about from them, and site:reset keeps an admin's change", async (t) => {
  if (!made) return t.skip("the test database's user can't create databases");
  const url = urlOf("reset");
  const s = site(url);
  try {
    const first = await script("scripts/site-reset.ts", url);
    assert.match(
      first,
      /\nComponents: Added the sample Feature card, Stat card, Let's talk and Page hero/,
    );
    assert.equal((await s.samples()).length, 2);
    let page = await s.about();
    assert.deepEqual(instances(page.published), [8, 4]);
    assert.ok(sameTree(page.content, page.published));
    assert.deepEqual(texts(await s.shown()), templateTexts);
    const second = await script("scripts/site-reset.ts", url);
    assert.match(
      second,
      /\nComponents: the sample components are up to date\.\n/,
    );
    assert.deepEqual(instances((await s.about()).published), [8, 4]);

    // An admin's published change is kept, and about is put back with its
    // feature cards as the template's plain layers.
    const admin = await s.person("reset-admin", "admin");
    await s.components.update(admin.id, feature.id, {
      tree: retitled(feature.data, "Ours").tree,
    });
    await s.components.publish(admin.id, feature.id, []);
    const kept = await script("scripts/site-reset.ts", url);
    assert.match(
      kept,
      /\nComponents: Left Feature card alone, because an admin changed it/,
    );
    page = await s.about();
    assert.deepEqual(instances(page.published), [0, 4]);
    assert.deepEqual(texts(await s.shown()), templateTexts);
    const [own] = await s.samples();
    assert.ok(sameTree(own?.published, retitled(feature.data, "Ours")));

    // The demo stage, on a database of its own named for demos.
    const demoUrl = made?.urlOf(demoName) as string;
    const out = mkdtempSync(join(tmpdir(), "sample-components-"));
    try {
      await script("scripts/demos-stage.ts", demoUrl, [
        "--out",
        join(out, "sessions.json"),
      ]);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
    const demo = site(demoUrl);
    try {
      const rows = await demo.samples();
      assert.deepEqual(
        rows.map((row) => [row.id, !!row.publishedAt, row.deletedAt]),
        [
          [feature.id, true, null],
          [stat.id, true, null],
        ],
      );
      assert.deepEqual(instances((await demo.about()).published), [8, 4]);
      assert.deepEqual(texts(await demo.shown()), templateTexts);
      // An admin on the demo pins notes on both (PRD 111), and the site
      // patch that follows leaves the samples and their notes as they are.
      const demoAdmin = await demo.person("demo-admin", "admin");
      await demo.pin(demoAdmin.cookie, feature.id, null, "Tighter padding");
      await demo.pin(demoAdmin.cookie, stat.id, "dark", "Lighter label");
      const patched = await demo.patch();
      assert.equal(
        patched.components,
        "Components: the sample components are up to date.",
      );
      assert.equal(aboutKind(patched.actions), "current");
      assert.deepEqual(await demo.notes(demoAdmin.cookie, feature.id), [
        [null, "Tighter padding", "open"],
      ]);
      assert.deepEqual(await demo.notes(demoAdmin.cookie, stat.id), [
        ["dark", "Lighter label", "open"],
      ]);
    } finally {
      await demo.pool.end();
    }
  } finally {
    await s.pool.end();
  }
});

test("a server that read the components before the patch still draws the new about's cards", async (t) => {
  if (!made) return t.skip("the test database's user can't create databases");
  const url = urlOf("cache");
  const server = createDatabase(url);
  try {
    // The server reads the components (none yet) and keeps them ten
    // seconds.
    const served = createComponents(server.db);
    const visitors = withLiveComponents(createPages(server.db), served);
    assert.equal((await served.live()).size, 0);
    // The patch runs beside it, as in production, with its own connections.
    const patcher = createDatabase(url);
    try {
      await runSitePatch(patcher.db, {
        apply: true,
        components: sitePatchComponents,
      });
    } finally {
      await patcher.pool.end();
    }
    // The kept components are still from before the patch...
    assert.equal((await served.live()).size, 0);
    // ...but about holds instances of ones they don't have, so they're
    // read again, and the page draws every card.
    const { page } = await visitors.site("about");
    const content = page.content as PageContent;
    assert.ok(
      !Object.values(content).some(
        (node) => node.type.resolvedName === componentInstanceBlock,
      ),
    );
    assert.deepEqual(texts(content), templateTexts);
    const read = await served.live();
    assert.equal(read.size, templateComponents.length);
    // A component that doesn't exist is looked for once, not for every
    // visitor: the copies read for it are kept.
    const dangling = new Set(["no_such_component"]);
    const looked = await served.live(undefined, dangling);
    assert.notEqual(looked, read);
    assert.equal(await served.live(undefined, dangling), looked);
    // Nor are two met in turn (two pages, or a page and an overlay, each
    // holding one): each read looks for every one met before.
    const other = new Set(["no_such_component_either"]);
    const both = await served.live(undefined, other);
    assert.notEqual(both, looked);
    assert.equal(await served.live(undefined, dangling), both);
    assert.equal(await served.live(undefined, other), both);

    // A later patch brings an older Stat card (without Mint) up to the
    // template in the transaction that replaces about. The kept copies have
    // every id about holds, but about was published after they were read:
    // they're read again, once, and its mint stats are drawn as Mint.
    const older = {
      ...stat.data,
      variants: stat.data.variants.filter((variant) => variant.id !== "mint"),
    };
    await server.db
      .update(schema.siteComponents)
      .set({ draft: older, published: older })
      .where(eq(schema.siteComponents.id, stat.id));
    served.forget();
    const before = await served.live();
    const second = createDatabase(url);
    try {
      const patched = await runSitePatch(second.db, {
        apply: true,
        template: newerTemplate,
        components: (tx, options) =>
          sitePatchComponents(tx, {
            ...options,
            known: { [stat.id]: [componentFingerprint(older)] },
          }),
      });
      assert.match(
        patched.components ?? "",
        /^Components: Brought the sample Stat card up to the template/,
      );
      assert.equal(aboutKind(patched.actions), "replace");
    } finally {
      await second.pool.end();
    }
    assert.equal(await served.live(), before);
    const { page: replaced } = await visitors.site("about");
    const [stored] = await server.db
      .select({ published: schema.pages.published })
      .from(schema.pages)
      .where(eq(schema.pages.slug, "about"));
    assert.ok(stored?.published);
    const drawn = fills(
      expandInstances(stored.published.content as PageContent, templateData, {
        drafts: false,
      }),
    );
    assert.ok(drawn.includes("var(--mint)"));
    assert.deepEqual(fills(replaced.content as PageContent), drawn);
    const reread = await served.live();
    assert.notEqual(reread, before);
    await visitors.site("about");
    assert.equal(await served.live(), reread);
  } finally {
    await server.pool.end();
  }
});

test("an older template's sample used on the site's own pages is brought up only if the template's copy keeps everything they may set, and they're named", async (t) => {
  if (!made) return t.skip("the test database's user can't create databases");
  const s = site(urlOf("used"));
  try {
    await s.patch();
    const page = await s.about();
    assert.deepEqual(instances(page.published), [8, 4]);
    // An admin's own page made of about's cards, its French copy, and a
    // page template saved from it.
    const at = new Date();
    const services = crypto.randomUUID();
    const published = {
      title: "Services",
      description: "",
      content: page.published,
    };
    await s.db.insert(schema.pages).values({
      id: services,
      slug: "services",
      title: "Services",
      content: page.published,
      published,
      publishedAt: at,
      createdAt: at,
      updatedAt: at,
    });
    await s.db.insert(schema.pageTranslations).values({
      pageId: services,
      language: "fr",
      title: "Services",
      content: page.published,
      published,
      publishedAt: at,
    });
    await s.db.insert(schema.pageTemplates).values({
      id: crypto.randomUUID(),
      name: "Landing",
      content: page.published,
      sections: [],
      settings: { headCode: "", noindex: false, inSiteSearch: true },
    });
    // Install's own pages are those that are the template's now: about,
    // not the admin's.
    const now = await templatePagesNow(s.db);
    assert.ok(now.has(page.id));
    assert.ok(!now.has(services));

    // As an older release left them: a Feature card with a variant the
    // template's has since dropped, and a Stat card from before Dark.
    const [first] = feature.data.variants;
    assert.ok(first);
    const olderFeature: ComponentData = {
      ...feature.data,
      variants: [
        ...feature.data.variants,
        { ...first, id: "legacy", name: "Legacy" },
      ],
    };
    const olderStat: ComponentData = {
      ...stat.data,
      variants: stat.data.variants.filter((variant) => variant.id !== "dark"),
    };
    for (const [id, data] of [
      [feature.id, olderFeature],
      [stat.id, olderStat],
    ] as const)
      await s.db
        .update(schema.siteComponents)
        .set({ draft: data, published: publishedCopy(data) })
        .where(eq(schema.siteComponents.id, id));
    const known = {
      [feature.id]: [componentFingerprint(olderFeature)],
      [stat.id]: [componentFingerprint(olderStat)],
    };
    const patch = (apply: boolean, template?: TemplatePageRow[]) =>
      runSitePatch(s.db, {
        apply,
        template,
        components: (tx, options) =>
          sitePatchComponents(tx, { ...options, known }),
      });
    const places = "/services, /services (fr) and the page template Landing";
    const line = (apply: boolean) =>
      `Components: ${apply ? "Brought" : "Brings"} the sample Stat card up to the template, as it was an older template's copy; Stat card ${apply ? "now shows" : "will show"} the template's copy on ${places} too (it keeps every prop, variant and layer they may set); left Feature card alone, because it's used on your pages (${places}), and the template's copy drops its variant legacy, which their instances may set, so the template's pages draw it as plain layers instead. Insert → Components in the page editor shows them.`;

    // About is the template's (up to date), so its cards aren't the site's.
    const dry = await patch(false);
    assert.equal(aboutKind(dry.actions), "current");
    assert.equal(dry.components, line(false));

    // The next release replaces about: the same, written.
    const patched = await patch(true, newerTemplate);
    assert.equal(aboutKind(patched.actions), "replace");
    assert.equal(patched.components, line(true));
    const [kept, brought] = await s.samples();
    assert.ok(sameTree(kept?.draft, olderFeature));
    assert.ok(sameTree(kept?.published, publishedCopy(olderFeature)));
    assert.ok(sameTree(brought?.published, publishedCopy(stat.data)));
    // The new about draws its feature cards as the template's plain
    // layers, and its stats as instances; it shows the template's cards.
    const replaced = await s.about();
    assert.deepEqual(instances(replaced.published), [0, 4]);
    assert.deepEqual(texts(await s.shown()), templateTexts);
    // Not the build's template any more (the next release's title).
    assert.ok(!(await templatePagesNow(s.db)).has(replaced.id));
  } finally {
    await s.pool.end();
  }
});
