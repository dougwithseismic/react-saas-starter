import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultFormScreen,
  type FormDefinition,
  layoutFromDefinition,
  type PageContent,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";

// PRD 97 part B: a Markdown link with an unsafe address is refused on every
// write of a block tree, with a 400 that says why (a tool failure for agent
// tools): page saves and copies, agent tools, proposals, overlays, tests,
// form screens and layouts, and translations. Reads stay lenient.

const skip = !process.env.TEST_DATABASE_URL;

// Review finding M1: addresses split across quoted or continued lines.
const quoted: [string, RegExp][] = [
  ["> [x](\n> javascript:alert(1))", /can't go to a javascript: address/],
  ["> > [x](\n> > javascript:alert(1))", /can't go to a javascript: address/],
  [
    "> [x][r]\n>\n> [r]:\n> javascript:alert(1)",
    /can't go to a javascript: address/,
  ],
  [
    "> ![x](\n> data:image/svg+xml;base64,PHN2Zz4=)",
    /can't come from a data: address/,
  ],
];
// Inline Markdown has no quotes.
const inline = "Read [this](javascript:alert(1))";
const unsafe = /can't go to a javascript: address/;
// A rewrite that adds a link, which the agents' link check sees first,
// quoted or not.
const relinked = /link address/;
const safeArticle = "> [Pricing](\n> /pricing)";

type Node = PageContent[string];
type Tree = Record<string, Node>;

/** The tree with a block put under `parent`, or replaced if it's there. */
function withBlock<T extends object>(
  tree: T,
  id: string,
  name: string,
  props: Record<string, unknown>,
  parent = "ROOT",
): T {
  const next = structuredClone(tree) as unknown as Tree;
  const holder = next[parent];
  assert.ok(holder, `a ${parent} node`);
  if (!holder.nodes.includes(id)) holder.nodes = [...holder.nodes, id];
  next[id] = {
    type: { resolvedName: name },
    isCanvas: false,
    props,
    displayName: name,
    custom: {},
    hidden: false,
    nodes: [],
    linkedNodes: {},
    parent,
  } as Node;
  return next as unknown as T;
}
/** A page with an Article section, "story". */
const withArticle = (tree: PageContent, markdown: string) =>
  withBlock(tree, "story", "Article", { markdown });
/** A page whose intro is formatted text. */
function withIntro(tree: PageContent, text: string, format?: "markdown") {
  const next = structuredClone(tree);
  const intro = next.intro;
  assert.ok(intro, "an intro");
  const { format: _, ...props } = intro.props;
  intro.props = { ...props, text, ...(format ? { format } : {}) };
  return next;
}

async function ok(response: Response, status = 200) {
  assert.equal(response.status, status, await response.clone().text());
  return response.json();
}
async function refused(response: Response, pattern: RegExp, status = 400) {
  const text = await response.text();
  assert.equal(response.status, status, text);
  assert.match(text, pattern);
}
/** An agent tool's failure: a 400 saying why. */
function toolRefused(
  reply: { status: number; body: unknown },
  pattern: RegExp,
) {
  const body = reply.body as { error?: { code?: string; message?: string } };
  assert.equal(reply.status, 400, JSON.stringify(reply.body));
  assert.equal(body.error?.code, "INVALID_INPUT");
  assert.match(body.error?.message ?? "", pattern);
}

/** An app on the test database with a signed-in admin. */
async function harness(name: string) {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const made = {
    users: [] as string[],
    pages: [] as string[],
    forms: [] as string[],
    authors: [] as string[],
    topics: [] as string[],
    templates: [] as string[],
    tools: new Set<string>(),
  };
  async function cleanup() {
    if (made.tools.size)
      await db
        .delete(schema.agentToolSettings)
        .where(inArray(schema.agentToolSettings.name, [...made.tools]));
    if (made.templates.length)
      await db
        .delete(schema.pageTemplates)
        .where(inArray(schema.pageTemplates.id, made.templates));
    if (made.pages.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, made.pages));
    if (made.forms.length)
      await db.delete(schema.forms).where(inArray(schema.forms.id, made.forms));
    if (made.authors.length)
      await db
        .delete(schema.authors)
        .where(inArray(schema.authors.id, made.authors));
    if (made.topics.length)
      await db
        .delete(schema.topics)
        .where(inArray(schema.topics.id, made.topics));
    if (made.users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, made.users));
    await pool.end();
  }

  let cookie = "";
  const call = (method: string, path: string, body?: unknown) =>
    app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        cookie,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const tool = async (tool: string, input: unknown) => {
    const response = await call("POST", `/api/agent/tools/${tool}`, {
      input,
    });
    return { status: response.status, body: await response.json() };
  };
  // Every tool that writes is off until an admin turns it on.
  const turnOn = async (tool: string) => {
    made.tools.add(tool);
    await ok(
      await call("PATCH", `/api/admin/agent-tools/${tool}`, { mode: "on" }),
    );
  };
  const newPage = async (title: string, publish = false) => {
    const page = await ok(
      await call("POST", "/api/admin/pages", {
        title,
        slug: `${title.toLowerCase()}-${suffix}`,
      }),
      201,
    );
    made.pages.push(page.id);
    if (publish)
      await ok(await call("POST", `/api/admin/pages/${page.id}/publish`));
    return page as { id: string; slug: string; content: PageContent };
  };
  const getPage = async (id: string) =>
    (await ok(await call("GET", `/api/admin/pages/${id}`))) as {
      id: string;
      updatedAt: string;
      content: PageContent;
    };
  /** Stores a tree as a page saved before the check would have. */
  const storeOld = (id: string, content: Record<string, unknown>) =>
    db.update(schema.pages).set({ content }).where(eq(schema.pages.id, id));

  try {
    const signup = await auth.api.signUpEmail({
      body: {
        email: `links-${name}-${suffix}@example.com`,
        name: "Links",
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(signup.status, 200, await signup.clone().text());
    const user = await signup.json();
    made.users.push(user.user.id);
    cookie = signup.headers.get("set-cookie")?.split(";")[0] ?? "";
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, user.user.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, user.user.id));
  } catch (error) {
    await cleanup();
    throw error;
  }
  return {
    db,
    suffix,
    made,
    call,
    tool,
    turnOn,
    newPage,
    getPage,
    storeOld,
    cleanup,
  };
}

test("page saves, copies and the page-writing agent tools refuse unsafe links", {
  skip,
}, async (t) => {
  const h = await harness("pages");
  try {
    const page = await h.newPage("Links");
    const base = page.content;
    const save = (content: unknown) =>
      h.call("PATCH", `/api/admin/pages/${page.id}`, { content });

    await t.test("PATCH /api/admin/pages/{id}", async () => {
      for (const [markdown, why] of quoted)
        await refused(await save(withArticle(base, markdown)), why);
      await refused(await save(withIntro(base, inline, "markdown")), unsafe);
      await ok(await save(withArticle(base, safeArticle)));
      await ok(
        await save(withIntro(base, "Read [the plans](/pricing)", "markdown")),
      );
    });

    // A page saved before the check: it opens, and a copy of it is refused.
    const old = await h.newPage("Older");
    await h.storeOld(old.id, withArticle(old.content, quoted[0]?.[0] ?? ""));
    await t.test("an old page still opens", async () => {
      const opened = await h.getPage(old.id);
      assert.ok(opened.content.story, "the Article is read as stored");
    });
    await t.test("POST /api/admin/pages/{id}/duplicate", async () => {
      const copy = await h.call("POST", `/api/admin/pages/${old.id}/duplicate`);
      if (copy.status === 201)
        h.made.pages.push((await copy.clone().json()).id);
      await refused(copy, unsafe);
    });
    await t.test("POST /api/admin/page-templates", async () => {
      const template = await h.call("POST", "/api/admin/page-templates", {
        pageId: old.id,
        name: `Older ${h.suffix}`,
      });
      if (template.status === 201)
        h.made.templates.push((await template.clone().json()).id);
      await refused(template, unsafe);
    });

    await t.test("import_page", async () => {
      await h.turnOn("import_page");
      const imported = (slug: string, markdown: string) =>
        h.tool("import_page", {
          sourceUrl: "https://old-site.example/story",
          title: "Story",
          slug: `${slug}-${h.suffix}`,
          sections: [{ block: "Article", props: { markdown } }],
        });
      for (const [index, [markdown, why]] of quoted.entries())
        toolRefused(await imported(`import-${index}`, markdown), why);
      const fine = await imported("import-safe", safeArticle);
      assert.equal(fine.status, 200, JSON.stringify(fine.body));
      h.made.pages.push(fine.body.result.page.id);
    });

    await t.test("draft_article", async () => {
      await h.turnOn("draft_article");
      for (const [index, [markdown]] of quoted.entries()) {
        const reply = await h.tool("draft_article", {
          title: "Story",
          slug: `draft-${index}-${h.suffix}`,
          markdown: `## Intro\n\n${markdown}`,
        });
        if (reply.status === 200) h.made.pages.push(reply.body.result.page.id);
        // Its own link guard, which reads the draft as the site does, is
        // first: only the site's pages and the sources are allowed.
        toolRefused(
          reply,
          /don't point to a published page on this site or to one of the draft's sources: (javascript|data):/,
        );
      }
    });

    await t.test("propose_section_test", async () => {
      await h.turnOn("propose_section_test");
      const tested = await h.newPage("Sectioned");
      await ok(
        await h.call("PATCH", `/api/admin/pages/${tested.id}`, {
          content: withArticle(tested.content, "Some words about our plans."),
        }),
      );
      const propose = (text: string) =>
        h.tool("propose_section_test", {
          pageId: tested.id,
          sectionId: "story",
          variants: [
            { name: "Quoted", fields: [{ key: "story:markdown", text }] },
          ],
        });
      for (const [markdown] of quoted)
        toolRefused(await propose(markdown), relinked);
      // The page's own link from before the check, kept by the rewrite:
      // only the tree's check can refuse it.
      await h.storeOld(
        tested.id,
        withArticle(tested.content, "Old [x](javascript:alert(1))"),
      );
      toolRefused(await propose("New words [x](javascript:alert(1))"), unsafe);
      const left = await h.db
        .select({ id: schema.experiments.id })
        .from(schema.experiments)
        .where(eq(schema.experiments.pageId, tested.id));
      assert.equal(left.length, 0, "a refusal leaves no test");
    });
  } finally {
    await h.cleanup();
  }
});

test("proposed page edits refuse unsafe links", { skip }, async (t) => {
  const h = await harness("edits");
  try {
    await h.turnOn("propose_page_edit");
    const page = await h.newPage("Proposals", true);
    await ok(
      await h.call("PATCH", `/api/admin/pages/${page.id}`, {
        content: withArticle(page.content, "Some words about our plans."),
      }),
    );
    const baseOf = async () => {
      const read = await h.tool("get_page_text", { pageId: page.id });
      assert.equal(read.status, 200, JSON.stringify(read.body));
      return read.body.result.baseUpdatedAt as string;
    };
    const propose = async (
      sectionId: string,
      fields: { key: string; text: string }[],
    ) =>
      h.tool("propose_page_edit", {
        pageId: page.id,
        baseUpdatedAt: await baseOf(),
        edits: [{ sectionId, fields }],
        note: "Links",
      });

    await t.test(
      "an Article's Markdown, split across quoted lines",
      async () => {
        for (const [markdown] of quoted)
          toolRefused(
            await propose("story", [{ key: "story:markdown", text: markdown }]),
            relinked,
          );
      },
    );

    // A formatted text with the link already in it, from before the check:
    // the rewrite keeps the link, so only the unsafe check can refuse it.
    const stored = await h.getPage(page.id);
    await h.storeOld(page.id, withIntro(stored.content, inline, "markdown"));
    await t.test(
      "a formatted Text keeping an old javascript: link",
      async () => {
        toolRefused(
          await propose("hero", [
            {
              key: "intro:text",
              text: "Lisez [ceci](javascript:alert(1)) ici",
            },
          ]),
          unsafe,
        );
      },
    );
    await t.test(
      "an edit elsewhere is proposed, and accepting it is refused",
      async () => {
        const elsewhere = await propose("hero", [
          { key: "heading:text", text: "Links for every team" },
        ]);
        assert.equal(elsewhere.status, 200, JSON.stringify(elsewhere.body));
        // Accepting saves the whole page, old link and all.
        await refused(
          await h.call(
            "POST",
            `/api/admin/pages/${page.id}/edits/${elsewhere.body.result.edit.id}/accept`,
            {},
          ),
          unsafe,
        );
      },
    );
  } finally {
    await h.cleanup();
  }
});

test("overlays refuse unsafe links", { skip }, async (t) => {
  const h = await harness("overlays");
  try {
    const overlay = await ok(
      await h.call("POST", "/api/admin/overlays", {
        title: `Links ${h.suffix}`,
        starter: "top-bar",
      }),
      201,
    );
    h.made.pages.push(overlay.id);
    const tree = (await h.getPage(overlay.id)).content;
    const save = (content: unknown) =>
      h.call("PATCH", `/api/admin/pages/${overlay.id}`, { content });

    // The overlay editor saves through the page's PATCH.
    await t.test("PATCH /api/admin/pages/{overlayId}", async () => {
      for (const [markdown, why] of quoted)
        await refused(
          await save(withBlock(tree, "story", "Article", { markdown })),
          why,
        );
      await refused(
        await save(
          withBlock(tree, "note", "Text", { text: inline, format: "markdown" }),
        ),
        unsafe,
      );
      await ok(
        await save(
          withBlock(tree, "note", "Text", {
            text: "Read [the plans](/pricing)",
            format: "markdown",
          }),
        ),
      );
    });

    // An overlay saved before the check.
    const current = (await h.getPage(overlay.id)).content;
    await h.storeOld(
      overlay.id,
      withBlock(current, "story", "Article", { markdown: quoted[0]?.[0] }),
    );
    await t.test("update_overlay_settings on an old overlay", async () => {
      await h.turnOn("update_overlay_settings");
      toolRefused(
        await h.tool("update_overlay_settings", {
          pageId: overlay.id,
          settings: { triggers: { delay: 3 } },
        }),
        unsafe,
      );
    });
    await t.test("POST /api/admin/overlays/{id}/duplicate", async () => {
      const copy = await h.call(
        "POST",
        `/api/admin/overlays/${overlay.id}/duplicate`,
      );
      if (copy.status === 201)
        h.made.pages.push((await copy.clone().json()).id);
      await refused(copy, unsafe);
    });
    await t.test("POST /api/admin/overlays/{id}/test", async () => {
      await refused(
        await h.call("POST", `/api/admin/overlays/${overlay.id}/test`),
        unsafe,
      );
      const left = await h.db
        .select({ id: schema.experiments.id })
        .from(schema.experiments)
        .where(eq(schema.experiments.pageId, overlay.id));
      assert.equal(left.length, 0, "a refusal leaves no test");
    });
  } finally {
    await h.cleanup();
  }
});

test("experiments refuse unsafe links in variants", { skip }, async (t) => {
  const h = await harness("experiments");
  try {
    const page = await h.newPage("Tested", true);
    const created = await ok(
      await h.call("POST", "/api/admin/experiments", {
        name: "Links",
        kind: "page",
        pageId: page.id,
        goal: { type: "signup" },
      }),
      201,
    );
    type Variant = {
      id: string;
      key: string;
      name: string;
      weight: number;
      content: PageContent | null;
    };
    const variants = created.variants as Variant[];
    const variantB = variants[1];
    assert.ok(variantB?.content);
    const tree = variantB.content;

    await t.test(
      "PUT /api/admin/experiments/{id}/variants/{variantId}/content",
      async () => {
        const url = `/api/admin/experiments/${created.id}/variants/${variantB.id}/content`;
        const put = (content: unknown) => h.call("PUT", url, { content });
        for (const [markdown, why] of quoted)
          await refused(await put(withArticle(tree, markdown)), why);
        await refused(await put(withIntro(tree, inline, "markdown")), unsafe);
        await ok(await put(withArticle(tree, safeArticle)));
      },
    );

    await t.test(
      "PATCH /api/admin/experiments/{id} with variants[].content",
      async () => {
        const patch = (content: unknown) =>
          h.call("PATCH", `/api/admin/experiments/${created.id}`, {
            variants: variants.map(({ id, key, name, weight }) => ({
              id,
              key,
              name,
              weight,
              ...(id === variantB.id ? { content } : {}),
            })),
          });
        for (const [markdown, why] of quoted)
          await refused(await patch(withArticle(tree, markdown)), why);
        await refused(await patch(withIntro(tree, inline, "markdown")), unsafe);
        await ok(await patch(withArticle(tree, safeArticle)));
      },
    );

    // A test from a template writes Variant B from the page's headline with
    // the text given: a formatted headline reads it as Markdown.
    const headlined = await h.newPage("Headlined");
    const heading = structuredClone(headlined.content);
    assert.ok(heading.heading);
    heading.heading.props = {
      ...heading.heading.props,
      text: "**Grow** faster",
      format: "markdown",
    };
    await ok(
      await h.call("PATCH", `/api/admin/pages/${headlined.id}`, {
        content: heading,
      }),
    );
    await ok(await h.call("POST", `/api/admin/pages/${headlined.id}/publish`));
    await t.test("create_experiment with a headline change", async () => {
      await h.turnOn("create_experiment");
      toolRefused(
        await h.tool("create_experiment", {
          page: `/${headlined.slug}`,
          name: "Headline",
          change: "headline",
          text: inline,
        }),
        unsafe,
      );
    });
    await t.test(
      "POST /api/admin/experiments with a headline template",
      async () => {
        await refused(
          await h.call("POST", "/api/admin/experiments", {
            name: "Headline",
            kind: "page",
            pageId: headlined.id,
            goal: { type: "signup" },
            template: { id: "headline", text: inline },
          }),
          unsafe,
        );
      },
    );
  } finally {
    await h.cleanup();
  }
});

test("form screens and layouts refuse unsafe links", { skip }, async (t) => {
  const h = await harness("forms");
  try {
    const form = await ok(
      await h.call("POST", "/api/admin/forms", {
        name: `Links ${h.suffix}`,
        template: "contact",
      }),
      201,
    );
    h.made.forms.push(form.id);
    const patch = (body: unknown) =>
      h.call("PATCH", `/api/admin/forms/${form.id}`, body);

    await t.test(
      "PATCH /api/admin/forms/{id} with screens.success",
      async () => {
        const screen = defaultFormScreen("success", {
          successTitle: "Thanks",
          successMessage: "",
          closedMessage: "",
        });
        const success = (content: unknown) =>
          patch({ screens: { success: content } });
        for (const [markdown, why] of quoted)
          await refused(
            await success(withBlock(screen, "story", "Article", { markdown })),
            why,
          );
        await refused(
          await success(
            withBlock(screen, "note", "Text", {
              text: inline,
              format: "markdown",
            }),
          ),
          unsafe,
        );
        await ok(
          await success(
            withBlock(screen, "story", "Article", { markdown: safeArticle }),
          ),
        );
      },
    );

    await t.test("PATCH /api/admin/forms/{id} with layout", async () => {
      const draft = form.draft as FormDefinition;
      const layout = layoutFromDefinition(draft);
      const step = Object.entries(layout).find(
        ([, node]) => node.type.resolvedName === "FormStep",
      )?.[0];
      assert.ok(step, "a step");
      const save = (name: string, props: Record<string, unknown>) =>
        patch({ draft, layout: withBlock(layout, "note", name, props, step) });
      // A form can't hold an Article, so its formatted text is what's checked.
      await refused(
        await save("Article", { markdown: quoted[0]?.[0] }),
        /A form can't hold a Article block/,
      );
      await refused(
        await save("Text", { text: inline, format: "markdown" }),
        unsafe,
      );
      await ok(
        await save("Text", {
          text: "Read [the plans](/pricing)",
          format: "markdown",
        }),
      );
    });
  } finally {
    await h.cleanup();
  }
});

test("page translations refuse unsafe links", { skip }, async (t) => {
  const h = await harness("translations");
  const before = await h.db.select().from(schema.siteSettings);
  try {
    await ok(
      await h.call("PUT", "/api/admin/site/languages", {
        defaultLanguage: "en",
        languages: ["fr"],
      }),
    );
    const page = await h.newPage("Translated");
    await ok(
      await h.call("PATCH", `/api/admin/pages/${page.id}`, {
        content: withArticle(page.content, "Some words about our plans."),
      }),
    );
    const source = (await h.getPage(page.id)).content;
    const translation = `/api/admin/pages/${page.id}/translations/fr`;
    await ok(
      await h.call("POST", `/api/admin/pages/${page.id}/translations`, {
        language: "fr",
      }),
      201,
    );

    await t.test(
      "PATCH /api/admin/pages/{id}/translations/{language}",
      async () => {
        const save = (content: unknown) =>
          h.call("PATCH", translation, { content });
        for (const [markdown, why] of quoted)
          await refused(await save(withArticle(source, markdown)), why);
        await refused(
          await save(withIntro(source, inline, "markdown")),
          unsafe,
        );
        await ok(await save(withArticle(source, safeArticle)));
      },
    );

    await t.test("save_page_translation", async () => {
      await h.turnOn("save_page_translation");
      const read = await h.tool("get_page_text", {
        pageId: page.id,
        language: "fr",
      });
      assert.equal(read.status, 200, JSON.stringify(read.body));
      const save = (fields: { key: string; text: string }[]) =>
        h.tool("save_page_translation", {
          pageId: page.id,
          language: "fr",
          fields,
          baseUpdatedAt: read.body.result.baseUpdatedAt,
        });
      for (const [markdown] of quoted)
        toolRefused(
          await save([{ key: "story:markdown", text: markdown }]),
          relinked,
        );
      // A page whose formatted intro has the link from before the check: a
      // translation keeping it is refused by the unsafe check.
      await h.storeOld(page.id, withIntro(source, inline, "markdown"));
      toolRefused(
        await save([
          { key: "intro:text", text: "Lisez [ceci](javascript:alert(1)) ici" },
        ]),
        unsafe,
      );
      const fine = await save([
        { key: "story:markdown", text: "Quelques mots sur nos offres." },
      ]);
      assert.equal(fine.status, 200, JSON.stringify(fine.body));
    });
  } finally {
    await h.db.delete(schema.siteSettings);
    if (before.length) await h.db.insert(schema.siteSettings).values(before);
    await h.cleanup();
  }
});

// Review finding M5: a translation takes the page's format with its words.
test("a translation takes its format from the page's text", {
  skip,
}, async () => {
  const h = await harness("formats");
  const before = await h.db.select().from(schema.siteSettings);
  try {
    await ok(
      await h.call("PUT", "/api/admin/site/languages", {
        defaultLanguage: "en",
        languages: ["fr"],
      }),
    );
    await h.turnOn("save_page_translation");
    const page = await h.newPage("Formats");
    const translation = `/api/admin/pages/${page.id}/translations/fr`;
    await ok(
      await h.call("POST", `/api/admin/pages/${page.id}/translations`, {
        language: "fr",
      }),
      201,
    );
    const setIntro = async (text: string, format?: "markdown") =>
      ok(
        await h.call("PATCH", `/api/admin/pages/${page.id}`, {
          content: withIntro((await h.getPage(page.id)).content, text, format),
        }),
      );
    const read = async () => {
      const reply = await h.tool("get_page_text", {
        pageId: page.id,
        language: "fr",
      });
      assert.equal(reply.status, 200, JSON.stringify(reply.body));
      const result = reply.body.result as {
        baseUpdatedAt: string;
        fields: { key: string; text: string; format?: string }[];
      };
      const intro = result.fields.find((field) => field.key === "intro:text");
      assert.ok(intro, "the intro's field");
      return { base: result.baseUpdatedAt, intro };
    };
    const save = async (text: string, base: string) => {
      const reply = await h.tool("save_page_translation", {
        pageId: page.id,
        language: "fr",
        fields: [{ key: "intro:text", text }],
        baseUpdatedAt: base,
      });
      assert.equal(reply.status, 200, JSON.stringify(reply.body));
      const stored = await ok(await h.call("GET", translation));
      return stored.content.intro.props as Record<string, unknown>;
    };

    // The page's text is formatted after the translation started.
    await setIntro("**Grow** faster", "markdown");
    const formatted = await read();
    assert.equal(formatted.intro.text, "**Grow** faster");
    assert.equal(formatted.intro.format, "markdown");
    const translated = await save("**Grandir** plus vite", formatted.base);
    assert.equal(translated.text, "**Grandir** plus vite");
    assert.equal(translated.format, "markdown");

    // And plain again: the translation's text is plain too.
    await setIntro("Grow faster");
    const plain = await read();
    assert.equal(plain.intro.text, "Grow faster");
    assert.equal(plain.intro.format, undefined);
    const unformatted = await save("Grandir plus vite", plain.base);
    assert.equal(unformatted.text, "Grandir plus vite");
    assert.equal(unformatted.format, undefined);
  } finally {
    await h.db.delete(schema.siteSettings);
    if (before.length) await h.db.insert(schema.siteSettings).values(before);
    await h.cleanup();
  }
});

// Review finding L1: formatting stored plain words checks them as Markdown.
test("a format-only change to a bio or description is checked", {
  skip,
}, async (t) => {
  const h = await harness("formats-only");
  try {
    const words = "Plain [x](javascript:alert(1)) as typed";

    await t.test(
      "PATCH /api/admin/authors/{id} with only bioFormat",
      async () => {
        const author = await ok(
          await h.call("POST", "/api/admin/authors", {
            name: "Ada",
            slug: `ada-${h.suffix}`,
            bio: words,
          }),
          201,
        );
        h.made.authors.push(author.id);
        assert.equal(author.bio, words, "plain words are allowed");
        assert.equal(author.bioFormat, undefined);
        await refused(
          await h.call("PATCH", `/api/admin/authors/${author.id}`, {
            bioFormat: "markdown",
          }),
          unsafe,
        );
        await ok(
          await h.call("PATCH", `/api/admin/authors/${author.id}`, {
            bio: "Writes about **pricing** at [Acme](https://acme.test).",
          }),
        );
        const formatted = await ok(
          await h.call("PATCH", `/api/admin/authors/${author.id}`, {
            bioFormat: "markdown",
          }),
        );
        assert.equal(formatted.bioFormat, "markdown");
      },
    );

    await t.test(
      "PATCH /api/admin/topics/{id} with only descriptionFormat",
      async () => {
        const topic = await ok(
          await h.call("POST", "/api/admin/topics", {
            name: `Links ${h.suffix}`,
            slug: `links-${h.suffix}`,
            description: words,
          }),
          201,
        );
        h.made.topics.push(topic.id);
        assert.equal(topic.description, words, "plain words are allowed");
        await refused(
          await h.call("PATCH", `/api/admin/topics/${topic.id}`, {
            descriptionFormat: "markdown",
          }),
          unsafe,
        );
      },
    );
  } finally {
    await h.cleanup();
  }
});
