/*
 * Agent-written section tests (PRD 57) against a real database: an agent
 * reads a page's sections with get_page_text and drafts a split test with
 * propose_section_test, which is off until an admin turns it on, refuses
 * keys and links it shouldn't touch, queues in Approval mode and never
 * starts the test. An editor tab that loaded the page before the agent's
 * draft can't save over it.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";

type Tree = Record<
  string,
  {
    type: { resolvedName: string };
    props: Record<string, unknown>;
    custom?: Record<string, unknown>;
    nodes: string[];
    linkedNodes: Record<string, string>;
  }
>;

test("agents draft section tests through get_page_text and propose_section_test", {
  skip: !process.env.TEST_DATABASE_URL,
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
  const pageIds: string[] = [];
  const tool = "propose_section_test";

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

  try {
    const response = await auth.api.signUpEmail({
      body: {
        email: `tests-admin-${suffix}@example.com`,
        name: "Tests admin",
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
      .set({ role: "admin" })
      .where(eq(schema.user.id, signedUp.user.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, signedUp.user.id));
    const run = async (name: string, input: unknown) => {
      const reply = await call("POST", `/api/agent/tools/${name}`, cookie, {
        input,
      });
      return { status: reply.status, body: await reply.json() };
    };
    const setMode = (mode: string) =>
      call("PATCH", `/api/admin/agent-tools/${tool}`, cookie, { mode }).then(
        (reply) => ok(reply),
      );

    // A published page whose hero has a link in its text.
    async function publishedPage(slug: string) {
      const page = await ok(
        await call("POST", "/api/admin/pages", cookie, {
          title: "Pricing",
          slug,
        }),
        201,
      );
      pageIds.push(page.id);
      const content = structuredClone(page.content);
      content.intro.props.text = "Compare [the plans](/pricing) side by side.";
      await ok(
        await call("PATCH", `/api/admin/pages/${page.id}`, cookie, {
          content,
        }),
      );
      await ok(
        await call("POST", `/api/admin/pages/${page.id}/publish`, cookie),
      );
      return page.id as string;
    }
    const slug = `tests-${suffix}`;
    const pageId = await publishedPage(slug);

    // Reading: the draft's sections with their text fields.
    const read = await run("get_page_text", { path: `/${slug}` });
    assert.equal(read.status, 200, JSON.stringify(read.body));
    const { sections } = read.body.result;
    assert.equal(sections.length, 1);
    assert.equal(sections[0].sectionId, "hero");
    assert.deepEqual(
      sections[0].fields.map((field: { key: string }) => field.key),
      ["heading:text", "intro:text", "cta:label"],
    );

    const propose = (id: string, variants: unknown) =>
      run(tool, { pageId: id, sectionId: "hero", variants });
    const twoVariants = [
      {
        name: "Price first",
        fields: [{ key: "heading:text", text: "Plans from $0" }],
      },
      {
        name: "Side by side",
        fields: [
          {
            key: "intro:text",
            text: "See [the plans](/pricing) next to each other.",
          },
          { key: "cta:label", text: "Compare plans" },
        ],
      },
    ];

    // Off until an admin turns it on.
    assert.equal((await propose(pageId, twoVariants)).status, 404);
    await setMode("on");
    // Keys that aren't text in the section, and moved links, are refused.
    const unknown = await propose(pageId, [
      { name: "B", fields: [{ key: "cta:href", text: "/evil" }] },
    ]);
    assert.equal(unknown.status, 400);
    assert.match(unknown.body.error.message, /cta:href/);
    const relinked = await propose(pageId, [
      {
        name: "B",
        fields: [{ key: "intro:text", text: "See [it](/elsewhere) now." }],
      },
    ]);
    assert.equal(relinked.status, 400);
    assert.match(relinked.body.error.message, /link addresses/);
    const listed = async () =>
      (await ok(await call("GET", "/api/admin/experiments", cookie)))
        .experiments as { id: string; pageId: string }[];
    assert.equal(
      (await listed()).filter((item) => item.pageId === pageId).length,
      0,
    );

    // An editor tab has the page open while the agent works.
    const opened = await ok(
      await call("GET", `/api/admin/pages/${pageId}`, cookie),
    );

    // A good call drafts a block test with one arm per variant.
    const drafted = await propose(pageId, twoVariants);
    assert.equal(drafted.status, 200, JSON.stringify(drafted.body));
    const result = drafted.body.result;
    assert.equal(result.experiment.status, "draft");
    assert.equal(result.editor, `/admin/pages/${pageId}/edit`);
    assert.equal(result.results, `/admin/experiments/${result.experiment.id}`);
    const experiment = await ok(
      await call(
        "GET",
        `/api/admin/experiments/${result.experiment.id}`,
        cookie,
      ),
    );
    assert.equal(experiment.kind, "block");
    assert.equal(experiment.status, "draft");
    assert.equal(experiment.startedAt, null);
    assert.deepEqual(
      experiment.variants.map((variant: { name: string }) => variant.name),
      ["Control", "Price first", "Side by side"],
    );
    // The page's draft holds the split test; visitors still get the
    // published page.
    const page = await ok(
      await call("GET", `/api/admin/pages/${pageId}`, cookie),
    );
    const tree = page.content as Tree;
    const [splitId, split] =
      Object.entries(tree).find(
        ([, node]) => node.type.resolvedName === "SplitTest",
      ) ?? [];
    assert.ok(splitId && split);
    assert.equal(split.props.experimentId, experiment.id);
    assert.deepEqual(split.custom, { section: "hero" });
    assert.deepEqual(tree.ROOT?.nodes, [splitId]);
    const texts = (slot: string) => {
      const arm = tree[split.linkedNodes[slot] as string];
      const section = tree[arm?.nodes[0] as string];
      return section?.nodes.map((id) => tree[id]?.props);
    };
    assert.equal(texts("arm-a")?.[0]?.text, "Pricing");
    assert.equal(texts("arm-b")?.[0]?.text, "Plans from $0");
    assert.deepEqual(texts("arm-c")?.[2], {
      label: "Compare plans",
      href: "/sign-up",
      variant: texts("arm-a")?.[2]?.variant,
    });
    assert.equal(page.hasUnpublishedChanges, true);
    const visitors = await ok(
      await call("GET", `/api/pages?path=${encodeURIComponent(`/${slug}`)}`),
    );
    assert.equal(visitors.page.content.heading.props.text, "Pricing");
    assert.ok(
      !Object.values(visitors.page.content as Tree).some(
        (node) => node.type.resolvedName === "SplitTest",
      ),
    );
    // A section already in a test can't take another.
    assert.equal((await propose(pageId, twoVariants)).status, 404);

    // The agent's save moved the draft on, so the open tab's stale tree is
    // refused instead of silently dropping the test.
    assert.notEqual(page.updatedAt, opened.updatedAt);
    const stale = await call("PATCH", `/api/admin/pages/${pageId}`, cookie, {
      content: opened.content,
      baseUpdatedAt: opened.updatedAt,
    });
    assert.equal(stale.status, 409);
    assert.equal((await stale.json()).error.code, "CONFLICT");
    const kept = await ok(
      await call("GET", `/api/admin/pages/${pageId}`, cookie),
    );
    assert.ok(kept.content[splitId]);
    assert.equal(kept.updatedAt, page.updatedAt);
    // Saving on top of the draft as it is now goes through.
    const current = await ok(
      await call("PATCH", `/api/admin/pages/${pageId}`, cookie, {
        title: "Pricing plans",
        baseUpdatedAt: kept.updatedAt,
      }),
    );
    assert.ok(current.content[splitId]);
    // A base alone is nothing to change.
    assert.equal(
      (
        await call("PATCH", `/api/admin/pages/${pageId}`, cookie, {
          baseUpdatedAt: current.updatedAt,
        })
      ).status,
      400,
    );
    // Clients that don't send a base save as before.
    await ok(
      await call("PATCH", `/api/admin/pages/${pageId}`, cookie, {
        title: "Pricing",
      }),
    );

    // In Approval mode the call waits as a proposal; nothing is created
    // until an admin approves it, and then it runs as them.
    const other = await publishedPage(`tests-b-${suffix}`);
    await setMode("approval");
    const queued = await propose(other, twoVariants);
    assert.equal(queued.status, 200, JSON.stringify(queued.body));
    assert.equal(queued.body.result.status, "pending");
    assert.equal(
      (await listed()).filter((item) => item.pageId === other).length,
      0,
    );
    const untouched = await ok(
      await call("GET", `/api/admin/pages/${other}`, cookie),
    );
    assert.ok(untouched.content.hero);
    const approved = await ok(
      await call(
        "POST",
        `/api/admin/agent-tools/proposals/${queued.body.result.proposalId}/approve`,
        cookie,
      ),
    );
    assert.equal(approved.status, "approved", JSON.stringify(approved));
    const created = (await listed()).filter((item) => item.pageId === other);
    assert.equal(created.length, 1);
    const later = await ok(
      await call("GET", `/api/admin/experiments/${created[0]?.id}`, cookie),
    );
    assert.equal(later.status, "draft");
  } finally {
    await db
      .delete(schema.agentToolSettings)
      .where(eq(schema.agentToolSettings.name, tool));
    if (pageIds.length) {
      await db
        .delete(schema.experiments)
        .where(inArray(schema.experiments.pageId, pageIds));
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    }
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
