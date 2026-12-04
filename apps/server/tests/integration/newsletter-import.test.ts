import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import test from "node:test";
import {
  type NewsletterImportCheck,
  type NewsletterImportDone,
  type NewsletterImportFile,
  type NewsletterImportList,
  readOnlyMessage,
} from "@repo/contracts";
import { and, createDatabase, eq, inArray, like, schema } from "@repo/db";
import { createApp } from "../../src/app.js";
import { readEnvironment } from "../../src/config/env.js";
import { createAudience } from "../../src/modules/audience/service.js";
import { createAuth } from "../../src/modules/auth/auth.js";
import { createNewsletterImports } from "../../src/modules/newsletter/imports.js";

/*
 * Newsletter import (PRD 100, part C1), against a database: the dry run
 * writes nothing and says what applying would; applying Substack's posts
 * makes published posts with their own dates (web only, never sent), paid
 * ones split at the break and locked, drafts as drafts, and applying it
 * again adds nothing; subscribers need the admin's word that they
 * subscribed, then join as they stood there (confirmed, unsubscribed, or
 * suppressed after a bounce or complaint) with no email and no signup
 * listener, leaving anyone already here as they were; the read-only demo
 * viewer and members can't run any of it; and the audit keeps counts only.
 */

const root = new URL("../fixtures/newsletter-import/", import.meta.url);

