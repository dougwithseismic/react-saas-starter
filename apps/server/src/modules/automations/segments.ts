/*
 * Segments of people (PRD 123, part B): saved rules about someone, by
 * address, that a newsletter send narrows to and an automation checks.
 * Admin → Automations → Segments. A segment an automation or an unsent post
 * names can't be deleted; a save from an older copy is refused.
 */
import { randomUUID } from "node:crypto";
import {
  flowSegmentIds,
  type PeopleSegment,
  type PeopleSegmentCount,
  type PeopleSegmentInput,
  type PeopleSegmentOptions,
  type PeopleSegmentRules,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { bestPlan, viewersByEmail } from "../newsletter/recipients.js";
import { readFlow } from "./flow-engine.js";
import { matchPeople, readSegmentRules } from "./segment-match.js";

const {
  automationFlows: flows,
  newsletterPosts: posts,
  newsletterSends: sends,
  peopleSegments: segments,
  subscribers,
  user: users,
} = schema;

type Reader = Pick<Database, "select">;

/** What uses a segment nothing uses. */
const noUse = (): PeopleSegment["usedBy"] => ({ automations: [], posts: [] });

const notFound = () =>
  new HTTPException(404, { message: "That segment doesn't exist" });
const conflict = (message: string) => new HTTPException(409, { message });

/** Addresses read at a time for a count. */
const chunk = 2000;

export function createPeopleSegments(
  db: Database,
  deps: {
    /** The editor's plans, products and tags (automations' own). */
    options: () => Promise<PeopleSegmentOptions>;
    now?: () => Date;
  },
) {
  const now = deps.now ?? (() => new Date());

  /**
   * Who names each segment: automations, and posts not sent yet. A post
   * whose send hasn't started (queued or paused) counts too, since the
   * send reads the segment's rules when it starts.
   */
  async function usage(ids: string[], reader: Reader = db) {
    const used = new Map<string, PeopleSegment["usedBy"]>(
      ids.map((id) => [id, noUse()]),
    );
    if (!ids.length) return used;
    const [flowRows, postRows, queuedRows] = await Promise.all([
      reader.select().from(flows).orderBy(asc(flows.name)),
      reader
        .select({
          id: posts.id,
          title: posts.title,
          segmentId: sql<string>`${posts.segment}->>'segmentId'`,
        })
        .from(posts)
        .where(
          and(
            inArray(posts.status, ["draft", "scheduled"]),
            inArray(sql`${posts.segment}->>'segmentId'`, ids),
          ),
        )
        .orderBy(asc(posts.title)),
      reader
        .select({
          id: posts.id,
          title: posts.title,
          segmentId: sql<string>`${sends.segment}->>'segmentId'`,
        })
        .from(sends)
        .innerJoin(posts, eq(posts.id, sends.postId))
        .where(
          and(
            eq(sends.kind, "broadcast"),
            // Not started: its recipients are read when it starts, and a
            // paused one (by blocked sending or an admin) starts later.
            inArray(sends.status, ["queued", "paused"]),
            isNull(sends.startedAt),
            inArray(sql`${sends.segment}->>'segmentId'`, ids),
          ),
        )
        .orderBy(asc(posts.title)),
    ]);
    for (const row of flowRows) {
      const read = readFlow(row);
      if (!read) continue;
      for (const id of flowSegmentIds(read))
        used.get(id)?.automations.push({ id: row.id, name: row.name });
    }
    for (const row of [...postRows, ...queuedRows]) {
      const list = used.get(row.segmentId)?.posts;
      if (list && !list.some((post) => post.id === row.id))
        list.push({ id: row.id, title: row.title });
    }
    return used;
  }

  async function rows(where?: ReturnType<typeof eq>) {
    return db
      .select({ segment: segments, updatedByName: users.name })
      .from(segments)
      .leftJoin(users, eq(users.id, segments.updatedBy))
      .where(where)
      .orderBy(asc(segments.name), desc(segments.updatedAt));
  }

  async function read(
    found: Awaited<ReturnType<typeof rows>>,
  ): Promise<PeopleSegment[]> {
    const used = await usage(found.map((row) => row.segment.id));
    return found.map(({ segment, updatedByName }) => ({
      id: segment.id,
      name: segment.name,
      description: segment.description,
      rules: readSegmentRules(segment.rules),
      updatedBy: updatedByName,
      createdAt: segment.createdAt.toISOString(),
      updatedAt: segment.updatedAt.toISOString(),
      usedBy: used.get(segment.id) ?? noUse(),
    }));
  }

  async function one(id: string) {
    const [found] = await read(await rows(eq(segments.id, id)));
    if (!found) throw notFound();
    return found;
  }

  /**
   * How many of a list's addresses the rules match, read a chunk at a
   * time: confirmed subscribers, or accounts with a confirmed address.
   */
  async function tally(
    rules: PeopleSegmentRules,
    page: (after: string) => Promise<{ id: string; email: string }[]>,
  ) {
    let total = 0;
    let matching = 0;
    let after = "";
    for (;;) {
      const found = await page(after);
      if (!found.length) break;
      after = found.at(-1)?.id ?? after;
      total += found.length;
      const emails = found.map((row) => row.email.toLowerCase());
      const matched = await matchPeople(db, rules, emails, {
        now: now(),
        plans: async (wanted) => {
          const viewers = await viewersByEmail(db, wanted);
          return new Map(
            wanted.map((email) => [email, bestPlan(viewers, email)]),
          );
        },
      });
      matching += matched.size;
      if (found.length < chunk) break;
    }
    return { total, matching };
  }

  return {
    async list() {
      const [all, options] = await Promise.all([rows(), deps.options()]);
      return { segments: await read(all), options };
    },

    segment: one,

    async create(actorId: string, input: PeopleSegmentInput) {
      const id = randomUUID();
      const at = now();
      await db.insert(segments).values({
        id,
        name: input.name,
        description: input.description,
        rules: input.rules,
        createdBy: actorId,
        updatedBy: actorId,
        createdAt: at,
        updatedAt: at,
      });
      return one(id);
    },

    async update(actorId: string, id: string, input: PeopleSegmentInput) {
      const at = now();
      await db.transaction(async (tx) => {
        const [row] = await tx
          .select({ updatedAt: segments.updatedAt })
          .from(segments)
          .where(eq(segments.id, id))
          .for("update");
        if (!row) throw notFound();
        if (
          input.baseUpdatedAt &&
          new Date(input.baseUpdatedAt).getTime() !== row.updatedAt.getTime()
        )
          throw conflict(
            "Someone saved this segment since you read it. Read it again and redo the change.",
          );
        await tx
          .update(segments)
          .set({
            name: input.name,
            description: input.description,
            rules: input.rules,
            updatedBy: actorId,
            updatedAt: at,
          })
          .where(eq(segments.id, id));
      });
      return one(id);
    },

    /**
     * Deletes a segment nothing uses, on its locked row: a save naming it
     * holds it (`segmentsFound`), so neither lands between the other's
     * check and write.
     */
    async remove(id: string) {
      await db.transaction(async (tx) => {
        const [found] = await tx
          .select({ id: segments.id })
          .from(segments)
          .where(eq(segments.id, id))
          .for("update");
        if (!found) throw notFound();
        const used = (await usage([id], tx)).get(id) ?? noUse();
        const users = [
          ...used.automations.map((flow) => `the automation "${flow.name}"`),
          ...used.posts.map((post) => `the post "${post.title}"`),
        ];
        if (users.length)
          throw conflict(
            `This segment is in use (${users.join(", ")}). Take it out of those first.`,
          );
        await tx.delete(segments).where(eq(segments.id, id));
      });
    },

    /** Who the rules match now, among subscribers and among accounts. */
    async count(rules: PeopleSegmentRules): Promise<PeopleSegmentCount> {
      const [subscribed, accounts] = await Promise.all([
        tally(rules, (after) =>
          db
            .select({ id: subscribers.id, email: subscribers.email })
            .from(subscribers)
            .where(
              and(
                eq(subscribers.status, "confirmed"),
                gt(subscribers.id, after),
              ),
            )
            .orderBy(asc(subscribers.id))
            .limit(chunk),
        ),
        tally(rules, (after) =>
          db
            .select({ id: users.id, email: users.email })
            .from(users)
            .where(
              and(
                eq(users.emailVerified, true),
                eq(users.banned, false),
                gt(users.id, after),
              ),
            )
            .orderBy(asc(users.id))
            .limit(chunk),
        ),
      ]);
      return {
        subscribers: subscribed.total,
        subscribersMatching: subscribed.matching,
        accounts: accounts.total,
        accountsMatching: accounts.matching,
      };
    },
  };
}

export type PeopleSegments = ReturnType<typeof createPeopleSegments>;
