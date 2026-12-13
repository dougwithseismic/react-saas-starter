/*
 * Every table that can keep a library file's address (PRD 131), and every
 * table that can't, with why. A bulk delete removes whatever nothing uses,
 * so "nothing" has to mean the whole database: tests/unit/media-usage-
 * sources.test.ts fails for a text or JSON column that is in neither list,
 * and for a foreign key to media_assets no source reads.
 *
 * A source's rows are searched whole, as text (`<table>::text`), so a column
 * added to a searched table is covered the day it's added. The index
 * (usage-index.ts) reads every source in one pass each; usages() in
 * service.ts names the places.
 */
import { eventMessagePath, type MediaUsage, postPath } from "@repo/contracts";
import {
  type AnyPgColumn,
  and,
  type Database,
  eq,
  gt,
  inArray,
  isNull,
  type PgTable,
  type SQL,
  schema,
  sql,
} from "@repo/db";

/** A place named for the admin: what uses the file, and where to change it. */
type Place = Omit<MediaUsage, "path"> & { path?: string };

export type MediaSource = {
  table: PgTable;
  /** The rows that count (a pending edit, a component not deleted). */
  where?: (now: Date) => SQL | undefined;
  /** False for a table that keeps files by id only (see `ids`). */
  addresses?: false;
  /**
   * Columns that keep a file by its bare id, not its address. `name` is the
   * database column (or `column.key` inside JSON): the guard test wants
   * every foreign key to media_assets named by one.
   */
  ids?: {
    name: string;
    column: SQL;
    of: (row: never) => string | null | undefined;
  }[];
  /**
   * For a source usages() names itself: the kind of place it names. A file
   * this source holds that gets no place of that kind (it's in a column
   * usages() doesn't read) is listed under `label` instead.
   */
  yields?: MediaUsage["type"];
  /**
   * Replace everywhere (part B) leaves this source's rows alone and lists
   * them for the admin to change by hand: a member's own words, a record of
   * what was bought or is being sent, or a file kept by id.
   */
  manual?: true;
  /** An agent's edit or call waiting for review: it refuses a replace. */
  blocks?: true;
  /**
   * What `published_at` means on a table that has it beside `updated_at`,
   * for the dates Replace everywhere leaves on a row it writes (every
   * written row's `updated_at` moves, so an editor opened before it is
   * refused its save):
   *
   * - "copy": the row keeps a published copy beside its draft, and
   *   `published_at` is when that copy last went live. "Updated after it
   *   was published" reads as unpublished changes, so when the two were in
   *   step the published date moves with the updated one; a row that had
   *   unpublished changes keeps them.
   * - "first": the row is edited in place and `published_at` is the day it
   *   first went live, which a save never moves.
   *
   * The guard test fails for a rewritten source with both columns that
   * doesn't say.
   */
  published?: "copy" | "first";
  /**
   * The row its editor saves these rows with (a product's variants, a
   * course's modules and lessons): the stale-save check is on that row, so
   * its `updated_at` moves when one of these is rewritten. `key` is this
   * table's column naming it: the parent is locked before its rows are
   * written, the order its own save takes them in.
   */
  parent?: { table: PgTable; key: AnyPgColumn; id: (row: never) => string };
  /**
   * Replace everywhere also writes the rows `where` leaves out. They're
   * no place a file shows, but their content can come back: a deleted
   * component's kept copy is what an old page version's instance of it is
   * turned into when that version is restored.
   */
  rewrites?: "all";
  /**
   * For a source usages() names itself: the id usages() gives the place
   * each of these rows is part of, when that isn't the row's own `id` (a
   * translation's is its answer's with the language, a variant's its
   * test's page). Null for a row whose place can't be found.
   */
  places?: (
    rows: never[],
    on: Pick<Database, "select">,
  ) => (string | null)[] | Promise<(string | null)[]>;
  /** What Used on says when the row can't be named more exactly. */
  label: string;
  edit: string;
  /**
   * Names the row. Without it the source is one usages() in service.ts
   * names itself (pages, answers, forms…), and this entry is its net: a
   * file found in a column usages() doesn't read is still kept, under
   * `label`.
   */
  describe?: (row: never) => Place;
};

const {
  affiliateGroups,
  affiliateLinks,
  agentToolProposals,
  answerTranslations,
  answers,
  authors,
  automationFlows,
  communityDrafts,
  communityEventSeries,
  communityEvents,
  communityPosts,
  communitySettings,
  communitySpaces,
  courseLessons,
  courseModules,
  courseTranslations,
  courseWords,
  courses,
  downloads,
  emailAccountDrafts,
  emailBrand,
  emailSavedTemplates,
  emailTemplates,
  eventMessages,
  experimentVariants,
  experiments,
  formDestinations,
  forms,
  glossaryTermTranslations,
  glossaryTerms,
  mediaAssets,
  memberProfileValues,
  memberProfiles,
  newsletterPodcast,
  newsletterPostTranslations,
  newsletterPosts,
  newsletterRecommendations,
  newsletterReferralRewards,
  newsletterSends,
  newsletterSettings,
  newsletterWelcomeEmails,
  pageEdits,
  pageRules,
  pageTemplates,
  pageTranslations,
  pages,
  siteComponents,
  siteFiles,
  siteRedirects,
  siteSettings,
  siteStyles,
  statusIncidentUpdates,
  statusIncidents,
  storeCategories,
  storeOrderItems,
  storeProducts,
  storeVariants,
  topics,
} = schema;

/** How long an agent's proposal waits for approval, in days (see usages). */
export const proposalDays = (days: number, now: Date) =>
  new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

// One row type per table keeps `describe` honest without a cast at each use.
function source<T extends PgTable>(
  table: T,
  rest: Omit<
    MediaSource,
    "table" | "describe" | "ids" | "parent" | "places"
  > & {
    describe?: (row: T["$inferSelect"]) => Place;
    parent?: {
      table: PgTable;
      key: AnyPgColumn;
      id: (row: T["$inferSelect"]) => string;
    };
    places?: (
      rows: T["$inferSelect"][],
      on: Pick<Database, "select">,
    ) => (string | null)[] | Promise<(string | null)[]>;
    ids?: {
      name: string;
      column: SQL;
      of: (row: T["$inferSelect"]) => string | null | undefined;
    }[];
  },
): MediaSource {
  return { table, ...rest } as MediaSource;
}

const community = "/admin/community";
const course = (id: string) => `/admin/courses/${encodeURIComponent(id)}`;

/**
 * The sources usages() names itself. `proposalsSince` is when an agent's
 * call stops waiting (agentProposalLimits.days).
 */
