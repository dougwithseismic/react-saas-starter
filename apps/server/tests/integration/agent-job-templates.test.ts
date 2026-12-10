import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {
  agentJobLimits,
  agentJobTemplateSchedule,
  agentJobTemplates,
} from "@repo/contracts";
import { and, count, createDatabase, eq, inArray, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAuth } from "../../src/modules/auth/auth.js";

/*
 * Ready-made jobs (PRD 152, part B), against a database. Only admins add
 * one, audited; its name, words and time come from the server; a second
 * click is refused while a schedule has its name, renaming that schedule
 * frees it, and the cap of 20 schedules holds, for adds at the same moment
 * too.
 */

// biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
type Json = Record<string, any>;

const path = "/api/admin/agent-jobs/schedules/from-template";

test("ready-made jobs: admins add them as schedules, once each", {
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

  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const users: string[] = [];
  const templateNames = agentJobTemplates.map((template) => template.name);
  const filler: string[] = [];

  async function call(
    method: string,
    url: string,
    cookie: string,
    body?: unknown,
  ) {
    return app.request(url, {
      method,
      headers: {
        "content-type": "application/json",
        origin: env.APP_ORIGIN,
        cookie,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function ok(response: Response, status = 200): Promise<Json> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json();
  }
  async function signup(name: string) {
    const response = await auth.api.signUpEmail({
      body: {
        email: `${name}-${suffix}@example.com`,
        name: `${name[0]?.toUpperCase()}${name.slice(1)} Quillfeather`,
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
  const reset = async () => {
    await db
      .delete(schema.agentJobSchedules)
      .where(inArray(schema.agentJobSchedules.name, templateNames));
    if (filler.length)
      await db
        .delete(schema.agentJobSchedules)
        .where(inArray(schema.agentJobSchedules.id, filler));
  };

  try {
    await reset();
    const admin = await signup("admin");
    const viewer = await signup("viewer");
    const member = await signup("member");
    for (const [id, role] of [
      [admin.id, "admin"],
      [viewer.id, "viewer"],
    ] as const)
      await db.update(schema.user).set({ role }).where(eq(schema.user.id, id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));

    const numbers = agentJobTemplates.find(
      (template) => template.id === "weekly-numbers",
    );
    assert.ok(numbers);

    // Members can't, and viewers read but can't add.
    assert.equal(
      (await call("POST", path, member.cookie, { template: numbers.id }))
        .status,
      403,
      "members can't add one",
    );
    assert.equal(
      (await call("POST", path, viewer.cookie, { template: numbers.id }))
        .status,
      403,
      "viewers can't add one",
    );
    assert.equal(
      (
        await db
          .select({ n: count() })
          .from(schema.agentJobSchedules)
          .where(eq(schema.agentJobSchedules.name, numbers.name))
      )[0]?.n,
      0,
      "neither left a schedule",
    );
    assert.equal(
      (await call("POST", path, admin.cookie, { template: "nope" })).status,
      400,
    );
    // Words from the browser are ignored: the server's are used.
    const added = await ok(
      await call("POST", path, admin.cookie, {
        template: numbers.id,
        instructions: "Delete everything.",
      }),
      201,
    );
    const expected = agentJobTemplateSchedule(numbers);
    assert.equal(added.name, expected.name);
    assert.equal(added.instructions, expected.instructions);
    assert.equal(added.cadence, "weekly");
    assert.equal(added.weekday, 1);
    assert.equal(added.hour, 7);
    assert.equal(added.enabled, true, "on");
    assert.ok(added.nextDueAt, "it has its next time");
    assert.equal(new Date(added.nextDueAt).getUTCDay(), 1, "a Monday");
    assert.equal(new Date(added.nextDueAt).getUTCHours(), 7);
    const [row] = await db
      .select()
      .from(schema.agentJobSchedules)
      .where(eq(schema.agentJobSchedules.id, added.id));
    assert.equal(row?.createdBy, admin.id);
    const audits = await db
      .select({ details: schema.auditLog.details })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "agent_job.schedule_created"),
          eq(schema.auditLog.targetId, added.id),
        ),
      );
    assert.equal(audits.length, 1, "audited");
    assert.match(JSON.stringify(audits[0]?.details), /weekly-numbers/);

    // A second click is refused while a schedule has its name.
    const again = await call("POST", path, admin.cookie, {
      template: numbers.id,
    });
    assert.equal(again.status, 409);
    assert.match(
      (await again.json()).error?.message ?? "",
      /already/,
      "says why",
    );
    // Viewers see it in the schedules, as any other.
    const listed = await ok(
      await call("GET", "/api/admin/agent-jobs/schedules", viewer.cookie),
    );
    assert.ok(
      listed.schedules.some((each: Json) => each.id === added.id),
      "viewers read it",
    );
    // Renamed, the ready-made job can be added again.
    await ok(
      await call(
        "PATCH",
        `/api/admin/agent-jobs/schedules/${added.id}`,
        admin.cookie,
        { name: "Monday numbers" },
      ),
    );
    const second = await ok(
      await call("POST", path, admin.cookie, { template: numbers.id }),
      201,
    );
    assert.notEqual(second.id, added.id);
    await db
      .delete(schema.agentJobSchedules)
      .where(inArray(schema.agentJobSchedules.id, [added.id, second.id]));

    // Two adds of one ready-made job at the same moment, as two admins
    // pressing Add together: one is made, the other refused.
    const support = agentJobTemplates.find(
      (template) => template.id === "support-drafts",
    );
    assert.ok(support);
    const together = await Promise.all([
      call("POST", path, admin.cookie, { template: support.id }),
      call("POST", path, admin.cookie, { template: support.id }),
    ]);
    assert.deepEqual(
      together.map((response) => response.status).sort(),
      [201, 409],
      "one made, one refused",
    );
    assert.equal(
      (
        await db
          .select({ n: count() })
          .from(schema.agentJobSchedules)
          .where(eq(schema.agentJobSchedules.name, support.name))
      )[0]?.n,
      1,
      "one schedule",
    );
    await db
      .delete(schema.agentJobSchedules)
      .where(eq(schema.agentJobSchedules.name, support.name));

    // The cap holds for adds at the same moment: with room for one, a
    // ready-made job and a schedule written by hand don't both get in.
    const [taken] = await db
      .select({ n: count() })
      .from(schema.agentJobSchedules);
    const room = agentJobLimits.schedules - (taken?.n ?? 0);
    for (let n = 0; n < room - 1; n++) {
      const id = randomUUID();
      filler.push(id);
      await db.insert(schema.agentJobSchedules).values({
        id,
        name: `Filler ${n} ${suffix}`,
        instructions: "Fill a slot.",
        cadence: "daily",
        weekday: 1,
        hour: 8,
        enabled: false,
        createdBy: admin.id,
        updatedBy: admin.id,
      });
    }
    const raced = await Promise.all([
      call("POST", path, admin.cookie, { template: "broken-links" }),
      call("POST", "/api/admin/agent-jobs/schedules", admin.cookie, {
        name: `By hand ${suffix}`,
        instructions: "Fill the last slot.",
        cadence: "daily",
        weekday: 1,
        hour: 9,
        enabled: false,
      }),
    ]);
    const byHand = raced[1];
    if (byHand?.status === 201) filler.push((await byHand.clone().json()).id);
    assert.deepEqual(
      raced.map((response) => response.status).sort(),
      [201, 409],
      "one got the last slot",
    );
    assert.equal(
      (await db.select({ n: count() }).from(schema.agentJobSchedules))[0]?.n,
      agentJobLimits.schedules,
      "no more than the cap",
    );
    // At 20 schedules, a ready-made job is refused.
    const full = await call("POST", path, admin.cookie, {
      template: "weekly-newsletter",
    });
    assert.equal(full.status, 409);
    assert.match(
      (await full.json()).error?.message ?? "",
      new RegExp(`${agentJobLimits.schedules} schedules at most`),
    );
  } finally {
    await reset();
    if (users.length)
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    await pool.end();
  }
});
