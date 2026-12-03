/*
 * Members' home (PRD 101, part A): a signed-in member's own page, read in
 * one answer from the parts that own each thing. Courses and progress from
 * courses, orders and downloads from the store, the plan from billing, the
 * newsletter from the audience. It only reads them, except the member's own
 * newsletter choices, which go through the audience's own functions. Every
 * read is the member's own: by their id, or by their account's address
 * once it's verified. The number of queries doesn't grow with what they
 * have.
 */
import {
  type AccessViewer,
  type CourseCard,
  courseLessons,
  coursePath,
  coursePlans,
  homeSlug,
  isOpen,
  type MemberCourse,
  type MemberDownload,
  type MemberEmail,
  type MemberMembership,
  type MembersContinue,
  type MembersHome,
  type MembersHomeSettings,
  membersHomeEmpty,
  membersHomePageSlug,
  newsletterPageSlugs,
  nextLesson,
  opensCourse,
  type PaidPlanId,
  type PublicCourse,
  paidPlanIds,
  prepaidCovers,
  productPath,
} from "@repo/contracts";
import { and, asc, type Database, desc, eq, isNotNull, schema } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Session } from "../../lib/context.js";
import type { Audience } from "../audience/service.js";
import { runningGrants } from "../billing/plan-grants.js";
import type { Billing } from "../billing/service.js";
import type { Courses } from "../courses/service.js";
import type { NewsletterPosts } from "../newsletter/service.js";
import type { Paywalls } from "../paywalls/service.js";
import type { SiteSettingsStore } from "../seo/settings.js";
import { memberDownloads } from "../store/member-downloads.js";
import type { OrderAdmin } from "../store/order-admin.js";
import type { Store } from "../store/service.js";

const {
  courseEnrolments,
  courseProgress,
  downloadRequests,
  downloads,
  member,
  pages,
  subscribers,
  subscriptions,
} = schema;

/** Who's asking: the session's user. */
export type Member = {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
};

export type MembersHomeDeps = {
  courses: Pick<Courses, "catalogue">;
  orders: Pick<OrderAdmin, "mine">;
  store: Pick<Store, "list">;
  billing: Pick<Billing, "summary">;
  posts: Pick<NewsletterPosts, "preferences" | "savePreferences">;
  audience: Pick<
    Audience,
    "subscribe" | "unsubscribe" | "resubscribe" | "unsubscribeToken"
  >;
  settings: Pick<SiteSettingsStore, "current" | "saveMembersHome">;
  /** Which workspace a checkout bills, so Upgrade bills the one shown. */
  paywalls: Pick<Paywalls, "payer">;
  origin: string;
  secret: string;
  /** The community's address (PRD 102), which members' home can't sit under. */
  communityPath?: () => Promise<string>;
  now?: () => Date;
};

/**
 * Whether members' home is ready: its page exists and is published (the
 * site patch or Install site template adds it). Until then its address
 * shows what it did before (at /home, the home page) and sign-ins from the
 * site land in the app.
 */
export async function membersHomeReady(db: Database) {
  const [row] = await db
    .select({ id: pages.id })
    .from(pages)
    .where(
      and(eq(pages.slug, membersHomePageSlug), isNotNull(pages.publishedAt)),
    )
    .limit(1);
  return !!row;
}

const iso = (value: Date | null | undefined) => value?.toISOString() ?? null;
/** The most of each list shown; the rest are a click away. */
const shown = { offers: 3, orders: 10 };

