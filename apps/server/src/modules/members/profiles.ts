import { randomBytes } from "node:crypto";
import {
  type AdminProfile,
  type AdminProfileInput,
  handleFromName,
  isProfileHandle,
  isReadOnly,
  type MemberProfileInput,
  type MyProfile,
  memberProfilePageSlug,
  type ProfileCard,
  type ProfileFieldValue,
  type ProfileView,
  type ProfileVisibility,
  type PublicProfile,
  profileAddress,
  profileAvatarTypes,
  profileLimits,
  profileLinkSchema,
  profilePath,
  profileVisibilitySchema,
} from "@repo/contracts";
import {
  and,
  type Database,
  eq,
  inArray,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { z } from "zod";
import {
  fullView,
  maskEmail,
  type Privacy,
  privacyFor,
} from "../../lib/demo-privacy.js";
import type { Logger } from "../../lib/logger.js";
import { isUniqueViolation } from "../../lib/postgres-errors.js";
import { standingOf } from "../community/points.js";
import { letIntoCommunity } from "../community/service.js";
import type { Media } from "../media/service.js";
import { squareWebp } from "../media/square.js";
import { createProfileFields } from "./profile-fields.js";

/*
 * Member profiles (PRD 101, part A2): each member's display name, photo,
 * bio, location and links, who sees them, and their page at
 * /members/<handle>. A member saves their own; an admin can change or reset
 * one that breaks the rules (the routes record it in the audit log).
 *
 * PRD 124 adds fields the owner chooses (profile-fields.ts): their answers
 * show here and in the directory, but a private field's only to admins
 * and the member.
 *
 * The photo is a private file in the media library, cropped square without
 * its metadata. Anyone the profile shows to gets a link to that one file
 * that stays the same all day, so nothing else private opens with it.
 */

const {
  memberProfiles: profiles,
  memberHandleRedirects: redirects,
  user: users,
} = schema;
type Row = typeof profiles.$inferSelect;
/** The member's account, as their session has it. */
type ProfileAccount = { id: string; name: string; createdAt: Date };
/**
 * Who's looking: a signed-in account, or null for a visitor. `member` is
 * whether the community lets them in, where the caller knows already (the
 * community's own scope, `letIn`); otherwise it's asked when it matters.
 */
type ProfileViewer = {
  id: string;
  role?: string | null;
  member?: boolean;
} | null;

/** The media library folder profile photos go in. */
const profilesFolder = "Profiles";
const day = 86_400_000;
const storedLinks = z.array(profileLinkSchema).catch([]);
const visibilityOf = (value: string): ProfileVisibility =>
  profileVisibilitySchema.catch("members").parse(value);
const longDate = (at: Date) =>
  at.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
const fail = (status: ContentfulStatusCode, message: string, code?: string) =>
  new HTTPException(status, { message, cause: code ? { code } : {} });
const taken = () =>
  fail(409, "That handle is taken. Try another.", "HANDLE_TAKEN");

/**
 * Whether someone may see a profile's page: its member and admins always;
 * anyone for a public one, the community's members for a members-only one,
 * and nobody else for a hidden one or a banned member's.
 */
function opensFor(
  row: Pick<Row, "userId" | "visibility">,
  banned: boolean | null,
  viewer: ProfileViewer,
  member: boolean,
) {
  if (viewer && (viewer.id === row.userId || viewer.role === "admin"))
    return true;
  return linksFor(row, banned, viewer, member);
}
/**
 * Whether a profile shows its photo and links to its page, to anyone. A
 * members-only one shows to the community's members (`member`: signed in,
 * and let in where the community approves new members first, PRD 124) and
 * to its own member. The shared demo login (read-only) is anyone's, so a
 * real member's members-only profile opens to it only when public (PRD
 * 114).
 */
function linksFor(
  row: Pick<Row, "userId" | "visibility">,
  banned: boolean | null,
  viewer: ProfileViewer,
  member: boolean,
) {
  if (banned) return false;
  const visibility = visibilityOf(row.visibility);
  if (visibility === "public") return true;
  return (
    visibility === "members" &&
    !!viewer &&
    (member || viewer.id === row.userId) &&
    privacyFor(viewer).shows(row.userId)
  );
}

export function createProfiles(
  db: Database,
  {
    media,
    logger,
    now = () => new Date(),
  }: {
    media: Pick<
      Media,
      "upload" | "remove" | "dailyImagePaths" | "assertWritable"
    >;
    logger?: Logger;
    now?: () => Date;
  },
) {
  const fieldsOf = createProfileFields(db, { now });
  /**
   * Whether the viewer is one of the community's members, for members-only
   * profiles (PRD 124): asked of the community only when it decides
   * something, a members-only profile of someone else's for a signed-in
   * viewer who isn't an admin, and the caller didn't say.
   */
  async function memberFor(
    viewer: ProfileViewer,
    rows: readonly Pick<Row, "userId" | "visibility">[],
  ) {
    if (!viewer) return false;
    const asks =
      viewer.role !== "admin" &&
      rows.some(
        (row) =>
          row.userId !== viewer.id &&
          visibilityOf(row.visibility) === "members",
      );
    if (!asks) return true;
    return viewer.member ?? letIntoCommunity(db, viewer, now());
  }
  /** A member's filled-in fields as everyone may see them: not private ones. */
  async function publicFields(userId: string) {
    const found = await fieldsOf.valuesOf([userId]);
    return (found.get(userId) ?? []).map(
      ({ private: _private, ...value }) => value,
    );
  }
  async function rowOf(userId: string) {
    const [row] = await db
      .select()
      .from(profiles)
      .where(eq(profiles.userId, userId));
    return row ?? null;
  }
  /** The member's row, locked until the transaction ends. */
  async function lockedRow(tx: Transaction, userId: string) {
    const [row] = await tx
      .select()
      .from(profiles)
      .where(eq(profiles.userId, userId))
      .for("update");
    return row ?? null;
  }
  /** As `lockedRow`, for an admin's change: one never saved is a 404. */
  async function savedRow(tx: Transaction, userId: string) {
    const row = await lockedRow(tx, userId);
    if (!row) throw fail(404, "This member hasn't saved a profile yet");
    return row;
  }
  async function avatarOf(row: Pick<Row, "avatarId"> | null) {
    if (!row?.avatarId) return null;
    const links = await media.dailyImagePaths([row.avatarId]);
    return links.get(row.avatarId) ?? null;
  }
  /** Who holds a handle, as theirs now or an old one that redirects. */
  async function holderOf(handle: string, tx: Database | Transaction = db) {
    const [held] = await tx
      .select({ userId: profiles.userId })
      .from(profiles)
      .where(eq(profiles.handle, handle));
    if (held) return { userId: held.userId, moved: false };
    const [moved] = await tx
      .select({ userId: redirects.userId })
      .from(redirects)
      .where(eq(redirects.handle, handle));
    return moved ? { userId: moved.userId, moved: true } : null;
  }
  /**
   * Takes a handle for a member, inside a transaction: refuses one someone
   * else holds; one of their own old ones stops redirecting.
   */
  async function claim(tx: Transaction, userId: string, handle: string) {
    await tx.execute(
      sql`select pg_advisory_xact_lock(101, hashtext(${handle}))`,
    );
    const holder = await holderOf(handle, tx);
    if (holder && holder.userId !== userId) throw taken();
    if (holder?.moved)
      await tx.delete(redirects).where(eq(redirects.handle, handle));
  }
  /** A handle nobody holds: `stem-` and six random characters. */
  async function randomHandle(stem: string, tx: Database | Transaction = db) {
    for (let tries = 0; tries < 5; tries++) {
      const handle = `${stem}-${randomBytes(3).toString("hex")}`;
      if (!(await holderOf(handle, tx))) return handle;
    }
    throw new Error("No free handle found");
  }
  /** The handle a new profile starts with: from their name, if it's free. */
  async function suggestion(name: string) {
    const stem = handleFromName(name);
    const candidates = [
      stem,
      ...[2, 3, 4, 5, 6, 7, 8, 9].map((number) => `${stem}-${number}`),
    ].filter(isProfileHandle);
    const [held, moved] = await Promise.all([
      db
        .select({ handle: profiles.handle })
        .from(profiles)
        .where(inArray(profiles.handle, candidates)),
      db
        .select({ handle: redirects.handle })
        .from(redirects)
        .where(inArray(redirects.handle, candidates)),
    ]);
    const used = new Set([...held, ...moved].map((row) => row.handle));
    return (
      candidates.find((each) => !used.has(each)) ?? (await randomHandle(stem))
    );
  }
  /** When the member can change their handle again, or null for now. */
  function handleFreeAt(row: Row) {
    if (!row.handleChangedAt) return null;
    const at = new Date(
      row.handleChangedAt.getTime() + profileLimits.handleDays * day,
    );
    return at > now() ? at : null;
  }
  function shown(
    row: Row,
    account: Pick<ProfileAccount, "name" | "createdAt">,
    avatar: string | null,
    fields: ProfileFieldValue[],
  ): PublicProfile {
    return {
      handle: row.handle,
      displayName: row.displayName || account.name,
      avatar,
      bio: row.bio,
      location: row.location,
      links: storedLinks.parse(row.links),
      memberSince: account.createdAt.toISOString(),
      fields,
    };
  }
  /** Deletes a photo nothing shows any more. A failure only leaves a file. */
  async function dropAvatar(id: string | null) {
    if (!id) return;
    await media.remove(id).catch((error: unknown) => {
      logger?.warn({ err: error, id }, "old profile photo not deleted");
    });
  }

  async function mine(
    account: ProfileAccount,
    readOnly: boolean,
  ): Promise<MyProfile> {
    const [row, fieldDefinitions, answers] = await Promise.all([
      rowOf(account.id),
      fieldsOf.list(),
      fieldsOf.answersOf(account.id),
    ]);
    // Their page as others see it: the filled-in fields that aren't private.
    const fields = fieldDefinitions.flatMap(({ id, label, kind, ...field }) => {
      const value = answers[id];
      return value && !field.private ? [{ id, label, kind, value }] : [];
    });
    const common = {
      accountName: account.name,
      memberSince: account.createdAt.toISOString(),
      readOnly,
      fields,
      fieldDefinitions,
      answers,
    };
    if (!row)
      return {
        ...common,
        saved: false,
        handle: await suggestion(account.name),
        displayName: account.name,
        ownDisplayName: "",
        avatar: null,
        bio: "",
        location: "",
        links: [],
        visibility: "members",
        handleFreeAt: null,
      };
    return {
      ...shown(row, account, await avatarOf(row), fields),
      ...common,
      saved: true,
      ownDisplayName: row.displayName,
      visibility: visibilityOf(row.visibility),
      handleFreeAt: handleFreeAt(row)?.toISOString() ?? null,
    };
  }

  async function forAdmin(
    userId: string,
    privacy: Privacy = fullView,
  ): Promise<AdminProfile> {
    const [[found], answered] = await Promise.all([
      db
        .select({ name: users.name, profile: profiles })
        .from(users)
        .leftJoin(profiles, eq(profiles.userId, users.id))
        .where(eq(users.id, userId)),
      fieldsOf.valuesOf([userId], { withPrivate: true }),
    ]);
    if (!found) throw fail(404, "That user doesn't exist");
    const row = found.profile;
    // A read-only account (the demo) sees a real member as the users list
    // does (PRD 114): names by their initials, the handle (often their
    // name) by its first letter, and nothing they wrote about themselves.
    const masked = !privacy.shows(userId);
    return {
      userId,
      saved: !!row,
      handle: row && masked ? maskEmail(row.handle) : (row?.handle ?? null),
      ownDisplayName: privacy.name(row?.displayName ?? "", userId),
      accountName: privacy.name(found.name, userId),
      bio: masked ? "" : (row?.bio ?? ""),
      location: masked ? "" : (row?.location ?? ""),
      links: masked || !row ? [] : storedLinks.parse(row.links),
      avatar: masked ? null : await avatarOf(row),
      visibility: row ? visibilityOf(row.visibility) : "members",
      handleChangedAt: row?.handleChangedAt?.toISOString() ?? null,
      updatedAt: row?.updatedAt.toISOString() ?? null,
      // PRD 124: their answers, private ones too; hidden in the demo.
      fields: (answered.get(userId) ?? []).map((field) => ({
        ...field,
        value: masked ? privacy.text(field.value) : field.value,
      })),
      masked,
    };
  }

  /** Runs a write that claims a handle, answering a lost race as taken. */
  async function claiming<T>(work: () => Promise<T>) {
    try {
      return await work();
    } catch (error) {
      if (isUniqueViolation(error)) throw taken();
      throw error;
    }
  }

  return {
    mine,
    /** The fields themselves: Admin → Community's (PRD 124). */
    fields: fieldsOf,

    /**
     * Saves the member's own profile. A new handle frees the old one to
     * redirect to it, once a month: the first change is free.
     */
    async save(account: ProfileAccount, input: MemberProfileInput) {
      // PRD 124: the owner's fields, checked before anything is saved.
      const answers = input.fields ? await fieldsOf.check(input.fields) : null;
      const fields = {
        displayName: input.displayName,
        bio: input.bio,
        location: input.location,
        links: input.links,
        visibility: input.visibility,
        updatedAt: now(),
      };
      const write = () =>
        claiming(() =>
          db.transaction(async (tx) => {
            const row = await lockedRow(tx, account.id);
            if (!row) {
              await claim(tx, account.id, input.handle);
              const [saved] = await tx
                .insert(profiles)
                .values({ userId: account.id, handle: input.handle, ...fields })
                .onConflictDoNothing({ target: profiles.userId })
                .returning({ userId: profiles.userId });
              // The member's own other first save got there first (a retry,
              // say): this one goes again, as a change to it.
              return saved ? "saved" : "again";
            }
            if (row.handle === input.handle) {
              await tx
                .update(profiles)
                .set(fields)
                .where(eq(profiles.userId, account.id));
              return "saved";
            }
            const freeAt = handleFreeAt(row);
            if (freeAt)
              throw fail(
                409,
                `You changed your handle recently. You can change it again on ${longDate(freeAt)}.`,
                "HANDLE_TOO_SOON",
              );
            await claim(tx, account.id, input.handle);
            await tx
              .insert(redirects)
              .values({ handle: row.handle, userId: account.id })
              .onConflictDoNothing();
            await tx
              .update(profiles)
              .set({ ...fields, handle: input.handle, handleChangedAt: now() })
              .where(eq(profiles.userId, account.id));
            return "saved";
          }),
        );
      if ((await write()) === "again") await write();
      if (answers) await fieldsOf.write(account.id, answers);
      return mine(account, false);
    },

    /** Crops and keeps a new photo, and deletes the one it replaces. */
    async setAvatar(account: ProfileAccount, bytes: Uint8Array) {
      const row = await rowOf(account.id);
      if (!row)
        throw fail(
          409,
          "Save your profile first, then add a photo.",
          "PROFILE_UNSAVED",
        );
      media.assertWritable();
      const webp = await squareWebp(bytes, {
        size: profileLimits.avatarSize,
        types: profileAvatarTypes,
        refused: "Use a JPEG, PNG, WebP, AVIF or GIF photo.",
      });
      const asset = await media.upload(
        account.id,
        {
          filename: `${row.handle}.webp`,
          folder: profilesFolder,
          visibility: "private",
        },
        webp,
      );
      const replaced = await db.transaction(async (tx) => {
        const locked = await lockedRow(tx, account.id);
        if (!locked) return undefined;
        await tx
          .update(profiles)
          .set({ avatarId: asset.id, updatedAt: now() })
          .where(eq(profiles.userId, account.id));
        return locked.avatarId;
      });
      if (replaced === undefined) {
        await dropAvatar(asset.id);
        throw fail(409, "Your profile was reset. Save it again first.");
      }
      await dropAvatar(replaced);
      return mine(account, false);
    },

    async removeAvatar(account: ProfileAccount) {
      const [row] = await db
        .select({ avatarId: profiles.avatarId })
        .from(profiles)
        .where(eq(profiles.userId, account.id));
      if (row?.avatarId) {
        await db
          .update(profiles)
          .set({ avatarId: null, updatedAt: now() })
          .where(
            and(
              eq(profiles.userId, account.id),
              eq(profiles.avatarId, row.avatarId),
            ),
          );
        await dropAvatar(row.avatarId);
      }
      return mine(account, false);
    },

    /**
     * The profile at a handle, as this viewer may see it; an old handle
     * answers where it went. Null when there's none they may see: a hidden,
     * members-only or missing profile all look alike.
     */
    async view(
      handle: string,
      viewer: ProfileViewer,
    ): Promise<ProfileView | null> {
      const [found] = await db
        .select({
          profile: profiles,
          name: users.name,
          createdAt: users.createdAt,
          banned: users.banned,
        })
        .from(profiles)
        .innerJoin(users, eq(users.id, profiles.userId))
        .where(eq(profiles.handle, handle));
      if (!found) {
        const [moved] = await db
          .select({ profile: profiles, banned: users.banned })
          .from(redirects)
          .innerJoin(profiles, eq(profiles.userId, redirects.userId))
          .innerJoin(users, eq(users.id, redirects.userId))
          .where(eq(redirects.handle, handle));
        return moved &&
          opensFor(
            moved.profile,
            moved.banned,
            viewer,
            await memberFor(viewer, [moved.profile]),
          )
          ? { kind: "moved", handle: moved.profile.handle }
          : null;
      }
      const { profile, banned } = found;
      const member = await memberFor(viewer, [profile]);
      if (!opensFor(profile, banned, viewer, member)) return null;
      const [avatar, { level, name }, fields] = await Promise.all([
        avatarOf(profile),
        standingOf(db, profile.userId, { now: now() }),
        publicFields(profile.userId),
      ]);
      // The demo sees which fields there are, not a real member's answers.
      const privacy = privacyFor(viewer);
      return {
        kind: "profile",
        profile: shown(
          profile,
          found,
          avatar,
          fields.map((field) => ({
            ...field,
            value: privacy.text(field.value, profile.userId),
          })),
        ),
        level: { level, name },
        visibility: visibilityOf(profile.visibility),
        mine: viewer?.id === profile.userId,
        userId:
          viewer && !isReadOnly(viewer.role ?? "user") ? profile.userId : null,
        manage:
          viewer?.role === "admin"
            ? `/admin/users?selected=${encodeURIComponent(profile.userId)}`
            : null,
      };
    },

    /**
     * How members show beside what they wrote, by id, for this viewer:
     * only those with a profile. A hidden one shows its name alone; a
     * members-only one shows its photo and link to the community's
     * members. With no photo of its own, the account's picture (a Google
     * one, say) shows where the profile's would.
     */
    async cards(ids: readonly string[], viewer: ProfileViewer) {
      const cards = new Map<string, ProfileCard>();
      const wanted = [...new Set(ids)];
      if (!wanted.length) return cards;
      const rows = await db
        .select({
          profile: profiles,
          name: users.name,
          image: users.image,
          banned: users.banned,
        })
        .from(profiles)
        .innerJoin(users, eq(users.id, profiles.userId))
        .where(inArray(profiles.userId, wanted));
      const member = await memberFor(
        viewer,
        rows.map((row) => row.profile),
      );
      const linked = rows.filter((row) =>
        linksFor(row.profile, row.banned, viewer, member),
      );
      const avatars = await media.dailyImagePaths(
        linked.flatMap((row) =>
          row.profile.avatarId ? [row.profile.avatarId] : [],
        ),
      );
      for (const row of rows) {
        const { profile } = row;
        const shows = linked.includes(row);
        cards.set(profile.userId, {
          name: profile.displayName || row.name,
          avatar: !shows
            ? null
            : profile.avatarId
              ? (avatars.get(profile.avatarId) ?? null)
              : row.image,
          path: shows ? profilePath(profile.handle) : null,
        });
      }
      return cards;
    },

    forAdmin,

    /**
     * An admin's change to a profile that breaks the rules. A handle they
     * change leaves no redirect behind (the old one broke the rules) and
     * doesn't hold the member to the monthly limit.
     */
    async adminUpdate(userId: string, input: AdminProfileInput) {
      const { removeAvatar, ...fields } = input;
      const removed = await claiming(() =>
        db.transaction(async (tx) => {
          const row = await savedRow(tx, userId);
          if (fields.handle && fields.handle !== row.handle)
            await claim(tx, userId, fields.handle);
          await tx
            .update(profiles)
            .set({
              ...fields,
              ...(removeAvatar ? { avatarId: null } : {}),
              updatedAt: now(),
            })
            .where(eq(profiles.userId, userId));
          return removeAvatar ? row.avatarId : null;
        }),
      );
      await dropAvatar(removed);
      return forAdmin(userId);
    },

    /**
     * Resets a profile: a new handle (`member-` and six characters), its
     * old ones no longer redirecting, and no display name, bio, location,
     * links or photo. Who sees it stays as the member chose. The member can
     * pick a handle again at once.
     */
    async reset(userId: string) {
      const before = await claiming(() =>
        db.transaction(async (tx) => {
          const row = await savedRow(tx, userId);
          const handle = await randomHandle("member", tx);
          await claim(tx, userId, handle);
          await tx.delete(redirects).where(eq(redirects.userId, userId));
          await tx
            .update(profiles)
            .set({
              handle,
              displayName: "",
              bio: "",
              location: "",
              links: [],
              avatarId: null,
              handleChangedAt: null,
              updatedAt: now(),
            })
            .where(eq(profiles.userId, userId));
          return row;
        }),
      );
      await dropAvatar(before.avatarId);
      return {
        profile: await forAdmin(userId),
        handle: before.handle,
      };
    },
  };
}
export type Profiles = ReturnType<typeof createProfiles>;

/**
 * For the pages API: /members/<handle> answers with the profile page, for
 * whoever asks. It holds no one's profile: its blocks ask for it with the
 * visitor's own session, so the page is the same for everyone.
 */
export function memberProfilePage(path: string) {
  const handle = profileAddress(path);
  return handle
    ? { slug: memberProfilePageSlug, handle, path: profilePath(handle) }
    : null;
}
