/*
 * Who gets in (PRD 94): the folders that set access, kept like the folders
 * with a password (PRD 80, part H), and the facts about a visitor that a
 * lock's rule is checked against. Subscription state is only read here:
 * Stripe's webhook stays its only writer.
 */
import {
  type AccessViewer,
  type CourseClock,
  everyoneViewer,
  type FolderAccess,
  foldersOver,
  homeSlug,
  opensAdmin,
  type PlanId,
  pagePath,
  planOfSubscriptions,
  readPageAccess,
  slugInRenamedFolder,
  viewerFor,
  viewingAsSchema,
} from "@repo/contracts";
import {
  and,
  type Database,
  eq,
  inArray,
  ne,
  not,
  type SQLWrapper,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "../../lib/context.js";
import { requestSession } from "../../lib/request-session.js";
import type { Auth } from "../auth/auth.js";
import { runningGrants, withGrant } from "../billing/plan-grants.js";

const { pageFolderAccess, pages } = schema;

/** How long a server keeps the folders that set access before reading them again. */
const folderAccessTtl = 10_000;

/** Whether the column is the folder's own address or inside it. */
function inFolderSql(
  column: SQLWrapper,
  folder: string | SQLWrapper,
  { inside = false } = {},
) {
  const prefix =
    typeof folder === "string" ? `${folder}/` : sql`${folder} || '/'`;
  const under = sql`starts_with(${column}, ${prefix})`;
  return inside ? under : sql`(${column} = ${folder} or ${under})`;
}

/**
 * The folders that set access, read at most every ten seconds as folder
 * passwords are: every locked page's render asks. This server's own changes
 * forget them at once.
 */
export function createFolderAccess(db: Database) {
  let cache: { at: number; read: Promise<FolderAccess> } | null = null;
  function read({ fresh = false } = {}) {
    if (!fresh && cache && Date.now() - cache.at < folderAccessTtl)
      return cache.read;
    const entry = {
      at: Date.now(),
      read: db
        .select({
          folder: pageFolderAccess.folder,
          access: pageFolderAccess.access,
        })
        .from(pageFolderAccess)
        .orderBy(pageFolderAccess.folder)
        .then((rows): FolderAccess => {
          const map = new Map();
          for (const row of rows) {
            const setting = readPageAccess(row.access);
            if (setting) map.set(row.folder, setting);
          }
          return map;
        }),
    };
    cache = entry;
    entry.read.catch(() => {
      if (cache === entry) cache = null;
    });
    return entry.read;
  }
  return {
    read,
    forget() {
      cache = null;
    },
  };
}
export type FolderAccessStore = ReturnType<typeof createFolderAccess>;

/**
 * A folder's access goes when its last page leaves or is deleted, as its
 * password does: a page made there later is open until someone locks the
 * folder again. The folder's own page (`/guides` for `guides/`) follows
 * its access, so the access stays while that page is there.
 */
export async function dropEmptyFolderAccess(
  tx: Database | Transaction,
  slugs: string[],
) {
  const left = new Set(slugs.flatMap((slug) => foldersOver(slug)));
  if (left.size === 0) return;
  await tx
    .delete(pageFolderAccess)
    .where(
      and(
        inArray(pageFolderAccess.folder, [...left]),
        sql`not exists (select 1 from ${pages} where ${inFolderSql(pages.slug, pageFolderAccess.folder)})`,
      ),
    );
}

/**
 * Carries a renamed folder's access, and its folders', to the new name.
 * Refused when it would take another folder's place, or when a page of the
 * folder didn't move with it and so would be left open.
 */
export async function renameFolderAccess(
  tx: Transaction,
  actorId: string,
  { from, to }: { from: string; to: string },
  now: Date,
) {
  const moving = await tx
    .select()
    .from(pageFolderAccess)
    .where(inFolderSql(pageFolderAccess.folder, from))
    .for("update");
  if (moving.length === 0) return;
  const [left] = await tx
    .select({ slug: pages.slug })
    .from(pages)
    .where(
      and(
        inFolderSql(pages.slug, from),
        not(inFolderSql(pages.slug, to)),
        ne(pages.slug, homeSlug),
      ),
    )
    .limit(1);
  if (left)
    throw new HTTPException(409, {
      message: `${pagePath(left.slug)} was added to ${pagePath(from)}/ since the list loaded. Reload and rename the folder again.`,
    });
  const renamed = moving.map((row) => ({
    ...row,
    folder: slugInRenamedFolder(row.folder, from, to),
    updatedBy: actorId,
    updatedAt: now,
  }));
  const [clash] = await tx
    .select({ folder: pageFolderAccess.folder })
    .from(pageFolderAccess)
    .where(
      and(
        inArray(
          pageFolderAccess.folder,
          renamed.map((row) => row.folder),
        ),
        not(inFolderSql(pageFolderAccess.folder, from)),
      ),
    )
    .limit(1);
  if (clash)
    throw new HTTPException(409, {
      message: `${pagePath(clash.folder)}/ sets its own access. Remove it, or ${pagePath(from)}/'s, before renaming.`,
    });
  await tx
    .delete(pageFolderAccess)
    .where(inFolderSql(pageFolderAccess.folder, from));
  await tx.insert(pageFolderAccess).values(renamed);
}

/**
 * Whether a confirmed subscriber backs this account's verified address,
 * which opens "Free with your email" for them anywhere.
 */
export async function confirmedSubscriber(
  db: Database,
  user: { email: string; emailVerified: boolean },
) {
  if (!user.emailVerified) return false;
  const [row] = await db
    .select({ id: schema.subscribers.id })
    .from(schema.subscribers)
    .where(
      and(
        eq(schema.subscribers.email, user.email.toLowerCase()),
        eq(schema.subscribers.status, "confirmed"),
      ),
    );
  return !!row;
}

/**
 * The plans of every organisation a person belongs to: each one's live
 * subscription's (active, trialing, or past due while Stripe retries),
 * raised by a prepaid term a store bundle granted (PRD 93, part D2), else
 * Free. Someone in no organisation is on Free.
 */
export async function plansOf(
  db: Database,
  userId: string,
  at = new Date(),
): Promise<PlanId[]> {
  const rows = await db
    .select({
      organizationId: schema.member.organizationId,
      plan: schema.subscriptions.plan,
      status: schema.subscriptions.status,
    })
    .from(schema.member)
    .leftJoin(
      schema.subscriptions,
      eq(schema.subscriptions.organizationId, schema.member.organizationId),
    )
    .where(eq(schema.member.userId, userId));
  if (rows.length === 0) return ["free"];
  const byOrganization = new Map<
    string,
    { plan: string | null; status: string }[]
  >();
  for (const row of rows) {
    const list = byOrganization.get(row.organizationId) ?? [];
    if (row.status) list.push({ plan: row.plan, status: row.status });
    byOrganization.set(row.organizationId, list);
  }
  const grants = await runningGrants(db, [...byOrganization.keys()], at);
  return [
    ...new Set(
      [...byOrganization].map(([organizationId, list]) =>
        withGrant(planOfSubscriptions(list), grants.get(organizationId)),
      ),
    ),
  ];
}

/**
 * Who's asking, as a lock sees them. Admins pass every lock on the live
 * site; one who adds `viewing=` (Everyone, Signed in, a plan) to a page
 * request sees the page as that visitor would, and `view=visitor` sees it
 * as everyone. A read-only viewer is a visitor on the live site, with
 * their own organisations' plans: the shared demo login mustn't open
 * every members-only page. A preview link shows the locked state to both,
 * and both can pick a Viewing as there. Anyone else's `viewing` is
 * ignored. "Free with your email" (part B) asks `subscriber`, signed in
 * or not.
 */
export function createViewers(
  db: Database,
  auth: Auth,
  {
    courses,
    clocks,
    products,
    subscriber,
    level,
  }: {
    /**
     * The courses a person's own grants open (PRD 99): an admin's
     * enrolment, or a confirmed email for a free-with-email course (only
     * once the account's address is verified).
     */
    courses?: (user: {
      id: string;
      email: string;
      emailVerified: boolean;
    }) => Promise<string[]>;
    /**
     * When their clock started in each course they're enrolled in (PRD 99,
     * part B1), for timed lessons.
     */
    clocks?: (userId: string) => Promise<Record<string, CourseClock>>;
    /**
     * The store products they own (part C), for "Bought a product" locks:
     * paid orders of theirs, or a guest's with their verified address.
     */
    products?: (user: {
      id: string;
      email: string;
      emailVerified: boolean;
    }) => Promise<string[]>;
    /**
     * Whether "Free with your email" opens for this visitor (PRD 94, part
     * B): an address given in this browser session, or a confirmed
     * subscriber behind their verified address (signed in) or behind this
     * browser (signed out).
     */
    subscriber?: (
      c: Context<AppEnv>,
      user: { id: string; email: string; emailVerified: boolean } | null,
    ) => Promise<boolean>;
    /**
     * Their community level (PRD 102, part C), for courses that unlock at
     * a level.
     */
    level?: (userId: string) => Promise<number>;
  } = {},
) {
  /**
   * Who's looking. `email`: whether a lock it's checked against is "Free
   * with your email"; without one, the address isn't looked up. `level`:
   * whether one could unlock at a community level (a course's lessons);
   * without one, their points aren't counted.
   */
  async function of(
    c: Context<AppEnv>,
    {
      preview = false,
      email = true,
      level: levels = true,
    }: { preview?: boolean; email?: boolean; level?: boolean } = {},
  ): Promise<AccessViewer> {
    const session = await requestSession(c, auth);
    if (!session)
      // A preview link shows the locked state, email session or not.
      return !preview && email && (await subscriber?.(c, null))
        ? { ...everyoneViewer, subscriber: true }
        : everyoneViewer;
    const role = session.user.role;
    if (role === "admin" || (preview && opensAdmin(role))) {
      const viewing = viewingAsSchema.safeParse(c.req.query("viewing"));
      if (viewing.success) return viewerFor(viewing.data);
      // Looking at the site as visitors do (PRD 92) sees it locked too.
      if (c.req.query("view") === "visitor") return everyoneViewer;
      // A preview link shows the locked state unless they pick a view.
      return preview
        ? everyoneViewer
        : { signedIn: true, plans: [], staff: true };
    }
    if (preview) return everyoneViewer;
    return member(session.user, {
      gave: email ? (subscriber?.(c, session.user) ?? false) : false,
      levels,
    });
  }

  /** A signed-in member as a lock sees them; `gave` opens "Free with your email". */
  async function member(
    user: Member,
    { gave, levels }: { gave: boolean | Promise<boolean>; levels: boolean },
  ): Promise<AccessViewer> {
    const [plans, granted, started, given, owned, reached] = await Promise.all([
      plansOf(db, user.id),
      courses?.(user) ?? [],
      clocks?.(user.id) ?? {},
      gave,
      products?.(user) ?? [],
      (levels && level?.(user.id)) || 1,
    ]);
    return {
      signedIn: true,
      plans,
      staff: false,
      ...(granted.length ? { courses: granted } : {}),
      ...(owned.length ? { products: owned } : {}),
      ...(reached > 1 ? { level: reached } : {}),
      ...(Object.keys(started).length ? { courseClocks: started } : {}),
      ...(given ? { subscriber: true } : {}),
    };
  }

  /**
   * A member as a lock sees them away from their browser: the owner of a
   * private podcast feed (PRD 122), read on each fetch so a cancelled plan
   * closes what it opened. An admin is staff. "Free with your email" opens
   * when a confirmed subscriber has their verified address.
   */
  async function ofMember(
    user: Member & { role: string | null },
  ): Promise<AccessViewer> {
    if (user.role === "admin")
      return { signedIn: true, plans: [], staff: true };
    // A post's lock never asks for a community level, so none is counted.
    return member(user, {
      gave: confirmedSubscriber(db, user),
      levels: false,
    });
  }
  return { of, ofMember };
}
type Member = { id: string; email: string; emailVerified: boolean };
export type Viewers = ReturnType<typeof createViewers>;