export function createMembersHome(db: Database, deps: MembersHomeDeps) {
  const now = deps.now ?? (() => new Date());

  /** Their courses: started, open by their plan, and the free ones. */
  async function coursesOf(user: Member, viewer: AccessViewer) {
    const [catalogue, enrolments, progress] = await Promise.all([
      deps.courses.catalogue(),
      db
        .select({
          courseId: courseEnrolments.courseId,
          lastLessonId: courseEnrolments.lastLessonId,
          lastActiveAt: courseEnrolments.lastActiveAt,
          completedAt: courseEnrolments.completedAt,
        })
        .from(courseEnrolments)
        .where(eq(courseEnrolments.userId, user.id))
        .orderBy(desc(courseEnrolments.lastActiveAt)),
      db
        .select({
          courseId: courseProgress.courseId,
          lessonId: courseProgress.lessonId,
          positionSeconds: courseProgress.positionSeconds,
          completedAt: courseProgress.completedAt,
          updatedAt: courseProgress.updatedAt,
        })
        .from(courseProgress)
        .where(eq(courseProgress.userId, user.id)),
    ]);
    const published = new Map(
      catalogue.courses.map((course) => [course.id, course]),
    );
    const progressOf = new Map<string, typeof progress>();
    for (const row of progress) {
      const list = progressOf.get(row.courseId) ?? [];
      list.push(row);
      progressOf.set(row.courseId, list);
    }
    const enrolled = new Map(enrolments.map((row) => [row.courseId, row]));
    // Most recent first: an enrolment's last visit, else its last lesson.
    const lastActive = (courseId: string) =>
      Math.max(
        enrolled.get(courseId)?.lastActiveAt.getTime() ?? 0,
        ...(progressOf.get(courseId) ?? []).map((row) =>
          row.updatedAt.getTime(),
        ),
      );
    const describe = (course: PublicCourse): MemberCourse => {
      const lessons = courseLessons(course);
      const ids = new Set(lessons.map((lesson) => lesson.id));
      const rows = (progressOf.get(course.id) ?? []).filter((row) =>
        ids.has(row.lessonId),
      );
      const completed = rows
        .filter((row) => row.completedAt)
        .map((row) => row.lessonId);
      const enrolment = enrolled.get(course.id);
      const started = !!enrolment || completed.length > 0;
      const next = started
        ? nextLesson(course, completed, enrolment?.lastLessonId ?? null)
        : null;
      const position = next
        ? (rows.find((row) => row.lessonId === next.id)?.positionSeconds ?? 0)
        : 0;
      return {
        id: course.id,
        slug: course.slug,
        title: course.title,
        summary: course.summary,
        cover: course.cover,
        path: coursePath(course.slug),
        lessons: lessons.length,
        done: completed.length,
        completedAt: iso(enrolment?.completedAt),
        resume: next
          ? { path: next.path, title: next.title, seconds: position }
          : null,
      };
    };
    const startedIds = [
      ...new Set([
        ...enrolments.map((row) => row.courseId),
        ...progress.filter((row) => row.completedAt).map((row) => row.courseId),
      ]),
    ]
      .filter((id) => published.has(id))
      .sort((a, b) => lastActive(b) - lastActive(a));
    const started = startedIds.map((id) =>
      describe(published.get(id) as PublicCourse),
    );
    // Continue: the most recent unfinished course they can still open.
    let resume: MembersContinue | null = null;
    for (const course of started) {
      const full = published.get(course.id) as PublicCourse;
      if (course.completedAt || !course.resume) continue;
      if (!opensCourse({ id: full.id, access: full.access }, viewer)) continue;
      const lessons = courseLessons(full);
      const at = lessons.findIndex(
        (lesson) => lesson.path === course.resume?.path,
      );
      const lesson = lessons[at];
      if (!lesson) continue;
      resume = {
        course: {
          id: full.id,
          title: full.title,
          path: course.path,
          cover: full.cover,
        },
        lesson: {
          id: lesson.id,
          title: lesson.title,
          path: lesson.path,
          number: at + 1,
          minutes: lesson.minutes,
        },
        seconds: course.resume.seconds,
        lessons: course.lessons,
        done: course.done,
      };
      break;
    }
    const startedSet = new Set(startedIds);
    const notStarted = catalogue.courses.filter(
      (course) => !startedSet.has(course.id),
    );
    // A plan opens it (not a free one: those are offers) and theirs does.
    const included = notStarted
      .filter(
        (course) =>
          !course.access.free &&
          coursePlans(course.access).some((plan) =>
            viewer.plans.includes(plan),
          ),
      )
      .map(describe);
    const free = notStarted
      .filter((course) => course.access.free || course.access.email)
      .slice(0, shown.offers)
      .map(
        (course): CourseCard => ({
          id: course.id,
          slug: course.slug,
          title: course.title,
          summary: course.summary,
          cover: course.cover,
          access: course.access,
          totals: course.totals,
        }),
      );
    return { started, resume, included, free, catalogue: catalogue.courses };
  }

  /**
   * The workspace their membership is billed to: one with a live
   * subscription, theirs to manage first; then one with a prepaid term
   * from a store bundle (PRD 93, part D2), the same way. Without one, the
   * workspace a paywall's checkout would bill (by its own rule: one they
   * manage, their active one first), so Upgrade pays for the workspace the
   * card names; else their first.
   */
  async function billedWorkspace(session: Session) {
    const rows = await db
      .select({
        organizationId: member.organizationId,
        role: member.role,
        status: subscriptions.status,
      })
      .from(member)
      .leftJoin(
        subscriptions,
        eq(subscriptions.organizationId, member.organizationId),
      )
      .where(eq(member.userId, session.user.id))
      .orderBy(asc(member.createdAt));
    if (!rows.length) return null;
    const manages = (role: string) =>
      role.split(",").some((one) => one === "owner" || one === "admin");
    const live = rows.filter((row) => row.status && isOpen(row.status));
    const paying = live.find((row) => manages(row.role)) ?? live[0];
    if (paying) return paying.organizationId;
    const grants = await runningGrants(
      db,
      rows.map((row) => row.organizationId),
    );
    const granted = rows.filter((row) => grants.has(row.organizationId));
    const prepaid = granted.find((row) => manages(row.role)) ?? granted[0];
    if (prepaid) return prepaid.organizationId;
    const payer = await deps.paywalls.payer(session);
    return payer.workspace?.id ?? rows[0]?.organizationId ?? null;
  }

  async function membershipOf(
    user: Member,
    session: Session,
    catalogue: readonly PublicCourse[],
  ): Promise<MemberMembership | null> {
    const organizationId = await billedWorkspace(session);
    if (!organizationId) return null;
    const summary = await deps.billing.summary(organizationId, user.id);
    const subscription = summary.subscription;
    const open = !!subscription && isOpen(subscription.status);
    const endsAt = open ? subscription.cancelAt : null;
    const manage =
      summary.enabled && summary.canManage && summary.hasBillingAccount;
    // Not a plan a prepaid term already gives (PRD 93, part D2): only a
    // higher one, which checkout allows.
    const prepaid = summary.prepaid ?? null;
    const upgrades: PaidPlanId[] =
      summary.enabled && summary.canManage && !open
        ? summary.purchasable.filter(
            (id) => !prepaid || !prepaidCovers(prepaid.plan, id),
          )
        : [];
    const plan = summary.plan;
    // On Free with nothing to buy, there's nothing to show.
    if (plan === "free" && !subscription && !upgrades.length) return null;
    const includes =
      plan === "free"
        ? []
        : catalogue
            .filter(
              (course) =>
                !course.access.free &&
                (coursePlans(course.access) as string[]).includes(plan),
            )
            .map((course) => course.title);
    return {
      organization: summary.organization,
      canManage: summary.canManage,
      plan,
      status: subscription?.status ?? null,
      renewsAt: open && !endsAt ? subscription.currentPeriodEnd : null,
      endsAt,
      trialEndsAt:
        subscription?.status === "trialing" ? subscription.trialEnd : null,
      paymentFailed: summary.paymentFailed,
      includes,
      manage,
      cancel: manage && open && !endsAt,
      upgrades: paidPlanIds.filter((id) => upgrades.includes(id)),
      prepaid,
    };
  }

  /** The audience's row for their address, only once it's verified. */
  async function subscriberOf(user: Member) {
    if (!user.emailVerified) return null;
    const [row] = await db
      .select({ id: subscribers.id, consentAt: subscribers.consentAt })
      .from(subscribers)
      .where(eq(subscribers.email, user.email.toLowerCase()));
    return row ?? null;
  }

  async function emailOf(user: Member): Promise<MemberEmail> {
    const base: MemberEmail = {
      address: user.email,
      verified: user.emailVerified,
      status: null,
      topics: null,
      available: [],
    };
    const row = await subscriberOf(user);
    if (!row) return base;
    const preferences = await deps.posts.preferences(row.id);
    if (!preferences) return base;
    return {
      ...base,
      status: preferences.status,
      topics: preferences.topics,
      available: preferences.available.map(({ id, slug, name }) => ({
        id,
        slug,
        name,
      })),
    };
  }

  /** Downloads they asked for by email, with the address they proved. */
  async function signupDownloads(user: Member): Promise<MemberDownload[]> {
    if (!user.emailVerified) return [];
    const rows = await db
      .selectDistinctOn([downloads.id], {
        id: downloads.id,
        title: downloads.title,
        url: downloads.url,
      })
      .from(downloadRequests)
      .innerJoin(downloads, eq(downloads.id, downloadRequests.downloadId))
      .innerJoin(subscribers, eq(subscribers.id, downloadRequests.subscriberId))
      .where(eq(subscribers.email, user.email.toLowerCase()))
      .orderBy(downloads.id)
      .limit(50);
    return rows
      .sort((a, b) => a.title.localeCompare(b.title))
      .map((row) => ({
        title: row.title,
        url: row.url,
        expiresAt: null,
        from: "signup" as const,
        orderNumber: null,
      }));
  }

  /** What the site offers someone with nothing yet. */
  async function offersOf(free: CourseCard[]) {
    const [products, archive] = await Promise.all([
      deps.store
        .list({ source: "all", offset: 0, limit: shown.offers })
        .catch(() => null),
      db
        .select({ id: pages.id })
        .from(pages)
        .where(
          and(
            eq(pages.slug, newsletterPageSlugs.archive),
            isNotNull(pages.publishedAt),
          ),
        )
        .limit(1),
    ]);
    return {
      courses: free,
      products: (products?.items ?? []).map((item) => ({
        id: item.id,
        title: item.title,
        path: productPath(item.slug),
        image: item.images[0]?.src ?? null,
        price: item.price,
        currency: products?.currency ?? "usd",
      })),
      newsletter: archive.length > 0,
    };
  }

  return {
    /** The member's own home: theirs alone, never kept. */
    async home(
      user: Member,
      viewer: AccessViewer,
      session: Session,
    ): Promise<MembersHome> {
      const [settings, learning, orders, bought, asked, email] =
        await Promise.all([
          deps.settings.current(),
          coursesOf(user, viewer),
          deps.orders.mine(user.id),
          memberDownloads(db, {
            userId: user.id,
            origin: deps.origin,
            secret: deps.secret,
            now: now(),
          }),
          signupDownloads(user),
          emailOf(user),
        ]);
      const membership = await membershipOf(user, session, learning.catalogue);
      const home: MembersHome = {
        path: settings.membersHome.path,
        member: { name: user.name, email: user.email },
        continue: learning.resume,
        courses: learning.started,
        included: learning.included,
        downloads: [
          ...bought.map((link) => ({ ...link, from: "order" as const })),
          ...asked,
        ],
        membership,
        orders: orders.items.slice(0, shown.orders),
        email,
        offers: { courses: [], products: [], newsletter: false },
      };
      if (membersHomeEmpty(home)) home.offers = await offersOf(learning.free);
      return home;
    },

    email: emailOf,

    /** Members' home's address and the landing choice (Site settings). */
    async settings() {
      const [saved, ready] = await Promise.all([
        deps.settings.current(),
        membersHomeReady(db),
      ]);
      return {
        ...saved.membersHome,
        ready,
        updatedAt: iso(saved.updatedAt),
      };
    },

    /** The address and landing choice, and whether its page is ready. */
    async site() {
      const [saved, ready] = await Promise.all([
        deps.settings.current(),
        membersHomeReady(db),
      ]);
      return { ...saved.membersHome, ready };
    },

    /**
     * Saves them. The address can't be a page's (members' home would hide
     * it) or a language's prefix; "/home" is free, as the home page's own
     * address is "/".
     */
    async saveSettings(actorId: string, input: MembersHomeSettings) {
      const saved = await deps.settings.current();
      const slug = input.path.slice(1);
      const first = slug.split("/")[0] ?? "";
      if ((saved.languages as readonly string[]).includes(first))
        throw new HTTPException(409, {
          message: `${input.path} is where the site's ${first} pages start. Pick another address.`,
        });
      // Every address under the community shows the community.
      const community = await deps.communityPath?.();
      if (
        community &&
        (input.path === community || input.path.startsWith(`${community}/`))
      )
        throw new HTTPException(409, {
          message: `The community is at ${community}. Pick another address, or move the community in Site settings → Community.`,
        });
      if (slug !== homeSlug) {
        const [taken] = await db
          .select({ title: pages.title })
          .from(pages)
          .where(eq(pages.slug, slug))
          .limit(1);
        if (taken)
          throw new HTTPException(409, {
            message: `The page "${taken.title}" is at ${input.path}. Pick another address, or move that page first.`,
          });
      }
      const [next, ready] = await Promise.all([
        deps.settings.saveMembersHome(actorId, input),
        membersHomeReady(db),
      ]);
      return { ...next.membersHome, ready, updatedAt: iso(next.updatedAt) };
    },

    /** Their newsletter topics; null is every topic. */
    async saveTopics(user: Member, topics: string[] | null) {
      const row = await subscriberOf(user);
      if (!row) throw notOnList(user);
      await deps.posts.savePreferences(row.id, topics);
      return emailOf(user);
    },

    /** Unsubscribes their address from every email the list sends. */
    async unsubscribe(user: Member) {
      const row = await subscriberOf(user);
      if (!row) throw notOnList(user);
      await deps.audience.unsubscribe(deps.audience.unsubscribeToken(row.id));
      return emailOf(user);
    },

    /** Undoes it, as the email's own link does: they once agreed. */
    async resubscribe(user: Member) {
      const row = await subscriberOf(user);
      if (!row) throw notOnList(user);
      if (!row.consentAt)
        throw new HTTPException(409, {
          message: "Subscribe to the newsletter to get it again.",
        });
      await deps.audience.resubscribe(deps.audience.unsubscribeToken(row.id));
      return emailOf(user);
    },

    /**
     * Signs their address up: a confirmation email goes to it, as from any
     * signup form, so the list only has addresses that said yes.
     */
    async subscribe(
      user: Member,
      input: { consent: string; page: string; elapsedMs?: number },
    ) {
      // Their own address first: it isn't theirs to sign up until verified.
      if (!user.emailVerified) throw notOnList(user);
      // The signup forms' bot check applies: too quick an answer is
      // answered as sent, and no one is emailed.
      await deps.audience.subscribe({
        email: user.email,
        consent: input.consent,
        source: "members-home",
        page: input.page,
        elapsedMs: input.elapsedMs,
      });
      return emailOf(user);
    },
  };
}
export type MembersHomeService = ReturnType<typeof createMembersHome>;

function notOnList(user: Member) {
  return new HTTPException(user.emailVerified ? 404 : 403, {
    message: user.emailVerified
      ? "Your address isn't on the newsletter's list."
      : "Verify your email address to change your newsletter here.",
  });
}
