import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import test from "node:test";
import {
  type FormDefinition,
  type FormDetail,
  type FormLayout,
  type FormSubmitResult,
  layoutFromDefinition,
  type PageContent,
  type PublicForm,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";

// PRD 87, part B: the Form screen's layout saves with the draft, goes live
// with Publish, is checked like a page, and follows a definition written
// without it (by an agent or the API).

const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

type Loose = Record<
  string,
  {
    type: { resolvedName: string };
    isCanvas?: boolean;
    props: Record<string, unknown>;
    nodes: string[];
    linkedNodes?: Record<string, string>;
    parent?: string | null;
    hidden?: boolean;
  }
>;

/** The blocks in each step, as field keys or block names. */
function outline(layout: FormLayout | null, definition: FormDefinition) {
  const nodes = (layout ?? {}) as unknown as Loose;
  const keys = new Map(
    definition.steps.flatMap((step) =>
      step.fields.map((field) => [field.id, field.key] as const),
    ),
  );
  return (nodes.ROOT?.nodes ?? []).map((id) =>
    (nodes[id]?.nodes ?? []).map((child) => {
      const block = nodes[child];
      return block?.type.resolvedName === "FormField"
        ? (keys.get(String(block.props.fieldId)) ?? "?")
        : `[${block?.type.resolvedName}]`;
    }),
  );
}

/** A block added to a step, after `after` (or first). */
function addBlock(
  layout: FormLayout,
  stepId: string,
  id: string,
  name: string,
  props: Record<string, unknown>,
  after?: string,
): FormLayout {
  const nodes = structuredClone(layout) as unknown as Loose;
  const step = Object.entries(nodes).find(
    ([, node]) =>
      node.type.resolvedName === "FormStep" && node.props.stepId === stepId,
  );
  assert.ok(step, `step ${stepId}`);
  const [stepNode, holder] = step;
  nodes[id] = {
    type: { resolvedName: name },
    isCanvas: false,
    props,
    nodes: [],
    linkedNodes: {},
    parent: stepNode,
  };
  const at = after ? holder.nodes.indexOf(after) + 1 : 0;
  holder.nodes.splice(at, 0, id);
  return nodes as unknown as FormLayout;
}

/** The block id of a field, by key. */
function blockOf(layout: FormLayout, definition: FormDefinition, key: string) {
  const id = definition.steps
    .flatMap((step) => step.fields)
    .find((field) => field.key === key)?.id;
  const found = Object.entries(layout as unknown as Loose).find(
    ([, node]) =>
      node.type.resolvedName === "FormField" && node.props.fieldId === id,
  );
  assert.ok(found, `a block for ${key}`);
  return found[0];
}

/** Whether a stored layout has a block for a field, by id. */
const holds = (layout: unknown, fieldId: string) =>
  Object.values((layout ?? {}) as Loose).some(
    (node) =>
      node.type.resolvedName === "FormField" && node.props.fieldId === fieldId,
  );

function harness() {
  const env = readEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-thirty-two-characters",
    BETTER_AUTH_URL: "http://localhost:4300",
    APP_ORIGIN: "http://localhost:4300",
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
  });
  const { db, pool } = createDatabase(env.DATABASE_URL);
  const auth = createAuth(db, env);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const users: string[] = [];

  async function call(
    method: string,
    path: string,
    body?: unknown,
    cookie?: string,
  ) {
    return app.request(path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        "user-agent": browser,
        [CLIENT_IP_HEADER]: `198.51.100.${randomInt(1, 250)}`,
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok<T>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
  }
  async function account(name: string, role: "admin" | "viewer") {
    const response = await call("POST", "/api/auth/sign-up/email", {
      email: `${name}-${suffix}@example.com`,
      name,
      password: "correct-horse-battery-staple",
    });
    const result = await ok<{ user: { id: string } }>(response);
    users.push(result.user.id);
    await db
      .update(schema.user)
      .set({ role })
      .where(eq(schema.user.id, result.user.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, result.user.id));
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return cookie;
  }
  return { db, pool, suffix, users, call, ok, account };
}