const core = (proposalsFor: number): MediaSource[] => [
  source(pages, {
    yields: "page",
    published: "copy",
    label: "A page",
    edit: "/admin/pages",
  }),
  source(pageTranslations, {
    yields: "page",
    published: "copy",
    places: (rows) => rows.map((row) => row.pageId),
    label: "A page's translation",
    edit: "/admin/pages",
  }),
  source(experimentVariants, {
    yields: "page",
    // A variant is its test's page.
    places: async (rows, on) => {
      const ids = [...new Set(rows.map((row) => row.experimentId))];
      const tests = ids.length
        ? await on
            .select({ id: experiments.id, pageId: experiments.pageId })
            .from(experiments)
            .where(inArray(experiments.id, ids))
        : [];
      const pageOf = new Map(tests.map((test) => [test.id, test.pageId]));
      return rows.map((row) => pageOf.get(row.experimentId) ?? null);
    },
    label: "A test's variant",
    edit: "/admin/experiments",
  }),
  source(pageRules, {
    yields: "page",
    places: (rows) => rows.map((row) => row.pageId),
    label: "An audience's content",
    edit: "/admin/pages",
  }),
  source(pageEdits, {
    blocks: true,
    yields: "page",
    where: () => eq(pageEdits.status, "pending"),
    label: "An agent's page edit waiting for review",
    edit: "/admin/agents",
  }),
  source(answers, {
    yields: "answer",
    published: "first",
    label: "An answer",
    edit: "/admin/answers",
  }),
  source(answerTranslations, {
    yields: "answer",
    published: "copy",
    places: (rows) => rows.map((row) => `${row.answerId}/${row.language}`),
    label: "An answer's translation",
    edit: "/admin/answers",
  }),
  source(siteSettings, {
    yields: "site",
    places: (rows) => rows.map(() => "site"),
    label: "Site settings",
    edit: "/admin/site",
  }),
  source(downloads, {
    yields: "download",
    label: "A download",
    edit: "/admin/audience",
  }),
  source(forms, {
    yields: "form",
    published: "copy",
    label: "A form",
    edit: "/admin/forms",
  }),
  source(authors, {
    yields: "author",
    label: "An author",
    edit: "/admin/answers",
  }),
  source(agentToolProposals, {
    blocks: true,
    yields: "proposal",
    where: (now) =>
      and(
        eq(agentToolProposals.status, "pending"),
        gt(agentToolProposals.createdAt, proposalDays(proposalsFor, now)),
      ),
    label: "An agent's call waiting for approval",
    edit: "/admin/agents",
  }),
  // A video's poster, captions and other format, by id. A video in the bin
  // still holds them: they can follow it there (see goingAmong), and are
  // never removed for good while it might come back.
  source(mediaAssets, {
    manual: true,
    yields: "media",
    addresses: false,
    ids: [
      {
        name: "poster_id",
        column: sql`${mediaAssets.posterId}`,
        of: (row) => row.posterId,
      },
      {
        name: "captions_id",
        column: sql`${mediaAssets.captionsId}`,
        of: (row) => row.captionsId,
      },
      {
        name: "alternate_id",
        column: sql`${mediaAssets.alternateId}`,
        of: (row) => row.alternateId,
      },
    ],
    label: "A video in the library",
    edit: "/admin/media",
  }),
  source(storeProducts, {
    yields: "product",
    published: "first",
    label: "A product",
    edit: "/admin/store/products",
  }),
  source(storeVariants, {
    yields: "product",
    // Saved with its product, whose editor holds every variant.
    parent: {
      table: storeProducts,
      key: storeVariants.productId,
      id: (row) => row.productId,
    },
    places: (rows) => rows.map((row) => row.productId),
    label: "A product's variant",
    edit: "/admin/store/products",
  }),
  source(storeCategories, {
    yields: "category",
    label: "A store category",
    edit: "/admin/store/categories",
  }),
  source(siteStyles, {
    yields: "site",
    published: "copy",
    places: (rows) => rows.map(() => "site-styles"),
    label: "Site styles",
    edit: "/admin/pages",
  }),
  source(siteComponents, {
    yields: "page",
    published: "copy",
    where: () => isNull(siteComponents.deletedAt),
    // A deleted one's kept copy is rewritten too (see `rewrites`).
    rewrites: "all",
    label: "A reusable component",
    edit: "/admin/pages",
  }),
  source(newsletterPodcast, {
    manual: true,
    yields: "site",
    ids: [
      {
        name: "show.artworkId",
        column: sql`${newsletterPodcast.show}->>'artworkId'`,
        of: (row) => (row.show as { artworkId?: string } | null)?.artworkId,
      },
    ],
    label: "The podcast",
    edit: "/admin/newsletter/podcast",
  }),
];

