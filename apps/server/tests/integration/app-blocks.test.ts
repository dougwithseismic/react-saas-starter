/*
 * Page-editor blocks registered in code (PRD 105, part C2) against a real
 * database: a page saves one whose props fit its schema and is refused one
 * that doesn't, a block removed from code keeps its pages saving, Admin →
 * Developers lists each block with the pages holding it, and agents find
 * the blocks in list_blocks and import a page with one.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  type AppBlockSummary,
  appBlockInitial,
  appBlockName,
  appBlocks,
  type DevelopersOverview,
  type PageContent,
  starterPageContent,
} from "@repo/contracts";
import { createDatabase, eq, inArray, like, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";

test("pages hold blocks from code, checked against their props", {
  skip: !process.env.TEST_DATABASE_URL,
  timeout: 120_000,
}, async () => {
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
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const slugPrefix = `blocks-${suffix}`;
  const quote = appBlocks.find((block) => block.name === "app_quote");
  assert.ok(quote);
  const gone = `app_gone_${suffix}`;

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
  ) {
    return app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return response.json();
  }
  async function signUp(name: string, role: "admin" | "viewer") {
    const response = await auth.api.signUpEmail({
      body: {
        email: `tests-${name}-${suffix}@example.com`,
        name,
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    const signedUp = await response.json();
    users.push(signedUp.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    await db
      .update(schema.user)
      .set({ role })
      .where(eq(schema.user.id, signedUp.user.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, signedUp.user.id));
    return { id: signedUp.user.id as string, cookie };
  }
  /** A page's content with one block layer holding these props. */
  const holding = (props: Record<string, unknown>): PageContent => {
    const content = starterPageContent("Blocks");
    content.block = {
      type: { resolvedName: appBlockName },
      isCanvas: false,
      props,
      displayName: appBlockName,
      custom: {},
      hidden: false,
      nodes: [],
      linkedNodes: {},
      parent: "ROOT",
    };
    content.ROOT?.nodes.push("block");
    return content;
  };

  try {
    const admin = await signUp("admin", "admin");
    const viewer = await signUp("viewer", "viewer");
    const cookie = admin.cookie;
    const make = async (slug: string, title: string) =>
      (await ok(
        await call("POST", "/api/admin/pages", cookie, {
          title,
          slug: `${slugPrefix}/${slug}`,
        }),
        201,
      )) as { id: string };
    const save = (id: string, props: Record<string, unknown>) =>
      call("PATCH", `/api/admin/pages/${id}`, cookie, {
        content: holding(props),
      });

    // What Insert adds saves as it is, and publishes.
    const live = await make("live", "Customers");
    await ok(
      await save(live.id, {
        block: "app_quote",
        props: appBlockInitial(quote),
      }),
    );
    await ok(await call("POST", `/api/admin/pages/${live.id}/publish`, cookie));
    const saved = (await ok(
      await call("GET", `/api/admin/pages/${live.id}`, cookie),
    )) as { content: PageContent };
    assert.deepEqual(saved.content.block?.props, {
      block: "app_quote",
      props: appBlockInitial(quote),
    });

    // Props that don't fit are refused with the block and prop named, and
    // the page keeps what it had.
    const refused = await save(live.id, {
      block: "app_quote",
      props: { ...appBlockInitial(quote), rating: 9 },
    });
    assert.equal(refused.status, 400);
    assert.match(
      await refused.text(),
      /The Quote block's rating: Too big: expected number to be <=5/,
    );
    const unsafe = await save(live.id, {
      block: "app_quote",
      props: { ...appBlockInitial(quote), photo: "javascript:alert(1)" },
    });
    assert.equal(unsafe.status, 400);
    assert.match(await unsafe.text(), /Links must start with https:\/\//);
    const kept = (await ok(
      await call("GET", `/api/admin/pages/${live.id}`, cookie),
    )) as { content: PageContent };
    assert.deepEqual(kept.content.block?.props, saved.content.block?.props);

    // A schema tightened in code after the page saved its block: the live
    // page and the editor still read it (the block draws nothing, and the
    // editor says what to fix), and the next save asks for the fix.
    const stale = holding({
      block: "app_quote",
      props: { ...appBlockInitial(quote), rating: 9 },
    });
    const [row0] = await db
      .select({ published: schema.pages.published })
      .from(schema.pages)
      .where(eq(schema.pages.id, live.id));
    assert.ok(row0?.published);
    await db
      .update(schema.pages)
      .set({ content: stale, published: { ...row0.published, content: stale } })
      .where(eq(schema.pages.id, live.id));
    await ok(
      await call(
        "GET",
        `/api/pages?path=${encodeURIComponent(`/${slugPrefix}/live`)}`,
      ),
    );
    await ok(await call("GET", `/api/admin/pages/${live.id}`, cookie));
    assert.equal(
      (
        await call("PATCH", `/api/admin/pages/${live.id}`, cookie, {
          content: stale,
        })
      ).status,
      400,
    );
    await ok(
      await save(live.id, {
        block: "app_quote",
        props: appBlockInitial(quote),
      }),
    );

    // A block taken out of code leaves its pages saving, props and all.
    const draft = await make("draft", "Old landing page");
    await ok(await save(draft.id, { block: gone, props: { kept: "yes" } }));

    // Admin → Developers lists each block with the pages holding it, drafts
    // and published copies alike, then the ones no longer in code. The demo
    // viewer reads it too: it names pages, never people.
    for (const as of [cookie, viewer.cookie]) {
      const overview = (await ok(
        await call("GET", "/api/admin/developers/hooks", as),
      )) as DevelopersOverview;
      const listed = overview.blocks.find(
        (block) => block.name === "app_quote",
      ) as AppBlockSummary;
      assert.equal(listed.title, "Quote");
      assert.equal(listed.inCode, true);
      assert.deepEqual(
        listed.props.map((prop) => [prop.key, prop.kind]),
        [
          ["quote", "multiline"],
          ["name", "text"],
          ["role", "text"],
          ["photo", "image"],
          ["tone", "choice"],
          ["rating", "number"],
        ],
      );
      assert.deepEqual(
        listed.pages.filter((page) => page.id === live.id),
        [{ id: live.id, title: "Customers", path: `/${slugPrefix}/live` }],
      );
      assert.ok(listed.pageCount >= 1);
      const missing = overview.blocks.find((block) => block.name === gone);
      assert.deepEqual(missing, {
        name: gone,
        title: gone,
        description: "",
        props: [],
        inCode: false,
        pages: [
          {
            id: draft.id,
            title: "Old landing page",
            path: `/${slugPrefix}/draft`,
          },
        ],
        pageCount: 1,
      });
      // Blocks in code come first.
      assert.ok(
        overview.blocks.findIndex((block) => block.name === "app_quote") <
          overview.blocks.findIndex((block) => block.name === gone),
      );
    }

    // Agents find the block, its props as JSON Schema and an example.
    const run = async (name: string, input: unknown) => {
      const reply = await call("POST", `/api/agent/tools/${name}`, cookie, {
        input,
      });
      return { status: reply.status, body: await reply.json() };
    };
    const catalogue = await run("list_blocks", {});
    assert.equal(catalogue.status, 200, JSON.stringify(catalogue.body));
    const forAgents = (
      catalogue.body.result.blocks as {
        name: string;
        about: string;
        props: { properties: Record<string, unknown> };
        example: unknown;
      }[]
    ).find((block) => block.name === "app_quote");
    assert.ok(forAgents);
    assert.equal(forAgents.about, quote.description);
    assert.deepEqual(Object.keys(forAgents.props.properties), [
      "quote",
      "name",
      "role",
      "photo",
      "tone",
      "rating",
    ]);
    assert.deepEqual(forAgents.example, appBlockInitial(quote));

    // And import a page holding one, checked against its props.
    await ok(
      await call("PATCH", "/api/admin/agent-tools/import_page", cookie, {
        mode: "on",
      }),
    );
    const page = {
      sourceUrl: `https://old-${suffix}.example/customers`,
      title: "What customers say",
      slug: `${slugPrefix}/imported`,
      description: "Quotes.",
      sections: [
        {
          block: "app_quote",
          props: { quote: "It just works.", name: "Sam" },
        },
      ],
    };
    const wrong = await run("import_page", {
      ...page,
      sections: [{ block: "app_quote", props: { quote: "Hi", rating: 7 } }],
    });
    assert.equal(wrong.status, 400, JSON.stringify(wrong.body));
    const imported = await run("import_page", page);
    assert.equal(imported.status, 200, JSON.stringify(imported.body));
    const [row] = await db
      .select({ content: schema.pages.content })
      .from(schema.pages)
      .where(eq(schema.pages.slug, `${slugPrefix}/imported`));
    const layers = Object.values((row?.content ?? {}) as PageContent).filter(
      (node) => node.type.resolvedName === appBlockName,
    );
    assert.deepEqual(
      layers.map((node) => node.props),
      [
        {
          block: "app_quote",
          props: {
            quote: "It just works.",
            name: "Sam",
            role: "",
            photo: "",
            tone: "light",
            rating: 5,
          },
        },
      ],
    );
  } finally {
    await db
      .delete(schema.pages)
      .where(like(schema.pages.slug, `${slugPrefix}%`));
    await db
      .delete(schema.agentToolSettings)
      .where(eq(schema.agentToolSettings.name, "import_page"));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
