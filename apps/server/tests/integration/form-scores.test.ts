import assert from "node:assert/strict";
import test from "node:test";
import {
  type FormDetail,
  type FormScores,
  type FormSubmitResult,
  formScoreLimit,
  type OverlaySummary,
} from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { CLIENT_IP_HEADER } from "../../src/lib/client-ip.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { testIp } from "./client-ip.js";

// PRD 95: a 0–10 question's NPS, in the form's results and in the results
// of the overlay it was sent from, with the follow-ups by group.

const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

test("an NPS question's score shows in the form's and the overlay's results", {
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
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
  const users: string[] = [];
  const pageIds: string[] = [];
  const formIds: string[] = [];

  async function call(
    method: string,
    path: string,
    cookie?: string,
    body?: unknown,
  ) {
    return app.request(path, {
      method,
      redirect: "manual",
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
  async function signup(name: string) {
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
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return { cookie, id: result.user.id as string };
  }

  try {
    const admin = await signup("scores-admin");
    const member = await signup("scores-member");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));

    // The NPS template: 0–10, then "What would make it a 10?" below 9.
    const form = await ok<FormDetail>(
      await call("POST", "/api/admin/forms", admin.cookie, {
        name: `NPS ${suffix}`,
        template: "feedback",
      }),
      201,
    );
    formIds.push(form.id);
    await ok(
      await call("POST", `/api/admin/forms/${form.id}/publish`, admin.cookie),
    );
    const overlay = await ok<OverlaySummary>(
      await call("POST", "/api/admin/overlays", admin.cookie, {
        title: `NPS overlay ${suffix}`,
        starter: "feedback",
        formId: form.id,
      }),
      201,
    );
    pageIds.push(overlay.id);
    await ok(
      await call(
        "POST",
        `/api/admin/pages/${overlay.id}/publish`,
        admin.cookie,
      ),
    );

    const submit = (score: number, inOverlay: boolean, improve?: string) =>
      call("POST", `/api/forms/${form.slug}/submissions`, undefined, {
        elapsedMs: 6000,
        nickname: "",
        page: `/scores-${suffix}`,
        answers: { score, ...(improve ? { improve } : {}) },
        ...(inOverlay ? { overlay: overlay.id } : {}),
      });
    // From the overlay: 6 promoters, 2 passives, 2 detractors: NPS 40.
    const fromOverlay: [number, string?][] = [
      [10],
      [10],
      [9],
      [9],
      [10],
      [9],
      [8, "Faster pages"],
      [7],
      [3, "More templates"],
      [0, "It kept crashing"],
    ];
    for (const [score, improve] of fromOverlay) {
      const sent = await ok<FormSubmitResult>(
        await submit(score, true, improve),
      );
      assert.ok(sent.ok);
    }
    // Two more detractors from a page, not the overlay.
    await ok(await submit(2, false));
    await ok(await submit(5, false));
    // One an admin typed in doesn't count, as in Results.
    await ok(
      await call(
        "POST",
        `/api/admin/forms/${form.id}/submissions`,
        admin.cookie,
        { answers: { score: 0 } },
      ),
      201,
    );

    // Admins only.
    assert.equal(
      (await call("GET", `/api/admin/forms/${form.id}/scores`)).status,
      401,
    );
    assert.equal(
      (
        await call(
          "GET",
          `/api/admin/forms/${form.id}/scores?days=7`,
          member.cookie,
        )
      ).status,
      403,
    );

    // The overlay's results: only its ten answers.
    const fromIt = await ok<FormScores>(
      await call(
        "GET",
        `/api/admin/forms/${form.id}/scores?days=7&overlay=${overlay.id}`,
        admin.cookie,
      ),
    );
    assert.equal(fromIt.submissions, 10);
    const nps = fromIt.scores.find((score) => score.field === "score");
    assert.ok(nps && nps.type === "nps");
    assert.equal(nps.score, 40);
    assert.deepEqual([nps.promoters, nps.passives, nps.detractors], [6, 2, 2]);
    assert.equal(nps.answers, 10);
    assert.equal(nps.weeks.at(-1)?.score, 40);
    // "What would make it a 10?", by group.
    const improve = nps.followUps.find((item) => item.field === "improve");
    assert.deepEqual(
      improve?.groups.map((group) => [group.key, group.count]),
      [
        ["passives", 1],
        ["detractors", 2],
      ],
    );
    assert.deepEqual(
      improve?.groups[1]?.answers.map((answer) => answer.text).sort(),
      ["It kept crashing", "More templates"],
    );

    // The form's own results: all twelve, so 6 − 4 of 12 is 17.
    const all = await ok<FormScores>(
      await call(
        "GET",
        `/api/admin/forms/${form.id}/scores?days=7`,
        admin.cookie,
      ),
    );
    assert.equal(all.submissions, 12);
    assert.equal(all.total, 12);
    const overall = all.scores.find((score) => score.field === "score");
    assert.ok(overall && overall.type === "nps");
    assert.equal(overall.score, 17);
    assert.equal(overall.detractors, 4);

    // Past the limit, scores read the newest and say how many there were.
    const older = new Date(Date.now() - 86_400_000);
    await db.insert(schema.formSubmissions).values(
      Array.from({ length: formScoreLimit }, (_, at) => ({
        id: `${form.id}-bulk-${at}`,
        formId: form.id,
        answers: { score: 10 },
        context: {},
        createdAt: older,
      })),
    );
    const capped = await ok<FormScores>(
      await call(
        "GET",
        `/api/admin/forms/${form.id}/scores?days=7`,
        admin.cookie,
      ),
    );
    assert.equal(capped.submissions, formScoreLimit);
    assert.equal(capped.total, formScoreLimit + 12);

    // Turned off, the question has no score.
    const detail = await ok<FormDetail>(
      await call("GET", `/api/admin/forms/${form.id}`, admin.cookie),
    );
    const draft = structuredClone(detail.draft);
    const field = draft.steps[0]?.fields[0];
    assert.ok(field);
    field.score = "off";
    await ok(
      await call("PATCH", `/api/admin/forms/${form.id}`, admin.cookie, {
        draft,
      }),
    );
    await ok(
      await call("POST", `/api/admin/forms/${form.id}/publish`, admin.cookie),
    );
    const off = await ok<FormScores>(
      await call(
        "GET",
        `/api/admin/forms/${form.id}/scores?days=7`,
        admin.cookie,
      ),
    );
    assert.equal(
      off.scores.some((score) => score.field === "score"),
      false,
    );
  } finally {
    if (pageIds.length)
      await db.delete(schema.pages).where(inArray(schema.pages.id, pageIds));
    if (formIds.length)
      await db.delete(schema.forms).where(inArray(schema.forms.id, formIds));
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
