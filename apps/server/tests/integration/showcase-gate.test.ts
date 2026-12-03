import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  formTemplate,
  overlayName,
  overlaySettingsOf,
  overlaySettingsSchema,
  type SitePage,
  showcaseForms,
  showcasePages,
  templateContent,
  templateDownload,
} from "@repo/contracts";
import { createDatabase, inArray, schema } from "@repo/db";
import { migrateDatabase } from "@repo/db/migrate";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import {
  installShowcaseForms,
  showcasePagesHeld,
} from "../../src/modules/forms/showcases.js";
import { runSitePatch } from "../../src/modules/pages/template-patch.js";
import { dropDatabase } from "./databases.js";

// PRD 106's places that take a visitor's details (the launch checklist's
// email, the members' guide's email, the showcases' answers) are template
// content: deploying the code shows none of them. They come with the site
// patch (template point 46), which waits until the demo keeps visitors'
// details from its viewers (PRD 114). The one thing the code draws by
// itself, a doc's or an answer's in-place overlays, draws only those that
// name docs or answers, so a site's own overlay for every page, form and
// all, doesn't spread to them, while one it set on its docs shows there as
// before. Its own database, so the patch has a site of its own to run on.
test("before the site patch, nothing PRD 106 adds that takes a visitor's details is served", {
  skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
  const name = `showcase_gate_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const base = new URL(process.env.TEST_DATABASE_URL ?? "");
  const server = createDatabase(base.toString());
  try {
    await server.pool.query(`CREATE DATABASE "${name}"`);
  } catch (error) {
    await server.pool.end();
    if ((error as { code?: string }).code === "42501")
      return t.skip("the test database's user can't create databases");
    throw error;
  }
  const url = new URL(base);
  url.pathname = `/${name}`;
  const site = createDatabase(url.toString());
  try {
    await migrateDatabase(
      url.toString(),
      fileURLToPath(
        new URL("../../../../packages/db/drizzle", import.meta.url),
      ),
    );
    const env = readEnvironment({
      DATABASE_URL: url.toString(),
      BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
      BETTER_AUTH_URL: "http://localhost:4300",
      APP_ORIGIN: "http://localhost:4300",
      NODE_ENV: "test",
      LOG_LEVEL: "silent",
    });
    const { db } = site;
    const analytics = { capture() {}, identify() {}, async shutdown() {} };
    // A new app each time it's asked, as after a deploy: the overlays it
    // read are kept for a few seconds (PRD 106), and the patch writes
    // behind its back.
    const serve = () => createApp(db, createAuth(db, env, analytics), env);
    const get = (app: ReturnType<typeof serve>, path: string) =>
      app.request(path, { headers: { origin: env.APP_ORIGIN } });

    // The site's own: a page, an in-place overlay for every page with an
    // email form in it, and one it set on its docs.
    const at = new Date("2000-01-02T00:00:00Z");
    const definition = formTemplate("newsletter").definition();
    await db.insert(schema.forms).values({
      id: "own_newsletter",
      name: "Our newsletter",
      slug: "our-newsletter",
      status: "live",
      draft: definition,
      published: definition,
      screens: {},
      publishedScreens: {},
      createdAt: at,
      updatedAt: at,
      publishedAt: at,
    });
    const overlayContent = {
      ROOT: {
        type: { resolvedName: "Page" },
        isCanvas: true,
        props: {
          overlay: overlaySettingsSchema.parse({ kind: "inline" }),
        },
        nodes: ["form"],
        linkedNodes: {},
      },
      form: {
        type: { resolvedName: "Form" },
        props: { formId: "own_newsletter", title: "Get the newsletter" },
        nodes: [],
        linkedNodes: {},
        parent: "ROOT",
      },
    };
    const docsContent = structuredClone(overlayContent);
    docsContent.ROOT.props.overlay = overlaySettingsSchema.parse({
      kind: "inline",
      pages: { show: "only", include: ["/docs/*"] },
    });
    const pageContent = {
      ROOT: {
        type: { resolvedName: "Page" },
        isCanvas: true,
        props: {},
        nodes: [],
        linkedNodes: {},
      },
    };
    const row = (
      slug: string,
      title: string,
      content: Record<string, unknown>,
    ) => ({
      id: crypto.randomUUID(),
      slug,
      title,
      description: "",
      content,
      published: { title, description: "", content },
      publishedAt: at,
      createdAt: at,
      updatedAt: at,
    });
    await db
      .insert(schema.pages)
      .values([
        row("overlays/our-newsletter", "Our newsletter", overlayContent),
        row("overlays/our-docs-newsletter", "Docs newsletter", docsContent),
        row("our-story", "Our story", pageContent),
      ]);

    const inPlace = async (app: ReturnType<typeof serve>, path: string) => {
      const response = await get(
        app,
        `/api/site/in-place?path=${encodeURIComponent(path)}`,
      );
      assert.equal(response.status, 200, path);
      const body = (await response.json()) as { inPlace: { name: string }[] };
      return body.inPlace.map((overlay) => overlay.name).sort();
    };
    const overlays = showcasePages.filter((page) =>
      page.slug.startsWith("overlays/"),
    );
    // A link opens these; an in-place one shows only where it's set.
    const linked = overlays.filter(
      (page) => overlaySettingsOf(templateContent(page))?.kind !== "inline",
    );
    const addressed = showcasePages.filter(
      (page) => !page.slug.startsWith("overlays/"),
    );
    const stored = () =>
      db
        .select({ slug: schema.pages.slug, at: schema.pages.publishedAt })
        .from(schema.pages)
        .where(
          inArray(
            schema.pages.slug,
            showcasePages.map((page) => page.slug),
          ),
        );

    // The code alone.
    const before = serve();
    // The site's own pages still draw its overlay, as they did.
    const own = await get(before, "/api/pages?path=/our-story");
    assert.equal(own.status, 200, await own.clone().text());
    assert.deepEqual(
      ((await own.json()) as SitePage).inPlace?.map((item) => item.name),
      ["our-newsletter"],
    );
    // Docs draw only the one that names them; answers draw nothing.
    assert.deepEqual(await inPlace(before, "/docs/forms"), [
      "our-docs-newsletter",
    ]);
    assert.deepEqual(await inPlace(before, "/answers/what-is-mrr"), []);
    for (const page of addressed)
      assert.equal(
        (await get(before, `/api/pages?path=/${page.slug}`)).status,
        404,
        page.slug,
      );
    assert.deepEqual(await stored(), []);
    for (const page of linked)
      assert.equal(
        (await get(before, `/api/site/overlays/${overlayName(page.slug)}`))
          .status,
        404,
        page.slug,
      );
    for (const form of showcaseForms)
      assert.equal(
        (await get(before, `/api/forms/${form.id}`)).status,
        404,
        form.id,
      );
    assert.deepEqual(await db.select().from(schema.downloads), []);

    // The site patch brings them.
    await runSitePatch(db, {
      apply: true,
      forms: (tx, options) => installShowcaseForms(tx, options),
      held: showcasePagesHeld,
      at,
    });
    const after = serve();
    assert.deepEqual(await inPlace(after, "/docs/forms"), [
      "our-docs-newsletter",
      "was-this-helpful",
    ]);
    assert.deepEqual(await inPlace(after, "/answers/what-is-mrr"), [
      "was-this-helpful",
    ]);
    for (const page of addressed)
      assert.equal(
        (await get(after, `/api/pages?path=/${page.slug}`)).status,
        200,
        page.slug,
      );
    const brought = await stored();
    assert.deepEqual(
      brought.map((row) => row.slug).sort(),
      showcasePages.map((page) => page.slug).sort(),
    );
    for (const row of brought) assert.ok(row.at, `${row.slug} is published`);
    for (const page of linked)
      assert.equal(
        (await get(after, `/api/site/overlays/${overlayName(page.slug)}`))
          .status,
        200,
        page.slug,
      );
    // The launch checklist, at the end of a guide.
    const guide = await get(after, "/api/pages?path=/guides/write-an-article");
    assert.equal(guide.status, 200);
    assert.ok(
      ((await guide.json()) as SitePage).inPlace?.some(
        (item) => item.name === "launch-checklist",
      ),
    );
    for (const form of showcaseForms)
      assert.equal(
        (await get(after, `/api/forms/${form.id}`)).status,
        200,
        form.id,
      );
    const downloads = await db
      .select({ slug: schema.downloads.slug })
      .from(schema.downloads);
    assert.deepEqual(
      downloads.map((download) => download.slug),
      [templateDownload.slug],
    );
  } finally {
    await site.pool.end();
    await dropDatabase(server.pool, name);
    await server.pool.end();
  }
});
