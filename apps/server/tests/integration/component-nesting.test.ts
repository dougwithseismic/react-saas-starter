import assert from "node:assert/strict";
import test from "node:test";
import type {
  ComponentDeleted,
  ComponentList,
  PageContent,
  SiteComponent,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";

// Components inside components (PRD 78, part B2): a main's layers may hold
// other components' instances, never one that holds it (through any chain,
// its published copy's too), never more than five deep, and never as the
// main itself. Visitors get them expanded all the way down; a delete
// detaches its instances inside the components that hold it, in their
// drafts and published copies.
test("components nest without cycles, and expand all the way down", {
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
  const componentIds: string[] = [];
  const boardIds: string[] = [];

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
  async function ok<T = unknown>(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return (await response.json()) as T;
  }
  async function refused(response: Response, status: number) {
    assert.equal(response.status, status, await response.clone().text());
    return ((await response.json()) as { error: { message: string } }).error
      .message;
  }
  const node = (
    resolvedName: string,
    props: Record<string, unknown>,
    parent: string | null,
    nodes: string[] = [],
  ) => ({
    type: { resolvedName },
    isCanvas: nodes.length > 0 || resolvedName === "Page",
    props,
    displayName: resolvedName,
    custom: {},
    hidden: false,
    nodes,
    linkedNodes: {},
    parent,
  });
  const instanceOf = (component: string, parent: string) =>
    node(
      "ComponentInstance",
      { component, variant: null, values: {}, overrides: [] },
      parent,
    );
  const cardTree = () => ({
    ROOT: node("Page", {}, null, ["card"]),
    card: node("Stack", {}, "ROOT", ["title"]),
    title: node("Text", { text: "Starter", tag: "h3" }, "card"),
  });
  /** A main that's a stack holding an instance of each of `holds`. */
  const holding = (...holds: string[]) => ({
    ROOT: node("Page", {}, null, ["box"]),
    box: node(
      "Stack",
      {},
      "ROOT",
      holds.map((_, index) => `in${index}`),
    ),
    ...Object.fromEntries(
      holds.map((id, index) => [`in${index}`, instanceOf(id, "box")]),
    ),
  });
  const isInstance = (layer: { type: { resolvedName: string } } | undefined) =>
    layer?.type.resolvedName === "ComponentInstance";
  const instancesIn = (
    tree: Record<string, { type: { resolvedName: string } }>,
  ) => Object.values(tree).filter(isInstance).length;

  try {
    const signup = await auth.api.signUpEmail({
      body: {
        email: `component-nesting-${suffix}@example.com`,
        name: "component-nesting",
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(signup.status, 200, await signup.clone().text());
    const adminId = (await signup.json()).user.id as string;
    users.push(adminId);
    const cookie = signup.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, adminId));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, adminId));

    const create = (name: string, tree: unknown) =>
      call("POST", "/api/admin/components", cookie, {
        name: `${name} ${suffix}`,
        tree,
      });
    const make = async (name: string, tree: unknown = cardTree()) => {
      const made = await ok<SiteComponent>(await create(name, tree), 201);
      componentIds.push(made.id);
      return made;
    };
    const patch = (id: string, body: unknown) =>
      call("PATCH", `/api/admin/components/${id}`, cookie, body);
    const listed = async (id: string) => {
      const list = await ok<ComponentList>(
        await call("GET", "/api/admin/components", cookie),
      );
      const found = list.components.find((each) => each.id === id);
      assert.ok(found, id);
      return found;
    };
    const stored = async (id: string) => {
      const [row] = await db
        .select()
        .from(schema.siteComponents)
        .where(eq(schema.siteComponents.id, id));
      assert.ok(row);
      return row as typeof row & {
        draft: { tree: Record<string, { type: { resolvedName: string } }> };
        published: {
          tree: Record<string, { type: { resolvedName: string } }>;
        } | null;
      };
    };

    // A button inside a hero: made with it, and listed as inside it.
    const button = await make("Button");
    const hero = await make("Hero", holding(button.id));
    assert.equal(instancesIn(hero.tree), 1);
    assert.deepEqual((await listed(button.id)).inside, [
      { id: hero.id, name: hero.name, instances: 1, live: false },
    ]);
    assert.deepEqual((await listed(hero.id)).inside, []);

    // Never inside itself, never holding what holds it, never as the main.
    assert.match(
      await refused(await patch(hero.id, { tree: holding(hero.id) }), 400),
      /can't hold itself/,
    );
    assert.match(
      await refused(await patch(button.id, { tree: holding(hero.id) }), 400),
      new RegExp(`${hero.name} holds ${button.name}, so`),
    );
    assert.match(
      await refused(
        await create("Bare", {
          ROOT: node("Page", {}, null, ["inst"]),
          inst: instanceOf(button.id, "ROOT"),
        }),
        400,
      ),
      /main can't be another component/,
    );
    // A component that isn't there can't be held either.
    assert.equal(
      (await create("Ghost", holding(crypto.randomUUID()))).status,
      409,
    );

    // Its published copy counts: the hero's draft lets the button go, but
    // what's live still holds it, so the button still can't hold the hero.
    await ok(
      await call("POST", `/api/admin/components/${hero.id}/publish`, cookie),
    );
    await ok(await patch(hero.id, { tree: cardTree() }));
    assert.deepEqual((await listed(button.id)).inside, [
      { id: hero.id, name: hero.name, instances: 0, live: true },
    ]);
    assert.match(
      await refused(await patch(button.id, { tree: holding(hero.id) }), 400),
      /holds/,
    );
    await ok(await patch(hero.id, { tree: holding(button.id) }));

    // Five deep at most: d1 inside d2 … inside d5, and a sixth is refused,
    // made or saved.
    let below = await make("Deep 1");
    for (let level = 2; level <= 5; level += 1)
      below = await make(`Deep ${level}`, holding(below.id));
    assert.match(
      await refused(await create("Deep 6", holding(below.id)), 400),
      /5 deep at most.*would make 6/,
    );
    const side = await make("Side", {
      ...cardTree(),
      title: node("Text", { text: "Side", tag: "h3" }, "card"),
    });
    assert.match(
      await refused(await patch(side.id, { tree: holding(below.id) }), 400),
      /5 deep at most/,
    );

    // A variant can't swap which component a layer inside is an instance
    // of: kept like any override, it's refused where it's drawn (below).
    await ok(
      await patch(hero.id, {
        variants: [
          {
            id: "v1",
            name: "Other",
            draft: true,
            overrides: [{ layer: "in0", prop: "component", value: side.id }],
          },
        ],
      }),
    );

    // Visitors: a page with the hero (its variant), published with it, the
    // button never published: the hero shows without it. Once it is, it's
    // drawn inside, all as plain layers, and never swapped for the side.
    const slug = `nesting-${suffix}`;
    const page = await ok<{ id: string }>(
      await call("POST", "/api/admin/pages", cookie, {
        title: "Nesting",
        slug,
      }),
      201,
    );
    pageIds.push(page.id);
    await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, cookie, {
        content: {
          ROOT: node("Page", {}, null, ["inst"]),
          inst: {
            ...instanceOf(hero.id, "ROOT"),
            props: {
              component: hero.id,
              variant: "v1",
              values: {},
              overrides: [],
            },
          },
        },
      }),
    );
    // One only inside a component on it is on it too.
    await ok(
      await call("POST", `/api/admin/pages/${page.id}/publish`, cookie, {
        components: [hero.id],
      }),
    );
    const live = async () =>
      (
        await ok<{ page: { content: PageContent } }>(
          await call("GET", `/api/pages?path=/${slug}`),
        )
      ).page.content;
    let shown = await live();
    assert.equal(shown.inst?.type.resolvedName, "Stack");
    assert.deepEqual(shown.inst?.nodes, []);
    assert.equal(instancesIn(shown), 0);
    await ok(
      await call("POST", `/api/admin/components/${button.id}/publish`, cookie),
    );
    shown = await live();
    assert.deepEqual(shown.inst?.nodes, ["inst--in0"]);
    assert.equal(shown["inst--in0"]?.type.resolvedName, "Stack");
    assert.deepEqual(shown["inst--in0"]?.nodes, ["inst--in0--title"]);
    assert.equal(shown["inst--in0--title"]?.props.text, "Starter");
    assert.equal(instancesIn(shown), 0);

    // Publish (PRD 112) readies the draft variants an instance inside a
    // component going with it shows, as it does a page's.
    const chip = await make("Chip");
    await ok(
      await patch(chip.id, {
        variants: [
          {
            id: "ghost",
            name: "Ghost",
            draft: true,
            overrides: [{ layer: "title", prop: "text", value: "Ghost" }],
          },
        ],
      }),
    );
    const tile = await make("Tile", {
      ...holding(chip.id),
      in0: {
        ...instanceOf(chip.id, "box"),
        props: {
          component: chip.id,
          variant: "ghost",
          values: {},
          overrides: [],
        },
      },
    });
    const shipped = await ok<{ board: { id: string } }>(
      await call("POST", "/api/admin/design/ship/publish", cookie, {
        changes: [`component:${tile.id}`, `component:${chip.id}`],
      }),
    );
    boardIds.push(shipped.board.id);
    assert.equal(
      (await listed(chip.id)).variants.find((each) => each.id === "ghost")
        ?.draft,
      false,
    );

    // Deleting the button detaches it inside the hero, its draft and
    // published copy alike, and the live page looks just the same.
    const before = await live();
    const deleted = await ok<ComponentDeleted>(
      await call("DELETE", `/api/admin/components/${button.id}`, cookie),
    );
    assert.deepEqual(deleted.inside, [{ id: hero.id, name: hero.name }]);
    assert.equal(deleted.instances, 0, "no page held it directly");
    const heroNow = await stored(hero.id);
    assert.equal(instancesIn(heroNow.draft.tree), 0);
    assert.equal(instancesIn(heroNow.published?.tree ?? {}), 0);
    assert.equal(heroNow.draft.tree.in0?.type.resolvedName, "Stack");
    assert.deepEqual(await live(), before);
  } finally {
    if (boardIds.length)
      await db
        .delete(schema.reviewBoards)
        .where(inArray(schema.reviewBoards.id, boardIds));
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (componentIds.length)
      await db
        .delete(schema.siteComponents)
        .where(inArray(schema.siteComponents.id, componentIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
