/*
 * The site template's sample events for anyone (PRD 147): an in-person
 * meetup three weeks out and an online workshop in ten days, both
 * published on /events and open for free registration. The meetup's venue
 * is marked as a sample, and the workshop has no meeting link: an admin
 * adds their own, so no real place or third-party address is made up.
 * Hosted by the site's first admin. Nobody is made up to register.
 *
 * Added by the site patch, site:reset and a template install with the
 * community's sample events, once: only while the site has no events for
 * anyone or unlisted, with an `events.samples_added` audit entry.
 */
import { randomUUID } from "node:crypto";
import {
  type EventAgendaItem,
  type EventFaq,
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
import type { CommunitySampleActor } from "../community/samples.js";
import { siteTimeZone } from "../courses/locks.js";
import { sitePatchActor } from "../pages/template-patch.js";

const { auditLog, communityEvents, user: users } = schema;

export type PublicEventSamples =
  | { added: number; host: string; reason: null }
  | { added: null; host: null; reason: string };

const day = 24 * 60 * 60_000;

type Sample = {
  id: string;
  slug: string;
  daysAhead: number;
  time: string;
  minutes: number;
  doorsMinutes: number | null;
  place: "in_person" | "online";
  title: string;
  summary: string;
  description: string;
  venueName: string;
  address: string;
  directions: string;
  accessibility: string;
  capacity: number | null;
  category: string;
  tags: string[];
  hostLine: string;
  agenda: EventAgendaItem[];
  faqs: EventFaq[];
  refundPolicy: string;
};

export const publicEventSamples: Sample[] = [
  {
    id: "3b8f2d4a-6c1e-4f7a-9d25-8e0b7c6a1f43",
    slug: "operators-meetup",
    daysAhead: 21,
    time: "18:30",
    minutes: 150,
    doorsMinutes: 30,
    place: "in_person",
    title: "Operators' meetup",
    summary:
      "An evening with people building small, profitable businesses: two short talks, then drinks and conversation.",
    description: `An evening for founders and operators running lean businesses. Two short talks from people who've done it, then the rest of the night to meet each other.

**Who it's for:** anyone building or running a small online business, at any stage. Bring a question you're stuck on; someone in the room will have been there.

This is a sample event. Change its venue, time and talks in Admin → Events, or delete it.`,
    venueName: "Sample venue",
    address: "Change this address in Admin → Events",
    directions:
      "Say where to go once people arrive: the entrance, the floor, who to ask for.",
    accessibility:
      "Say whether there's step-free access, an accessible toilet and seating.",
    capacity: 40,
    category: "Meetup",
    tags: ["community", "in person"],
    hostLine: "Host",
    agenda: [
      {
        time: "18:30",
        title: "Doors open",
        details: "Drinks and name badges.",
      },
      {
        time: "19:00",
        title: "Talk: the first ten customers",
        details: "Where they came from, and what we'd do again.",
      },
      {
        time: "19:30",
        title: "Talk: pricing without guessing",
        details: "",
      },
      { time: "20:00", title: "Drinks and conversation", details: "" },
    ],
    faqs: [
      {
        question: "Does it cost anything?",
        answer: "No. Register so we know how many people to expect.",
      },
      {
        question: "Can I bring someone?",
        answer: "Yes, as long as they register too: places are limited.",
      },
    ],
    refundPolicy: "",
  },
  {
    id: "9e4c1a7b-2d5f-4b86-a3c0-5f7d9e2b8c14",
    slug: "launch-workshop",
    daysAhead: 10,
    time: "17:00",
    minutes: 90,
    doorsMinutes: null,
    place: "online",
    title: "Live workshop: plan your launch",
    summary:
      "A hands-on online session: leave with a launch plan, a list of who to tell first and a date.",
    description: `A working session, online, for anyone with something to launch. We'll go step by step and you'll fill in your own plan as we go.

You'll leave with:

- the one group of people to tell first, and where to find them
- a short list of what to have ready on the day
- a launch date you can keep

The link to join shows on your registration's page 15 minutes before the start. This is a sample event: change it in Admin → Events and add your own meeting link.`,
    venueName: "",
    address: "",
    directions: "",
    accessibility:
      "The call has live captions. Questions can be typed in the chat or asked out loud.",
    capacity: 100,
    category: "Workshop",
    tags: ["online", "launch"],
    hostLine: "Workshop lead",
    agenda: [
      { time: "17:00", title: "Who to tell first", details: "" },
      { time: "17:30", title: "What to have ready", details: "" },
      { time: "18:00", title: "Pick your date, then questions", details: "" },
    ],
    faqs: [
      {
        question: "Will there be a recording?",
        answer: "Yes, for everyone who registers.",
      },
      {
        question: "Do I need anything?",
        answer: "Something to write on, and an idea of what you're launching.",
      },
    ],
    refundPolicy: "",
  },
];

/** A moment `days` from `at`'s date, at a wall-clock time in a zone. */
function dayAt(at: Date, days: number, time: string, zone: string) {
  const date = zonedPickerValue(new Date(at.getTime() + days * day), zone);
  const moment = zonedPickerMoment(`${date.slice(0, 10)}T${time}`, zone);
  return new Date(moment ?? at);
}

async function blocked(tx: Database): Promise<string | null> {
  const [before] = await tx
    .select({ value: count() })
    .from(auditLog)
    .where(eq(auditLog.action, "events.samples_added"));
  if (before?.value) return "they were added before";
  const [own] = await tx
    .select({ value: count() })
    .from(communityEvents)
    .where(inArray(communityEvents.audience, ["anyone", "unlisted"]));
  if (own?.value) return "the site already has events for anyone";
  return null;
}

/**
 * Adds the sample events for anyone, once, in a savepoint inside the
 * caller's transaction, with an `events.samples_added` audit entry. With
 * `apply` false, only says whether it would.
 */
export async function installPublicEventSamples(
  db: Database | Transaction,
  {
    apply = true,
    at = new Date(),
    actor = sitePatchActor,
    hostId,
  }: {
    apply?: boolean;
    at?: Date;
    actor?: CommunitySampleActor;
    hostId?: string;
  } = {},
): Promise<PublicEventSamples> {
  return (db as Database).transaction(async (tx) => {
    const within = tx as unknown as Database;
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext('public-event-samples'))`,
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
    // A slug an admin already used (on a space's event) leaves that one out.
    const taken = new Set(
      (
        await tx
          .select({ slug: communityEvents.slug })
          .from(communityEvents)
          .where(
            inArray(
              communityEvents.slug,
              publicEventSamples.map((sample) => sample.slug),
            ),
          )
      ).map((row) => row.slug),
    );
    const samples = publicEventSamples.filter(
      (sample) => !taken.has(sample.slug),
    );
    if (!samples.length)
      return {
        added: null,
        host: null,
        reason: "their addresses are taken",
      };
    if (!apply) return { added: samples.length, host: host.name, reason: null };
    const zone = await siteTimeZone(tx);
    for (const sample of samples) {
      const startsAt = dayAt(at, sample.daysAhead, sample.time, zone);
      await tx.insert(communityEvents).values({
        id: sample.id,
        audience: "anyone",
        spaceId: null,
        slug: sample.slug,
        title: sample.title,
        summary: sample.summary,
        description: sample.description,
        startsAt,
        endsAt: new Date(startsAt.getTime() + sample.minutes * 60_000),
        doorsOpenAt:
          sample.doorsMinutes === null
            ? null
            : new Date(startsAt.getTime() - sample.doorsMinutes * 60_000),
        timeZone: zone,
        place: sample.place,
        venueName: sample.venueName,
        address: sample.address,
        directions: sample.directions,
        accessibility: sample.accessibility,
        capacity: sample.capacity,
        category: sample.category,
        tags: sample.tags,
        hosts: [{ name: host.name, line: sample.hostLine, photo: null }],
        agenda: sample.agenda,
        faqs: sample.faqs,
        refundPolicy: sample.refundPolicy,
        hostId: host.id,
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
      action: "events.samples_added",
      targetType: null,
      details: {
        events: samples.map((sample) => sample.slug),
        hostId: host.id,
      },
    });
    return { added: samples.length, host: host.name, reason: null };
  });
}

/** The site patch's and site:reset's one line about them. */
export function describePublicEventSamples(
  result: PublicEventSamples,
  apply: boolean,
): string {
  if (!result.added)
    return `Events for anyone: no samples added, because ${result.reason}.`;
  const what =
    result.added === publicEventSamples.length
      ? "an in-person meetup and an online workshop"
      : "a sample event";
  return `Events for anyone: ${apply ? "added" : "adds"} ${what} on /events, hosted by ${result.host}. Change them in Admin → Events.`;
}
