/**
 * Admin → Community management and agent drafts: overview read, spaces,
 * groups, layout ordering, moderators, global community settings, and
 * draft creation/discarding/claiming.
 */
import {
  type AdminCommunity,
  type AdminSpace,
  type CommunityLayout,
  type CommunityModerator,
  type CommunitySettingsInput,
  communityLimits,
  communityPageSlug,
  isReadOnly,
  type PollSettings,
  pageHasAddress,
  pollClosed,
  readJoinSettings,
  readPoll,
  readSpaceAccess,
  type SpaceInput,
  spaceAccessSentence,
  spaceInputSchema,
} from "@repo/contracts";
import { and, asc, count, desc, eq, isNull, like, or, schema } from "@repo/db";
import { isUniqueViolation } from "../../lib/postgres-errors.js";
import { assertRuleProducts } from "../paywalls/product-locks.js";
import type { CommunityJoinService } from "./join.js";
import type { CommunityPollsService } from "./polls.js";
import type { CommunityQueueService } from "./queue.js";
import type { CommunityScopeHelpers } from "./scope.js";
import {
  type CommunityRuntime,
  fail,
  settingsId,
  visibleSql,
} from "./shared.js";

const {
  communitySettings,
  communityGroups,
  communitySpaces,
  communityPosts,
  communityModerators,
  communityBans,
  communityDrafts,
  communityJoinRequests,
  courses,
  pages,
  user: users,
} = schema;