test("a form's layout saves with the draft, goes live with Publish and follows the definition", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const { db, pool, suffix, users, call, ok, account } = harness();
  const formIds: string[] = [];
  let toolTurnedOn = false;

  try {
    const boss = await account("layout-admin", "admin");
    const viewer = await account("layout-viewer", "viewer");

    // A new form has no layout: it shows its fields as the definition
    // lists them, before and after Publish.
    const created = await ok<FormDetail>(
      await call(
        "POST",
        "/api/admin/forms",
        { name: `Layout ${suffix}`, template: "contact" },
        boss,
      ),
      201,
    );
    formIds.push(created.id);
    assert.equal(created.layout, null);
    const live = await ok<FormDetail>(
      await call(
        "POST",
        `/api/admin/forms/${created.id}/publish`,
        undefined,
        boss,
      ),
    );
    assert.equal(live.publishedLayout, null);
    assert.equal(live.unpublished, false);
    const plain = await ok<PublicForm>(
      await call("GET", `/api/forms/${created.slug}`),
    );
    assert.equal(plain.layout, null);

    // Saving the layout the definition gives isn't a change to publish.
    const draft = live.draft;
    const step = draft.steps[0]?.id as string;
    const same = await ok<FormDetail>(
      await call(
        "PATCH",
        `/api/admin/forms/${created.id}`,
        {
          draft,
          layout: layoutFromDefinition(draft),
          updatedAt: live.updatedAt,
        },
        boss,
      ),
    );
    assert.equal(same.unpublished, false);

    // A heading and an image between the fields save to the draft only.
    let designed = layoutFromDefinition(draft);
    designed = addBlock(designed, step, "intro", "Heading", {
      text: "Tell us about you",
      level: 2,
    });
    designed = addBlock(
      designed,
      step,
      "photo",
      "Image",
      { src: "/photo.png", alt: "Our office" },
      blockOf(designed, draft, "email"),
    );
    const saved = await ok<FormDetail>(
      await call(
        "PATCH",
        `/api/admin/forms/${created.id}`,
        { draft, layout: designed, updatedAt: same.updatedAt },
        boss,
      ),
    );
    assert.deepEqual(outline(saved.layout, saved.draft), [
      [
        "[Heading]",
        "name",
        "email",
        "[Image]",
        "company",
        "website",
        "message",
      ],
    ]);
    assert.equal(saved.unpublished, true);
    assert.equal(saved.publishedLayout, null);
    // The list says so too.
    const listed = async () =>
      (
        await ok<{ forms: { id: string; unpublished: boolean }[] }>(
          await call("GET", "/api/admin/forms", undefined, boss),
        )
      ).forms.find((item) => item.id === created.id)?.unpublished;
    assert.equal(await listed(), true);
    // Visitors still see the live form, with no layout.
    const beforePublish = await ok<PublicForm>(
      await call("GET", `/api/forms/${created.id}`),
    );
    assert.equal(beforePublish.layout, null);

    // A save based on an old copy is refused, as for the definition.
    assert.equal(
      (
        await call(
          "PATCH",
          `/api/admin/forms/${created.id}`,
          { draft, layout: designed, updatedAt: live.updatedAt },
          boss,
        )
      ).status,
      409,
    );

    // The layout is checked like a page, and only names the form's fields.
    const refused = async (layout: unknown, label: string) =>
      assert.equal(
        (
          await call(
            "PATCH",
            `/api/admin/forms/${created.id}`,
            { draft, layout },
            boss,
          )
        ).status,
        400,
        label,
      );
    await refused(
      addBlock(designed, step, "inner", "Form", { formId: created.id }),
      "a form in a form",
    );
    await refused(
      addBlock(designed, step, "test", "SplitTest", {}),
      "a split test",
    );
    await refused(
      addBlock(designed, step, "nav", "SiteNav", {}),
      "the site's header",
    );
    // Nor a site section, several of which hold a form of their own.
    for (const name of ["EmailSignup", "BookCall", "SiteSearch", "HomeHero"])
      await refused(addBlock(designed, step, "section", name, {}), name);
    await refused(
      addBlock(designed, step, "bad", "Button", {
        label: "Go",
        href: "javascript:alert(1)",
      }),
      "an unsafe link",
    );
    await refused(
      addBlock(designed, step, "ghost", "FormField", { fieldId: "nope" }),
      "a field the form doesn't have",
    );
    const huge = structuredClone(designed) as unknown as Loose;
    for (let n = 0; n < 600; n += 1) {
      huge[`t${n}`] = {
        type: { resolvedName: "Text" },
        props: { text: "x" },
        nodes: [],
        parent: "intro",
      };
    }
    const stepBlock = (huge.ROOT?.nodes[0] ?? "") as string;
    huge[stepBlock]?.nodes.push(
      ...Array.from({ length: 600 }, (_, n) => `t${n}`),
    );
    await refused(huge, "too many blocks");

    // A viewer can read the layout but not change it.
    const viewed = await ok<FormDetail>(
      await call("GET", `/api/admin/forms/${created.id}`, undefined, viewer),
    );
    assert.deepEqual(viewed.layout, saved.layout);
    assert.equal(
      (
        await call(
          "PATCH",
          `/api/admin/forms/${created.id}`,
          { draft, layout: designed },
          viewer,
        )
      ).status,
      403,
    );

    // The save is in the audit log against the form.
    const audited = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.targetId, created.id),
          eq(schema.auditLog.action, "form.updated"),
        ),
      );
    assert.ok(audited.length >= 1, "an audit row for the layout save");

    // Publish takes the layout live with the definition.
    const published = await ok<FormDetail>(
      await call(
        "POST",
        `/api/admin/forms/${created.id}/publish`,
        undefined,
        boss,
      ),
    );
    assert.deepEqual(published.publishedLayout, saved.layout);
    assert.equal(published.unpublished, false);
    assert.equal(await listed(), false);
    const after = await ok<PublicForm>(
      await call("GET", `/api/forms/${created.slug}`),
    );
    assert.deepEqual(after.layout, saved.layout);

    // Answers are still checked against the definition: the layout adds
    // no questions, and a required field stays required.
    const refusedAnswers = await ok<FormSubmitResult>(
      await call("POST", `/api/forms/${created.slug}/submissions`, {
        answers: { email: `ada-${suffix}@example.com`, message: "Hello" },
        elapsedMs: 6000,
        nickname: "",
      }),
    );
    assert.equal(refusedAnswers.ok, false);
    assert.ok(!refusedAnswers.ok && refusedAnswers.errors.name);
    const sent = await ok<FormSubmitResult>(
      await call("POST", `/api/forms/${created.slug}/submissions`, {
        answers: {
          name: "Ada",
          email: `ada-${suffix}@example.com`,
          message: "Hello there, this is a message.",
        },
        elapsedMs: 6000,
        nickname: "",
      }),
    );
    assert.ok(sent.ok, JSON.stringify(sent));

    // A definition written alone (as the API and agents do) brings the
    // layout along: a new field appears after the last field of its step,
    // a gone field's block goes, and the blocks between stay.
    const rewritten = structuredClone(published.draft);
    const first = rewritten.steps[0];
    assert.ok(first);
    first.fields = first.fields.filter((field) => field.key !== "website");
    first.fields.push({
      id: "budget1",
      key: "budget",
      type: "text",
      label: "Budget",
    });
    const followed = await ok<FormDetail>(
      await call(
        "PATCH",
        `/api/admin/forms/${created.id}`,
        { draft: rewritten, updatedAt: published.updatedAt },
        boss,
      ),
    );
    assert.deepEqual(outline(followed.layout, followed.draft), [
      ["[Heading]", "name", "email", "[Image]", "company", "message", "budget"],
    ]);
    assert.equal(followed.unpublished, true);
    assert.equal(await listed(), true);
    // The stored layout is left as it was: reads bring it in line.
    const website = published.draft.steps[0]?.fields.find(
      (field) => field.key === "website",
    )?.id as string;
    const stored = async () =>
      (
        await db
          .select({ layout: schema.forms.layout })
          .from(schema.forms)
          .where(eq(schema.forms.id, created.id))
      )[0]?.layout;
    assert.ok(holds(await stored(), website), "the stored layout is kept");
    // The live layout is untouched until Publish.
    const stillLive = await ok<PublicForm>(
      await call("GET", `/api/forms/${created.id}`),
    );
    assert.deepEqual(stillLive.layout, saved.layout);

    // An agent's draft_form does the same.
    const tool = async (name: string, input: unknown) => {
      const reply = await call(
        "POST",
        `/api/agent/tools/${name}`,
        { input },
        boss,
      );
      return { status: reply.status, body: await reply.json() };
    };
    await ok(
      await call(
        "PATCH",
        "/api/admin/agent-tools/draft_form",
        { mode: "on" },
        boss,
      ),
    );
    toolTurnedOn = true;
    const agentDraft = structuredClone(followed.draft);
    const agentStep = agentDraft.steps[0];
    assert.ok(agentStep);
    agentStep.fields = agentStep.fields.filter(
      (field) => field.key !== "email",
    );
    agentDraft.steps.push({
      id: "agent2",
      title: "One more thing",
      fields: [
        { id: "phone1", key: "phone", type: "text", label: "Phone number" },
      ],
    });
    const drafted = await tool("draft_form", {
      name: followed.name,
      formId: created.id,
      updatedAt: followed.updatedAt,
      definition: agentDraft,
    });
    assert.equal(drafted.status, 200, JSON.stringify(drafted.body));
    const agentForm = await ok<FormDetail>(
      await call("GET", `/api/admin/forms/${created.id}`, undefined, boss),
    );
    assert.deepEqual(outline(agentForm.layout, agentForm.draft), [
      ["[Heading]", "name", "[Image]", "company", "message", "budget"],
      ["phone"],
    ]);

    // An agent that rebuilds the form with new step ids loses no block:
    // each new step takes the old one's place, and the old ids back put
    // everything back. Nothing it writes alone touches the stored layout.
    const renamed = structuredClone(agentForm.draft);
    const oldIds = renamed.steps.map((item) => item.id);
    renamed.steps.forEach((item, at) => {
      item.id = `renamed${at + 1}`;
    });
    const rebuilt = await tool("draft_form", {
      name: agentForm.name,
      formId: created.id,
      updatedAt: agentForm.updatedAt,
      definition: renamed,
    });
    assert.equal(rebuilt.status, 200, JSON.stringify(rebuilt.body));
    const rebuiltForm = await ok<FormDetail>(
      await call("GET", `/api/admin/forms/${created.id}`, undefined, boss),
    );
    assert.deepEqual(outline(rebuiltForm.layout, rebuiltForm.draft), [
      ["[Heading]", "name", "[Image]", "company", "message", "budget"],
      ["phone"],
    ]);
    // Down to one step: the second step's field and every block remain.
    const merged = structuredClone(rebuiltForm.draft);
    const [only, second] = merged.steps;
    assert.ok(only && second);
    only.fields.push(...second.fields);
    merged.steps = [only];
    const mergedForm = await ok<FormDetail>(
      await call(
        "PATCH",
        `/api/admin/forms/${created.id}`,
        { draft: merged, updatedAt: rebuiltForm.updatedAt },
        boss,
      ),
    );
    assert.deepEqual(outline(mergedForm.layout, mergedForm.draft), [
      ["[Heading]", "name", "[Image]", "company", "message", "budget", "phone"],
    ]);
    const restored = structuredClone(agentForm.draft);
    restored.steps.forEach((item, at) => {
      item.id = oldIds[at] as string;
    });
    const back = await ok<FormDetail>(
      await call(
        "PATCH",
        `/api/admin/forms/${created.id}`,
        { draft: restored, updatedAt: mergedForm.updatedAt },
        boss,
      ),
    );
    assert.deepEqual(outline(back.layout, back.draft), [
      ["[Heading]", "name", "[Image]", "company", "message", "budget"],
      ["phone"],
    ]);
    assert.ok(holds(await stored(), website), "still the stored layout");

    // A layout stored in a shape this version can't read shows the plain
    // form, says so, and is replaced by the next save.
    await db
      .update(schema.forms)
      .set({ layout: { ROOT: { nonsense: true } } })
      .where(eq(schema.forms.id, created.id));
    const unreadable = await ok<FormDetail>(
      await call("GET", `/api/admin/forms/${created.id}`, undefined, boss),
    );
    assert.equal(unreadable.layout, null);
    assert.equal(unreadable.unreadableLayout, true);
    // Publishing would put the fields alone live in its place, and a
    // definition saved alone leaves it as it is.
    const blocked = await call(
      "POST",
      `/api/admin/forms/${created.id}/publish`,
      undefined,
      boss,
    );
    assert.equal(blocked.status, 409);
    assert.match(await blocked.text(), /layout can't be read/);
    await ok<FormDetail>(
      await call(
        "PATCH",
        `/api/admin/forms/${created.id}`,
        { draft: unreadable.draft },
        boss,
      ),
    );
    assert.deepEqual(await stored(), { ROOT: { nonsense: true } });
    const repaired = await ok<FormDetail>(
      await call(
        "PATCH",
        `/api/admin/forms/${created.id}`,
        {
          draft: unreadable.draft,
          layout: layoutFromDefinition(unreadable.draft),
        },
        boss,
      ),
    );
    assert.equal(repaired.unreadableLayout, undefined);
    assert.ok(repaired.layout);

    // Duplicating keeps the draft's layout.
    const withBlocks = await ok<FormDetail>(
      await call(
        "PATCH",
        `/api/admin/forms/${created.id}`,
        {
          draft: repaired.draft,
          layout: addBlock(
            repaired.layout as FormLayout,
            repaired.draft.steps[0]?.id as string,
            "note",
            "Text",
            { text: "We reply within a day." },
          ),
        },
        boss,
      ),
    );
    const copy = await ok<FormDetail>(
      await call(
        "POST",
        `/api/admin/forms/${created.id}/duplicate`,
        undefined,
        boss,
      ),
      201,
    );
    formIds.push(copy.id);
    assert.deepEqual(copy.layout, withBlocks.layout);
    assert.equal(copy.publishedLayout, null);
    assert.ok(
      Object.values(copy.layout as unknown as PageContent).some(
        (node) => node.props.text === "We reply within a day.",
      ),
    );
  } finally {
    if (toolTurnedOn)
      await db
        .delete(schema.agentToolSettings)
        .where(eq(schema.agentToolSettings.name, "draft_form"));
    if (formIds.length)
      await db.delete(schema.forms).where(inArray(schema.forms.id, formIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
