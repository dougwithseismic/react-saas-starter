import assert from "node:assert/strict";
import test from "node:test";
import { formTemplate, type SubmissionContext } from "@repo/contracts";
import { createDatabase, eq, inArray, schema } from "@repo/db";
import {
  createForms,
  type FormSubmitted,
} from "../../src/modules/forms/service.js";

// A sandbox form (PRD 106): the site's "Try it here" form. Its answers stay
// in its own inbox: no listener (destinations, which reach the audience,
// webhooks or hooks) hears of them, and no form.submitted event counts
// them as a conversion or an experiment's goal. Like a form set to keep
// only its answers (the showcases'), it keeps what it asked and the page
// it was sent from, and nothing about who sent it, even when they're
// signed in: anyone in the read-only demo can read its inbox. A form like
// them that keeps everything is heard and kept as usual.

test("a sandbox form keeps only its answers, in its inbox, and sends them nowhere", {
  skip: !process.env.TEST_DATABASE_URL,
}, async () => {
  const { db, pool } = createDatabase(process.env.TEST_DATABASE_URL as string);
  const heard: FormSubmitted[] = [];
  const events: { name: string; userId: string | null }[] = [];
  const forms = createForms(db, {
    events: {
      enqueue: async (batch) => {
        for (const event of batch)
          events.push({ name: event.name, userId: event.userId });
      },
    },
  });
  forms.onSubmitted((event) => {
    heard.push(event);
  });
  const suffix = Date.now().toString(36);
  const ids: string[] = [];
  const userId = `sandbox-user-${suffix}`;
  const email = `sandbox-${suffix}@example.test`;
  // A visitor signed in (as the demo's viewer would be), who came from a
  // campaign, on a phone, in Germany.
  const meta = {
    visitorId: `visitor-${suffix}`,
    userId,
    userEmail: email,
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
    country: "DE",
    ip: "198.51.100.9",
  };
  const visit = {
    page: "/features/forms",
    title: "Forms",
    referrer: "https://news.example.org/post",
    utm: { source: "newsletter", campaign: "launch" },
    clickIds: { gclid: "abc123" },
    locale: "de-DE",
    elapsedMs: 6000,
    nickname: "",
  };
  // No email: a sandbox asks for nothing personal.
  const answers = { score: 9, love: "Trying it in place" };
  const stored = async (formId: string) => {
    const [row] = await db
      .select()
      .from(schema.formSubmissions)
      .where(eq(schema.formSubmissions.formId, formId));
    assert.ok(row);
    return { ...row, context: row.context as SubmissionContext };
  };
  try {
    await db.insert(schema.user).values({ id: userId, name: "Viv", email });
    const base = formTemplate("feedback").definition();
    const make = async (
      name: string,
      settings: { sandbox?: boolean; answersOnly?: boolean },
    ) => {
      const form = await forms.create({ name: `${name} ${suffix}` }, null, {
        ...base,
        settings: { ...base.settings, ...settings },
      });
      ids.push(form.id);
      await forms.publish(form.id);
      return form;
    };
    const sandbox = await make("Sandbox", { sandbox: true });
    const showcase = await make("Showcase", { answersOnly: true });
    const real = await make("Real", {});

    const tried = await forms.submit(sandbox.id, { answers, ...visit }, meta);
    assert.ok(tried.ok && tried.id, "the sandbox takes the answer");
    const kept = await stored(sandbox.id);
    assert.deepEqual(kept.answers, answers, "and keeps it in its own inbox");
    assert.equal(heard.length, 0, "but no listener hears of it");
    assert.deepEqual(events, [], "and it counts as no conversion");

    // Nothing about who sent it: the page it was sent from, and no more.
    const nobody = (row: Awaited<ReturnType<typeof stored>>) => {
      assert.equal(row.userId, null);
      assert.equal(row.visitorId, null);
      assert.equal(row.context.page, "/features/forms");
      assert.equal(row.context.title, "Forms");
      assert.equal(row.context.userId, null);
      assert.equal(row.context.userEmail, null);
      assert.equal(row.context.referrer, null);
      assert.deepEqual(row.context.utm, {});
      assert.deepEqual(row.context.clickIds, {});
      assert.equal(row.context.firstTouch, null);
      assert.deepEqual(row.context.variants, []);
      assert.equal(row.context.locale, null);
      assert.equal(row.context.device, null);
      assert.equal(row.context.country, null);
    };
    nobody(kept);

    // A showcase keeps only its answers too, but is heard and counted.
    const shown = await forms.submit(showcase.id, { answers, ...visit }, meta);
    assert.ok(shown.ok && shown.id);
    nobody(await stored(showcase.id));
    assert.deepEqual(
      heard.map((event) => event.form.id),
      [showcase.id],
    );
    assert.deepEqual(
      events,
      [{ name: "form.submitted", userId: null }],
      "counted on the site, not against the account that sent it",
    );

    // A form that keeps everything keeps who sent it, and is heard.
    const sent = await forms.submit(real.id, { answers, ...visit }, meta);
    assert.ok(sent.ok && sent.id);
    const full = await stored(real.id);
    assert.equal(full.userId, userId);
    assert.equal(full.visitorId, meta.visitorId);
    assert.equal(full.context.userEmail, email);
    assert.equal(full.context.country, "DE");
    assert.equal(full.context.device, "phone");
    assert.deepEqual(full.context.utm, {
      source: "newsletter",
      campaign: "launch",
    });
    assert.deepEqual(
      heard.map((event) => event.form.id),
      [showcase.id, real.id],
      "a form that isn't a sandbox is heard as usual",
    );
    assert.deepEqual(events.at(-1), { name: "form.submitted", userId });
  } finally {
    if (ids.length)
      await db.delete(schema.forms).where(inArray(schema.forms.id, ids));
    await db.delete(schema.user).where(eq(schema.user.id, userId));
    await pool.end();
  }
});