test("newsletter import: dry run, posts, re-run, subscribers, consent, the viewer and the audit", {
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
  const address = (name: string) => `${name}-${suffix}@example.com`;
  /** A fixture folder as the browser sends it, made this run's own. */
  function exportOf(
    platform: string,
    only?: RegExp,
    tag = "",
  ): NewsletterImportFile[] {
    const base = new URL(`${platform}/`, root);
    const files: NewsletterImportFile[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(new URL(dir, base))) {
        const name = `${dir}${entry}`;
        if (statSync(new URL(name, base)).isDirectory()) walk(`${name}/`);
        else if (!only || only.test(name))
          files.push({
            name: name.replaceAll("RUN", suffix),
            text: readFileSync(new URL(name, base), "utf8")
              .replaceAll("RUN", suffix)
              .replace(/@example\.com/gi, `${tag}-${suffix}@example.com`),
          });
      }
    };
    walk("");
    return files;
  }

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
  // biome-ignore lint/suspicious/noExplicitAny: a test's loose read of JSON
  async function ok<T = any>(response: Response, status = 200): Promise<T> {
    assert.equal(response.status, status, await response.clone().text());
    return response.json() as Promise<T>;
  }
  async function signup(name: string) {
    const response = await auth.api.signUpEmail({
      body: {
        email: address(name),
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
  const postsOfRun = () =>
    db
      .select()
      .from(schema.newsletterPosts)
      .where(like(schema.newsletterPosts.origin, `%${suffix}`));
  const peopleOfRun = () =>
    db
      .select()
      .from(schema.subscribers)
      .where(like(schema.subscribers.email, `%-${suffix}@example.com`));

  try {
    const admin = await signup("nl-import-admin");
    const viewer = await signup("nl-import-viewer");
    const member = await signup("nl-import-member");
    await db
      .update(schema.user)
      .set({ role: "admin" })
      .where(eq(schema.user.id, admin.id));
    await db
      .update(schema.user)
      .set({ role: "viewer" })
      .where(eq(schema.user.id, viewer.id));
    await db
      .update(schema.session)
      .set({ passkeyVerifiedAt: new Date() })
      .where(eq(schema.session.userId, admin.id));

    const substackPosts = {
      platform: "substack",
      kind: "posts",
      files: exportOf("substack", /^posts/),
    };

    // Nobody but an admin runs an import; the demo viewer can't dry-run one.
    for (const path of [
      "/api/admin/newsletter/imports/check",
      "/api/admin/newsletter/imports",
    ]) {
      const refused = await ok(
        await call("POST", path, viewer.cookie, substackPosts),
        403,
      );
      assert.equal(refused.error.message, readOnlyMessage);
      await ok(await call("POST", path, member.cookie, substackPosts), 403);
      await ok(await call("POST", path, undefined, substackPosts), 401);
    }

    // The dry run: what importing would do, and nothing written.
    const check = await ok<NewsletterImportCheck>(
      await call(
        "POST",
        "/api/admin/newsletter/imports/check",
        admin.cookie,
        substackPosts,
      ),
    );
    assert.equal(check.rows, 6);
    assert.equal(check.counts.posts, 4);
    assert.equal(check.counts.drafts, 1);
    assert.equal(
      check.counts.paidPosts,
      1,
      "the paid one, not the subscribers-only one",
    );
    assert.equal(check.counts.skipped, 2);
    assert.equal(check.sample.length, 4);
    assert.ok(check.sample.every((row) => row.action === "create"));
    assert.match(
      check.sample.find((row) => row.label === "Why we moved")?.detail ?? "",
      /Published 2025-03-04 · paid after the break/,
    );
    assert.equal(check.problems.length, 2);
    assert.equal((await postsOfRun()).length, 0, "the dry run wrote nothing");

    // Files that aren't the export say so.
    const wrong = await ok(
      await call("POST", "/api/admin/newsletter/imports/check", admin.cookie, {
        platform: "ghost",
        kind: "posts",
        files: [{ name: "export.json", text: "not json" }],
      }),
      400,
    );
    assert.match(wrong.error.message, /Ghost's JSON export/);

    // Applying: published with their own dates, web only, never sent.
    const done = await ok<NewsletterImportDone>(
      await call(
        "POST",
        "/api/admin/newsletter/imports",
        admin.cookie,
        substackPosts,
      ),
    );
    assert.equal(done.counts.posts, 4);
    const posts = await postsOfRun();
    assert.equal(posts.length, 4);
    const byOrigin = new Map(posts.map((post) => [post.origin, post]));
    const paid = byOrigin.get(`substack:101${suffix}`);
    assert.ok(paid);
    assert.equal(paid.status, "published");
    assert.equal(paid.delivery, "web");
    assert.equal(paid.publishedAt?.toISOString(), "2025-03-04T14:00:12.345Z");
    assert.match(paid.slug, /^why-we-moved/);
    assert.match(paid.body, /three reasons/);
    assert.match(paid.paidBody, /Revenue went up/);
    assert.deepEqual(paid.access, { rule: { paid: true }, paywall: null });
    assert.equal(paid.createdBy, admin.id);
    const draft = byOrigin.get(`substack:104${suffix}`);
    assert.equal(draft?.status, "draft");
    assert.equal(draft?.publishedAt, null);
    const sends = await db
      .select()
      .from(schema.newsletterSends)
      .where(
        inArray(
          schema.newsletterSends.postId,
          posts.map((post) => post.id),
        ),
      );
    assert.equal(sends.length, 0, "nothing was sent");

    // The audit keeps counts, never a title or an address.
    const [audit] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, "newsletter.imported"),
          eq(schema.auditLog.targetId, done.id),
        ),
      );
    assert.ok(audit);
    assert.equal(audit.targetType, "newsletter_import");
    const details = JSON.stringify(audit.details);
    assert.match(details, /"platform":"substack"/);
    assert.match(details, /"posts":4/);
    assert.doesNotMatch(details, /Why we moved|why-we-moved/);

    // Again: nothing new.
    const again = await ok<NewsletterImportDone>(
      await call(
        "POST",
        "/api/admin/newsletter/imports",
        admin.cookie,
        substackPosts,
      ),
    );
    assert.equal(again.counts.posts, 0);
    assert.equal(again.counts.unchanged, 4);
    assert.equal((await postsOfRun()).length, 4);

    // Subscribers need the admin's word that they subscribed there.
    const substackPeople = {
      platform: "substack",
      kind: "subscribers",
      files: exportOf("substack", /^email_list/),
    };
    const unconfirmed = await ok(
      await call(
        "POST",
        "/api/admin/newsletter/imports",
        admin.cookie,
        substackPeople,
      ),
      400,
    );
    assert.match(unconfirmed.error.message, /subscribed to this newsletter/);
    assert.equal((await peopleOfRun()).length, 0);

    const people = await ok<NewsletterImportDone>(
      await call("POST", "/api/admin/newsletter/imports", admin.cookie, {
        ...substackPeople,
        consent: true,
      }),
    );
    assert.equal(people.counts.subscribers, 3);
    assert.equal(people.counts.paid, 1);
    assert.equal(people.counts.unsubscribed, 1);
    // With billing off, a paying subscriber's subscription can't move: said.
    assert.equal(people.counts.subscriptions, 0);
    assert.equal(people.counts.unmatched, 1);
    assert.match(people.notes[0] ?? "", /^Billing is off/);
    const ana = (await peopleOfRun()).find(
      (row) => row.email === address("ana"),
    );
    assert.equal(ana?.status, "confirmed");
    assert.equal(ana?.source, "import:substack");
    assert.equal(ana?.consentAt?.toISOString(), "2024-11-02T09:12:44.120Z");
    assert.match(ana?.consentText ?? "", /Subscribed on Substack/);

    // Kit, through the service with listeners watching: who stood where,
    // no signup or confirmation listener, and anyone here left as they are.
    const audience = createAudience(db, env, {
      logger: { info() {}, warn() {} } as never,
    });
    let heard = 0;
    audience.onSubscribed(() => {
      heard += 1;
    });
    audience.onConfirmed(() => {
      heard += 1;
    });
    await db.insert(schema.subscribers).values({
      id: crypto.randomUUID(),
      email: address("ed-here"),
      status: "pending",
      source: "form",
      confirmTokenHash: crypto.randomUUID(),
      unsubscribeTokenHash: crypto.randomUUID(),
    });
    const imports = createNewsletterImports(db, { audience });
    const kitAddress = (name: string) => `${name}-kit-${suffix}@example.com`;
    const kit = {
      platform: "kit" as const,
      kind: "subscribers" as const,
      consent: true,
      files: exportOf("kit", /\.csv$/, "-kit").map((file) => ({
        ...file,
        text: `${file.text}Ed,${address("ed-here")},2024-02-06 09:00:00 UTC,active,,,,,,,,,,\n`,
      })),
    };
    const kitDone = await imports.apply(kit, admin.id);
    assert.deepEqual(
      {
        subscribers: kitDone.counts.subscribers,
        unsubscribed: kitDone.counts.unsubscribed,
        suppressed: kitDone.counts.suppressed,
        unchanged: kitDone.counts.unchanged,
        skipped: kitDone.counts.skipped,
      },
      {
        subscribers: 1,
        unsubscribed: 1,
        suppressed: 2,
        unchanged: 1,
        skipped: 1,
      },
      "ed never confirmed on Kit; ed-here was already here",
    );
    assert.equal(heard, 0, "no signup or confirmation listener ran");
    const after = new Map(
      (await peopleOfRun()).map((row) => [row.email, row.status]),
    );
    assert.equal(after.get(kitAddress("ana")), "confirmed");
    assert.equal(after.get(kitAddress("ben")), "unsubscribed");
    assert.equal(after.get(kitAddress("cy")), "unsubscribed");
    assert.equal(after.get(kitAddress("di")), "unsubscribed");
    assert.equal(after.get(address("ed-here")), "pending", "left as it was");
    assert.equal(after.has(kitAddress("ed")), false);
    const suppressed = await db
      .select()
      .from(schema.newsletterSuppressions)
      .where(
        inArray(schema.newsletterSuppressions.email, [
          kitAddress("cy"),
          kitAddress("di"),
        ]),
      );
    assert.deepEqual(
      Object.fromEntries(suppressed.map((row) => [row.email, row.reason])),
      { [kitAddress("cy")]: "hard_bounce", [kitAddress("di")]: "complaint" },
    );
    const kitAgain = await imports.apply(kit, admin.id);
    assert.equal(kitAgain.counts.unchanged, 5);
    assert.equal(kitAgain.counts.subscribers, 0);
    assert.equal(heard, 0);

    // The earlier imports, newest first, for the admin; counts only.
    const list = await ok<NewsletterImportList>(
      await call("GET", "/api/admin/newsletter/imports", admin.cookie),
    );
    const mine = list.imports.filter((row) =>
      [done.id, again.id, people.id, kitDone.id, kitAgain.id].includes(row.id),
    );
    assert.equal(mine.length, 5);
    assert.equal(mine[0]?.id, kitAgain.id);
  } finally {
    await db
      .delete(schema.newsletterPosts)
      .where(like(schema.newsletterPosts.origin, `%${suffix}`));
    await db
      .delete(schema.newsletterSuppressions)
      .where(
        like(schema.newsletterSuppressions.email, `%-${suffix}@example.com`),
      );
    await db
      .delete(schema.subscribers)
      .where(like(schema.subscribers.email, `%-${suffix}@example.com`));
    if (users.length) {
      await db
        .delete(schema.newsletterImports)
        .where(inArray(schema.newsletterImports.createdBy, users));
      await db.delete(schema.user).where(inArray(schema.user.id, users));
    }
    await pool.end();
  }
});
