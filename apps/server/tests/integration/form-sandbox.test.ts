import assert from "node:assert/strict";
import test from "node:test";
import { formTemplate } from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import {
  createForms,
  type FormSubmitted,
} from "../../src/modules/forms/service.js";

// A sandbox form (PRD 106): the site's "Try it here" form. Its answers stay
// in its own inbox, and no listener (destinations, which reach the
// audience, webhooks or hooks) hears of them; a form like it that isn't a
// sandbox is heard as usual. The form.submitted event, which is analytics,
// still goes out.

test("a sandbox form keeps its answers in its inbox and sends them nowhere", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const { db, pool } = createDatabase(process.env.TEST_DATABASE_URL as string);
  const heard: FormSubmitted[] = [];
  const events: string[] = [];
  const forms = createForms(db, {
    events: {
      enqueue: async (batch) => {
        for (const event of batch) events.push(event.name);
      },
    },
  });
  forms.onSubmitted((event) => {
    heard.push(event);
  });
  const suffix = Date.now().toString(36);
  const ids: string[] = [];
  const meta = {
    visitorId: null,
    userId: null,
    userEmail: null,
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
    country: null,
    ip: "198.51.100.9",
  };
  const human = { elapsedMs: 6000, nickname: "" };
  try {
    const base = formTemplate("feedback").definition();
    const make = async (name: string, sandbox: boolean) => {
      const form = await forms.create({ name: `${name} ${suffix}` }, null, {
        ...base,
        settings: { ...base.settings, ...(sandbox ? { sandbox: true } : {}) },
      });
      ids.push(form.id);
      await forms.publish(form.id);
      return form;
    };
    const sandbox = await make("Sandbox", true);
    const real = await make("Real", false);
    // No email: a sandbox asks for nothing personal.
    const answers = { score: 9, love: "Trying it in place" };

    const tried = await forms.submit(sandbox.id, { answers, ...human }, meta);
    assert.ok(tried.ok && tried.id, "the sandbox takes the answer");
    const kept = await db
      .select({ id: schema.formSubmissions.id })
      .from(schema.formSubmissions)
      .where(eq(schema.formSubmissions.formId, sandbox.id));
    assert.equal(kept.length, 1, "and keeps it in its own inbox");
    assert.equal(heard.length, 0, "but no listener hears of it");
    assert.deepEqual(events, ["form.submitted"]);

    const sent = await forms.submit(real.id, { answers, ...human }, meta);
    assert.ok(sent.ok && sent.id);
    assert.deepEqual(
      heard.map((event) => event.form.id),
      [real.id],
      "a form that isn't a sandbox is heard as usual",
    );
  } finally {
    if (ids.length)
      await db.delete(schema.forms).where(inArray(schema.forms.id, ids));
    await pool.end();
  }
});
