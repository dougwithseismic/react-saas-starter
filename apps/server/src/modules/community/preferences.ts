/**
 * Member notification preferences per space and by email, plus one-click
 * email unsubscribe handling (`turnOff`).
 */
import {
  type CommunityEmailTopic,
  type CommunityNoticeLevel,
  type CommunityPreferences,
  type CommunityPreferencesInput,
  communityEmailTopicOff,
  communityEmailTopicSentence,
  defaultCommunityEmailSettings,
} from "@repo/contracts";
import { and, eq, inArray, schema, sql } from "@repo/db";
import type { CommunityScopeHelpers } from "./scope.js";
import {
  type CommunityRuntime,
  type CommunityScope,
  emailSettingsOf,
  fail,
  signedIn,
  spaceRef,
} from "./shared.js";

const {
  communitySpaces,
  communityMemberSettings,
  communitySpaceSettings,
  newsletterSuppressions,
} = schema;

export function createCommunityPreferences(
  runtime: CommunityRuntime,
  scopeHelpers: CommunityScopeHelpers,
) {
  const { db, now, getMailReady } = runtime;
  const { settings } = scopeHelpers;

  /**
   * Each person's setting for one space, in the app and by email; unset is
   * "mentions" for both.
   */
  async function spaceLevels(spaceId: string, userIds: string[]) {
    const rows = userIds.length
      ? await db
          .select()
          .from(communitySpaceSettings)
          .where(
            and(
              eq(communitySpaceSettings.spaceId, spaceId),
              inArray(communitySpaceSettings.userId, userIds),
            ),
          )
      : [];
    const levels = new Map(rows.map((row) => [row.userId, row]));
    return (userId: string) => ({
      app: levels.get(userId)?.app ?? "mentions",
      email: levels.get(userId)?.email ?? "mentions",
    });
  }

  /** A member's own settings for every space they've set one for. */
  async function spaceLevelsOf(userId: string) {
    const rows = await db
      .select()
      .from(communitySpaceSettings)
      .where(eq(communitySpaceSettings.userId, userId));
    return new Map(
      rows.map((row) => [
        row.spaceId,
        {
          app: row.app as CommunityNoticeLevel,
          email: row.email as CommunityNoticeLevel,
        },
      ]),
    );
  }

  async function preferences(
    scope: CommunityScope,
  ): Promise<CommunityPreferences> {
    const me = signedIn(scope);
    const open = scope.spaces.filter((space) => space.open);
    const [{ path }, [saved], levels, ready, [suppressed]] = await Promise.all([
      settings(),
      db
        .select()
        .from(communityMemberSettings)
        .where(eq(communityMemberSettings.userId, me.id)),
      spaceLevelsOf(me.id),
      getMailReady()(),
      db
        .select({ email: newsletterSuppressions.email })
        .from(newsletterSuppressions)
        .where(eq(newsletterSuppressions.email, me.email.toLowerCase()))
        .limit(1),
    ]);
    return {
      path,
      readOnly: scope.readOnly,
      email: emailSettingsOf(saved),
      spaces: open.map((space) => ({
        ...spaceRef(space.row.id, space),
        app: levels.get(space.row.id)?.app ?? "mentions",
        email: levels.get(space.row.id)?.email ?? "mentions",
      })),
      sending: ready,
      suppressed: !!suppressed,
    };
  }

  async function savePreferences(
    scope: CommunityScope,
    input: CommunityPreferencesInput,
  ) {
    const me = signedIn(scope);
    const at = now();
    if (input.email) {
      const [saved] = await db
        .select()
        .from(communityMemberSettings)
        .where(eq(communityMemberSettings.userId, me.id));
      const next = { ...emailSettingsOf(saved), ...input.email };
      await db
        .insert(communityMemberSettings)
        .values({ userId: me.id, ...next, updatedAt: at })
        .onConflictDoUpdate({
          target: communityMemberSettings.userId,
          set: { ...next, updatedAt: at },
        });
    }
    if (input.spaces?.length) {
      const levels = await spaceLevelsOf(me.id);
      for (const change of input.spaces) {
        const space = scope.byId.get(change.id);
        if (!space?.open) throw fail(400, "That space isn't one you can read");
        const next = {
          app: change.app ?? levels.get(change.id)?.app ?? "mentions",
          email: change.email ?? levels.get(change.id)?.email ?? "mentions",
        };
        await db
          .insert(communitySpaceSettings)
          .values({
            userId: me.id,
            spaceId: change.id,
            ...next,
            updatedAt: at,
          })
          .onConflictDoUpdate({
            target: [
              communitySpaceSettings.userId,
              communitySpaceSettings.spaceId,
            ],
            set: { ...next, updatedAt: at },
          });
      }
    }
  }

  /**
   * Turns one kind of community email off for a member, from an email's
   * one-click link: the digest, mention, reply, comment (PRD 101, part
   * B) or event emails, or one space's new posts (back to replies and
   * mentions). Returns what it turned off.
   */
  async function turnOff(userId: string, topic: CommunityEmailTopic) {
    const at = now();
    if (topic.startsWith("space:")) {
      const spaceId = topic.slice("space:".length);
      const [space] = await db
        .select({ name: communitySpaces.name })
        .from(communitySpaces)
        .where(eq(communitySpaces.id, spaceId));
      if (space)
        await db
          .insert(communitySpaceSettings)
          .values({
            userId,
            spaceId,
            app: "mentions",
            email: "mentions",
            updatedAt: at,
          })
          .onConflictDoUpdate({
            target: [
              communitySpaceSettings.userId,
              communitySpaceSettings.spaceId,
            ],
            set: {
              email: sql`case when ${communitySpaceSettings.email} = 'all' then 'mentions' else ${communitySpaceSettings.email} end`,
              updatedAt: at,
            },
          });
      return communityEmailTopicSentence(topic, space?.name);
    }
    const change =
      communityEmailTopicOff[topic as keyof typeof communityEmailTopicOff];
    await db
      .insert(communityMemberSettings)
      .values({
        userId,
        ...defaultCommunityEmailSettings,
        ...change,
        updatedAt: at,
      })
      .onConflictDoUpdate({
        target: communityMemberSettings.userId,
        set: { ...change, updatedAt: at },
      });
    return communityEmailTopicSentence(topic);
  }

  return {
    spaceLevels,
    spaceLevelsOf,
    preferences,
    savePreferences,
    turnOff,
  };
}

export type CommunityPreferencesService = ReturnType<
  typeof createCommunityPreferences
>;