/** The places beyond the site's pages, each named from its own row. */
const elsewhere: MediaSource[] = [
  source(courses, {
    published: "first",
    label: "A course",
    edit: "/admin/courses",
    describe: (row) => ({
      type: "course",
      id: row.id,
      title: `${row.title} (course)`,
      edit: course(row.id),
    }),
  }),
  source(courseTranslations, {
    published: "copy",
    label: "A course's translation",
    edit: "/admin/courses",
    describe: (row) => ({
      type: "course",
      id: `${row.courseId}:${row.language}`,
      title: `A course's translation (${row.language})`,
      edit: course(row.courseId),
    }),
  }),
  source(courseWords, {
    label: "A course's words",
    edit: "/admin/courses",
    describe: (row) => ({
      type: "course",
      id: `words:${row.language}`,
      title: `The courses' words (${row.language})`,
      edit: "/admin/courses",
    }),
  }),
  source(courseModules, {
    // The outline is saved against its course.
    parent: {
      table: courses,
      key: courseModules.courseId,
      id: (row) => row.courseId,
    },
    label: "A course's module",
    edit: "/admin/courses",
    describe: (row) => ({
      type: "course",
      id: `${row.courseId}:${row.id}`,
      title: `${row.title} (course module)`,
      edit: course(row.courseId),
    }),
  }),
  source(courseLessons, {
    parent: {
      table: courses,
      key: courseLessons.courseId,
      id: (row) => row.courseId,
    },
    label: "A course's lesson",
    edit: "/admin/courses",
    describe: (row) => ({
      type: "course",
      id: `${row.courseId}:${row.id}`,
      title: "A course's lesson",
      edit: course(row.courseId),
    }),
  }),
  source(communityPosts, {
    manual: true,
    label: "A community post",
    edit: community,
    describe: (row) => ({
      type: "community",
      id: row.id,
      title: `${row.title || "A post or reply"} (community)`,
      edit: community,
    }),
  }),
  source(communityDrafts, {
    manual: true,
    label: "A community draft",
    edit: community,
    describe: (row) => ({
      type: "community",
      id: row.id,
      title: `${row.title || "A post"} (community draft)`,
      edit: community,
    }),
  }),
  source(communityEvents, {
    published: "first",
    label: "A community event",
    edit: community,
    describe: (row) => ({
      type: "community",
      id: row.id,
      title: `${row.title} (event)`,
      edit: community,
    }),
  }),
  source(communityEventSeries, {
    label: "A repeating event",
    edit: community,
    describe: (row) => ({
      type: "community",
      id: row.id,
      title: "A repeating event",
      edit: community,
    }),
  }),
  source(communitySpaces, {
    label: "A community space",
    edit: community,
    describe: (row) => ({
      type: "community",
      id: row.id,
      title: `${row.name} (community space)`,
      edit: community,
    }),
  }),
  source(communitySettings, {
    label: "The community's settings",
    edit: "/admin/site/community",
    describe: () => ({
      type: "community",
      id: "settings",
      title: "The community's settings",
      edit: "/admin/site/community",
    }),
  }),
  source(glossaryTerms, {
    published: "first",
    label: "A glossary term",
    edit: "/admin/glossary",
    describe: (row) => ({
      type: "term",
      id: row.id,
      title: `${row.name} (glossary)`,
      edit: `/admin/glossary/${encodeURIComponent(row.id)}/edit`,
    }),
  }),
  source(glossaryTermTranslations, {
    published: "copy",
    label: "A glossary term's translation",
    edit: "/admin/glossary",
    describe: (row) => ({
      type: "term",
      id: `${row.termId}:${row.language}`,
      title: `${row.name} (glossary, ${row.language})`,
      edit: `/admin/glossary/${encodeURIComponent(row.termId)}/translations/${encodeURIComponent(row.language)}`,
    }),
  }),
  // A post's cover and words; its episode's audio is kept by id.
  source(newsletterPosts, {
    ids: [
      {
        name: "episode.audioId",
        column: sql`${newsletterPosts.episode}->>'audioId'`,
        of: (row) => (row.episode as { audioId?: string } | null)?.audioId,
      },
    ],
    published: "first",
    label: "A newsletter post",
    edit: "/admin/newsletter",
    describe: (row) => ({
      type: "post",
      id: row.id,
      title: row.title,
      path: postPath(row.slug),
      edit: `/admin/newsletter/${encodeURIComponent(row.id)}`,
    }),
  }),
  source(newsletterPostTranslations, {
    published: "copy",
    label: "A newsletter post's translation",
    edit: "/admin/newsletter",
    describe: (row) => ({
      type: "post",
      id: `${row.postId}:${row.language}`,
      title: `A newsletter post's translation (${row.language})`,
      edit: `/admin/newsletter/${encodeURIComponent(row.postId)}`,
    }),
  }),
  source(newsletterRecommendations, {
    label: "A newsletter recommendation",
    edit: "/admin/newsletter/grow",
    describe: (row) => ({
      type: "other",
      id: row.id,
      title: `${row.name} (newsletter recommendation)`,
      edit: "/admin/newsletter/grow",
    }),
  }),
  // Written in the Markdown editor, which takes library images.
  source(newsletterWelcomeEmails, {
    label: "A newsletter welcome email",
    edit: "/admin/newsletter/grow",
    describe: (row) => ({
      type: "email",
      id: row.id,
      title: `${row.subject || "A welcome email"} (newsletter ${row.sequence} email)`,
      edit: "/admin/newsletter/grow",
    }),
  }),
  source(newsletterReferralRewards, {
    label: "A newsletter referral reward",
    edit: "/admin/newsletter/grow",
    describe: (row) => ({
      type: "other",
      id: row.id,
      title: `${row.title} (referral reward)`,
      edit: "/admin/newsletter/grow",
    }),
  }),
  source(newsletterSettings, {
    label: "The newsletter's settings",
    edit: "/admin/newsletter/sending",
    describe: () => ({
      type: "other",
      id: "newsletter-settings",
      title: "The newsletter's settings",
      edit: "/admin/newsletter/sending",
    }),
  }),
  // A flow's email steps are Markdown too.
  source(automationFlows, {
    label: "An automation",
    edit: "/admin/automations/people",
    describe: (row) => ({
      type: "email",
      id: row.id,
      title: `${row.name} (automation)`,
      edit: `/admin/automations/people/${encodeURIComponent(row.id)}`,
    }),
  }),
  source(emailBrand, {
    label: "The email design",
    edit: "/admin/email/design",
    describe: () => ({
      type: "email",
      id: "design",
      title: "The email design (its logo)",
      edit: "/admin/email/design",
    }),
  }),
  source(emailTemplates, {
    label: "An email template",
    edit: "/admin/email",
    describe: (row) => ({
      type: "email",
      id: row.kind,
      title: `An email template (${row.kind})`,
      edit: `/admin/email/templates/${encodeURIComponent(row.kind)}`,
    }),
  }),
  // A message to an event's attendees (PRD 147, part C2), designed on the
  // email canvas: its image blocks take library images. A sent one is a
  // record of what went, so Replace everywhere lists them all by hand.
  source(eventMessages, {
    label: "A message to an event's attendees",
    edit: "/admin/events",
    manual: true,
    describe: (row) => ({
      type: "email",
      id: row.id,
      title: `${row.subject || "A message"} (to an event's attendees)`,
      edit: eventMessagePath(row.eventId, row.id),
    }),
  }),
  // An account email's draft on the canvas (PRD 146, part C): its image
  // blocks take library images, and it's published as it is.
  source(emailAccountDrafts, {
    label: "The draft of an account email",
    edit: "/admin/email",
    describe: (row) => ({
      type: "email",
      id: `draft:${row.kind}`,
      title: `The draft of an account email (${row.kind})`,
      edit: `/admin/email/templates/${encodeURIComponent(row.kind)}`,
    }),
  }),
  // A saved template's words (PRD 145, part B) take library images too.
  source(emailSavedTemplates, {
    label: "A saved email template",
    edit: "/admin/email/library",
    describe: (row) => ({
      type: "email",
      id: row.id,
      title: `${row.name} (saved email template)`,
      edit: "/admin/email/library",
    }),
  }),
  source(formDestinations, {
    label: "A form's destination",
    edit: "/admin/forms",
    describe: (row) => ({
      type: "form",
      id: `${row.formId}:${row.id}`,
      title: "A form's destination",
      edit: `/admin/forms/${encodeURIComponent(row.formId)}`,
    }),
  }),
  source(pageTemplates, {
    label: "A saved page template",
    edit: "/admin/pages",
    describe: (row) => ({
      type: "other",
      id: row.id,
      title: `${row.name} (saved page template)`,
      edit: "/admin/pages",
    }),
  }),
  source(topics, {
    label: "A topic",
    edit: "/admin/answers",
    describe: (row) => ({
      type: "other",
      id: row.id,
      title: `${row.name} (topic)`,
      edit: "/admin/answers",
    }),
  }),
  source(siteFiles, {
    label: "A site file",
    edit: "/admin/site",
    describe: () => ({
      type: "site",
      id: "site-files",
      title: "A site file (robots, llms or headers)",
      edit: "/admin/site",
    }),
  }),
  // The picture an order shows for what was bought.
  source(storeOrderItems, {
    manual: true,
    label: "An order's item",
    edit: "/admin/store/orders",
    describe: (row) => ({
      type: "order",
      id: row.orderId,
      title: `${row.title} (in an order)`,
      edit: `/admin/store/orders/${encodeURIComponent(row.orderId)}`,
    }),
  }),
  // A redirect can send an address to a file: /brochure to a PDF.
  source(siteRedirects, {
    label: "A redirect",
    edit: "/admin/site/redirects",
    describe: (row) => ({
      type: "site",
      id: `redirect:${row.id}`,
      title: `The redirect from ${row.fromPath}`,
      edit: "/admin/site/redirects",
    }),
  }),
  // A send still going renders from the copy it took of the post.
  source(newsletterSends, {
    manual: true,
    where: () =>
      inArray(newsletterSends.status, ["queued", "sending", "paused"]),
    label: "A newsletter being sent",
    edit: "/admin/newsletter/sending",
    describe: (row) => ({
      type: "post",
      id: `send:${row.id}`,
      title: `A newsletter ${row.status === "paused" ? "paused part-way" : "being sent"}`,
      edit: row.postId
        ? `/admin/newsletter/${encodeURIComponent(row.postId)}`
        : "/admin/newsletter/sending",
    }),
  }),
  source(statusIncidents, {
    label: "A status incident",
    edit: "/admin/site/status",
    describe: (row) => ({
      type: "site",
      id: `incident:${row.id}`,
      title: `${row.title} (status incident)`,
      edit: "/admin/site/status",
    }),
  }),
  source(statusIncidentUpdates, {
    label: "A status incident's update",
    edit: "/admin/site/status",
    describe: (row) => ({
      type: "site",
      id: `incident:${row.incidentId}`,
      title: "A status incident's update",
      edit: "/admin/site/status",
    }),
  }),
  source(experiments, {
    label: "A test",
    edit: "/admin/experiments",
    describe: (row) => ({
      type: "other",
      id: row.id,
      title: `${row.name} (test)`,
      edit: "/admin/experiments",
    }),
  }),
  // An affiliate's link, or a group's landing page, can point at a file.
  source(affiliateLinks, {
    label: "An affiliate's link",
    edit: "/admin/affiliates",
    describe: (row) => ({
      type: "other",
      id: row.id,
      title: `An affiliate's link (${row.key})`,
      edit: "/admin/affiliates",
    }),
  }),
  source(affiliateGroups, {
    label: "An affiliate group",
    edit: "/admin/affiliates",
    describe: (row) => ({
      type: "other",
      id: row.id,
      title: `${row.name} (affiliate group)`,
      edit: "/admin/affiliates",
    }),
  }),
  // A short link's QR code can carry a library image in its middle, its
  // share card an image of its own, and a link (or a device's or a
  // rotation's destination) can go to a file (PRD 148).
  source(schema.shortLinks, {
    label: "A short link",
    edit: "/admin/links",
    describe: (row) => ({
      type: "other",
      id: row.id,
      title: `${row.title || `/go/${row.key}`} (short link)`,
      edit: `/admin/links/${row.id}`,
    }),
  }),
  // A profile photo is a private library file, kept by id.
  source(memberProfiles, {
    manual: true,
    ids: [
      {
        name: "avatar_id",
        column: sql`${memberProfiles.avatarId}`,
        of: (row) => row.avatarId,
      },
    ],
    label: "A member's profile",
    edit: "/admin/users",
    describe: (row) => ({
      type: "member",
      id: row.userId,
      title: `@${row.handle}'s profile`,
      edit: "/admin/users",
    }),
  }),
  source(memberProfileValues, {
    manual: true,
    label: "A member's profile",
    edit: "/admin/users",
    describe: (row) => ({
      type: "member",
      id: row.userId,
      title: "A member's profile",
      edit: "/admin/users",
    }),
  }),
];

