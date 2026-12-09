/*
 * The site template's sample events (PRD 102, part E), from
 * `templateCommunity.events` in the contracts: weekly office hours, a
 * series whose dates are made eight ahead so it never goes stale, and a
 * past live lesson with its notes and the chat's summary. Both are online
 * and hosted by the site's first admin, in the sample spaces. Neither has
 * a meeting link: an admin adds their own, so no third-party address is
 * made up. The past one's replay is the sample course's first lesson, when
 * that lesson is there. Nobody is made up to answer them.
 *
 * Added by the site patch, site:reset and demo staging after the sample
 * spaces, once: only to a community with no events, where an admin has
 * never added or deleted one (the audit log says so), with a
 * `community.event_samples_added` audit entry. What the owner chose stays.
 */
import { randomUUID } from "node:crypto";
import {
  type EventSeriesTemplate,
  eventSeriesTemplateSchema,
  templateCommunity,
  zonedPickerMoment,
  zonedPickerValue,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  type Database,
  eq,
  inArray,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { siteTimeZone } from "../courses/locks.js";
import { sitePatchActor } from "../pages/template-patch.js";
import { extendSeriesIn } from "./events.js";
import type { CommunitySampleActor } from "./samples.js";

const {
  auditLog,
  communityEvents,
  communityEventSeries,
  communitySpaces,
  courseLessons,
  user: users,
} = schema;

/** What the sample events' add did, or would do, or why it didn't. */
export type EventSamples =
  | { added: { series: number; past: number }; host: string; reason: null }
  | { added: null; host: null; reason: string };

const day = 24 * 60 * 60_000;

/** A moment `days` from `at`'s date, at a wall-clock time in a zone. */
function dayAt(at: Date, days: number, time: string, zone: string) {
  const date = zonedPickerValue(new Date(at.getTime() + days * day), zone);
  const moment = zonedPickerMoment(`${date.slice(0, 10)}T${time}`, zone);
  return new Date(moment ?? at);
}

/** The first `weekday` at `time` after `at`, in a zone. */
function nextWeekday(at: Date, weekday: number, time: string, zone: string) {
  for (let days = 0; days < 8; days += 1) {
    const candidate = dayAt(at, days, time, zone);
    const local = zonedPickerValue(candidate, zone).slice(0, 10);
    const [year = 0, month = 1, date = 1] = local.split("-").map(Number);
    if (
      new Date(Date.UTC(year, month - 1, date)).getUTCDay() === weekday &&
      candidate.getTime() > at.getTime()
    )
      return candidate;
  }
  return dayAt(at, 7, time, zone);
}

async function blocked(tx: Database): Promise<string | null> {
  const history = await tx
    .select({ action: auditLog.action })
    .from(auditLog)
    .where(
      inArray(auditLog.action, [
        "community.event_samples_added",
        "community.event_created",
        "community.event_deleted",
      ]),
    );
  if (history.some((entry) => entry.action === "community.event_samples_added"))
    return "they were added before";
  const [events] = await tx.select({ value: count() }).from(communityEvents);
  if (events?.value) return "the community already has events";
  if (history.length)
    return "an admin has added or deleted events in Admin → Community before";
  return null;
}

/**
 * Adds the sample events, once, in one transaction (a savepoint inside the
 * caller's), with a `community.event_samples_added` audit entry. With
 * `apply` false, only says whether it would. `hostId` names who hosts
 * them; without it, the first admin, and none when there's no admin.
 */
export async function installEventSamples(
  db: Database | Transaction,
  {
    apply = true,
    at = new Date(),
    actor = sitePatchActor,
    hostId,
    withSampleSpaces = false,
  }: {
    apply?: boolean;
    at?: Date;
    actor?: CommunitySampleActor;
    hostId?: string;
    /** A dry run's: the sample spaces count as there, being added too. */
    withSampleSpaces?: boolean;
  } = {},
): Promise<EventSamples> {
  return (db as Database).transaction(async (tx) => {
    const within = tx as unknown as Database;
    // One add at a time, so two can't both find the calendar empty.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext('community-event-samples'))`,
    );
    const reason = await blocked(within);
    if (reason) return { added: null, host: null, reason };
    const [host] = await tx
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(
        hostId
          ? eq(users.id, hostId)
          : and(eq(users.role, "admin"), eq(users.banned, false)),
      )
      .orderBy(asc(users.createdAt), asc(users.id))
      .limit(1);
    if (!host)
      return {
        added: null,
        host: null,
        reason: "the site has no admin yet to host them",
      };
    const { series, past } = templateCommunity.events;
    const wanted = [series.spaceId, past.spaceId];
    const spaces = new Set(
      withSampleSpaces
        ? wanted
        : (
            await tx
              .select({ id: communitySpaces.id })
              .from(communitySpaces)
              .where(inArray(communitySpaces.id, wanted))
          ).map((space) => space.id),
    );
    const added = {
      series: spaces.has(series.spaceId) ? 1 : 0,
      past: spaces.has(past.spaceId) ? 1 : 0,
    };
    if (!added.series && !added.past)
      return {
        added: null,
        host: null,
        reason: "the sample spaces they go in aren't there",
      };
    if (!apply) return { added, host: host.name, reason: null };
    const zone = await siteTimeZone(tx);
    if (added.series) {
      // The series alone: extendSeriesIn makes its dates, the first included.
      const startsAt = nextWeekday(at, series.weekday, series.time, zone);
      await tx.insert(communityEventSeries).values({
        id: series.id,
        spaceId: series.spaceId,
        every: series.every,
        timeZone: zone,
        anchorAt: startsAt,
        anchorIndex: 0,
        minutes: series.minutes,
        lastIndex: -1,
        until: null,
        hostId: host.id,
        template: eventSeriesTemplateSchema.parse({
          title: series.title,
          description: series.description,
          cover: null,
          place: "online",
          meetingUrl: "",
          streamUrl: "",
          address: "",
          capacity: null,
          published: true,
        } satisfies Partial<EventSeriesTemplate>),
        createdBy: host.id,
        createdAt: at,
        updatedAt: at,
      });
      await extendSeriesIn(within, series.id, at);
    }
    if (added.past) {
      const startsAt = dayAt(at, -past.daysAgo, past.time, zone);
      const [lesson] = await tx
        .select({ id: courseLessons.id })
        .from(courseLessons)
        .where(eq(courseLessons.id, past.replayLessonId));
      await tx.insert(communityEvents).values({
        id: past.id,
        spaceId: past.spaceId,
        title: past.title,
        description: past.description,
        startsAt,
        endsAt: new Date(startsAt.getTime() + past.minutes * 60_000),
        timeZone: zone,
        place: "online",
        hostId: host.id,
        notes: past.notes,
        chatSummary: past.chatSummary,
        replayLessonId: lesson?.id ?? null,
        publishedAt: at,
        createdBy: host.id,
        createdAt: at,
        updatedAt: at,
      });
    }
    await tx.insert(auditLog).values({
      id: randomUUID(),
      createdAt: at,
      actorId: actor.actorId,
      actorEmail: actor.actorEmail,
      action: "community.event_samples_added",
      targetType: null,
      details: { ...added, hostId: host.id },
    });
    return { added, host: host.name, reason: null };
  });
}

/** The site patch's and site:reset's one line about the sample events. */
export function describeEventSamples(
  result: EventSamples,
  apply: boolean,
): string {
  if (!result.added)
    return `Events: no sample events added, because ${result.reason}.`;
  const verb = apply ? "added" : "adds";
  const what = [
    result.added.series ? "weekly office hours" : "",
    result.added.past ? "a past live lesson with its notes" : "",
  ]
    .filter(Boolean)
    .join(" and ");
  return `Events: ${verb} ${what}, hosted by ${result.host}, online with no meeting link yet. Add yours in Admin → Community → Events.`;
}
