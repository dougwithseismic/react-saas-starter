/**
 * Join requests and approval gating for the community and individual spaces
 * (PRD 124, part A): asking to join, deciding requests, and grandfathering
 * existing participants or releasing waiting requests when approval toggles.
 */
import {
  type JoinDecision,
  type JoinRequestInput,
  type JoinState,
  joinAnswersFor,
  joinLockText,
} from "@repo/contracts";
import { and, eq, inArray, isNull, or, type SQL, schema, sql } from "@repo/db";
import { isUniqueViolation } from "../../lib/postgres-errors.js";
import type { CommunityScopeHelpers } from "./scope.js";
import {
  bannedText,
  CommunityRefusal,
  type CommunityRuntime,
  type CommunityScope,
  fail,
  lockOf,
  moderatedIds,
  moderatesSomewhere,
  signedIn,
} from "./shared.js";

const { communityVisits, communityJoinRequests } = schema;

export function createCommunityJoin(
  runtime: CommunityRuntime,
  scopeHelpers: CommunityScopeHelpers,
) {
  const { db, now } = runtime;
  const { scopeFor, readsSpace } = scopeHelpers;

  /**
   * PRD 124: the waiting requests to join this person decides: the
   * community's for an admin, and those for the spaces they moderate.
   * Null: none.
   */
  function joinsDecided(scope: CommunityScope) {
    const r = communityJoinRequests;
    const spaceIds = moderatedIds(scope);
    const which = [
      ...(scope.viewer.staff ? [isNull(r.spaceId)] : []),
      ...(spaceIds.length ? [inArray(r.spaceId, spaceIds)] : []),
    ];
    return which.length ? and(eq(r.status, "pending"), or(...which)) : null;
  }

  /**
   * PRD 124: approval is coming on for the community (null) or a space.
   * Whoever already takes part is let in: for the community, anyone who's
   * visited it; for a space, anyone who's posted, replied, read, reacted,
   * followed it or answered one of its events, and every visitor who can
   * read it now (its feed's readers leave no trace of their own). Their
   * rows are marked read, emailed and pushed, so nobody is told.
   */
  async function letInExisting(spaceId: string | null) {
    const at = now();
    const admit = (who: SQL) =>
      db.execute(sql`
        insert into community_join_requests
          (id, user_id, space_id, status, source, answers, decided_at, read_at, emailed_at, pushed_at, created_at)
        select gen_random_uuid()::text, who.user_id, ${spaceId}, 'approved', 'existing', '[]'::jsonb, ${at}, ${at}, ${at}, ${at}, ${at}
        from (${who}) as who
        where not exists (
          select 1 from community_join_requests j
          where j.user_id = who.user_id
            and j.space_id is not distinct from ${spaceId}
            and j.status in ('pending', 'approved')
        )
        on conflict do nothing`);
    if (spaceId === null) {
      await admit(sql`select v.user_id from community_visits v`);
      return;
    }
    const inSpace = sql`coalesce(t.space_id, p.space_id) = ${spaceId}`;
    await admit(sql`
      select p.author_id as user_id from community_posts p
        left join community_posts t on t.id = p.parent_id
        where ${inSpace} and p.author_id is not null
      union
      select r.user_id from community_reads r
        join community_posts p on p.id = r.post_id
        left join community_posts t on t.id = p.parent_id
        where ${inSpace}
      union
      select x.user_id from community_reactions x
        join community_posts p on p.id = x.post_id
        left join community_posts t on t.id = p.parent_id
        where ${inSpace}
      union
      select f.user_id from community_space_settings f where f.space_id = ${spaceId}
      union
      select e.user_id from community_event_rsvps e
        join community_events ev on ev.id = e.event_id
        where ev.space_id = ${spaceId}
      union
      select e.user_id from community_event_series_rsvps e
        join community_event_series es on es.id = e.series_id
        where es.space_id = ${spaceId}`);
    // Visitors who can read it now, by its rule as it stands (before the
    // save), and the community's approval if that's on.
    const scope = await scopeFor(null);
    const space = scope.byId.get(spaceId);
    if (!space) return;
    const left = await db
      .select({ userId: communityVisits.userId })
      .from(communityVisits)
      .where(
        sql`not exists (
          select 1 from community_join_requests j
          where j.user_id = ${communityVisits.userId}
            and j.space_id = ${spaceId}
            and j.status in ('pending', 'approved')
        )`,
      );
    const readers: string[] = [];
    for (let from = 0; from < left.length; from += 20) {
      const chunk = left.slice(from, from + 20);
      const reads = await Promise.all(
        chunk.map((row) => readsSpace(scope, row.userId, space)),
      );
      readers.push(
        ...chunk.filter((_, index) => reads[index]).map((row) => row.userId),
      );
    }
    if (readers.length)
      await admit(sql`select unnest(${sql.param(readers)}::text[]) as user_id`);
  }

  /** PRD 124: approval went off: whoever was waiting is let in, and told. */
  async function letInWaiting(spaceId: string | null) {
    const r = communityJoinRequests;
    await db
      .update(r)
      .set({ status: "approved", decidedAt: now(), decidedBy: null })
      .where(
        and(
          eq(r.status, "pending"),
          spaceId === null ? isNull(r.spaceId) : eq(r.spaceId, spaceId),
        ),
      );
  }

  /**
   * Asks to join the community (no slug) or a space, answering its
   * questions. The request waits for an admin (the community's) or the
   * space's moderators; after a decline they can ask again in
   * `joinRetryDays`.
   */
  async function askToJoin(
    scope: CommunityScope,
    slug: string | null,
    input: JoinRequestInput,
  ): Promise<JoinState> {
    const me = signedIn(scope);
    if (scope.banned) throw fail(403, bannedText);
    let state = scope.join;
    let spaceId: string | null = null;
    if (slug === null) {
      if (!state) throw fail(409, "You can take part in the community already");
    } else {
      const space = scope.bySlug.get(slug);
      if (!space) throw fail(404, "There's no space at that address");
      // The community's own approval comes first.
      if (state) throw fail(403, lockOf(scope, space));
      state = space.join;
      if (!state)
        throw space.open
          ? fail(409, "You can take part in this space already")
          : fail(403, lockOf(scope, space));
      spaceId = space.row.id;
    }
    if (state.status !== "none")
      throw fail(409, joinLockText(state, spaceId ? "space" : "community"));
    const checked = joinAnswersFor(state.questions, input);
    if ("problem" in checked) throw fail(400, checked.problem);
    const at = now();
    try {
      await db.insert(communityJoinRequests).values({
        id: crypto.randomUUID(),
        userId: me.id,
        spaceId,
        status: "pending",
        source: "asked",
        answers: checked.answers,
        createdAt: at,
      });
    } catch (error) {
      if (isUniqueViolation(error))
        throw fail(409, "You've asked already: it's waiting for approval");
      throw error;
    }
    return {
      questions: state.questions,
      status: "pending",
      askedAt: at.toISOString(),
      retryAt: null,
    };
  }

  /**
   * Approves or declines a request to join: the community's by an admin,
   * a space's by its moderators or an admin. They hear in the bell, by
   * email and by push (from the request's row).
   */
  async function decideJoin(
    scope: CommunityScope,
    id: string,
    action: JoinDecision,
  ) {
    const me = signedIn(scope);
    const r = communityJoinRequests;
    const gone = "That request isn't here any more";
    const [row] = await db.select().from(r).where(eq(r.id, id));
    if (!row) throw fail(404, gone);
    const details = {
      userId: row.userId,
      spaceId: row.spaceId,
      action: `join_${action}`,
    };
    const space = row.spaceId ? scope.byId.get(row.spaceId) : null;
    const decides = row.spaceId
      ? !!space?.open && space.moderator
      : scope.viewer.staff;
    if (!decides) {
      // Someone who moderates nowhere isn't told it exists.
      if (!moderatesSomewhere(scope)) throw fail(404, gone);
      if (row.spaceId && !space?.open)
        throw new CommunityRefusal(gone, details, 404);
      throw new CommunityRefusal(
        row.spaceId
          ? "Only this space's moderators can decide who joins it"
          : "Only admins can decide who joins the community",
        details,
      );
    }
    if (row.status !== "pending")
      throw fail(
        409,
        row.status === "approved"
          ? "That request was approved already"
          : "That request was declined already",
      );
    const status = action === "approve" ? "approved" : "declined";
    const [done] = await db
      .update(r)
      .set({ status, decidedAt: now(), decidedBy: me.id })
      .where(and(eq(r.id, id), eq(r.status, "pending")))
      .returning({ id: r.id });
    if (!done) throw fail(409, "Someone decided that request a moment ago");
    if (status === "approved") {
      runtime.analytics?.capture("community.joined", row.userId, {
        how: row.spaceId ? "space_approved" : "approved",
      });
    }
    return { userId: row.userId, spaceId: row.spaceId };
  }

  return {
    joinsDecided,
    letInExisting,
    letInWaiting,
    askToJoin,
    decideJoin,
  };
}

export type CommunityJoinService = ReturnType<typeof createCommunityJoin>;
