/*
 * The community's sample events (PRD 102, part E), on a database of its
 * own, since they go only onto a calendar with no events and only once,
 * and the audit log that says so can't be cleaned up: what keeps them out
 * (events already there, events added or deleted before, no admin, no
 * sample spaces), the site patch's dry run and its line, the add by the
 * first admin (weekly office hours eight dates ahead, a past live lesson
 * with its notes, the chat's summary and the sample course's lesson as its
 * replay), that a member reads them, that the read-only demo reads their
 * words but not their host, and that a second run adds nothing.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { templateCommunity } from "@repo/contracts";
import { count, createDatabase, type Database, eq, schema } from "@repo/db";
import { migrateDatabase } from "@repo/db/migrate";
import { hiddenInDemo, privacyFor } from "../../src/lib/demo-privacy.js";
import {
  describeEventSamples,
  installEventSamples,
} from "../../src/modules/community/event-samples.js";
import { createCommunityEvents } from "../../src/modules/community/events.js";
import { communityEventsView } from "../../src/modules/community/privacy.js";
import {
  describeCommunitySamples,
  installCommunitySamples,
} from "../../src/modules/community/samples.js";
import { createCommunity } from "../../src/modules/community/service.js";
import { installSampleCourse } from "../../src/modules/courses/service.js";
import { runSitePatch } from "../../src/modules/pages/template-patch.js";

/** A new database, migrated, or null when the test user can't make one. */
async function emptyDatabase(name: string) {
  const base = process.env.TEST_DATABASE_URL ?? "";
  const url = new URL(base);
  url.pathname = `/${name}`;
  const server = createDatabase(base);
  try {
    await server.pool.query(`CREATE DATABASE "${name}"`);
  } catch (error) {
    await server.pool.end();
    if ((error as { code?: string }).code === "42501") return null;
    throw error;
  }
  const drop = async () => {
    for (let tries = 0; tries < 100; tries++) {
      const { rows } = await server.pool.query<{ open: number }>(
        "select count(*)::int as open from pg_stat_activity where datname = $1",
        [name],
      );
      if (!rows[0]?.open) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    await server.pool.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await server.pool.end();
  };
  try {
    await migrateDatabase(
      url.toString(),
      fileURLToPath(
        new URL("../../../../packages/db/drizzle", import.meta.url),
      ),
    );
  } catch (error) {
    await drop();
    throw error;
  }
  return { url: url.toString(), drop };
}

test("the sample events: office hours and a past live lesson, added once by the first admin", {
  skip: !process.env.TEST_DATABASE_URL,
}, async (t) => {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
  const made = await emptyDatabase(`event_samples_${suffix}`);
  if (!made) return t.skip("the test database's user can't create databases");
  const { db, pool } = createDatabase(made.url);
  const { series, past } = templateCommunity.events;
  const rollback = new Error("rollback");
  /** Runs `check` in a transaction it then undoes: audit entries can't be deleted. */
  async function undone(check: (tx: Database) => Promise<void>) {
    try {
      await db.transaction(async (tx) => {
        await check(tx as unknown as Database);
        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    }
  }
  const eventCount = async () =>
    Number(
      (await db.select({ value: count() }).from(schema.communityEvents))[0]
        ?.value ?? 0,
    );
  // The site patch's community step as site-patch.ts runs it: the spaces,
  // then the events.
  const patch = async (apply: boolean) =>
    (
      await runSitePatch(db, {
        apply,
        template: [],
        community: async (tx, options) => {
          const spaces = await installCommunitySamples(tx, options);
          return [
            describeCommunitySamples(spaces, options.apply),
            describeEventSamples(
              await installEventSamples(tx, {
                ...options,
                withSampleSpaces: !options.apply && !!spaces.added,
              }),
              options.apply,
            ),
          ].join("\n");
        },
      })
    ).community?.split("\n")[1];
  const person = (name: string, role: string, minutesAgo: number) => ({
    id: `${name}_${suffix}`,
    name: `${name[0]?.toUpperCase()}${name.slice(1)} ${suffix}`,
    email: `${name}-${suffix}@example.com`,
    role,
    emailVerified: true,
    createdAt: new Date(Date.now() - minutesAgo * 60_000),
  });

  try {
    await db.insert(schema.auditLog).values({
      id: crypto.randomUUID(),
      actorId: `admin_${suffix}`,
      actorEmail: "admin@example.test",
      action: "page.template_installed",
    });

    // No admin yet: nobody to host them.
    assert.equal(
      await patch(false),
      "Events: no sample events added, because the site has no admin yet to host them.",
    );
    const first = person("owner", "admin", 20);
    const later = person("later", "admin", 10);
    const member = person("member", "user", 5);
    const viewer = person("viewer", "viewer", 4);
    await db.insert(schema.user).values([first, later, member, viewer]);

    // No sample spaces to put them in.
    assert.deepEqual(await installEventSamples(db, { apply: false }), {
      added: null,
      host: null,
      reason: "the sample spaces they go in aren't there",
    });
    // An event the owner made, or one they added or deleted before.
    await undone(async (tx) => {
      await installCommunitySamples(tx);
      await tx.insert(schema.communityEvents).values({
        id: crypto.randomUUID(),
        spaceId: series.spaceId,
        title: "Own",
        startsAt: new Date(),
        endsAt: new Date(Date.now() + 60_000),
        timeZone: "UTC",
        place: "online",
      });
      assert.equal(
        (await installEventSamples(tx)).reason,
        "the community already has events",
      );
    });
    for (const action of ["community.event_created", "community.event_deleted"])
      await undone(async (tx) => {
        await installCommunitySamples(tx);
        await tx.insert(schema.auditLog).values({
          id: crypto.randomUUID(),
          actorId: first.id,
          actorEmail: first.email,
          action,
        });
        assert.equal(
          describeEventSamples(await installEventSamples(tx), true),
          "Events: no sample events added, because an admin has added or deleted events in Admin → Community before.",
          action,
        );
      });

    // The dry run counts the spaces it would add, and writes nothing.
    assert.equal(
      await patch(false),
      `Events: adds weekly office hours and a past live lesson with its notes, hosted by ${first.name}, online with no meeting link yet. Add yours in Admin → Community → Events.`,
    );
    assert.equal(await eventCount(), 0);

    // The sample course first, so the live lesson's replay has its lesson.
    await installSampleCourse(db, { actorId: null });
    await db
      .insert(schema.siteSettings)
      .values({ id: "site", timeZone: "Europe/London" });
    assert.match(
      (await patch(true)) ?? "",
      /^Events: added weekly office hours and a past live lesson/,
    );
    const rows = await db.select().from(schema.communityEvents);
    const dates = rows.filter((row) => row.seriesId === series.id);
    assert.equal(dates.length, 8, "eight dates ahead");
    const pastRow = rows.find((row) => row.id === past.id);
    assert.ok(pastRow);
    assert.equal(pastRow.notes, past.notes);
    assert.equal(pastRow.chatSummary, past.chatSummary);
    assert.equal(pastRow.replayLessonId, past.replayLessonId);
    assert.ok(pastRow.endsAt.getTime() < Date.now());
    for (const row of rows) {
      assert.equal(row.hostId, first.id);
      assert.equal(row.place, "online");
      assert.equal(row.meetingUrl, "", "no meeting link made up");
      assert.equal(row.streamUrl, "");
      assert.equal(row.timeZone, "Europe/London");
      assert.ok(row.publishedAt);
    }
    // Every date a Thursday at 17:00 in London.
    for (const row of dates)
      assert.equal(
        new Intl.DateTimeFormat("en-GB", {
          timeZone: "Europe/London",
          weekday: "long",
          hour: "2-digit",
          minute: "2-digit",
        }).format(row.startsAt),
        "Thursday 17:00",
      );
    const [entry, ...more] = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, "community.event_samples_added"));
    assert.equal(more.length, 0);
    assert.deepEqual(entry?.details, { series: 1, past: 1, hostId: first.id });

    // A member reads them: office hours repeating, the lesson's recap.
    const community = createCommunity(db);
    const events = createCommunityEvents(db, { community });
    const memberScope = await community.scopeFor(member);
    const listed = await events.list(memberScope);
    assert.equal(listed.upcoming.length, 8);
    assert.equal(listed.upcoming[0]?.series?.label, "Every week on Thursday");
    assert.equal(listed.upcoming[0]?.host?.name, first.name);
    assert.equal(listed.upcoming[0]?.online?.meeting, false);
    const lesson = listed.past.find((each) => each.id === past.id);
    assert.deepEqual(lesson?.recap, {
      notes: past.notes,
      chatSummary: past.chatSummary,
    });
    assert.ok(lesson?.replay?.href);
    assert.equal(lesson?.going, 0, "nobody made up to answer");

    // The read-only demo reads their words, but not their host's name.
    const masked = communityEventsView(privacyFor(viewer)).list(
      await events.list(await community.scopeFor(viewer)),
    );
    const office = masked.upcoming[0];
    assert.equal(office?.title, series.title);
    assert.notEqual(office?.host?.name, first.name);
    assert.equal(office?.host?.image, null);
    const maskedLesson = masked.past.find((each) => each.id === past.id);
    assert.equal(maskedLesson?.recap?.notes, past.notes);
    assert.notEqual(maskedLesson?.host?.name, first.name);

    // What the owner changes or adds to them is theirs, and hidden: a new
    // description, their meeting's link, notes from a real session.
    const real = dates[0];
    assert.ok(real);
    await db
      .update(schema.communityEvents)
      .set({
        description: "Our weekly call with the founders",
        meetingUrl: "https://meet.example.test/ours",
        notes: "Sam asked about refunds",
      })
      .where(eq(schema.communityEvents.id, real.id));
    const owner = await community.scopeFor(first);
    const viewerView = communityEventsView(privacyFor(viewer));
    const theirs = viewerView
      .adminList(await events.admin(owner))
      .events.find((each) => each.id === real.id);
    assert.equal(theirs?.title, series.title, "the sample's own words stay");
    assert.equal(theirs?.description, hiddenInDemo);
    assert.equal(theirs?.meetingUrl, hiddenInDemo);
    assert.equal(theirs?.notes, hiddenInDemo);
    const pastAdmin = viewerView
      .adminList(await events.admin(owner))
      .events.find((each) => each.id === past.id);
    assert.equal(pastAdmin?.notes, past.notes);
    assert.equal(pastAdmin?.chatSummary, past.chatSummary);

    // Again: nothing to add.
    assert.equal(
      await patch(true),
      "Events: no sample events added, because they were added before.",
    );
    assert.equal(await eventCount(), 9);
  } finally {
    await pool.end();
    await made.drop();
  }
});