export function createCommunityAdmin(
  runtime: CommunityRuntime,
  scopeHelpers: CommunityScopeHelpers,
  joinService: CommunityJoinService,
  pollsService: CommunityPollsService,
  queueService: CommunityQueueService,
) {
  const { db, now, membersHomePath } = runtime;
  const { settings, clearSettingsCache } = scopeHelpers;
  const { letInExisting, letInWaiting } = joinService;
  const { newPoll } = pollsService;
  const { waiting } = queueService;

  /** A draft as publishing needs it: its space's address and its words. */
  async function readDraft(id: string) {
    const [row] = await db
      .select({ draft: communityDrafts, slug: communitySpaces.slug })
      .from(communityDrafts)
      .innerJoin(
        communitySpaces,
        eq(communitySpaces.id, communityDrafts.spaceId),
      )
      .where(eq(communityDrafts.id, id));
    if (!row) throw fail(404, "That draft isn't here any more");
    return { ...row.draft, slug: row.slug };
  }

  /** Keeps a post an agent drafted, for an admin to publish as their own. */
  async function createDraft(
    actorId: string,
    input: {
      space: string;
      title: string;
      body: string;
      question: boolean;
      poll?: PollSettings | null;
    },
  ) {
    const [space] = await db
      .select()
      .from(communitySpaces)
      .where(eq(communitySpaces.slug, input.space));
    if (!space) throw fail(404, "There's no space at that address");
    if (space.type === "chat")
      throw fail(
        400,
        "A chat space has no drafts: its messages are written as they're sent",
      );
    if (space.type !== "discussion" && !input.title)
      throw fail(400, "Give the post a title: this space's posts need one");
    const [{ count: drafts = 0 } = {}] = await db
      .select({ count: count() })
      .from(communityDrafts);
    if (Number(drafts) >= 50)
      throw fail(
        409,
        "There are 50 drafts waiting. Publish or discard some in Admin → Community first.",
      );
    const at = now();
    const [row] = await db
      .insert(communityDrafts)
      .values({
        id: crypto.randomUUID(),
        spaceId: space.id,
        title: input.title,
        body: input.body,
        question: space.type !== "announcements" && input.question,
        poll: newPoll(input.poll ?? null),
        createdBy: actorId,
        createdAt: at,
        updatedAt: at,
      })
      .returning({ id: communityDrafts.id });
    if (!row) throw new Error("The new draft wasn't returned");
    return { id: row.id, space: space.slug, spaceName: space.name };
  }

  async function discardDraft(id: string) {
    const [row] = await db
      .delete(communityDrafts)
      .where(eq(communityDrafts.id, id))
      .returning({ id: communityDrafts.id });
    if (!row) throw fail(404, "That draft isn't here any more");
  }

  /**
   * Takes a draft to publish: it's gone once taken, so two admins
   * publishing at once make one post. `putBack` returns it if the post
   * couldn't be made.
   */
  async function takeDraft(id: string) {
    const draft = await readDraft(id);
    // Nothing edits a draft's poll, so one past its closing time can't go out.
    const poll = readPoll(draft.poll);
    if (poll && pollClosed(poll, now()))
      throw fail(
        409,
        "This draft's poll is past its closing time. Discard the draft and ask for it again.",
      );
    const [taken] = await db
      .delete(communityDrafts)
      .where(eq(communityDrafts.id, id))
      .returning();
    if (!taken) throw fail(404, "That draft isn't here any more");
    return {
      ...draft,
      putBack: () =>
        db.insert(communityDrafts).values(taken).onConflictDoNothing(),
    };
  }

  async function admin(): Promise<AdminCommunity> {
    const [
      saved,
      groups,
      spaceRows,
      counts,
      moderatorRows,
      courseRows,
      page,
      banRows,
      draftRows,
      [joinsWaiting],
    ] = await Promise.all([
      settings({ fresh: true }),
      db
        .select()
        .from(communityGroups)
        .orderBy(asc(communityGroups.position), asc(communityGroups.name)),
      db
        .select()
        .from(communitySpaces)
        .orderBy(asc(communitySpaces.position), asc(communitySpaces.name)),
      db
        .select({ spaceId: communityPosts.spaceId, count: count() })
        .from(communityPosts)
        .where(and(isNull(communityPosts.parentId), visibleSql))
        .groupBy(communityPosts.spaceId),
      db
        .select({
          id: communityModerators.id,
          userId: communityModerators.userId,
          spaceId: communityModerators.spaceId,
          createdAt: communityModerators.createdAt,
          name: users.name,
          email: users.email,
        })
        .from(communityModerators)
        .innerJoin(users, eq(users.id, communityModerators.userId))
        .orderBy(asc(users.name)),
      db
        .select({ id: courses.id, title: courses.title })
        .from(courses)
        .orderBy(asc(courses.title)),
      db
        .select({ publishedAt: pages.publishedAt })
        .from(pages)
        .where(eq(pages.slug, communityPageSlug)),
      db
        .select({
          ban: communityBans,
          name: users.name,
          email: users.email,
        })
        .from(communityBans)
        .innerJoin(users, eq(users.id, communityBans.userId))
        .orderBy(desc(communityBans.createdAt)),
      db
        .select({ draft: communityDrafts, author: users.name })
        .from(communityDrafts)
        .leftJoin(users, eq(users.id, communityDrafts.createdBy))
        .orderBy(desc(communityDrafts.createdAt)),
      db
        .select({ count: count() })
        .from(communityJoinRequests)
        .where(eq(communityJoinRequests.status, "pending")),
    ]);
    const titles = new Map(courseRows.map((row) => [row.id, row.title]));
    const { reports, held } = await waiting(spaceRows.map((row) => row.id));
    const cutoff = now().getTime() - saved.escalateHours * 60 * 60_000;
    const reported = new Map<string, boolean>();
    for (const { report, post } of reports)
      reported.set(
        post.id,
        (reported.get(post.id) ?? false) ||
          !!report.escalatedAt ||
          report.createdAt.getTime() < cutoff,
      );
    const spaceMap = new Map(
      spaceRows.map((row) => [
        row.id,
        { id: row.id, slug: row.slug, name: row.name, emoji: row.emoji },
      ]),
    );
    return {
      settings: saved,
      groups,
      spaces: spaceRows.map((row) => {
        const access = readSpaceAccess(row.access);
        return {
          id: row.id,
          slug: row.slug,
          name: row.name,
          emoji: row.emoji,
          description: row.description,
          type: row.type as AdminSpace["type"],
          access,
          accessSentence: spaceAccessSentence(
            access,
            access && "course" in access ? titles.get(access.course) : null,
          ),
          groupId: row.groupId,
          position: row.position,
          posts: Number(
            counts.find((each) => each.spaceId === row.id)?.count ?? 0,
          ),
          slowModeSeconds: row.slowModeSeconds,
          join: readJoinSettings(row.join),
        };
      }),
      moderators: moderatorRows.map(
        (row): CommunityModerator => ({
          ...row,
          createdAt: row.createdAt.toISOString(),
        }),
      ),
      courses: courseRows,
      page: !page[0] ? "missing" : page[0].publishedAt ? "published" : "draft",
      bans: banRows.map(({ ban, name, email }) => ({
        userId: ban.userId,
        name,
        email,
        reason: ban.reason,
        createdAt: ban.createdAt.toISOString(),
      })),
      drafts: draftRows.flatMap(({ draft, author }) => {
        const space = spaceMap.get(draft.spaceId);
        return space
          ? [
              {
                id: draft.id,
                space,
                title: draft.title,
                body: draft.body,
                question: draft.question,
                poll: readPoll(draft.poll),
                author,
                createdAt: draft.createdAt.toISOString(),
              },
            ]
          : [];
      }),
      reports: {
        open: reported.size,
        escalated: [...reported.values()].filter(Boolean).length,
        held: held.length,
        joins: Number(joinsWaiting?.count ?? 0),
      },
    };
  }

  async function saveSpace(id: string | null, raw: SpaceInput) {
    const input = spaceInputSchema.parse(raw);
    const courseSpace = "course" in input.access;
    if (input.type === "course" && !courseSpace)
      throw fail(
        400,
        "A course space is for a course's students: choose the course.",
      );
    if (input.type !== "course" && courseSpace)
      throw fail(400, "Only a course space opens for a course's students.");
    if ("course" in input.access) {
      const [course] = await db
        .select({ id: courses.id })
        .from(courses)
        .where(eq(courses.id, input.access.course));
      if (!course) throw fail(400, "That course doesn't exist");
    }
    // "Bought a product" (PRD 94, part C) names products the store has.
    await assertRuleProducts(db, input.access);
    if (input.groupId) {
      const [group] = await db
        .select({ id: communityGroups.id })
        .from(communityGroups)
        .where(eq(communityGroups.id, input.groupId));
      if (!group) throw fail(400, "That group doesn't exist");
    }
    const at = now();
    try {
      if (id) {
        const [before] = await db
          .select({ join: communitySpaces.join, type: communitySpaces.type })
          .from(communitySpaces)
          .where(eq(communitySpaces.id, id));
        if (!before) throw fail(404, "That space doesn't exist");
        // Posts don't read as chat messages, nor messages as posts.
        if (
          (before.type === "chat") !== (input.type === "chat") &&
          (await db
            .select({ id: communityPosts.id })
            .from(communityPosts)
            .where(eq(communityPosts.spaceId, id))
            .limit(1)
            .then((found) => found.length > 0))
        )
          throw fail(
            409,
            before.type === "chat"
              ? "This chat has messages, so it stays a chat. Make a new space instead."
              : "This space has posts, so it can't become a chat. Make a new chat space instead.",
          );
        const was = readJoinSettings(before.join).on;
        if (input.join?.on && !was) await letInExisting(id);
        const [row] = await db
          .update(communitySpaces)
          .set({ ...input, updatedAt: at })
          .where(eq(communitySpaces.id, id))
          .returning({ id: communitySpaces.id });
        if (!row) throw fail(404, "That space doesn't exist");
        if (input.join && !input.join.on && was) await letInWaiting(id);
        return row;
      }
      const [{ count: spaces = 0 } = {}] = await db
        .select({ count: count() })
        .from(communitySpaces);
      if (Number(spaces) >= communityLimits.spaces)
        throw fail(
          409,
          `The community can have up to ${communityLimits.spaces} spaces`,
        );
      const [last] = await db
        .select({ position: communitySpaces.position })
        .from(communitySpaces)
        .orderBy(desc(communitySpaces.position))
        .limit(1);
      const [row] = await db
        .insert(communitySpaces)
        .values({
          id: crypto.randomUUID(),
          ...input,
          position: (last?.position ?? -1) + 1,
          createdAt: at,
          updatedAt: at,
        })
        .returning({ id: communitySpaces.id });
      if (!row) throw new Error("The new space wasn't returned");
      return row;
    } catch (error) {
      if (isUniqueViolation(error))
        throw fail(409, "Another space has that address");
      throw error;
    }
  }

  async function deleteSpace(id: string) {
    const [used] = await db
      .select({ count: count() })
      .from(communityPosts)
      .where(eq(communityPosts.spaceId, id));
    if (Number(used?.count ?? 0) > 0)
      throw fail(
        409,
        "This space has posts, kept for their history. Move them to another space first, or lock it to admins.",
      );
    const [row] = await db
      .delete(communitySpaces)
      .where(eq(communitySpaces.id, id))
      .returning({ id: communitySpaces.id });
    if (!row) throw fail(404, "That space doesn't exist");
  }

  async function saveGroup(id: string | null, name: string) {
    if (id) {
      const [row] = await db
        .update(communityGroups)
        .set({ name })
        .where(eq(communityGroups.id, id))
        .returning({ id: communityGroups.id });
      if (!row) throw fail(404, "That group doesn't exist");
      return row;
    }
    const all = await db
      .select({ position: communityGroups.position })
      .from(communityGroups);
    if (all.length >= communityLimits.groups)
      throw fail(
        409,
        `The community can have up to ${communityLimits.groups} groups`,
      );
    const [row] = await db
      .insert(communityGroups)
      .values({
        id: crypto.randomUUID(),
        name,
        position: Math.max(-1, ...all.map((g) => g.position)) + 1,
        createdAt: now(),
      })
      .returning({ id: communityGroups.id });
    if (!row) throw new Error("The new group wasn't returned");
    return row;
  }

  async function deleteGroup(id: string) {
    const [row] = await db
      .delete(communityGroups)
      .where(eq(communityGroups.id, id))
      .returning({ id: communityGroups.id });
    if (!row) throw fail(404, "That group doesn't exist");
  }

  async function saveLayout(layout: CommunityLayout) {
    const [groups, spaces] = await Promise.all([
      db.select({ id: communityGroups.id }).from(communityGroups),
      db.select({ id: communitySpaces.id }).from(communitySpaces),
    ]);
    const groupIds = new Set(groups.map((g) => g.id));
    const spaceIds = new Set(spaces.map((s) => s.id));
    const same = (a: Set<string>, b: string[]) =>
      a.size === b.length && b.every((id) => a.has(id));
    if (
      !same(groupIds, layout.groups) ||
      !same(
        spaceIds,
        layout.spaces.map((s) => s.id),
      ) ||
      layout.spaces.some((s) => s.groupId && !groupIds.has(s.groupId))
    )
      throw fail(
        409,
        "The spaces changed while you were arranging them. Reload and try again.",
      );
    await db.transaction(async (tx) => {
      for (const [position, id] of layout.groups.entries())
        await tx
          .update(communityGroups)
          .set({ position })
          .where(eq(communityGroups.id, id));
      for (const [position, space] of layout.spaces.entries())
        await tx
          .update(communitySpaces)
          .set({ position, groupId: space.groupId })
          .where(eq(communitySpaces.id, space.id));
    });
  }

  async function addModerator(email: string, spaceId: string | null) {
    const [person] = await db
      .select({ id: users.id, role: users.role })
      .from(users)
      .where(eq(users.email, email));
    if (!person) throw fail(404, "No account has that email");
    if (person.role === "admin")
      throw fail(409, "Admins already moderate every space");
    if (isReadOnly(person.role))
      throw fail(409, "A read-only account can't moderate");
    if (spaceId) {
      const [space] = await db
        .select({ id: communitySpaces.id })
        .from(communitySpaces)
        .where(eq(communitySpaces.id, spaceId));
      if (!space) throw fail(400, "That space doesn't exist");
    }
    try {
      const [row] = await db
        .insert(communityModerators)
        .values({
          id: crypto.randomUUID(),
          userId: person.id,
          spaceId,
          createdAt: now(),
        })
        .returning({ id: communityModerators.id });
      if (!row) throw new Error("The new moderator wasn't returned");
      return row;
    } catch (error) {
      if (isUniqueViolation(error))
        throw fail(409, "They already moderate there");
      throw error;
    }
  }

  async function removeModerator(id: string) {
    const [row] = await db
      .delete(communityModerators)
      .where(eq(communityModerators.id, id))
      .returning({ id: communityModerators.id });
    if (!row) throw fail(404, "That moderator isn't here any more");
  }

  /**
   * Saves any of the address, the hours before reports go to admins, and
   * whether new members' first posts wait; the rest stay as they were.
   */
  async function saveSettings(input: CommunitySettingsInput) {
    if (input.path) {
      // Every address under the community shows its page, so it can't
      // move onto a page's address: that page would disappear behind it.
      const base = input.path.slice(1);
      const near = await db
        .select({ slug: pages.slug })
        .from(pages)
        .where(or(eq(pages.slug, base), like(pages.slug, `${base}/%`)))
        .orderBy(asc(pages.slug))
        .limit(50);
      const taken = near.find((page) => pageHasAddress(page.slug));
      if (taken)
        throw fail(
          409,
          `The page at /${taken.slug} has that address. Move the page, or choose another address.`,
        );
      // Nor above members' home, which would then win at its address.
      const home = await membersHomePath?.();
      if (home && (home === input.path || home.startsWith(`${input.path}/`)))
        throw fail(
          409,
          `Members' home is at ${home}. Move members' home in Site settings, or choose another address.`,
        );
    }
    const saved = await settings({ fresh: true });
    const next = {
      path: input.path ?? saved.path,
      escalateHours: input.escalateHours ?? saved.escalateHours,
      holdFirstPosts: input.holdFirstPosts ?? saved.holdFirstPosts,
      join: input.join ?? saved.join,
    };
    // PRD 124: who's taking part already is let in before approval
    // comes on; whoever is waiting when it goes off is let in after.
    if (next.join.on && !saved.join.on) await letInExisting(null);
    const at = now();
    await db
      .insert(communitySettings)
      .values({ id: settingsId, ...next, updatedAt: at })
      .onConflictDoUpdate({
        target: communitySettings.id,
        set: { ...next, updatedAt: at },
      });
    clearSettingsCache();
    if (!next.join.on && saved.join.on) await letInWaiting(null);
    return settings({ fresh: true });
  }

  return {
    createDraft,
    discardDraft,
    takeDraft,
    admin,
    saveSpace,
    deleteSpace,
    saveGroup,
    deleteGroup,
    saveLayout,
    addModerator,
    removeModerator,
    saveSettings,
  };
}

export type CommunityAdminService = ReturnType<typeof createCommunityAdmin>;