/** Every source: `coreSources` are named by usages(), the rest name themselves. */
export function mediaSources(proposalsFor: number) {
  const named = core(proposalsFor);
  return { core: named, elsewhere, all: [...named, ...elsewhere] };
}

/**
 * Columns of text or JSON that are not searched, table by table, and why
 * none of it is a place a library file shows. Each is a decision: a column
 * added to one of these tables fails the guard test until it's listed here
 * or its table becomes a source. When a table here starts keeping content
 * an admin writes, or an address someone follows, move it to the sources.
 */
export const unsearched: { why: string; tables: [PgTable, string[]][] }[] = [
  {
    why: "The library's own rows: a file's name, type, alt text and folder name it, not another file. Its companions are searched by id.",
    tables: [
      [
        schema.mediaAssets,
        [
          "kind",
          "visibility",
          "filename",
          "mime",
          "alt",
          "focus",
          "renditions",
          "placeholder",
          "color",
          "folder",
          "revision",
        ],
      ],
    ],
  },
  {
    why: "The record of each Replace everywhere, by file id, read when an old version of a page or component is restored (see restoredWith in service.ts). It isn't a place a file shows, and it must keep neither file: the first is usually deleted straight after.",
    tables: [[schema.mediaReplacements, ["from_id", "to_id"]]],
  },
  {
    why: "The short domain's setting (PRD 148, part C): whether it's live, the DNS records the host asks for, why the last check didn't pass and the host's id for it. None of it is something an admin writes or a page shows.",
    tables: [
      [schema.shortLinkDomains, ["state", "records", "reason", "provider_ref"]],
    ],
  },
  {
    why: "History and copies of what was sent or shipped. Nothing renders from them until someone restores or resends, and searching them would keep a file for ever. A page's or a component's old version is put through the replacements made since when it's restored, and the restore says which of its files have been deleted.",
    tables: [
      [schema.pageVersions, ["slug", "snapshot", "changes"]],
      // Every email's history (PRD 146, part C), as a page's.
      [schema.emailVersions, ["email", "event", "snapshot", "changes"]],
      [schema.siteComponentVersions, ["name", "snapshot"]],
      [schema.communityPostVersions, ["title", "body", "link"]],
      [
        schema.newsletterDeliveries,
        [
          "email",
          "copy",
          "status",
          "variant",
          "batch_id",
          "provider_id",
          "error",
          "bounce_kind",
        ],
      ],
      [schema.courseEmails, ["kind", "key", "status", "message"]],
      [schema.communityEmails, ["kind", "key", "status", "error"]],
      // A public event's registrations (PRD 147) and the notices they're
      // sent: who registered, and what went to them.
      [schema.eventRegistrations, ["name", "email", "status"]],
      [schema.eventRegistrationNotices, ["kind", "key"]],
      // An event's ticket kinds and the tickets issued (PRD 147, part B):
      // names, codes and who holds them, with no pictures; the event's
      // questions, a holder's answers and the code they used (part B2a)
      // are typed words too, as are who a tier is for, the request a
      // ticket waits in and the waitlist's names (part B2b).
      [
        schema.eventTicketTiers,
        ["name", "description", "access_code", "members"],
      ],
      [schema.eventTicketSettings, ["questions"]],
      [schema.eventTicketWaitlist, ["name", "email", "status"]],
      [
        schema.eventTickets,
        [
          "tier_name",
          "name",
          "email",
          "buyer_email",
          "code",
          "status",
          "void_reason",
          "answers",
          "discount_code",
          "request_id",
          "checked_in_name",
          "check_in_key",
          // Where a ticket's buyer came from (part C3), for reports.
          "visit",
          "visitor_id",
        ],
      ],
      // Part C2: what went to ticket holders, who a message went to (and
      // who stopped them), and what attendees said after: addresses,
      // names and typed words.
      [schema.eventTicketNotices, ["email", "kind", "key"]],
      [schema.eventMessageDeliveries, ["email", "name", "status", "detail"]],
      [schema.eventMessageStops, ["email"]],
      [schema.eventFeedback, ["email", "name", "comment"]],
      [
        schema.reviewBoards,
        ["title", "brief", "changes", "shots", "code", "notes", "published"],
      ],
      [schema.reviewBoardDecisions, ["decision", "comment"]],
      [
        schema.auditLog,
        [
          "actor_id",
          "actor_email",
          "impersonated_user_id",
          "action",
          "target_type",
          "target_id",
          "target_label",
          "details",
          "ip_address",
          "user_agent",
          "request_id",
          "organization_id",
        ],
      ],
      [
        schema.alertDeliveries,
        ["key", "event", "title", "body", "url", "status", "last_error"],
      ],
    ],
  },
  {
    why: "What people write to each other or send in: messages, comments, reports, enquiries and form answers. Nobody edits them from the admin, so a file named in one could never be freed. A form's uploaded files are kept under forms/, not in the library.",
    tables: [
      [schema.directMessages, ["body", "removed_by"]],
      [
        schema.directMessageReports,
        ["reason", "note", "excerpt", "status", "outcome", "resolved_by"],
      ],
      [schema.directConversations, ["pair_key"]],
      // Support chat (PRD 140): conversations with the team.
      [schema.supportMessages, ["body", "event", "kind", "agent_name"]],
      [
        schema.supportConversations,
        // `import_key` (PRD 143) is a hash an import matches on.
        ["status", "surface", "started_path", "subject", "import_key"],
      ],
      [
        schema.supportContacts,
        ["email", "name", "merged_into_id", "blocked_by"],
      ],
      [schema.supportEmailLinks, ["token_hash"]],
      // The greeting is a short line of plain text; the rest are settings.
      [
        schema.supportSettings,
        [
          "updated_by",
          "greeting",
          "reply_time",
          "hours",
          "pages",
          "assignment",
        ],
      ],
      // Your agent answers support (PRD 142): its draft replies and settings.
      [schema.supportDrafts, ["body"]],
      [schema.supportAgentSettings, ["mode", "name", "updated_by"]],
      // Its files (part B2) are kept under support/, not in the library.
      [
        schema.supportAttachments,
        ["owner", "kind", "name", "mime", "key", "thumb_key"],
      ],
      // Running support well (PRD 143): saved replies go into a message as
      // plain words, and ratings are a word and a comment.
      [schema.supportSavedReplies, ["title", "body"]],
      [schema.supportRatings, ["score", "comment"]],
      [schema.comments, ["body", "held_why"]],
      [schema.commentReports, ["reason", "note", "status", "outcome"]],
      [schema.commentSettings, ["posts", "blocked_words"]],
      [schema.pageComments, ["body"]],
      [
        schema.pageCommentThreads,
        ["component", "email", "variant", "pin", "node_id", "breakpoint"],
      ],
      [schema.communityEventMessages, ["kind", "body"]],
      [schema.communityReports, ["reason", "note", "status", "outcome"]],
      [schema.communityJoinRequests, ["status", "source", "answers"]],
      [
        schema.communityNotifications,
        ["kind", "actors", "group_key", "detail"],
      ],
      [
        schema.enquiries,
        [
          "name",
          "email",
          "company",
          "website",
          "topic",
          "message",
          "page",
          "status",
        ],
      ],
      [
        schema.formSubmissions,
        [
          "source",
          "status",
          "answers",
          "context",
          "email",
          "search_text",
          "visitor_id",
        ],
      ],
      [schema.formFiles, ["field_key", "name", "mime", "key"]],
      [schema.formQuizAttempts, ["result"]],
      [
        schema.gifts,
        [
          "plan",
          "status",
          "currency",
          "buyer_email",
          "from_name",
          "recipient_email",
          "recipient_name",
          "message",
          "checkout_session_id",
          "payment_intent_id",
        ],
      ],
      [schema.pollVotes, ["via"]],
      // Verified reviews (PRD 129): plain text a member wrote, and a
      // moderator's reason; never Markdown, so never a file's address.
      [schema.reviews, ["kind", "body", "verified_by", "hidden_reason"]],
      [schema.reviewAsks, ["kind", "email_status", "email_group"]],
    ],
  },
  {
    why: "Accounts, sessions, keys and organisations. An account's picture and an organisation's logo are set by their owners and kept under logos/ or as an outside address; a member's profile photo is searched through member_profiles.",
    tables: [
      [schema.user, ["name", "email", "image", "role", "ban_reason"]],
      [
        schema.account,
        [
          "account_id",
          "provider_id",
          "access_token",
          "refresh_token",
          "id_token",
          "scope",
          "password",
        ],
      ],
      [
        schema.session,
        [
          "token",
          "active_organization_id",
          "ip_address",
          "user_agent",
          "impersonated_by",
        ],
      ],
      [schema.verification, ["identifier", "value"]],
      [
        schema.passkey,
        [
          "name",
          "public_key",
          "credential_id",
          "device_type",
          "transports",
          "aaguid",
        ],
      ],
      [schema.twoFactor, ["secret", "backup_codes"]],
      [
        schema.apikey,
        [
          "config_id",
          "name",
          "start",
          "prefix",
          "key",
          "permissions",
          "metadata",
        ],
      ],
      [
        schema.ssoProvider,
        ["issuer", "oidc_config", "saml_config", "provider_id", "domain"],
      ],
      [schema.organization, ["name", "slug", "logo", "metadata"]],
      [schema.member, ["role"]],
      [schema.invitation, ["email", "role", "status"]],
      [schema.rateLimit, ["key"]],
      [schema.memberProfileFields, ["label", "kind", "options"]],
      [
        schema.communityMemberSettings,
        ["digest", "calendar_token", "who_can_message"],
      ],
      [schema.communitySpaceSettings, ["app", "email"]],
      [schema.communityPushSubscriptions, ["endpoint", "p256dh", "auth"]],
      [schema.communityBans, ["reason"]],
      [schema.communityMutes, ["reason"]],
      [schema.communityPointAdjustments, ["reason"]],

      [schema.communityGroups, ["name"]],
      [schema.communityEventRsvps, ["status"]],
      [schema.communityEventSeriesRsvps, ["status"]],
      [schema.communityEventNotices, ["kind", "key"]],
    ],
  },
  {
    why: "Money, plans, orders and affiliates: ids, codes, amounts, addresses and short plain text. An order's picture is searched through store_order_items.",
    tables: [
      [
        schema.billingCustomers,
        ["stripe_customer_id", "provider", "provider_customer_id"],
      ],
      [schema.billingEvents, ["type"]],
      [
        schema.subscriptions,
        [
          "stripe_customer_id",
          "stripe_price_id",
          "plan",
          "status",
          "stripe_item_id",
          "price_interval",
          "price_currency",
          "cancellation_reason",
          "cancellation_feedback",
          "store_order_id",
          "provider",
        ],
      ],
      [
        schema.subscriptionChanges,
        [
          "subscription_id",
          "organization_id",
          "previous_status",
          "previous_plan",
          "previous_interval",
          "previous_currency",
          "status",
          "plan",
          "interval",
          "currency",
        ],
      ],
      [
        schema.subscriptionClaims,
        [
          "stripe_customer_id",
          "email",
          "plan",
          "source",
          "source_id",
          "state",
          "user_id",
          "last_error",
          "created_by",
        ],
      ],
      [
        schema.dunningNotices,
        ["invoice_id", "currency", "status", "last_error"],
      ],
      [
        schema.cancellationFeedback,
        [
          "user_id",
          "subscription_id",
          "plan",
          "currency",
          "reason",
          "comment",
          "offer_shown",
          "outcome",
        ],
      ],
      [schema.paidInvoices, ["organization_id", "currency"]],
      [schema.planGrants, ["plan", "order_id", "order_item_id"]],
      [schema.seatChanges, ["reason", "state", "subscription_id"]],

      [schema.usageEvents, ["meter", "idempotency_key", "state", "last_error"]],

      [
        schema.storeOrders,
        [
          "status",
          "cart_id",
          "visitor_id",
          "stripe_session_id",
          "stripe_payment_intent_id",
          "currency",
          "email",
          "name",
          "phone",
          "country",
          "shipping_address",
          "shipping_rate",
          "promotion_codes",
          "attribution",
          "referral",
          "note",
          "organization_id",
          "stripe_subscription_id",
          "stripe_invoice_id",
          "tracking_number",
          "tracking_url",
          "door_payment",
          // A business buyer's details for their invoice (PRD 147, C3).
          "buyer_company",
          "buyer_tax_id",
          "billing_address",
        ],
      ],
      // An order's invoice (part C3): its number's seller and buyer as
      // they stood when it was issued, typed words with no pictures.
      [
        schema.storeInvoices,
        [
          "seller_name",
          "seller_address",
          "seller_tax_number",
          "note",
          "buyer_name",
          "buyer_email",
          "buyer_company",
          "buyer_tax_id",
          "buyer_address",
        ],
      ],
      [schema.storeOrderEvents, ["kind", "message", "stripe_refund_id"]],
      // License keys (PRD 150): the key, the product's title at sale, and
      // the name an app gave an activation.
      [schema.licenseKeys, ["key", "product_title"]],
      [schema.licenseActivations, ["name"]],
      // Bookings (PRD 153): the host's hours, booking types' words and
      // meeting links, and bookers' details; no images.
      [schema.bookingSettings, ["time_zone", "weekly", "notify_email"]],
      [schema.bookingTimeOff, ["note"]],
      [
        schema.bookingTypes,
        ["slug", "title", "description", "meeting_url", "status", "reminders"],
      ],
      // Part B: the host's calendar address (a secret), its busy times and
      // why it last failed to read.
      [schema.bookingCalendar, ["url", "busy", "error"]],
      [
        schema.bookings,
        [
          "title",
          "meeting_url",
          "status",
          "name",
          "email",
          "time_zone",
          "note",
          "cancel_reason",
          "mail_pending",
          "refund_state",
          "refund_key",
        ],
      ],
      // Part B2: packages of sessions' names and each buyer's sessions
      // from one; no images.
      [schema.bookingPackages, ["title", "status"]],
      [schema.bookingCredits, ["title", "status", "mail_pending"]],
      [
        schema.storeOrderInstalments,
        ["payment_intent_id", "status", "hosted_invoice_url"],
      ],
      [schema.storePaymentRefunds, ["currency", "last_event_id"]],
      [schema.storeCarts, ["note", "recovery_link_id"]],
      // Abandoned checkouts (PRD 151): who left one and why they may be
      // emailed, and the automation step a resume link was made by.
      [schema.storeAbandonedCheckouts, ["email", "consent"]],
      [schema.storeRecoveryLinks, ["step_row_id"]],
      [schema.storeCartItems, ["choices"]],
      [
        schema.storeDiscounts,
        [
          "code",
          "currency",
          "stripe_coupon_id",
          "stripe_promotion_code_id",
          // The ticket tiers an event's code is for (PRD 147, part B2a).
          "tier_ids",
        ],
      ],
      [
        schema.storeSettings,
        [
          "currency",
          "shipping_zones",
          "tax_mode",
          // The seller's details on an invoice (part C3).
          "invoice_name",
          "invoice_address",
          "tax_number",
          "invoice_note",
        ],
      ],
      [schema.storeBundleItems, ["plan"]],
      [schema.storeStockAlerts, ["email"]],
      [
        schema.affiliates,
        [
          "status",
          "code",
          "website",
          "pitch",
          "payout_method",
          "payout_details",
        ],
      ],
      [
        schema.affiliateCommissions,
        ["invoice_id", "stripe_event_id", "tag", "currency", "status", "cap"],
      ],
      [
        schema.affiliateCoupons,
        ["code", "stripe_promotion_code_id", "stripe_coupon_id", "discount"],
      ],
      [schema.affiliateFlags, ["kind", "subject", "reason", "status"]],
      [schema.affiliateGroupRateChanges, ["rate", "caps"]],
      [schema.affiliateInvites, ["token", "email"]],
      [schema.affiliatePayouts, ["month", "currency", "method", "reference"]],
      [schema.affiliateRateChanges, ["rate"]],
      [schema.affiliateReferrals, ["source", "tag"]],
      [schema.affiliateReferredPayments, ["tag", "currency"]],
      [schema.affiliateSignups, ["tag"]],

      [schema.experimentPayments, ["currency"]],
    ],
  },
  {
    why: "Product feeds: rules and templates of field names, and the built XML and CSV, which are made from products (searched) and rebuilt from them.",
    tables: [
      [
        schema.storeFeeds,
        [
          "name",
          "destination",
          "token",
          "rules",
          "title_template",
          "description_template",
          "labels",
          "build_hash",
          "xml",
          "csv",
          "report",
          "pushed_rows",
          "push_status",
          "source_stamp",
          "push_hold",
          "push_batches",
        ],
      ],
      [
        schema.storeFeedProducts,
        [
          "brand",
          "condition",
          "gender",
          "age_group",
          "google_category",
          "title_template",
          "description_template",
          "identifiers",
        ],
      ],
      [schema.storeFeedCategories, ["google_category"]],
      [schema.storeFeedFetches, ["format", "user_agent"]],
    ],
  },
  {
    why: "Analytics, logs, queues and runs: what happened, never what a page shows.",
    tables: [
      [
        schema.analyticsEvents,
        [
          "name",
          "source",
          "visitor_id",
          "session_id",
          "path",
          "referrer",
          "properties",
        ],
      ],
      [schema.webVitals, ["metric", "path", "device", "experiments"]],
      [
        schema.shortLinkClicks,
        [
          "kind",
          "referrer",
          "country",
          "device",
          "system",
          "browser",
          "visitor_id",
          "visitor_key",
          "arm",
        ],
      ],
      // A link's past and waiting destinations; its live one is searched.
      [
        schema.shortLinkChanges,
        ["from_destination", "to_destination", "source"],
      ],
      // With the test and variant a waiting one opens (PRD 149).
      [
        schema.shortLinkSwaps,
        ["to_destination", "pin_experiment_id", "pin_variant_key"],
      ],
      [schema.firstTouches, ["landing_path", "referrer", "utm"]],
      [schema.adAccounts, ["currency", "error"]],
      [
        schema.adSpend,
        [
          "campaign_id",
          "campaign_name",
          "ad_set_id",
          "ad_set_name",
          "ad_name",
          "currency",
        ],
      ],
      [schema.adVisits, ["platform", "visitor_id", "campaign", "content"]],
      [
        schema.metaEvents,
        [
          "platform",
          "event_name",
          "event_id",
          "payload",
          "status",
          "last_error",
          "test_code",
        ],
      ],
      [
        schema.metaSettings,
        ["test_event_code", "pause_reason", "paused_token"],
      ],
      [schema.newsletterVisits, ["campaign", "visitor_id"]],
      [schema.newsletterLinks, ["url"]],
      [schema.newsletterImports, ["platform", "kind", "counts"]],
      [schema.newsletterSuppressions, ["reason", "detail"]],
      [schema.newsletterReferralCodes, ["code"]],
      [schema.newsletterReferrals, ["status", "reason"]],
      [schema.newsletterPodcastFeeds, ["token"]],
      [
        schema.agentToolCalls,
        [
          "tool",
          "audience",
          "source",
          "error_code",
          "client_name",
          "client_version",
          "harness",
          "protocol_version",
          "error_type",
          "error_message",
          "caller_key",
          "session_key",
          "arg_keys",
          "arguments",
          "response",
          "intent",
          "intent_source",
        ],
      ],
      [schema.agentCapabilityGroups, ["status", "built_tool"]],
      [
        schema.agentCapabilityRequests,
        [
          "group_key",
          "goal",
          "wanted",
          "feedback",
          "suggested",
          "caller_key",
          "harness",
          "client_version",
          "session_key",
        ],
      ],
      [schema.agentToolSettings, ["description"]],

      [schema.appEvents, ["name", "key", "payload"]],
      [schema.appJobRuns, ["job", "status", "error", "stack"]],
      [schema.appJobs, ["cron", "time_zone", "claim_token"]],
      [
        schema.guardRuns,
        ["guard", "outcome", "message", "error", "stack", "input"],
      ],
      [schema.hookAttempts, ["outcome", "error", "stack"]],
      [
        schema.hookRuns,
        ["event_name", "hook", "status", "last_error", "claim_token"],
      ],
      [schema.webhookAttempts, ["response_snippet", "error"]],
      [schema.webhookDeliveries, ["status", "last_error", "claim_token"]],
      [
        schema.webhookEndpoints,
        [
          "url",
          "description",
          "events",
          "form_ids",
          "secret",
          "disabled_reason",
        ],
      ],
      [schema.webhookEvents, ["type", "key", "payload"]],
      [
        schema.orgApiKeys,
        ["name", "prefix", "key_hash", "scopes", "allowed_ips", "last_used_ip"],
      ],
      [schema.orgWebhookEndpoints, ["url", "description", "secret", "events"]],
      [
        schema.orgWebhookDeliveries,
        ["event", "event_id", "payload", "status", "response_body", "error"],
      ],
      [schema.formDeliveries, ["status", "last_error", "claim_token"]],
      [
        schema.dataExports,
        ["kind", "status", "claim_token", "file_name", "error"],
      ],
      [schema.realtimeEvents, ["topics", "type", "data"]],
      [
        schema.automationRuns,
        [
          "recipe",
          "trigger",
          "status",
          "summary",
          "channels",
          "output",
          "actor_email",
          "event_ids",
        ],
      ],
      [
        schema.automationFlowRuns,
        [
          "email",
          "name",
          "context",
          "entry_key",
          "status",
          "step_id",
          "claim_id",
          "reason",
        ],
      ],
      [
        schema.automationFlowSteps,
        ["step_id", "outcome", "detail", "email", "path"],
      ],

      [schema.automationUnsubscribes, ["step_id"]],
      [schema.alertSettings, ["webhook_url", "muted"]],

      [schema.statusComponents, ["state", "detail"]],

      [
        schema.experimentAssignments,
        [
          "visitor_id",
          "device",
          "source",
          "country",
          "currency",
          "revenue_invoice_id",
        ],
      ],
      [schema.downloadRequests, ["token_hash", "source", "page"]],

      [schema.paywallReaders, ["email_paywall"]],

      [schema.courseImports, ["kind", "platform", "status", "counts"]],
      [schema.courseImportRows, ["data", "status", "reason"]],
    ],
  },
  {
    why: "Settings and short plain text shown as text, never as Markdown or a page: names, rules, statuses, schedules, addresses and tokens.",
    tables: [
      [schema.audienceProperties, ["email", "properties"]],
      [
        schema.subscribers,
        [
          "email",
          "status",
          "consent_text",
          "source",
          "first_page",
          "referrer",
          "utm_source",
          "utm_medium",
          "utm_campaign",
          "utm_term",
          "utm_content",
          "confirm_token_hash",
          "unsubscribe_token_hash",
          "topic_ids",
        ],
      ],
      [schema.peopleSegments, ["name", "description", "rules"]],
      [schema.automations, ["channels", "options"]],
      [schema.courseCertificates, ["name", "course_title", "teachers"]],
      [schema.courseCohorts, ["name"]],
      [schema.courseEnrolments, ["source", "last_lesson_id"]],

      [schema.pageFolderAccess, ["access"]],
      [schema.pageFolderPasswords, ["password_hash"]],

      [
        schema.pagePreviewLinks,
        ["token_hash", "email", "compare_before", "compare_after"],
      ],
      [schema.pageSchedules, ["action", "failure", "components"]],

      [schema.sitePreviewLinks, ["token_hash"]],
      [schema.siteStatus, ["mode"]],
      [
        schema.featureFlags,
        [
          "key",
          "name",
          "description",
          "plans",
          "allow_organizations",
          "deny_organizations",
          "allow_users",
          "deny_users",
        ],
      ],
      [
        schema.userNotifications,
        ["category", "title", "body", "href", "actor_name", "metadata"],
      ],
      [
        schema.billingTaxProfiles,
        [
          "legal_name",
          "tax_id",
          "tax_id_type",
          "billing_country",
          "billing_address",
        ],
      ],
      [schema.creditBalances, []],
      [schema.creditLedger, ["kind", "reason", "idempotency_key", "metadata"]],
    ],
  },
  {
    why: "Video analytics (PRD 132): what was watched, never what a page shows. A row is keyed by the video it measured (media:<id> for a library video); being measured isn't a use, and searching these would keep every video that was ever played.",
    tables: [
      [schema.videos, ["title", "path"]],
      [schema.videoViews, ["visitor_id", "path", "device", "seeks"]],
      [schema.videoMarkers, ["label"]],
    ],
  },
  {
    why: "Design tasks keep component ids, file paths and screenshots under design/, not library addresses.",
    tables: [
      [
        schema.designTasks,
        [
          "target",
          "target_name",
          "preset",
          "text",
          "view",
          "status",
          "note",
          "image",
          "screenshots",
          "variants",
          "files",
          "discarded",
          "apply_from",
          "pr_url",
        ],
      ],
    ],
  },
  {
    why: "Jobs for your agent (PRD 152): plain-text instructions an admin typed, who a job is about and what the agent said it did. The agent reads them over MCP; no page renders them, and a file the agent uses for a job is used through the tools that write it.",
    tables: [
      [schema.agentJobSchedules, ["name", "instructions", "cadence"]],
      [
        schema.agentJobs,
        [
          "source",
          "title",
          "step_id",
          "instructions",
          "person_email",
          "person_name",
          "context",
          "status",
          "claim_token_hash",
          "summary",
        ],
      ],
    ],
  },
  {
    why: "Public roadmap & feature voting (PRD 167): plain-text feature titles, descriptions and discussion comments shown as text, never rendered as Markdown or library media.",
    tables: [
      [
        schema.roadmapItems,
        ["title", "slug", "description", "status", "category"],
      ],
      [schema.roadmapComments, ["body"]],
    ],
  },
  {
    why: "Activation checklist, customer health snapshots and in-app NPS feedback (PRD 170): structured status codes, factor JSON and short plain-text survey comments, never rendered as Markdown or library media.",
    tables: [
      [schema.orgActivationState, ["completed_steps"]],
      [schema.npsResponses, ["category", "comment"]],
      [schema.orgHealthSnapshots, ["band", "factors", "metrics"]],
    ],
  },
  {
    why: "Server-side AI crawler and live assistant visit analytics (PRD 185): bot identifiers, normalized paths, HTTP status codes and user-agent headers, never library media.",
    tables: [
      [
        schema.aiCrawlerVisits,
        [
          "bot_id",
          "bot_name",
          "provider",
          "intent",
          "path",
          "resource_kind",
          "user_agent",
        ],
      ],
    ],
  },
  {
    why: "Scoped Admin & Customer API keys, idempotency cache, API/MCP security audit logs, and multi-provider payment identifiers (PRDs 172–178): hashed keys, IP allowlists, scopes, provider keys and webhook summaries, never library media.",
    tables: [
      [
        schema.adminApiKeys,
        ["name", "prefix", "key_hash", "scopes", "allowed_ips", "last_used_ip"],
      ],
      [
        schema.apiIdempotencyKeys,
        ["idempotency_key", "method", "path", "request_hash", "response_body"],
      ],
      [
        schema.apiSecurityEvents,
        [
          "surface",
          "event_type",
          "key_prefix",
          "organization_id",
          "ip_hash",
          "method",
          "path_or_tool",
          "detail",
        ],
      ],
      [
        schema.paymentProviderEvents,
        [
          "provider",
          "external_event_id",
          "event_type",
          "organization_id",
          "status",
          "summary",
        ],
      ],
    ],
  },
];
