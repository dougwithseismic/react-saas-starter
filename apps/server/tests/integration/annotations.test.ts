import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type {
  Annotation,
  AnnotationFixResult,
  AnnotationList,
  ComparePageSideData,
  DesignManifest,
  Inbox,
  SiteComponent,
} from "@repo/contracts";
import { and, createDatabase, desc, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { testIp } from "./client-ip.js";

// Annotate (PRD 111, part A), against a database: admins pin notes on
// components, send them to their agent as design tasks (PRD 109), and
// resolve them once the agent's work is ready to review in compare. The
// agent reads, replies and marks a note fixed; it can't resolve or delete
// one. Members and signed-out callers are refused everywhere, the
// read-only account can only look.

const manifest: DesignManifest = {
  version: 1,
  generatedAt: "2026-12-03T08:00:00.000Z",
  records: [
    {
      id: "ui:Button",
      kind: "ui",
      name: "Button",
      code: "Button",
      group: "Button",
      file: "packages/ui/src/components/button.tsx",
      line: 49,
      props: [{ name: "variant", type: '"primary" | "ghost"', optional: true }],
      moreProps: 0,
      renders: [],
      uses: 174,
    },
    {
      id: "block:PricingPlans",
      kind: "block",
      name: "Pricing plans",
      code: "PricingPlans",
      group: "Pricing",
      file: "apps/web/src/features/site/blocks/pricing-plans.tsx",
      line: 12,
      props: [],
      moreProps: 0,
      renders: [],
      uses: 3,
    },
  ],
};

test("annotations: pinned on components, sent to the agent, reviewed in compare and resolved by a person", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const mediaDir = mkdtempSync(join(tmpdir(), "annotations-media-"));
  const manifestDir = mkdtempSync(join(tmpdir(), "annotations-manifest-"));
  const manifestFile = join(manifestDir, "design-manifest.json");
  writeFileSync(manifestFile, JSON.stringify(manifest));
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    MEDIA_DIR: mediaDir,
    DESIGN_MANIFEST: manifestFile,
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const analytics = { capture() {}, identify() {}, async shutdown() {} };
  const auth = createAuth(db, env, analytics);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const ip = testIp();
  const users: string[] = [];
  const componentIds: string[] = [];
  const noteIds: string[] = [];
  const taskIds: string[] = [];
  const writers = [
    "reply_to_annotation",
    "mark_annotation_fixed",
    "save_component_variants",
  ];

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) {
    return app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        [CLIENT_IP_HEADER]: ip,
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function signup(name: string, role?: "admin" | "viewer") {
    const response = await auth.api.signUpEmail({
      body: {
        email: `${name}-${suffix}@example.com`,
        name,
        password: "correct-horse-battery-staple",
      },
      asResponse: true,
    });
    assert.equal(response.status, 200, await response.clone().text());
    const result = await response.json();
    users.push(result.user.id);
    if (role) {
      await db
        .update(schema.user)
        .set({ role })
        .where(eq(schema.user.id, result.user.id));
      await db
        .update(schema.session)
        .set({ passkeyVerifiedAt: new Date() })
        .where(eq(schema.session.userId, result.user.id));
    }
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, id: result.user.id as string, name };
  }
  async function ok<T = unknown>(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return (await response.json()) as T;
  }
  async function lastAudit(action: string, targetId?: string) {
    const [row] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, action),
          targetId ? eq(schema.auditLog.targetId, targetId) : undefined,
        ),
      )
      .orderBy(desc(schema.auditLog.createdAt))
      .limit(1);
    return row;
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
  const pin = (width: number, name = "Button") => ({
    state: null,
    width,
    theme: "light",
    element: { name, path: "0.1" },
    x: 0.5,
    y: 0.25,
    frameX: 120,
    frameY: 48,
    view: "workshop",
  });

  try {
    const admin = await signup("annotations-admin", "admin");
    const other = await signup("annotations-other", "admin");
    const viewer = await signup("annotations-viewer", "viewer");
    const member = await signup("annotations-member");
    const run = async (tool: string, input: unknown, as?: string) => {
      const reply = await call("POST", `/api/agent/tools/${tool}`, as, {
        input,
      });
      return {
        status: reply.status,
        // biome-ignore lint/suspicious/noExplicitAny: a tool's result, read in asserts
        body: (await reply.json()) as any,
      };
    };

    // A pricing card: a title and a Buy button.
    const card = await ok<SiteComponent>(
      await call("POST", "/api/admin/components", admin.cookie, {
        name: `Pricing card ${suffix}`,
        tree: {
          ROOT: node("Page", {}, null, ["card"]),
          card: node("Stack", {}, "ROOT", ["title", "cta"]),
          title: node("Text", { text: "Starter", tag: "h3" }, "card"),
          cta: node(
            "Button",
            { label: "Buy", href: "/buy", variant: "dark" },
            "card",
          ),
        },
      }),
      201,
    );
    componentIds.push(card.id);
    const target = `component:${card.id}`;
    const listPath = `/api/admin/design/annotations?component=${encodeURIComponent(target)}`;

    // Signed out is asked to sign in and a member refused on every route;
    // the read-only account reads but can't write.
    const id0 = crypto.randomUUID();
    const routes = [
      ["GET", "/api/admin/design/annotations"],
      ["POST", "/api/admin/design/annotations"],
      ["POST", "/api/admin/design/annotations/read"],
      ["POST", "/api/admin/design/annotations/fix"],
      ["POST", `/api/admin/design/annotations/${id0}/replies`],
      ["PATCH", `/api/admin/design/annotations/${id0}/comments/${id0}`],
      ["DELETE", `/api/admin/design/annotations/${id0}/comments/${id0}`],
      ["POST", `/api/admin/design/annotations/${id0}/resolve`],
      ["POST", `/api/admin/design/annotations/${id0}/reopen`],
      ["GET", "/api/admin/design/inbox"],
      ["GET", `/api/admin/compare/components/${card.id}/main`],
    ] as const;
    for (const [method, path] of routes) {
      const body = method === "GET" ? undefined : {};
      assert.equal(
        (await call(method, path, undefined, body)).status,
        401,
        `${method} ${path}`,
      );
      assert.equal(
        (await call(method, path, member.cookie, body)).status,
        403,
        `${method} ${path}`,
      );
      assert.equal(
        (await call(method, path, viewer.cookie, body)).status,
        method === "GET" ? 200 : 403,
        `${method} ${path} as the viewer`,
      );
    }

    // Refused before anything's kept: a variant on a code component, a
    // component that isn't there, a pin out of range, fields it doesn't
    // take, an empty note.
    const refused: [unknown, number][] = [
      [
        { component: "ui:Button", variant: "v1", pin: pin(390), body: "x" },
        400,
      ],
      [{ component: "ui:Nope", pin: pin(390), body: "x" }, 404],
      [{ component: "component:nope", pin: pin(390), body: "x" }, 404],
      [{ component: target, pin: { ...pin(390), width: 100 }, body: "x" }, 400],
      [{ component: target, pin: pin(390), body: "x", resolved: true }, 400],
      [
        { component: target, pin: { ...pin(390), html: "<b>" }, body: "x" },
        400,
      ],
      [{ component: target, pin: pin(390), body: "   " }, 400],
      [{ component: "javascript:alert(1)", pin: pin(390), body: "x" }, 400],
      // An element or state is named as the app names one, never in a
      // person's words: everyone who can see the note reads them whole.
      ...[
        "Margot Quillfeather",
        "Ask margot@fernmail.example",
        "Call 07700 900461",
      ].map((name): [unknown, number] => [
        { component: target, pin: pin(390, name), body: "x" },
        400,
      ]),
      ...["Ask Margot", "07700900461", "margot07700900461"].map(
        (state): [unknown, number] => [
          { component: target, pin: { ...pin(390), state }, body: "x" },
          400,
        ],
      ),
    ];
    for (const [body, status] of refused)
      assert.equal(
        (
          await call(
            "POST",
            "/api/admin/design/annotations",
            admin.cookie,
            body,
          )
        ).status,
        status,
        JSON.stringify(body),
      );

    // A note on the card's button at 390px: under the card, with the width
    // and state it was pinned at.
    const first = await ok<Annotation>(
      await call("POST", "/api/admin/design/annotations", admin.cookie, {
        component: target,
        pin: pin(390),
        body: "The button needs more contrast",
      }),
      201,
    );
    noteIds.push(first.id);
    assert.equal(first.component, target);
    assert.equal(first.componentName, card.name);
    assert.equal(first.status, "open");
    assert.equal(first.pin.width, 390);
    assert.equal(first.pin.state, null);
    assert.equal(first.pin.element.name, "Button");
    assert.equal(first.comments[0]?.author?.id, admin.id);
    assert.equal(first.unread, false);
    const added = await lastAudit("annotation.added", first.id);
    assert.ok(added);
    assert.equal(added.targetLabel, `Button in ${card.name}`);

    // One that mentions another admin, and one on a code component.
    const second = await ok<Annotation>(
      await call("POST", "/api/admin/design/annotations", admin.cookie, {
        component: target,
        pin: { ...pin(1280, "Heading"), state: "Hover" },
        body: `<@${other.id}> the title wraps here`,
      }),
      201,
    );
    noteIds.push(second.id);
    const third = await ok<Annotation>(
      await call("POST", "/api/admin/design/annotations", admin.cookie, {
        component: "ui:Button",
        pin: { ...pin(768), state: "Disabled", theme: "dark" },
        body: "Disabled reads as enabled in dark",
      }),
      201,
    );
    noteIds.push(third.id);
    assert.equal(third.componentName, "Button");

    const listed = await ok<AnnotationList>(
      await call("GET", listPath, admin.cookie),
    );
    assert.deepEqual(
      listed.annotations.map((note) => note.id).sort(),
      [first.id, second.id].sort(),
    );
    assert.deepEqual(listed.counts, { open: 2, resolved: 0 });
    // Notes aren't page comments: no page lists them.
    const [pageThreads] = await db
      .select({ id: schema.pageCommentThreads.id })
      .from(schema.pageCommentThreads)
      .where(
        and(
          inArray(schema.pageCommentThreads.id, noteIds),
          eq(schema.pageCommentThreads.pageId, "anything"),
        ),
      );
    assert.equal(pageThreads, undefined);

    // The mentioned admin's inbox lists it, saying where and never who.
    const theirs = await ok<Inbox>(
      await call("GET", "/api/admin/design/inbox", other.cookie),
    );
    const mention = theirs.items.find((item) => item.id === second.id);
    assert.equal(mention?.kind, "mention");
    assert.equal(mention?.title, `${card.name} in Design`);
    assert.match(mention?.href ?? "", /panel=notes/);
    assert.ok(theirs.mentions >= 1);
    const inboxText = JSON.stringify(theirs);
    assert.ok(!inboxText.includes(admin.name));
    assert.ok(!inboxText.includes("@example.com"));
    // Reading it clears it.
    await call("POST", "/api/admin/design/annotations/read", other.cookie, {
      threads: [{ id: second.id, seen: second.lastActivityAt }],
    }).then((response) => assert.equal(response.status, 204));
    const read = await ok<Inbox>(
      await call("GET", "/api/admin/design/inbox", other.cookie),
    );
    assert.equal(
      read.items.some((item) => item.id === second.id),
      false,
    );
    assert.equal(
      (
        await ok<Inbox>(
          await call("GET", "/api/admin/design/inbox", viewer.cookie),
        )
      ).mentions,
      0,
    );

    // Fix all: a design task per note, each with its note's text, its
    // component, and the state and width it was pinned at.
    const fixed = await ok<AnnotationFixResult>(
      await call("POST", "/api/admin/design/annotations/fix", admin.cookie, {
        ids: [first.id, second.id, third.id],
      }),
    );
    assert.equal(fixed.tasks, 3);
    assert.ok(fixed.annotations.every((note) => note.status === "waiting"));
    for (const note of fixed.annotations) taskIds.push(note.task?.id ?? "");
    assert.ok(await lastAudit("annotation.fix_requested"));
    // Already with the agent: none made again.
    assert.equal(
      (
        await ok<AnnotationFixResult>(
          await call(
            "POST",
            "/api/admin/design/annotations/fix",
            admin.cookie,
            {
              ids: [first.id],
            },
          ),
        )
      ).tasks,
      0,
    );
    assert.equal(
      (
        await call("POST", "/api/admin/design/annotations/fix", admin.cookie, {
          ids: [crypto.randomUUID()],
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await call("POST", "/api/admin/design/annotations/fix", admin.cookie, {
          ids: Array.from({ length: 21 }, () => crypto.randomUUID()),
        })
      ).status,
      400,
    );

    const open = await run("list_design_tasks", {}, admin.cookie);
    assert.equal(open.status, 200, JSON.stringify(open.body));
    const tasks = open.body.result.tasks as {
      id: string;
      target: string;
      preset: string;
      text: string;
      inView: { widths: number[]; state: string | null; theme: string };
      prompt: string;
    }[];
    const taskOf = (note: Annotation) => {
      const id = fixed.annotations.find((each) => each.id === note.id)?.task
        ?.id;
      const found = tasks.find((task) => task.id === id);
      assert.ok(found, `a task for ${note.id}`);
      return found;
    };
    const one = taskOf(first);
    assert.equal(one.target, target);
    assert.equal(one.preset, "fix");
    assert.equal(one.text, "The button needs more contrast");
    assert.deepEqual(one.inView.widths, [390]);
    assert.match(one.prompt, /list_annotations/);
    const two = taskOf(second);
    // A task names nobody: the mention reads "@someone".
    assert.equal(two.text, "@someone the title wraps here");
    assert.equal(two.inView.state, "Hover");
    const three = taskOf(third);
    assert.equal(three.target, "ui:Button");
    assert.deepEqual(three.inView.widths, [768]);
    assert.equal(three.inView.state, "Disabled");
    assert.equal(three.inView.theme, "dark");

    // The agent's tools: list_annotations reads; the writers are off until
    // an admin turns them on. Admins only.
    const forViewer = (
      await ok<{ tools: { name: string }[] }>(
        await call("GET", "/api/agent/tools", viewer.cookie),
      )
    ).tools.map((each) => each.name);
    assert.equal(
      forViewer.some((name) => name.includes("annotation")),
      false,
    );
    const forAdmin = async () =>
      (
        await ok<{ tools: { name: string }[] }>(
          await call("GET", "/api/agent/tools", admin.cookie),
        )
      ).tools
        .map((each) => each.name)
        .filter((name) => name.includes("annotation"))
        .sort();
    // The writers aren't offered while they're off.
    assert.deepEqual(await forAdmin(), ["list_annotations"]);
    const byTask = await run(
      "list_annotations",
      { taskId: one.id },
      admin.cookie,
    );
    assert.equal(byTask.status, 200, JSON.stringify(byTask.body));
    assert.deepEqual(
      byTask.body.result.annotations.map((note: { id: string }) => note.id),
      [first.id],
    );
    assert.equal(byTask.body.result.annotations[0].width, 390);
    assert.equal(byTask.body.result.annotations[0].pinnedOn, "Button");
    assert.equal(byTask.body.result.annotations[0].status, "waiting");
    for (const name of ["reply_to_annotation", "mark_annotation_fixed"]) {
      const off = await run(name, { annotationId: first.id }, admin.cookie);
      assert.equal(off.status, 404, name);
      assert.equal(off.body.error.code, "NOT_FOUND");
    }
    for (const name of writers)
      await ok(
        await call("PATCH", `/api/admin/agent-tools/${name}`, admin.cookie, {
          mode: "on",
        }),
      );
    for (const [name, input] of [
      ["list_annotations", {}],
      ["reply_to_annotation", { annotationId: first.id, text: "x" }],
      ["mark_annotation_fixed", { annotationId: first.id }],
    ] as const) {
      assert.equal((await run(name, input)).status, 401, name);
      assert.equal((await run(name, input, member.cookie)).status, 403, name);
      assert.equal((await run(name, input, viewer.cookie)).status, 403, name);
    }
    // Turned on: still nothing that resolves or deletes a note.
    assert.deepEqual(await forAdmin(), [
      "list_annotations",
      "mark_annotation_fixed",
      "reply_to_annotation",
    ]);

    // The agent saves a variant for the card's task: the note is ready to
    // review, against Current in compare.
    const saved = await run(
      "save_component_variants",
      {
        taskId: one.id,
        variants: [
          {
            name: "Contrast",
            note: "Darker button",
            overrides: [{ layer: "cta", prop: "variant", value: "light" }],
          },
        ],
      },
      admin.cookie,
    );
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const variantId = saved.body.result.variants[0].id as string;
    const ready = await ok<AnnotationList>(
      await call("GET", listPath, admin.cookie),
    );
    const readyNote = ready.annotations.find((note) => note.id === first.id);
    assert.equal(readyNote?.status, "ready");
    assert.deepEqual(readyNote?.review, {
      component: target,
      variant: variantId,
    });
    const reviewed = await run(
      "list_annotations",
      { status: "ready" },
      admin.cookie,
    );
    const reviewLink = reviewed.body.result.annotations.find(
      (note: { id: string }) => note.id === first.id,
    )?.review as string;
    assert.equal(
      reviewLink,
      `${env.APP_ORIGIN}/admin/design/compare?component=${encodeURIComponent(target)}&variant=${variantId}`,
    );

    // Compare draws the variant against Current, through the admin API.
    const current = await ok<ComparePageSideData>(
      await call(
        "GET",
        `/api/admin/compare/components/${card.id}/main`,
        admin.cookie,
      ),
    );
    assert.equal(current.kind, "draft");
    assert.equal(current.header, null);
    assert.equal(current.page.content.cta?.props.variant, "dark");
    const variant = await ok<ComparePageSideData>(
      await call(
        "GET",
        `/api/admin/compare/components/${card.id}/c.${variantId}`,
        viewer.cookie,
      ),
    );
    assert.equal(variant.kind, "variant");
    assert.equal(variant.page.content.cta?.props.variant, "light");
    assert.equal(variant.page.title, `${card.name}: Contrast`);
    for (const [side, status] of [
      ["c.nope", 404],
      // Its published main (PRD 112): never published, so nothing is live.
      ["live", 404],
      ["c.<script>", 400],
    ] as const)
      assert.equal(
        (
          await call(
            "GET",
            `/api/admin/compare/components/${card.id}/${encodeURIComponent(side)}`,
            admin.cookie,
          )
        ).status,
        status,
        side,
      );
    assert.equal(
      (
        await call(
          "GET",
          "/api/admin/compare/components/nope/main",
          admin.cookie,
        )
      ).status,
      404,
    );

    // The agent replies, and says the code component's note is fixed: it's
    // ready to review and stays open.
    const replied = await run(
      "reply_to_annotation",
      { annotationId: third.id, text: "Looking at the disabled colours" },
      admin.cookie,
    );
    assert.equal(replied.status, 200, JSON.stringify(replied.body));
    assert.equal(replied.body.result.annotation.replies[0].yours, true);
    assert.ok(await lastAudit("annotation.replied", third.id));
    const before = await ok<AnnotationList>(
      await call("GET", "/api/admin/design/annotations", admin.cookie),
    );
    const marked = await run(
      "mark_annotation_fixed",
      { annotationId: third.id, note: "Disabled uses the muted token now" },
      admin.cookie,
    );
    assert.equal(marked.status, 200, JSON.stringify(marked.body));
    assert.equal(marked.body.result.annotation.status, "ready");
    assert.equal(
      marked.body.result.annotation.review,
      `${env.APP_ORIGIN}/admin/design/compare?component=ui%3AButton`,
    );
    assert.ok(await lastAudit("annotation.marked_fixed", third.id));

    // The agent can't resolve or delete: there's no such tool, a fixed
    // note stays open, and a resolve flag is refused.
    for (const name of ["resolve_annotation", "delete_annotation"])
      assert.equal(
        (await run(name, { annotationId: third.id }, admin.cookie)).status,
        404,
        name,
      );
    const sneaky = await run(
      "mark_annotation_fixed",
      { annotationId: third.id, resolved: true },
      admin.cookie,
    );
    assert.equal(sneaky.status, 400, JSON.stringify(sneaky.body));
    const after = await ok<AnnotationList>(
      await call("GET", "/api/admin/design/annotations", admin.cookie),
    );
    assert.deepEqual(after.counts, before.counts);
    const stillOpen = after.annotations.find((note) => note.id === third.id);
    assert.equal(stillOpen?.resolvedAt, null);
    assert.equal(stillOpen?.comments.length, 3);
    // An agent's token reaches only the agent's own routes: the panel's
    // resolve and delete refuse it.
    const made = await call("POST", "/api/auth/api-key/create", admin.cookie, {
      name: "Agent",
    });
    assert.equal(made.status, 200, await made.clone().text());
    const { key } = (await made.json()) as { key: string };
    for (const [method, path] of [
      ["POST", `/api/admin/design/annotations/${third.id}/resolve`],
      [
        "DELETE",
        `/api/admin/design/annotations/${third.id}/comments/${third.comments[0]?.id}`,
      ],
    ] as const)
      assert.equal(
        (
          await call(method, path, undefined, undefined, {
            authorization: `Bearer ${key}`,
          })
        ).status,
        401,
        `${method} ${path} with an agent's token`,
      );

    // The inbox: tasks waiting for an agent, notes ready to review.
    const inbox = await ok<Inbox>(
      await call("GET", "/api/admin/design/inbox", admin.cookie),
    );
    assert.ok(inbox.waiting >= 1);
    assert.ok(inbox.ready >= 2);
    const readyItems = inbox.items
      .filter((item) => item.kind === "ready")
      .map((item) => item.id);
    assert.ok(readyItems.includes(first.id));
    assert.ok(readyItems.includes(third.id));

    // A person resolves: the resolved count goes up by one, and the task
    // closes (done: there was a variant to review).
    const resolved = await ok<Annotation>(
      await call(
        "POST",
        `/api/admin/design/annotations/${first.id}/resolve`,
        admin.cookie,
      ),
    );
    assert.equal(resolved.status, "resolved");
    assert.equal(resolved.resolvedBy?.id, admin.id);
    const counted = await ok<AnnotationList>(
      await call("GET", "/api/admin/design/annotations", admin.cookie),
    );
    assert.equal(counted.counts.resolved, after.counts.resolved + 1);
    assert.equal(counted.counts.open, after.counts.open - 1);
    const [closed] = await db
      .select({ status: schema.designTasks.status })
      .from(schema.designTasks)
      .where(eq(schema.designTasks.id, one.id));
    assert.equal(closed?.status, "done");
    assert.ok(await lastAudit("annotation.resolved", first.id));
    // Resolving one the agent hasn't touched cancels its task.
    await ok(
      await call(
        "POST",
        `/api/admin/design/annotations/${second.id}/resolve`,
        admin.cookie,
      ),
    );
    const [cancelled] = await db
      .select({ status: schema.designTasks.status })
      .from(schema.designTasks)
      .where(eq(schema.designTasks.id, two.id));
    assert.equal(cancelled?.status, "cancelled");
    // A resolved note can't go to the agent, or be marked fixed.
    assert.equal(
      (
        await call("POST", "/api/admin/design/annotations/fix", admin.cookie, {
          ids: [first.id],
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await run(
          "mark_annotation_fixed",
          { annotationId: first.id },
          admin.cookie,
        )
      ).status,
      409,
    );
    // Reopened, it can, with a new task.
    const reopened = await ok<Annotation>(
      await call(
        "POST",
        `/api/admin/design/annotations/${second.id}/reopen`,
        admin.cookie,
      ),
    );
    assert.equal(reopened.status, "open");
    assert.ok(await lastAudit("annotation.reopened", second.id));
    const again = await ok<AnnotationFixResult>(
      await call("POST", "/api/admin/design/annotations/fix", admin.cookie, {
        ids: [second.id],
      }),
    );
    assert.equal(again.tasks, 1);
    taskIds.push(again.annotations[0]?.task?.id ?? "");

    // A reply is edited by its author only; deleting the note itself takes
    // the note with it.
    const withReply = await ok<Annotation>(
      await call(
        "POST",
        `/api/admin/design/annotations/${second.id}/replies`,
        other.cookie,
        { body: "On it" },
      ),
      201,
    );
    const reply = withReply.comments.at(-1);
    assert.ok(reply);
    assert.equal(
      (
        await call(
          "PATCH",
          `/api/admin/design/annotations/${second.id}/comments/${reply.id}`,
          admin.cookie,
          { body: "Not mine" },
        )
      ).status,
      403,
    );
    const edited = await ok<Annotation>(
      await call(
        "PATCH",
        `/api/admin/design/annotations/${second.id}/comments/${reply.id}`,
        other.cookie,
        { body: "On it now" },
      ),
    );
    assert.equal(edited.comments.at(-1)?.body, "On it now");
    const gone = await ok<{ annotation: Annotation | null }>(
      await call(
        "DELETE",
        `/api/admin/design/annotations/${second.id}/comments/${second.comments[0]?.id}`,
        admin.cookie,
      ),
    );
    assert.equal(gone.annotation, null);
    assert.ok(await lastAudit("annotation.deleted", second.id));
    // A pin on the whole component is named after it, as its code is.
    const whole = await ok<Annotation>(
      await call("POST", "/api/admin/design/annotations", admin.cookie, {
        component: "block:PricingPlans",
        pin: { ...pin(390, "PricingPlans"), state: "readOnly" },
        body: "Too much padding all round",
      }),
      201,
    );
    noteIds.push(whole.id);
    assert.equal(whole.pin.element.name, "PricingPlans");
    assert.equal(whole.pin.state, "readOnly");
    // A page's comment routes don't reach a note.
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/pages/anything/comments/${third.id}/resolve`,
          admin.cookie,
        )
      ).status,
      404,
    );
  } finally {
    await db
      .delete(schema.pageCommentThreads)
      .where(inArray(schema.pageCommentThreads.id, noteIds));
    const tasks = taskIds.filter(Boolean);
    if (tasks.length)
      await db
        .delete(schema.designTasks)
        .where(inArray(schema.designTasks.id, tasks));
    await db
      .delete(schema.siteComponents)
      .where(inArray(schema.siteComponents.id, componentIds));
    await db
      .delete(schema.agentToolSettings)
      .where(inArray(schema.agentToolSettings.name, writers));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
    await rm(mediaDir, { recursive: true, force: true });
    await rm(manifestDir, { recursive: true, force: true });
  }
});
