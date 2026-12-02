import assert from "node:assert/strict";
import test from "node:test";
import {
  type FormDetail,
  type FormList,
  type FormResults,
  type FormSubmitResult,
  formFields,
  type PublicForm,
  type Submission,
  type SubmissionList,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema, sql } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createForms } from "../../src/modules/forms/service.js";
import { testIp } from "./client-ip.js";

// PRD 73: forms built in the admin, published, filled in on the site and
// worked in the inbox. Nothing here leaves the process.

const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

async function waitFor<T>(
  check: () => Promise<T | undefined | null | false>,
  what: string,
  ms = 5_000,
): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value as T;
    if (Date.now() > until) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

test("forms are built, published, submitted with their context and worked in the inbox", {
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
  const auth = createAuth(db, env);
  const app = createApp(db, auth, env);
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const users: string[] = [];
  const formIds: string[] = [];
  const visitor = crypto.randomUUID();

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
        [CLIENT_IP_HEADER]: testIp(),
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok<T>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
  }
  async function account(name: string) {
    const response = await call("POST", "/api/auth/sign-up/email", {
      email: `${name}-${suffix}@example.com`,
      name,
      password: "correct-horse-battery-staple",
    });
    const result = await ok<{ user: { id: string } }>(response);
    users.push(result.user.id);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { id: result.user.id, cookie };
  }
  const human = { elapsedMs: 6000, nickname: "" };

  try {
    const boss = await account("forms-admin");
    const member = await account("forms-member");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, boss.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, boss.id));

    // Admin routes: 401 signed out, 403 without the role.
    assert.equal((await call("GET", "/api/admin/forms")).status, 401);
    assert.equal(
      (await call("GET", "/api/admin/forms", undefined, member.cookie)).status,
      403,
    );
    assert.equal(
      (await call("POST", "/api/admin/forms", { name: "Nope" }, member.cookie))
        .status,
      403,
    );

    // A two-step demo request from its template, still a draft.
    const created = await ok<FormDetail>(
      await call(
        "POST",
        "/api/admin/forms",
        { name: `Demo ${suffix}`, template: "demo" },
        boss.cookie,
      ),
      201,
    );
    formIds.push(created.id);
    assert.equal(created.status, "draft");
    assert.equal(created.draft.steps.length, 2);
    assert.equal(created.slug, `demo-${suffix}`);
    const draftView = await ok<PublicForm>(
      await call("GET", `/api/forms/${created.slug}`),
    );
    assert.equal(draftView.definition, null);
    assert.equal(
      (
        await call("POST", `/api/forms/${created.id}/submissions`, {
          answers: {},
          ...human,
        })
      ).status,
      409,
    );

    // Add a phone field to the first step, move it to the top, publish.
    const draft = structuredClone(created.draft);
    const first = draft.steps[0];
    assert.ok(first);
    first.fields.unshift({
      id: "fphone",
      key: "phone",
      type: "phone",
      label: "Phone",
    });
    const saved = await ok<FormDetail>(
      await call(
        "PATCH",
        `/api/admin/forms/${created.id}`,
        { draft, updatedAt: created.updatedAt },
        boss.cookie,
      ),
    );
    assert.equal(saved.unpublished, true);
    // A save based on an old copy is refused.
    assert.equal(
      (
        await call(
          "PATCH",
          `/api/admin/forms/${created.id}`,
          { draft, updatedAt: created.updatedAt },
          boss.cookie,
        )
      ).status,
      409,
    );
    const live = await ok<FormDetail>(
      await call(
        "POST",
        `/api/admin/forms/${created.id}/publish`,
        undefined,
        boss.cookie,
      ),
    );
    assert.equal(live.status, "live");
    assert.equal(live.unpublished, false);

    // A later draft change doesn't reach visitors until it is published.
    const renamed = structuredClone(live.draft);
    const phone = renamed.steps[0]?.fields[0];
    assert.ok(phone);
    phone.label = "Mobile number";
    await ok(
      await call(
        "PATCH",
        `/api/admin/forms/${created.id}`,
        { draft: renamed },
        boss.cookie,
      ),
    );
    const visible = await ok<PublicForm>(
      await call("GET", `/api/forms/${created.id}`),
    );
    assert.ok(visible.definition);
    assert.equal(formFields(visible.definition)[0]?.label, "Phone");

    const submit = (body: Record<string, unknown>, cookie?: string) =>
      call(
        "POST",
        `/api/forms/${created.slug}/submissions`,
        { ...human, ...body },
        cookie,
      );

    // Required fields: the server names each one.
    const missing = await ok<FormSubmitResult>(
      await submit({ answers: { name: "Ada" } }),
    );
    assert.equal(missing.ok, false);
    assert.ok(!missing.ok);
    assert.equal(missing.errors.email, "Enter your email address");
    assert.equal(missing.errors.goals, "Choose at least one");
    assert.equal(missing.errors.name, undefined);
    const badEmail = await ok<FormSubmitResult>(
      await submit({
        answers: {
          name: "Ada",
          email: "not-an-email",
          company: "Analytical",
          team_size: "11-50",
          goals: ["grow-sign-ups"],
        },
      }),
    );
    assert.ok(!badEmail.ok);
    assert.equal(badEmail.errors.email, "Enter a valid email address");

    // Bots are answered like a success and kept as spam.
    const answers = {
      name: "Ada Lovelace",
      email: `Ada-${suffix}@Example.com`,
      company: "Analytical Engines",
      team_size: "11-50",
      goals: ["grow-sign-ups"],
      // Hidden by its rule (only for "Something else"): dropped.
      goals_other: "should not be kept",
      timeline: "this-month",
      unknown_key: "ignored",
    };
    const honeypot = await ok<FormSubmitResult>(
      await submit({ answers, nickname: "bot" }),
    );
    assert.deepEqual(honeypot, { ok: true, id: null });
    const tooFast = await ok<FormSubmitResult>(
      await submit({ answers, elapsedMs: 200 }),
    );
    assert.deepEqual(tooFast, { ok: true, id: null });

    // A real one, with campaign tags, click ids and a first touch.
    await db.insert(schema.firstTouches).values({
      visitorId: visitor,
      landingPath: "/pricing",
      referrer: "news.ycombinator.com",
      utm: { utm_source: "hn" },
      firstSeenAt: new Date(Date.now() - 86_400_000),
    });
    const accepted = await ok<FormSubmitResult>(
      await submit(
        {
          answers,
          page: "/demo?utm_source=google",
          title: "Book a demo",
          referrer: "https://www.google.com/search?q=x",
          utm: { source: "google", campaign: "brand" },
          clickIds: { gclid: "abc123" },
          locale: "en-GB",
        },
        `exp_vid=${visitor}`,
      ),
    );
    assert.ok(accepted.ok && accepted.id);
    const [stored] = await db
      .select()
      .from(schema.formSubmissions)
      .where(eq(schema.formSubmissions.id, accepted.id));
    assert.ok(stored);
    assert.equal(stored.status, "new");
    assert.equal(stored.email, `ada-${suffix}@example.com`);
    assert.equal(stored.answers.goals_other, undefined);
    assert.equal(stored.answers.unknown_key, undefined);
    assert.deepEqual(stored.answers.goals, ["grow-sign-ups"]);
    const context = stored.context as Submission["context"];
    assert.equal(context.page, "/demo");
    assert.equal(context.referrer, "google.com");
    assert.deepEqual(context.utm, { source: "google", campaign: "brand" });
    assert.deepEqual(context.clickIds, { gclid: "abc123" });
    assert.equal(context.firstTouch?.landingPath, "/pricing");
    assert.equal(context.device, "desktop");
    assert.equal(context.locale, "en-GB");
    assert.equal(context.spamReason, null);

    // The submission is a stored event experiments can count.
    const event = await waitFor(
      async () =>
        (
          await db
            .select()
            .from(schema.analyticsEvents)
            .where(
              sql`${schema.analyticsEvents.name} = 'form.submitted' and ${schema.analyticsEvents.properties}->>'form' = ${created.id}`,
            )
        )[0],
      "the form.submitted event",
    );
    assert.equal(event.visitorId, visitor);
    assert.equal(event.path, "/demo");

    // The list shows the new count; spam isn't counted.
    const list = await ok<FormList>(
      await call("GET", "/api/admin/forms", undefined, boss.cookie),
    );
    const summary = list.forms.find((form) => form.id === created.id);
    assert.equal(summary?.submissions, 1);
    assert.equal(summary?.newSubmissions, 1);
    assert.equal(summary?.unpublished, true);

    // The inbox: new and read by default; spam on its own tab.
    const base = `/api/admin/forms/${created.id}/submissions`;
    const inbox = await ok<SubmissionList>(
      await call("GET", base, undefined, boss.cookie),
    );
    assert.equal(inbox.total, 1);
    assert.equal(inbox.counts.spam, 2);
    assert.ok(inbox.fields.some((field) => field.key === "phone"));
    const spam = await ok<SubmissionList>(
      await call("GET", `${base}?status=spam`, undefined, boss.cookie),
    );
    assert.equal(spam.total, 2);
    assert.ok(spam.submissions.every((entry) => entry.context.spamReason));
    const searched = await ok<SubmissionList>(
      await call("GET", `${base}?q=analytical`, undefined, boss.cookie),
    );
    assert.equal(searched.total, 1);
    const none = await ok<SubmissionList>(
      await call("GET", `${base}?q=nobody`, undefined, boss.cookie),
    );
    assert.equal(none.total, 0);

    // Opening one marks it read.
    const opened = await ok<Submission>(
      await call("GET", `${base}/${accepted.id}`, undefined, boss.cookie),
    );
    assert.equal(opened.status, "read");

    // CSV: one column per field, then the context.
    const csv = await call(
      "GET",
      `${base}/export?status=all`,
      undefined,
      boss.cookie,
    );
    assert.equal(csv.status, 200);
    assert.match(csv.headers.get("content-type") ?? "", /text\/csv/);
    const [header, line] = (await csv.text()).split("\r\n");
    assert.ok(header?.includes("Work email"));
    assert.ok(header?.includes("UTM source"));
    assert.ok(header?.includes("First landing page"));
    assert.ok(line?.includes("Grow sign-ups"));
    assert.ok(line?.includes("/pricing"));
    assert.ok(line?.includes("abc123"));

    // Bulk: archive, star, then restore one from spam.
    await ok(
      await call(
        "POST",
        `${base}/bulk`,
        { ids: [accepted.id], action: "archive" },
        boss.cookie,
      ),
    );
    const archived = await ok<SubmissionList>(
      await call("GET", `${base}?status=archived`, undefined, boss.cookie),
    );
    assert.equal(archived.total, 1);
    assert.equal(archived.counts.inbox, 0);
    const spamId = spam.submissions[0]?.id;
    assert.ok(spamId);
    await ok(
      await call(
        "POST",
        `${base}/bulk`,
        { ids: [spamId], action: "restore" },
        boss.cookie,
      ),
    );
    await ok(
      await call(
        "POST",
        `${base}/bulk`,
        { ids: [spamId], action: "star" },
        boss.cookie,
      ),
    );
    const starred = await ok<SubmissionList>(
      await call("GET", `${base}?status=starred`, undefined, boss.cookie),
    );
    assert.equal(starred.total, 1);
    // Bulk changes are audited against the form.
    const audited = await waitFor(
      async () =>
        (
          await db
            .select()
            .from(schema.auditLog)
            .where(eq(schema.auditLog.targetId, created.id))
        ).length >= 4,
      "audit rows for the form",
    );
    assert.ok(audited);

    // Results: views, starts, step completions and submissions.
    const now = new Date();
    const viewers = [crypto.randomUUID(), crypto.randomUUID(), visitor];
    await db.insert(schema.analyticsEvents).values([
      ...viewers.map((id) => ({
        id: crypto.randomUUID(),
        name: "form_viewed",
        source: "client",
        visitorId: id,
        properties: { form: created.id },
        occurredAt: now,
      })),
      ...viewers.slice(1).map((id) => ({
        id: crypto.randomUUID(),
        name: "form_started",
        source: "client",
        visitorId: id,
        properties: { form: created.id },
        occurredAt: now,
      })),
      {
        id: crypto.randomUUID(),
        name: "form_step_completed",
        source: "client",
        visitorId: visitor,
        properties: { form: created.id, step: "s1" },
        occurredAt: now,
      },
    ]);
    const results = await ok<FormResults>(
      await call(
        "GET",
        `/api/admin/forms/${created.id}/results?days=7`,
        undefined,
        boss.cookie,
      ),
    );
    assert.equal(results.views, 3);
    assert.equal(results.starts, 2);
    // The restored spam is counted again: two real submissions now.
    assert.equal(results.submissions, 2);
    // Only the visitor who saw and started it counts towards the rates.
    assert.equal(results.sentAfterView, 1);
    assert.equal(results.sentAfterStart, 1);
    assert.deepEqual(
      results.steps.map((step) => step.completed),
      [1, 1],
    );
    assert.equal(results.daily.length, 8);
    assert.equal(results.daily.at(-1)?.views, 3);
    assert.ok(results.sources.some((entry) => entry.source === "google"));

    // An admin adds one by hand and corrects it. No answer is required, each
    // given must be valid, and results leave hand-typed answers out.
    const empty = await call("POST", base, { answers: {} }, boss.cookie);
    assert.equal(empty.status, 400);
    const invalid = await call(
      "POST",
      base,
      { answers: { email: "not-an-email" } },
      boss.cookie,
    );
    assert.equal(invalid.status, 400);
    assert.match(await invalid.text(), /valid email/);
    const added = await ok<Submission>(
      await call(
        "POST",
        base,
        { answers: { name: "Grace", email: `Grace-${suffix}@Example.com` } },
        boss.cookie,
      ),
      201,
    );
    assert.equal(added.status, "read");
    assert.equal(added.email, `grace-${suffix}@example.com`);
    assert.equal(added.context.addedBy?.name, "forms-admin");
    const edited = await ok<Submission>(
      await call(
        "PATCH",
        `${base}/${added.id}`,
        {
          answers: {
            name: "Grace Hopper",
            email: `grace-${suffix}@example.com`,
          },
        },
        boss.cookie,
      ),
    );
    assert.equal(edited.answers.name, "Grace Hopper");
    assert.equal(edited.context.editedBy?.name, "forms-admin");
    assert.equal(edited.context.addedBy?.name, "forms-admin");
    const found = await ok<SubmissionList>(
      await call("GET", `${base}?q=hopper`, undefined, boss.cookie),
    );
    assert.equal(found.total, 1);
    const after = await ok<FormResults>(
      await call(
        "GET",
        `/api/admin/forms/${created.id}/results?days=7`,
        undefined,
        boss.cookie,
      ),
    );
    assert.equal(after.submissions, 2);
    const handAudited = await waitFor(
      async () =>
        (
          await db
            .select()
            .from(schema.auditLog)
            .where(
              inArray(schema.auditLog.action, [
                "form.submission_added",
                "form.submission_edited",
              ]),
            )
        ).filter((entry) => entry.targetId === created.id).length === 2,
      "audit rows for hand-typed answers",
    );
    assert.ok(handAudited);

    // The daily limit: past it, answers are kept as spam. Two visitors
    // have sent it; the one typed in by hand doesn't count.
    const capped = structuredClone(renamed);
    capped.settings.dailyCap = 3;
    await ok(
      await call(
        "PATCH",
        `/api/admin/forms/${created.id}`,
        { draft: capped },
        boss.cookie,
      ),
    );
    await ok(
      await call(
        "POST",
        `/api/admin/forms/${created.id}/publish`,
        undefined,
        boss.cookie,
      ),
    );
    const third = await ok<FormSubmitResult>(await submit({ answers }));
    assert.ok(third.ok && third.id);
    const over = await ok<FormSubmitResult>(await submit({ answers }));
    assert.deepEqual(over, { ok: true, id: null });

    // Closed: the block shows the message and posts are refused.
    const closed = await ok<FormDetail>(
      await call(
        "POST",
        `/api/admin/forms/${created.id}/close`,
        undefined,
        boss.cookie,
      ),
    );
    assert.equal(closed.status, "closed");
    const closedView = await ok<PublicForm>(
      await call("GET", `/api/forms/${created.id}`),
    );
    assert.equal(closedView.status, "closed");
    assert.equal((await submit({ answers })).status, 409);
    await ok(
      await call(
        "POST",
        `/api/admin/forms/${created.id}/reopen`,
        undefined,
        boss.cookie,
      ),
    );

    // Duplicate and delete: the copy is a draft; deleting takes its answers.
    const copy = await ok<FormDetail>(
      await call(
        "POST",
        `/api/admin/forms/${created.id}/duplicate`,
        undefined,
        boss.cookie,
      ),
      201,
    );
    formIds.push(copy.id);
    assert.equal(copy.status, "draft");
    assert.equal(copy.slug, `demo-${suffix}-copy`);

    // Copies made at once (the list's bulk Duplicate) each get a slug.
    const copies = await Promise.all(
      [1, 2, 3].map(async () =>
        ok<FormDetail>(
          await call(
            "POST",
            `/api/admin/forms/${copy.id}/duplicate`,
            undefined,
            boss.cookie,
          ),
          201,
        ),
      ),
    );
    formIds.push(...copies.map((item) => item.id));
    assert.equal(new Set(copies.map((item) => item.slug)).size, 3);

    // A page with a Form block showing the form is listed on it, and so is
    // one holding a reusable component whose main shows it (PRD 78), named
    // with the component; a deleted component's pages aren't.
    const pageId = crypto.randomUUID();
    const holderId = crypto.randomUUID();
    const componentId = crypto.randomUUID();
    await db.insert(schema.pages).values({
      id: pageId,
      slug: `forms-${suffix}`,
      title: "Talk to us",
      content: { ROOT: { props: { formId: copy.id } } },
    });
    await db.insert(schema.siteComponents).values({
      id: componentId,
      name: `Contact card ${suffix}`,
      draft: {
        tree: {
          ROOT: { type: { resolvedName: "Page" }, props: {}, nodes: ["form"] },
          form: { type: { resolvedName: "Form" }, props: { formId: copy.id } },
        },
        props: [],
        variants: [],
      },
    });
    await db.insert(schema.pages).values({
      id: holderId,
      slug: `forms-card-${suffix}`,
      title: "Contact",
      content: {
        ROOT: { type: { resolvedName: "Page" }, props: {}, nodes: ["card"] },
        card: {
          type: { resolvedName: "ComponentInstance" },
          props: { component: componentId, values: {}, overrides: [] },
        },
      },
    });
    try {
      const usedOn = async () =>
        (
          await ok<FormDetail>(
            await call(
              "GET",
              `/api/admin/forms/${copy.id}`,
              undefined,
              boss.cookie,
            ),
          )
        ).pages.map((page) => [page.path, page.title]);
      assert.deepEqual(await usedOn(), [
        [`/forms-${suffix}`, "Talk to us"],
        [`/forms-card-${suffix}`, `Contact (in Contact card ${suffix})`],
      ]);
      await db
        .update(schema.siteComponents)
        .set({ deletedAt: new Date() })
        .where(eq(schema.siteComponents.id, componentId));
      assert.deepEqual(await usedOn(), [[`/forms-${suffix}`, "Talk to us"]]);
    } finally {
      await db
        .delete(schema.pages)
        .where(inArray(schema.pages.id, [pageId, holderId]));
      await db
        .delete(schema.siteComponents)
        .where(eq(schema.siteComponents.id, componentId));
    }
    await ok(
      await call(
        "DELETE",
        `/api/admin/forms/${created.id}`,
        undefined,
        boss.cookie,
      ),
    );
    const left = await db
      .select()
      .from(schema.formSubmissions)
      .where(eq(schema.formSubmissions.formId, created.id));
    assert.equal(left.length, 0);

    // Turnstile, when set up: a failed check is kept as spam.
    const checks: string[] = [];
    const guarded = createForms(db, {
      turnstile: { siteKey: "site-key", secretKey: "secret-key" },
      transport: (async (_url: string | URL | Request, init?: RequestInit) => {
        const body = new URLSearchParams(String(init?.body));
        checks.push(body.get("response") ?? "");
        return new Response(
          JSON.stringify({ success: body.get("response") === "good" }),
        );
      }) as typeof fetch,
    });
    const guardedForm = await guarded.create(
      { name: `Guarded ${suffix}`, template: "newsletter" },
      boss.id,
    );
    formIds.push(guardedForm.id);
    await guarded.publish(guardedForm.id);
    assert.equal(
      (await guarded.publicForm(guardedForm.id)).turnstileSiteKey,
      "site-key",
    );
    const meta = {
      visitorId: null,
      userId: null,
      userEmail: null,
      userAgent: browser,
      country: null,
      ip: "198.51.100.7",
    };
    const subscribe = {
      answers: { email: `turnstile-${suffix}@example.com`, consent: true },
      ...human,
    };
    assert.deepEqual(
      await guarded.submit(
        guardedForm.id,
        { ...subscribe, turnstileToken: "bad" },
        meta,
      ),
      { ok: true, id: null },
    );
    const passed = await guarded.submit(
      guardedForm.id,
      { ...subscribe, turnstileToken: "good" },
      meta,
    );
    assert.ok(passed.ok && passed.id);
    assert.deepEqual(checks, ["bad", "good"]);
  } finally {
    if (formIds.length)
      await db.delete(schema.forms).where(inArray(schema.forms.id, formIds));
    await db
      .delete(schema.firstTouches)
      .where(eq(schema.firstTouches.visitorId, visitor));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
