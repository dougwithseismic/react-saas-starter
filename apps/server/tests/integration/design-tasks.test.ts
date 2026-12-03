import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  type DesignManifest,
  type DesignTask,
  designTaskLimits,
  designTaskOpenStatuses,
  type PageContent,
  type SiteComponent,
} from "@repo/contracts";
import {
  and,
  count,
  createDatabase,
  desc,
  eq,
  inArray,
  schema,
} from "@repo/db";
import sharp from "sharp";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { testIp } from "./client-ip.js";

// Explore (PRD 109), against a database: admins ask for design tasks with
// images kept privately, their own agent reads a task and saves variants
// (drafts, so no page changes), and Apply then Publish is what reaches
// live pages; restoring a version brings the old main back. Members,
// viewers and signed-out callers are refused everywhere a write happens.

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
  ],
};

const png = (width: number, height: number, background = "#3366cc") =>
  sharp({ create: { width, height, channels: 3, background } })
    .png()
    .toBuffer();

test("design tasks: admins ask, their agent saves draft variants, Apply and Publish reach live pages", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const mediaDir = mkdtempSync(join(tmpdir(), "design-tasks-media-"));
  const manifestDir = mkdtempSync(join(tmpdir(), "design-tasks-manifest-"));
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
  const pageIds: string[] = [];
  const componentIds: string[] = [];
  const taskIds: string[] = [];
  const writers = ["save_component_variants", "update_design_task"];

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
  /** A new task as the view sends it: the JSON, any image, screenshots. */
  async function ask(
    task: Record<string, unknown>,
    cookie: string | undefined,
    files: { image?: Blob; screenshots?: Blob[] } = {},
  ) {
    const form = new FormData();
    form.set("task", JSON.stringify(task));
    if (files.image) form.set("image", files.image, "reference");
    for (const shot of files.screenshots ?? [])
      form.append("screenshot", shot, "shot.png");
    return app.request("/api/admin/design/tasks", {
      method: "POST",
      headers: {
        origin: env.APP_ORIGIN,
        [CLIENT_IP_HEADER]: ip,
        ...(cookie ? { cookie } : {}),
      },
      body: form,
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
    return { cookie, id: result.user.id as string };
  }
  async function ok<T = unknown>(response: Response, status = 200) {
    assert.equal(response.status, status, await response.clone().text());
    return (await response.json()) as T;
  }
  async function lastAudit(action: string, targetId: string) {
    const [row] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, action),
          eq(schema.auditLog.targetId, targetId),
        ),
      )
      .orderBy(desc(schema.auditLog.createdAt))
      .limit(1);
    return row;
  }
  const storedFiles = async () =>
    (
      await readdir(join(mediaDir, "design"), { recursive: true }).catch(
        () => [],
      )
    ).filter((name) => String(name).endsWith(".webp"));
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
  const view = { widths: [1280, 390], state: null, theme: "light" };

  try {
    const admin = await signup("design-tasks-admin", "admin");
    const viewer = await signup("design-tasks-viewer", "viewer");
    const member = await signup("design-tasks-member");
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

    // A pricing card component, published, on a published page.
    const created = await ok<SiteComponent>(
      await call("POST", "/api/admin/components", admin.cookie, {
        name: `Explore card ${suffix}`,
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
    componentIds.push(created.id);
    await ok(
      await call(
        "POST",
        `/api/admin/components/${created.id}/publish`,
        admin.cookie,
      ),
    );
    const slug = `explore-${suffix}`;
    const page = await ok<{ id: string }>(
      await call("POST", "/api/admin/pages", admin.cookie, {
        title: "Explore",
        slug,
      }),
      201,
    );
    pageIds.push(page.id);
    await ok(
      await call("PATCH", `/api/admin/pages/${page.id}`, admin.cookie, {
        content: {
          ROOT: node("Page", {}, null, ["inst"]),
          inst: node(
            "ComponentInstance",
            { component: created.id, variant: null, values: {}, overrides: [] },
            "ROOT",
          ),
        },
      }),
    );
    await ok(
      await call("POST", `/api/admin/pages/${page.id}/publish`, admin.cookie),
    );
    const live = async () =>
      (
        await ok<{ page: { content: PageContent } }>(
          await call("GET", `/api/pages?path=/${slug}`),
        )
      ).page.content;
    assert.equal((await live())["inst--cta"]?.props.variant, "dark");

    // Visitors are asked to sign in and members refused, on every route;
    // the read-only demo account looks but can't write.
    const target = `component:${created.id}`;
    const task = {
      target,
      preset: "alternatives",
      text: "Calmer, for the comparison table",
      view,
      screenshots: [
        { label: "Current, 1280px", width: 1280 },
        { label: "Current, 390px", width: 390 },
      ],
    };
    assert.equal((await ask(task, undefined)).status, 401);
    assert.equal((await ask(task, member.cookie)).status, 403);
    assert.equal((await ask(task, viewer.cookie)).status, 403);
    const id0 = "0".repeat(32);
    for (const [method, path] of [
      ["GET", "/api/admin/design/tasks"],
      ["GET", `/api/admin/design/tasks/${id0}`],
      ["PATCH", `/api/admin/design/tasks/${id0}`],
      ["GET", `/api/admin/design/tasks/${id0}/files/image.webp`],
      ["POST", `/api/admin/components/${created.id}/variants/x/apply`],
    ] as const) {
      const body = method === "GET" ? undefined : { status: "done" };
      assert.equal((await call(method, path, undefined, body)).status, 401);
      assert.equal(
        (await call(method, path, member.cookie, body)).status,
        403,
        `${method} ${path}`,
      );
    }
    assert.equal(
      (await call("GET", "/api/admin/design/tasks", viewer.cookie)).status,
      200,
    );
    assert.equal(
      (
        await call("PATCH", `/api/admin/design/tasks/${id0}`, viewer.cookie, {
          status: "done",
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await call(
          "POST",
          `/api/admin/components/${created.id}/variants/x/apply`,
          viewer.cookie,
          {},
        )
      ).status,
      403,
    );

    // Refused before anything is kept: an SVG (script and all), a
    // screenshot over 4 MB, a missing image for Match a screenshot, a
    // screenshot count that doesn't match, a component that isn't there.
    const shots = [
      new Blob([await png(1280, 400)], { type: "image/png" }),
      new Blob([await png(390, 600)], { type: "image/png" }),
    ];
    const svg = new Blob(
      [
        '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      ],
      { type: "image/svg+xml" },
    );
    assert.equal(
      (
        await ask({ ...task, preset: "screenshot" }, admin.cookie, {
          image: svg,
          screenshots: shots,
        })
      ).status,
      415,
    );
    assert.equal(
      (
        await ask(task, admin.cookie, {
          screenshots: [
            new Blob([new Uint8Array(4 * 1024 * 1024 + 1)]),
            shots[1] as Blob,
          ],
        })
      ).status,
      413,
    );
    assert.equal(
      (
        await ask({ ...task, preset: "figma" }, admin.cookie, {
          screenshots: shots,
        })
      ).status,
      400,
    );
    assert.equal(
      (await ask(task, admin.cookie, { screenshots: [shots[0] as Blob] }))
        .status,
      400,
    );
    assert.equal(
      (
        await ask({ ...task, target: "component:nope" }, admin.cookie, {
          screenshots: shots,
        })
      ).status,
      404,
    );
    assert.equal(
      (await ask({ ...task, target: "page:/x" }, admin.cookie)).status,
      400,
    );
    assert.deepEqual(await storedFiles(), []);

    // A task with a reference image and the view's two screenshots.
    const asked = await ok<DesignTask>(
      await ask({ ...task, preset: "screenshot" }, admin.cookie, {
        image: new Blob([await png(2400, 1200, "#ff0055")], {
          type: "image/png",
        }),
        screenshots: shots,
      }),
      201,
    );
    taskIds.push(asked.id);
    assert.equal(asked.status, "open");
    assert.equal(asked.targetName, `Explore card ${suffix}`);
    assert.equal(asked.count, 1);
    // Kept as WebP no wider than 1600px, at an admin-only address.
    assert.deepEqual(
      [asked.image?.width, asked.image?.height, asked.image?.label],
      [1600, 800, "Reference"],
    );
    assert.equal(
      asked.image?.url,
      `/api/admin/design/tasks/${asked.id}/files/image.webp`,
    );
    assert.deepEqual(
      asked.screenshots.map((shot) => shot.label),
      ["Current, 1280px", "Current, 390px"],
    );
    assert.equal((await storedFiles()).length, 3);
    assert.deepEqual(
      (await lastAudit("design_task.created", asked.id))?.details,
      {
        target,
        preset: "screenshot",
        count: 1,
        image: true,
        screenshots: 2,
      },
    );
    // Alternatives ask for three without a count.
    const three = await ok<DesignTask>(
      await ask(task, admin.cookie, {
        screenshots: shots,
      }),
      201,
    );
    taskIds.push(three.id);
    assert.equal(three.count, 3);
    // A code component's task, and a new feature's, with no images.
    const button = await ok<DesignTask>(
      await ask(
        { target: "ui:Button", preset: "polish", view, screenshots: [] },
        admin.cookie,
      ),
      201,
    );
    taskIds.push(button.id);
    assert.equal(button.targetName, "Button");

    // Its images: private, never cached, never run as a page.
    const file = await call(
      "GET",
      `/api/admin/design/tasks/${asked.id}/files/image.webp`,
      admin.cookie,
    );
    assert.equal(file.status, 200);
    assert.equal(file.headers.get("content-type"), "image/webp");
    assert.equal(file.headers.get("cache-control"), "private, no-store");
    assert.equal(file.headers.get("x-content-type-options"), "nosniff");
    assert.match(file.headers.get("content-security-policy") ?? "", /sandbox/);
    assert.equal(
      (await sharp(Buffer.from(await file.arrayBuffer())).metadata()).format,
      "webp",
    );
    for (const name of ["shot-3.webp", "original.webp", "image.png"])
      assert.equal(
        (
          await call(
            "GET",
            `/api/admin/design/tasks/${asked.id}/files/${name}`,
            admin.cookie,
          )
        ).status,
        404,
        name,
      );
    assert.equal(
      (
        await call(
          "GET",
          `/api/admin/design/tasks/${asked.id}/files/shot-2.webp`,
          viewer.cookie,
        )
      ).status,
      200,
    );
    // Nothing under design/ is served publicly.
    assert.notEqual(
      (await call("GET", `/media/design/${asked.id}`)).status,
      200,
    );

    // One component's tasks, newest first.
    const listed = await ok<{ tasks: DesignTask[] }>(
      await call(
        "GET",
        `/api/admin/design/tasks?target=${encodeURIComponent(target)}`,
        admin.cookie,
      ),
    );
    assert.deepEqual(
      listed.tasks.map((each) => each.id),
      [three.id, asked.id],
    );

    // Agents: admins only, every one of the four.
    const toolCalls: [string, unknown][] = [
      ["list_design_tasks", {}],
      ["get_component_context", { taskId: asked.id }],
      [
        "save_component_variants",
        {
          taskId: asked.id,
          variants: [
            {
              name: "Calm",
              note: "x",
              overrides: [{ layer: "cta", prop: "variant", value: "light" }],
            },
          ],
        },
      ],
      ["update_design_task", { taskId: asked.id, status: "in_progress" }],
    ];
    // The writers are off until an admin turns them on: the tool-off error.
    for (const name of writers) {
      const off = await run(
        name,
        toolCalls.find(([each]) => each === name)?.[1],
        admin.cookie,
      );
      assert.equal(off.status, 404, name);
      assert.equal(off.body.error.code, "NOT_FOUND");
    }
    for (const name of writers)
      await ok(
        await call("PATCH", `/api/admin/agent-tools/${name}`, admin.cookie, {
          mode: "on",
        }),
      );
    for (const [name, input] of toolCalls) {
      assert.equal((await run(name, input)).status, 401, name);
      assert.equal((await run(name, input, member.cookie)).status, 403, name);
      assert.equal((await run(name, input, viewer.cookie)).status, 403, name);
    }
    const forViewer = (
      await ok<{ tools: { name: string }[] }>(
        await call("GET", "/api/agent/tools", viewer.cookie),
      )
    ).tools.map((each) => each.name);
    for (const [name] of toolCalls)
      assert.equal(forViewer.includes(name), false, name);

    const open = await run("list_design_tasks", {}, admin.cookie);
    assert.equal(open.status, 200, JSON.stringify(open.body));
    const mine = open.body.result.tasks.find(
      (each: { id: string }) => each.id === asked.id,
    );
    assert.equal(mine.asks, "Match a screenshot");
    assert.match(mine.prompt, /get_component_context/);
    assert.equal(
      mine.view,
      `${env.APP_ORIGIN}/admin/design/c/${encodeURIComponent(target)}?panel=explore`,
    );

    // Everything about it in one call: the layers, each block's props
    // schema, its states, the site styles, where it's used, the images.
    const context = await run(
      "get_component_context",
      { taskId: asked.id },
      admin.cookie,
    );
    assert.equal(context.status, 200, JSON.stringify(context.body));
    const about = context.body.result;
    assert.equal(about.component.id, created.id);
    assert.ok(about.component.tree.cta);
    assert.deepEqual(
      about.schema.map((each: { block: string }) => each.block),
      ["Button", "Page", "Stack", "Text"],
    );
    assert.ok(
      about.schema
        .find((each: { block: string }) => each.block === "Text")
        .tags.includes("h2"),
    );
    assert.ok(about.styles.keys.includes("color"));
    assert.deepEqual(about.states, [{ id: null, name: "Default" }]);
    assert.ok("siteStyles" in about.tokens);
    assert.equal(about.usage.pages[0]?.id, page.id);
    assert.equal(about.images.length, 3);
    assert.match(
      about.images[0].url,
      new RegExp(`^${env.APP_ORIGIN}/api/admin/design/tasks/${asked.id}/`),
    );
    // Over MCP the images come inline too; REST answers carry only JSON.
    const mcp = await call(
      "POST",
      "/api/mcp",
      admin.cookie,
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "get_component_context",
          arguments: { taskId: asked.id },
        },
      },
      {
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-11-25",
      },
    );
    const rpc = await ok<{
      result: { content: { type: string; mimeType?: string }[] };
    }>(mcp);
    assert.deepEqual(
      rpc.result.content.map((each) => each.type),
      ["text", "image", "image", "image"],
    );
    assert.equal(rpc.result.content[1]?.mimeType, "image/webp");
    // A code component's context: its file and where its variants go.
    const code = await run(
      "get_component_context",
      { taskId: button.id },
      admin.cookie,
    );
    assert.equal(code.status, 200, JSON.stringify(code.body));
    assert.equal(
      code.body.result.variantsFolder,
      "packages/ui/src/components/button.variants/",
    );

    // Agent output is untrusted: a layer that isn't there, a value of the
    // wrong kind and a link the site refuses are each refused, and nothing
    // is saved.
    const save = (variants: unknown[], extra: Record<string, unknown> = {}) =>
      run(
        "save_component_variants",
        { taskId: three.id, variants, ...extra },
        admin.cookie,
      );
    const variant = (
      name: string,
      overrides: { layer: string; prop: string; value: unknown }[],
    ) => ({ name, note: `Why ${name}`, overrides });
    for (const bad of [
      variant("Ghost", [{ layer: "nope", prop: "label", value: "x" }]),
      variant("Wrong", [{ layer: "cta", prop: "label", value: 4 }]),
      variant("Sneaky", [
        { layer: "cta", prop: "href", value: "javascript:alert(1)" },
      ]),
    ]) {
      const refused = await save([bad]);
      assert.equal(refused.status, 400, JSON.stringify(refused.body));
    }
    assert.deepEqual(
      (
        await ok<SiteComponent>(
          await call(
            "GET",
            `/api/admin/components/${created.id}`,
            admin.cookie,
          ),
        )
      ).variants,
      [],
    );
    // A stale base is a conflict.
    assert.equal(
      (
        await save(
          [
            variant("Calm", [
              { layer: "cta", prop: "variant", value: "light" },
            ]),
          ],
          {
            baseUpdatedAt: "2020-01-01T00:00:00.000Z",
          },
        )
      ).status,
      409,
    );

    // Three variants, saved as drafts with their rationale; a clashing
    // name gets a number. No page changes.
    const saved = await save([
      variant("Calm", [
        { layer: "cta", prop: "variant", value: "light" },
        { layer: "title", prop: "text", value: "Calm starter" },
      ]),
      variant("Bold", [{ layer: "title", prop: "tag", value: "h2" }]),
      variant("Calm", [{ layer: "cta", prop: "label", value: "Start" }]),
    ]);
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.deepEqual(
      saved.body.result.variants.map((each: { name: string }) => each.name),
      ["Calm", "Bold", "Calm 2"],
    );
    assert.equal(saved.body.result.task.status, "in_progress");
    const withVariants = await ok<SiteComponent>(
      await call("GET", `/api/admin/components/${created.id}`, admin.cookie),
    );
    assert.deepEqual(
      withVariants.variants.map((each) => [each.name, each.draft, each.note]),
      [
        ["Calm", true, "Why Calm"],
        ["Bold", true, "Why Bold"],
        ["Calm 2", true, "Why Calm"],
      ],
    );
    const taskNow = await ok<DesignTask>(
      await call("GET", `/api/admin/design/tasks/${three.id}`, admin.cookie),
    );
    assert.deepEqual(
      taskNow.variants,
      withVariants.variants.map((each) => each.id),
    );
    assert.deepEqual(
      (await lastAudit("component.variants_saved", created.id))?.details,
      { source: "api", task: three.id, variants: taskNow.variants },
    );
    assert.ok(await lastAudit("agent_tool.called", "save_component_variants"));
    assert.equal((await live())["inst--cta"]?.props.variant, "dark");

    // The agent says it's done; a done task takes no more.
    const done = await run(
      "update_design_task",
      { taskId: three.id, status: "done", note: "Three calmer cards" },
      admin.cookie,
    );
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(done.body.result.task.note, "Three calmer cards");
    assert.equal(
      (
        await save([
          variant("Late", [{ layer: "cta", prop: "label", value: "x" }]),
        ])
      ).status,
      409,
    );
    assert.equal(
      (
        await run(
          "update_design_task",
          { taskId: three.id, status: "in_progress" },
          admin.cookie,
        )
      ).status,
      409,
    );
    // An admin can ask again, or cancel.
    const reopened = await ok<DesignTask>(
      await call("PATCH", `/api/admin/design/tasks/${three.id}`, admin.cookie, {
        status: "open",
      }),
    );
    assert.equal(reopened.status, "open");
    assert.equal(
      (await lastAudit("design_task.updated", three.id))?.targetType,
      "design_task",
    );
    await ok(
      await call("PATCH", `/api/admin/design/tasks/${three.id}`, admin.cookie, {
        status: "cancelled",
      }),
    );

    // A code component's variants are files beside it, attached by path.
    assert.equal(
      (
        await run(
          "save_component_variants",
          {
            taskId: button.id,
            files: [
              {
                path: "packages/ui/src/components/button.tsx",
                name: "Over it",
                note: "x",
              },
            ],
          },
          admin.cookie,
        )
      ).status,
      400,
    );
    const attached = await run(
      "save_component_variants",
      {
        taskId: button.id,
        files: [
          {
            path: "packages/ui/src/components/button.variants/soft.tsx",
            name: "Soft",
            note: "Rounder and quieter",
          },
        ],
      },
      admin.cookie,
    );
    assert.equal(attached.status, 200, JSON.stringify(attached.body));
    assert.deepEqual(attached.body.result.task.files, [
      {
        path: "packages/ui/src/components/button.variants/soft.tsx",
        name: "Soft",
        note: "Rounder and quieter",
      },
    ]);

    // Part B. Discard marks an attached file for the agent to delete; a
    // done task stays done, listed to the agent only for that. Keep takes
    // it back; the agent's done drops what was discarded.
    const soft = "packages/ui/src/components/button.variants/soft.tsx";
    const filesPath = `/api/admin/design/tasks/${button.id}/files`;
    const discard = { path: soft, discarded: true };
    assert.equal(
      (await call("PATCH", filesPath, undefined, discard)).status,
      401,
    );
    assert.equal(
      (await call("PATCH", filesPath, member.cookie, discard)).status,
      403,
    );
    assert.equal(
      (await call("PATCH", filesPath, viewer.cookie, discard)).status,
      403,
    );
    assert.equal(
      (
        await call("PATCH", filesPath, admin.cookie, {
          path: "packages/ui/src/components/button.variants/other.tsx",
          discarded: true,
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await run(
          "update_design_task",
          { taskId: button.id, status: "done", note: "Soft is in" },
          admin.cookie,
        )
      ).status,
      200,
    );
    const discarded = await ok<DesignTask>(
      await call("PATCH", filesPath, admin.cookie, discard),
    );
    assert.deepEqual(discarded.discarded, [soft]);
    assert.equal(discarded.status, "done");
    assert.deepEqual(
      discarded.files.map((each) => each.path),
      [soft],
    );
    assert.deepEqual(
      (await lastAudit("design_task.updated", button.id))?.details,
      { path: soft, discarded: true },
    );
    const toDelete = (
      await run("list_design_tasks", {}, admin.cookie)
    ).body.result.tasks.find((each: { id: string }) => each.id === button.id);
    assert.deepEqual(toDelete.discarded, [soft]);
    assert.ok(toDelete.prompt.includes(soft), toDelete.prompt);
    assert.match(toDelete.prompt, /Make nothing else/);
    // Its ask is over: the agent can only say the files are gone.
    assert.equal(
      (
        await run(
          "update_design_task",
          { taskId: button.id, status: "in_progress" },
          admin.cookie,
        )
      ).status,
      409,
    );
    const kept = await ok<DesignTask>(
      await call("PATCH", filesPath, admin.cookie, {
        path: soft,
        discarded: false,
      }),
    );
    assert.deepEqual(kept.discarded, []);
    assert.equal(kept.status, "done");
    assert.equal(
      (await run("list_design_tasks", {}, admin.cookie)).body.result.tasks.some(
        (each: { id: string }) => each.id === button.id,
      ),
      false,
    );
    await ok(await call("PATCH", filesPath, admin.cookie, discard));
    const cleared = await run(
      "update_design_task",
      { taskId: button.id, status: "done", note: "Deleted soft" },
      admin.cookie,
    );
    assert.equal(cleared.status, 200, JSON.stringify(cleared.body));
    const afterDone = await ok<DesignTask>(
      await call("GET", `/api/admin/design/tasks/${button.id}`, admin.cookie),
    );
    assert.deepEqual(afterDone.files, []);
    assert.deepEqual(afterDone.discarded, []);
    assert.equal(afterDone.status, "done");
    assert.equal(afterDone.note, "Soft is in");

    // Apply on a code variant is a task of its own for the agent.
    const applyCode = (body: unknown, cookie?: string) =>
      call("POST", "/api/admin/design/tasks/apply", cookie, body);
    const ringed = "packages/ui/src/components/button.variants/ringed.tsx";
    assert.equal(
      (await applyCode({ target: "ui:Button", path: ringed })).status,
      401,
    );
    assert.equal(
      (await applyCode({ target: "ui:Button", path: ringed }, member.cookie))
        .status,
      403,
    );
    assert.equal(
      (await applyCode({ target: "ui:Button", path: ringed }, viewer.cookie))
        .status,
      403,
    );
    assert.equal(
      (await applyCode({ target: "ui:Missing", path: ringed }, admin.cookie))
        .status,
      404,
    );
    assert.equal(
      (
        await applyCode(
          {
            target: "ui:Button",
            path: "packages/ui/src/components/card.variants/ringed.tsx",
          },
          admin.cookie,
        )
      ).status,
      400,
    );
    const applyTask = await ok<DesignTask>(
      await applyCode(
        { target: "ui:Button", path: ringed, text: "Keep the icon gap" },
        admin.cookie,
      ),
      201,
    );
    taskIds.push(applyTask.id);
    assert.equal(applyTask.preset, "apply");
    assert.equal(applyTask.applyFrom, ringed);
    assert.equal(applyTask.text, "Apply ringed. Keep the icon gap");
    assert.deepEqual(
      (await lastAudit("design_task.created", applyTask.id))?.details,
      { target: "ui:Button", preset: "apply", applyFrom: ringed },
    );
    const applyContext = await run(
      "get_component_context",
      { taskId: applyTask.id },
      admin.cookie,
    );
    assert.equal(applyContext.status, 200, JSON.stringify(applyContext.body));
    assert.match(applyContext.body.result.save, /the baseline/);
    assert.equal(
      (
        await run(
          "save_component_variants",
          {
            taskId: applyTask.id,
            files: [{ path: ringed, name: "Ringed", note: "x" }],
          },
          admin.cookie,
        )
      ).status,
      400,
    );
    await ok(
      await call(
        "PATCH",
        `/api/admin/design/tasks/${applyTask.id}`,
        admin.cookie,
        {
          status: "cancelled",
        },
      ),
    );

    // Try a new feature: the agent attaches the new component's own file.
    const feature = await ok<DesignTask>(
      await ask(
        {
          target: null,
          preset: "feature",
          text: "A star rating",
          view,
          screenshots: [],
        },
        admin.cookie,
      ),
      201,
    );
    taskIds.push(feature.id);
    for (const path of [
      "apps/web/src/features/design/rating.tsx",
      "packages/ui/src/components/rating.workshop.tsx",
      "packages/ui/src/components/button.variants/rating.tsx",
    ])
      assert.equal(
        (
          await run(
            "save_component_variants",
            {
              taskId: feature.id,
              files: [{ path, name: "Rating", note: "x" }],
            },
            admin.cookie,
          )
        ).status,
        400,
        path,
      );
    const newFile = await run(
      "save_component_variants",
      {
        taskId: feature.id,
        files: [
          {
            path: "packages/ui/src/components/rating.tsx",
            name: "Rating",
            note: "Five stars, keyboard friendly",
          },
        ],
      },
      admin.cookie,
    );
    assert.equal(newFile.status, 200, JSON.stringify(newFile.body));
    assert.deepEqual(
      newFile.body.result.task.files.map((each: { path: string }) => each.path),
      ["packages/ui/src/components/rating.tsx"],
    );
    await ok(
      await call(
        "PATCH",
        `/api/admin/design/tasks/${feature.id}`,
        admin.cookie,
        {
          status: "cancelled",
        },
      ),
    );

    // The queue's cap holds when asks arrive at the same moment: the open
    // tasks are counted and written under one lock.
    const [{ value: openNow } = { value: 0 }] = await db
      .select({ value: count() })
      .from(schema.designTasks)
      .where(inArray(schema.designTasks.status, [...designTaskOpenStatuses]));
    const room = designTaskLimits.open - openNow;
    const rushed: string[] = [];
    try {
      const rush = await Promise.all(
        Array.from({ length: room + 4 }, () =>
          ask(
            { target: "ui:Button", preset: "polish", view, screenshots: [] },
            admin.cookie,
          ),
        ),
      );
      for (const reply of rush)
        if (reply.status === 201)
          rushed.push(((await reply.clone().json()) as DesignTask).id);
      assert.deepEqual(rush.map((reply) => reply.status).sort(), [
        ...Array(room).fill(201),
        ...Array(4).fill(409),
      ]);
      // A closed task asked again needs a place too.
      assert.equal(
        (
          await call(
            "PATCH",
            `/api/admin/design/tasks/${feature.id}`,
            admin.cookie,
            {
              status: "open",
            },
          )
        ).status,
        409,
      );
    } finally {
      // Closed whatever happened, so a failure here doesn't fill the queue
      // for every ask after it.
      taskIds.push(...rushed);
      await db
        .update(schema.designTasks)
        .set({ status: "cancelled" })
        .where(inArray(schema.designTasks.id, taskIds));
    }

    // Apply: Calm becomes the draft's main and leaves the variants. Still
    // no page changes until the component is published.
    const calm = withVariants.variants[0];
    assert.ok(calm);
    const applyPath = (variantId: string) =>
      `/api/admin/components/${created.id}/variants/${variantId}/apply`;
    assert.equal(
      (
        await call("POST", applyPath(calm.id), admin.cookie, {
          baseUpdatedAt: "2020-01-01T00:00:00.000Z",
        })
      ).status,
      409,
    );
    assert.equal(
      (await call("POST", applyPath("gone"), admin.cookie)).status,
      404,
    );
    const applied = await ok<SiteComponent>(
      await call("POST", applyPath(calm.id), admin.cookie, {
        baseUpdatedAt: withVariants.updatedAt,
      }),
    );
    assert.equal(applied.tree.cta?.props.variant, "light");
    assert.equal(applied.tree.title?.props.text, "Calm starter");
    assert.deepEqual(
      applied.variants.map((each) => each.name),
      ["Bold", "Calm 2"],
    );
    assert.equal(applied.hasUnpublishedChanges, true);
    assert.deepEqual(
      (await lastAudit("component.variant_applied", created.id))?.details,
      { variant: calm.id },
    );
    assert.equal((await live())["inst--cta"]?.props.variant, "dark");

    // The normal Publish reaches every page with it.
    await ok(
      await call(
        "POST",
        `/api/admin/components/${created.id}/publish`,
        admin.cookie,
      ),
    );
    let shown = await live();
    assert.equal(shown["inst--cta"]?.props.variant, "light");
    assert.equal(shown["inst--title"]?.props.text, "Calm starter");

    // Restoring the version before brings the old main back.
    const { versions } = await ok<{
      versions: { id: string; number: number }[];
    }>(
      await call(
        "GET",
        `/api/admin/components/${created.id}/versions`,
        admin.cookie,
      ),
    );
    const before = versions[1];
    assert.ok(before);
    await ok(
      await call(
        "POST",
        `/api/admin/components/${created.id}/versions/${before.id}/restore`,
        admin.cookie,
      ),
    );
    await ok(
      await call(
        "POST",
        `/api/admin/components/${created.id}/publish`,
        admin.cookie,
      ),
    );
    shown = await live();
    assert.equal(shown["inst--cta"]?.props.variant, "dark");
    assert.equal(shown["inst--title"]?.props.text, "Starter");
  } finally {
    if (taskIds.length)
      await db
        .delete(schema.designTasks)
        .where(inArray(schema.designTasks.id, taskIds));
    await db
      .delete(schema.siteComponents)
      .where(inArray(schema.siteComponents.id, componentIds));
    await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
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
