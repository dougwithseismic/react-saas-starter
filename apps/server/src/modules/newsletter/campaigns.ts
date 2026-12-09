/*
 * Campaigns (PRD 145, part C): one email to a segment of people, now or at
 * a set time, from a template. A campaign is a newsletter post of kind
 * `campaign`, so the posts service saves, schedules and sends it, and its
 * results are a post's. This adds the list and the reach: who it goes to,
 * and who in the segment it leaves out and why. It goes only to confirmed
 * newsletter subscribers, the people who agreed to marketing email; the
 * newsletter's sends carry one-click unsubscribe.
 */
import {
  type CampaignCreate,
  type CampaignList,
  type CampaignReach,
  campaignSampleSize,
  type LeftOutReason,
  leftOutReasons,
  type PostStatus,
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
import { fullView, type Privacy } from "../../lib/demo-privacy.js";
import { segmentRules } from "../automations/segment-match.js";
import { matchByPlan, recipientsOf } from "./recipients.js";
import {
  broadcastsOf,
  engagementOf,
  type NewsletterPosts,
  segmentOf,
  summariesOf,
} from "./service.js";

const {
  newsletterPosts: posts,
  newsletterSuppressions: suppressions,
  peopleSegments: segments,
  subscribers,
  user: users,
} = schema;

/** The most the list shows, newest first. */
const listLimit = 200;

export function createCampaigns(
  db: Database,
  {
    posts: postService,
    now = () => new Date(),
    chunk = 2000,
  }: {
    posts: Pick<NewsletterPosts, "create">;
    now?: () => Date;
    chunk?: number;
  },
) {
  async function segmentNames(ids: string[]) {
    if (!ids.length) return new Map<string, string>();
    const rows = await db
      .select({ id: segments.id, name: segments.name })
      .from(segments)
      .where(inArray(segments.id, ids));
    return new Map(rows.map((row) => [row.id, row.name]));
  }

  const segmentIdOf = (segment: unknown) => segmentOf(segment).segmentId;

  /**
   * Who in a segment isn't a confirmed subscriber it can reach, by why:
   * subscribers who never agreed, never confirmed, unsubscribed or whose
   * address is suppressed, then accounts with no subscription at all.
   */
  async function leftOutOf(segmentId: string) {
    const rules = await segmentRules(db, segmentId);
    const counts = new Map<LeftOutReason, number>();
    const add = (reason: LeftOutReason) =>
      counts.set(reason, (counts.get(reason) ?? 0) + 1);
    const at = now();
    let after = "";
    for (;;) {
      const rows = await db
        .select({
          id: subscribers.id,
          email: subscribers.email,
          status: subscribers.status,
          consentAt: subscribers.consentAt,
          suppressed: suppressions.email,
        })
        .from(subscribers)
        .leftJoin(
          suppressions,
          eq(suppressions.email, sql`lower(${subscribers.email})`),
        )
        .where(gt(subscribers.id, after))
        .orderBy(asc(subscribers.id))
        .limit(chunk);
      if (!rows.length) break;
      after = rows.at(-1)?.id ?? after;
      const out = rows.filter(
        (row) => row.status !== "confirmed" || row.suppressed,
      );
      const matched = await matchByPlan(
        db,
        rules,
        out.map((row) => row.email.toLowerCase()),
        at,
      );
      for (const row of out) {
        if (!matched.has(row.email.toLowerCase())) continue;
        if (row.status === "confirmed") add("suppressed");
        else if (row.status === "unsubscribed") add("unsubscribed");
        // A pending row without consent only asked for a download.
        else if (row.consentAt) add("unconfirmed");
        else add("not_subscribed");
      }
      if (rows.length < chunk) break;
    }
    // Accounts (a confirmed address, not banned) with no subscriber row.
    after = "";
    for (;;) {
      const rows = await db
        .select({ id: users.id, email: users.email })
        .from(users)
        .leftJoin(
          subscribers,
          eq(subscribers.email, sql`lower(${users.email})`),
        )
        .where(
          and(
            eq(users.emailVerified, true),
            eq(users.banned, false),
            isNull(subscribers.id),
            gt(users.id, after),
          ),
        )
        .orderBy(asc(users.id))
        .limit(chunk);
      if (!rows.length) break;
      after = rows.at(-1)?.id ?? after;
      const matched = await matchByPlan(
        db,
        rules,
        rows.map((row) => row.email.toLowerCase()),
        at,
      );
      counts.set(
        "not_subscribed",
        (counts.get("not_subscribed") ?? 0) + matched.size,
      );
      if (rows.length < chunk) break;
    }
    return leftOutReasons
      .filter((reason) => counts.get(reason))
      .map((reason) => ({ reason, count: counts.get(reason) ?? 0 }));
  }

  return {
    /** Campaigns, last edited first, with their segment, send and results. */
    async list(): Promise<CampaignList> {
      const rows = await db
        .select()
        .from(posts)
        .where(eq(posts.kind, "campaign"))
        .orderBy(desc(posts.updatedAt))
        .limit(listLimit);
      const broadcasts = await broadcastsOf(
        db,
        rows.map((row) => row.id),
      );
      const sendRows = [...broadcasts.values()];
      const [summaries, engagement, names] = await Promise.all([
        summariesOf(db, sendRows),
        engagementOf(db, sendRows),
        segmentNames(
          rows
            .map((row) => segmentIdOf(row.segment))
            .filter((id): id is string => !!id),
        ),
      ]);
      return {
        campaigns: rows.map((row) => {
          const send = broadcasts.get(row.id);
          const counts = send ? engagement.get(send.id) : undefined;
          const segmentId = segmentIdOf(row.segment);
          const name = segmentId ? names.get(segmentId) : undefined;
          return {
            id: row.id,
            title: row.title,
            status: row.status as PostStatus,
            segment: segmentId && name ? { id: segmentId, name } : null,
            scheduledAt: row.scheduledAt?.toISOString() ?? null,
            publishedAt: row.publishedAt?.toISOString() ?? null,
            updatedAt: row.updatedAt.toISOString(),
            send: send ? (summaries.get(send.id) ?? null) : null,
            opens: counts?.opens ?? 0,
            clicks: counts?.clicks ?? 0,
            unsubscribes: counts?.unsubscribes ?? 0,
          };
        }),
      };
    },

    /** A new draft campaign, from a template's words when one is given. */
    create(actorId: string, input: CampaignCreate) {
      return postService.create(
        actorId,
        { title: input.title, start: input.start },
        { campaign: { segmentId: input.segmentId } },
      );
    },

    /**
     * Who a campaign goes to now (its saved segment, or `segmentId` while
     * it's being picked): exactly the send's recipients, a few of them by
     * address, and who in the segment it leaves out and why. A read-only
     * account sees the few masked, as everywhere (PRD 114).
     */
    async reach(
      id: string,
      given?: string,
      privacy: Privacy = fullView,
    ): Promise<CampaignReach> {
      const [found] = await db
        .select({ kind: posts.kind, segment: posts.segment })
        .from(posts)
        .where(eq(posts.id, id));
      if (found?.kind !== "campaign") return notFound();
      const segmentId = given ?? segmentIdOf(found.segment);
      const name = segmentId
        ? (await segmentNames([segmentId])).get(segmentId)
        : undefined;
      if (!segmentId || !name)
        return { segment: null, total: 0, sample: [], leftOut: [] };
      const [{ recipients }, leftOut] = await Promise.all([
        recipientsOf(db, { audience: "all", topics: [], segmentId }, null, {
          chunk,
          now: now(),
        }),
        leftOutOf(segmentId),
      ]);
      const first = recipients
        .map(({ email, subscriberId }) => ({ email, subscriberId }))
        .sort((a, b) => (a.email < b.email ? -1 : a.email > b.email ? 1 : 0))
        .slice(0, campaignSampleSize);
      const accounts = first.length
        ? await db
            .select({
              id: users.id,
              email: sql<string>`lower(${users.email})`,
              name: users.name,
            })
            .from(users)
            .where(
              inArray(
                sql`lower(${users.email})`,
                first.map((each) => each.email),
              ),
            )
        : [];
      const accountOf = new Map(accounts.map((row) => [row.email, row]));
      return {
        segment: { id: segmentId, name },
        total: recipients.length,
        sample: first.map(({ email, subscriberId }) => {
          const account = accountOf.get(email);
          return {
            email: privacy.email(email, subscriberId, account?.id),
            name: privacy.name(
              account?.name || null,
              subscriberId,
              account?.id,
            ),
          };
        }),
        leftOut,
      };
    },
  };
}

function notFound(): never {
  throw new HTTPException(404, { message: "No such campaign" });
}

export type Campaigns = ReturnType<typeof createCampaigns>;
