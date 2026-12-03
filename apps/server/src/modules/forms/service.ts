import {
  checkAdminAnswers,
  checkFormAnswers,
  computeFormScores,
  deviceClass,
  everyoneViewer,
  type FormCreate,
  type FormDefinition,
  type FormDetail,
  type FormLayout,
  type FormQuiz,
  type FormResults,
  type FormScores,
  type FormScreenKind,
  type FormScreens,
  type FormSubmitInput,
  type FormSubmitResult,
  type FormSummary,
  type FormUpdate,
  type FormValue,
  fileAnswers,
  formAsksWhereFrom,
  formatFormValue,
  formDefinitionSchema,
  formFieldScore,
  formFields,
  formKeepsAnswersOnly,
  formLayoutIssues,
  formLayoutSchema,
  formLimits,
  formQuestionCount,
  formScoreLimit,
  formScreenKinds,
  formScreenSchema,
  formTemplate,
  isContentField,
  isOverlaySlug,
  layoutFromDefinition,
  lockContent,
  overlaySourceOf,
  type PublicForm,
  type QuizResult,
  type QuizStanding,
  quizQuestions,
  quizResultSchema,
  readFormQuiz,
  reconcileFormLayout,
  type Submission,
  type SubmissionBulk,
  type SubmissionContext,
  type SubmissionList,
  type SubmissionListQuery,
  type SubmissionStatus,
  type SubmissionWrite,
  scorableQuiz,
  scoreQuiz,
  slugFrom,
  submissionListQuerySchema,
  toCsv,
  withheldAnswers,
} from "@repo/contracts";
import {
  and,
  count,
  type Database,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  type SQL,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { fullView, type Privacy, sampleRow } from "../../lib/demo-privacy.js";
import type { Logger } from "../../lib/logger.js";
import { isUniqueViolation } from "../../lib/postgres-errors.js";
import type { EventStore } from "../analytics/store.js";
import { cleanPath, referrerHost } from "../analytics/store.js";
import { overlayPages } from "../overlays/site.js";
import { assertStoriesApproved } from "../pages/service.js";
import type { FormFiles } from "./files.js";
import { scoredAnswersShown, submissionShown } from "./privacy.js";

const { forms, formSubmissions, formQuizAttempts } = schema;

/** Answered as is: the error handler sends its status and message. */
export class FormError extends HTTPException {
  constructor(status: 400 | 401 | 403 | 404 | 409, message: string) {
    super(status, { message });
  }
}

/** Another submission claimed one of the files first; nothing is kept. */
class FilesTaken extends Error {}
/** A quiz try past its tries, found once its row is held. */
class OutOfTries extends Error {}
const outOfTries = "You've used every try at this quiz.";

/** A quiz scored (PRD 99, part B1), as courses hear it. */
export type QuizScored = {
  formId: string;
  userId: string;
  score: number;
  passed: boolean;
};

/** A stored submission, as listeners (PRD 74's destinations) hear it. */
export type FormSubmitted = {
  form: { id: string; name: string; slug: string; definition: FormDefinition };
  submission: {
    id: string;
    answers: Record<string, unknown>;
    context: SubmissionContext;
    email: string | null;
    createdAt: Date;
  };
};
/**
 * The browser that sent a submission, beside the event so it's never sent
 * on with it: its visitor id, kept even when the form keeps only its
 * answers. For audience's properties (PRD 95, part B).
 */
export type FormSender = { visitorId: string | null };
export type FormSubmittedListener = (
  event: FormSubmitted,
  sender: FormSender,
) => Promise<unknown> | unknown;

/** The admin adding or changing a submission. */
export type Admin = { id: string; name: string };

/** Who sent a form, as the route reads it from the request. */
export type SubmitMeta = {
  visitorId: string | null;
  userId: string | null;
  userEmail: string | null;
  userAgent: string | null;
  country: string | null;
  ip: string | null;
  /**
   * The route's rate limit, told whether this is a signed-in quiz try
   * (counted per person) or any other send (per address). Throws past it.
   */
  limit?: (quizTry: boolean) => void;
};

/**
 * Whether a course (PRD 99, part B1) lets this person take a quiz: false
 * when the quiz completes course lessons and none of them is open to them.
 */
export type QuizGate = (
  formId: string,
  userId: string | null,
) => Promise<boolean>;

const iso = (date: Date | null) => (date ? date.toISOString() : null);
const contains = (term: string) =>
  `%${term.toLowerCase().replace(/[\\%_]/g, (match) => `\\${match}`)}%`;

const sameDefinition = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/** The stored definition, checked; a bad row reads as the template. */
function definitionOf(value: unknown): FormDefinition {
  const parsed = formDefinitionSchema.safeParse(value);
  return parsed.success ? parsed.data : formTemplate("blank").definition();
}

/**
 * A form's live quiz (PRD 99, part B1): the form is live and published, in
 * quiz mode, with at least one question that has its right answer set.
 * Anything less is no quiz: it can't be passed, and a course lesson set to
 * complete by it is ticked as usual.
 */
export function liveQuizOf(
  form: Pick<
    typeof forms.$inferSelect,
    "status" | "published" | "publishedQuiz"
  >,
): FormQuiz | null {
  if (form.status !== "live" || !form.published) return null;
  return scorableQuiz(
    formFields(definitionOf(form.published)),
    readFormQuiz(form.publishedQuiz),
  );
}

/** Stored screens, each checked on its own: a bad one reads as its default. */
function screensOf(value: unknown): FormScreens {
  const stored = (value ?? {}) as Record<string, unknown>;
  const screens: FormScreens = {};
  for (const kind of formScreenKinds) {
    if (stored[kind] === undefined) continue;
    const parsed = formScreenSchema.safeParse(stored[kind]);
    // A screen can't hold a Locked block (PRD 94); sealed as everyone sees
    // it all the same, as a form goes to every visitor.
    if (parsed.success)
      screens[kind] = lockContent(parsed.data, everyoneViewer, null).content;
  }
  return screens;
}

/** The stored screens `screensOf` couldn't read. */
function unreadableScreens(value: unknown): FormScreenKind[] {
  const stored = (value ?? {}) as Record<string, unknown>;
  return formScreenKinds.filter(
    (kind) =>
      stored[kind] !== undefined &&
      !formScreenSchema.safeParse(stored[kind]).success,
  );
}

/**
 * A stored layout (PRD 87, part B), read once: checked, and brought in
 * line with its definition, so a definition an agent or the API wrote
 * alone shows its new fields, drops its gone ones and keeps the blocks
 * around them. No layout, or one this version can't read (`unreadable`),
 * gives null: the form then shows its fields as the definition lists them.
 */
function readLayout(
  value: unknown,
  definition: FormDefinition,
): { layout: FormLayout | null; unreadable: boolean } {
  if (value === null || value === undefined)
    return { layout: null, unreadable: false };
  const parsed = formLayoutSchema.safeParse(value);
  return parsed.success
    ? {
        layout: reconcileFormLayout(parsed.data, definition),
        unreadable: false,
      }
    : { layout: null, unreadable: true };
}
const layoutOf = (value: unknown, definition: FormDefinition) =>
  readLayout(value, definition).layout;

/** The same JSON, whatever order its keys were written in. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [
          key,
          canonical((value as Record<string, unknown>)[key]),
        ]),
    );
  return value;
}

/**
 * Whether two read layouts differ. No layout reads as the plain one its
 * definition gives, so opening a form in the builder and saving nothing
 * new isn't a change.
 */
const layoutsDiffer = (
  draft: FormLayout | null,
  draftDefinition: FormDefinition,
  live: FormLayout | null,
  liveDefinition: FormDefinition,
) =>
  JSON.stringify(canonical(draft ?? layoutFromDefinition(draftDefinition))) !==
  JSON.stringify(canonical(live ?? layoutFromDefinition(liveDefinition)));

/**
 * For the forms list: whether the draft's layout differs from the live
 * one. Publishing stores the same layout in both, so until the next
 * layout save they're the same JSON and neither is read.
 */
function layoutChanged(form: typeof forms.$inferSelect) {
  if (sameDefinition(form.layout ?? null, form.publishedLayout ?? null))
    return false;
  const draft = definitionOf(form.draft);
  const live = form.published ? definitionOf(form.published) : draft;
  return layoutsDiffer(
    layoutOf(form.layout, draft),
    draft,
    layoutOf(form.publishedLayout, live),
    live,
  );
}

/** What the inbox works against: the live form, else the draft. */
export const liveDefinition = (form: { published: unknown; draft: unknown }) =>
  definitionOf(form.published ?? form.draft);

/** An object without its empty values. */
const compact = (value: Record<string, string | undefined> = {}) =>
  Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, string] =>
      Boolean(entry[1]),
    ),
  );

/**
 * Of these forms, the ones with an "Email a download" step that doesn't say
 * which download yet (a starter's, PRD 95): they can't go live until it
 * does, or the thank-you would promise an email that never comes.
 */
export async function unchosenDownloads(
  executor: Pick<Database, "select">,
  ids: readonly string[],
) {
  if (!ids.length) return new Set<string>();
  const rows = await executor
    .select({ formId: schema.formDestinations.formId })
    .from(schema.formDestinations)
    .where(
      and(
        inArray(schema.formDestinations.formId, [...ids]),
        eq(schema.formDestinations.kind, "download"),
        eq(schema.formDestinations.enabled, true),
        sql`coalesce(${schema.formDestinations.config}->>'slug', '') = ''`,
      ),
    );
  return new Set(rows.map((item) => item.formId));
}

const unchosenDownload = (who: string) =>
  `${who} emails a download, but which one isn't chosen yet. Choose it in the form's Connect tab, then publish.`;

export function createForms(
  db: Database,
  {
    events,
    logger,
    turnstile,
    ownHost = "",
    transport = fetch,
    files,
    now = () => new Date(),
  }: {
    events?: Pick<EventStore, "enqueue">;
    // Where file upload fields keep visitors' files (PRD 75, part B).
    files?: FormFiles;
    // The site's own host, so a referrer from it isn't kept.
    ownHost?: string;
    logger?: Pick<Logger, "warn">;
    // Cloudflare Turnstile, when both keys are set.
    turnstile?: { siteKey: string; secretKey: string };
    transport?: typeof fetch;
    now?: () => Date;
  } = {},
) {
  const listeners: FormSubmittedListener[] = [];
  const quizListeners: ((scored: QuizScored) => Promise<unknown>)[] = [];
  let quizGate: QuizGate | null = null;
  const removedListeners: ((formId: string) => Promise<void>)[] = [];

  async function row(id: string) {
    const [found] = await db
      .select()
      .from(forms)
      .where(or(eq(forms.id, id), eq(forms.slug, id)))
      .limit(1);
    if (!found) throw new FormError(404, "Form not found");
    return found;
  }

  async function uniqueSlug(wanted: string, except?: string) {
    const base = slugFrom(wanted, 50) || "form";
    const taken = new Set(
      (
        await db
          .select({ id: forms.id, slug: forms.slug })
          .from(forms)
          .where(sql`${forms.slug} like ${`${base}%`}`)
      )
        .filter((form) => form.id !== except)
        .map((form) => form.slug),
    );
    let slug = base;
    for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
    return slug;
  }

  /** A new draft form; several at once can pick the same slug, so retry. */
  async function insertDraft(
    name: string,
    slugFrom: string,
    draft: Record<string, unknown>,
    actorId: string | null,
    screens: Record<string, unknown> = {},
    layout: (typeof forms.$inferInsert)["layout"] = null,
    quiz: (typeof forms.$inferInsert)["quiz"] = null,
  ) {
    for (let attempt = 0; ; attempt++) {
      try {
        const [created] = await db
          .insert(forms)
          .values({
            id: crypto.randomUUID(),
            name,
            slug: await uniqueSlug(slugFrom),
            draft,
            screens,
            layout,
            quiz,
            createdBy: actorId,
          })
          .returning();
        if (!created) throw new Error("Insert returned nothing");
        return detail(created);
      } catch (error) {
        if (!isUniqueViolation(error) || attempt > 2) throw error;
      }
    }
  }

  /**
   * The files a submission names, checked and named for storing; without
   * file storage, a file field can't be answered.
   */
  async function filesFor(
    formId: string,
    definition: FormDefinition,
    values: Record<string, FormValue>,
  ): Promise<
    | {
        ok: true;
        values: Record<string, FormValue>;
        ids: string[];
        taken: Record<string, string>;
      }
    | { ok: false; errors: Record<string, string> }
  > {
    const keys = formFields(definition)
      .filter((field) => field.type === "file" && values[field.key])
      .map((field) => field.key);
    const taken = Object.fromEntries(
      keys.map((key) => [key, "This file was just sent. Upload it again."]),
    );
    if (!keys.length) return { ok: true, values, ids: [], taken };
    if (!files)
      return {
        ok: false,
        errors: Object.fromEntries(
          keys.map((key) => [key, "This form can't take files right now."]),
        ),
      };
    const prepared = await files.prepare(formId, definition, values);
    return prepared.ok ? { ...prepared, taken } : prepared;
  }

  async function submissionRow(formId: string, submissionId: string) {
    const [found] = await db
      .select()
      .from(formSubmissions)
      .where(
        and(
          eq(formSubmissions.formId, formId),
          eq(formSubmissions.id, submissionId),
        ),
      )
      .limit(1);
    if (!found) throw new FormError(404, "Submission not found");
    return found;
  }

  async function counts(ids?: string[]) {
    const rows = await db
      .select({
        formId: formSubmissions.formId,
        total: sql<number>`count(*) filter (where ${formSubmissions.status} <> 'spam')`,
        fresh: sql<number>`count(*) filter (where ${formSubmissions.status} = 'new')`,
        last: sql<Date | null>`max(${formSubmissions.createdAt}) filter (where ${formSubmissions.status} <> 'spam')`,
      })
      .from(formSubmissions)
      .where(ids ? inArray(formSubmissions.formId, ids) : undefined)
      .groupBy(formSubmissions.formId);
    return new Map(rows.map((entry) => [entry.formId, entry]));
  }

  function summary(
    form: typeof forms.$inferSelect,
    tally?: { total: number; fresh: number; last: Date | string | null },
    /** Whether the layout changed, when the caller has read it already. */
    layoutMoved?: boolean,
  ): FormSummary {
    const last = tally?.last ? new Date(tally.last) : null;
    return {
      id: form.id,
      name: form.name,
      slug: form.slug,
      status: form.status as FormSummary["status"],
      unpublished:
        !form.published ||
        !sameDefinition(form.draft, form.published) ||
        !sameDefinition(form.screens ?? {}, form.publishedScreens ?? {}) ||
        !sameDefinition(form.quiz ?? null, form.publishedQuiz ?? null) ||
        (layoutMoved ?? layoutChanged(form)),
      submissions: Number(tally?.total ?? 0),
      newSubmissions: Number(tally?.fresh ?? 0),
      lastSubmissionAt: iso(last),
      updatedAt: form.updatedAt.toISOString(),
      publishedAt: iso(form.publishedAt),
      fields: formQuestionCount(definitionOf(form.draft)),
      quiz:
        !!readFormQuiz(form.quiz)?.enabled ||
        !!readFormQuiz(form.publishedQuiz)?.enabled,
    };
  }

  /**
   * A form as its page shows it. `saved` is the layout just stored with
   * it, checked and in line already, so it isn't read again.
   */
  async function detail(
    form: typeof forms.$inferSelect,
    saved?: FormLayout,
  ): Promise<FormDetail> {
    // Pages whose draft or live content has a Form block showing this form.
    // jsonb prints as `"key": "value"`, with a space after the colon.
    const needle = `%"formId": "${form.id}"%`;
    const holding = (pattern: string) =>
      db
        .select({
          id: schema.pages.id,
          title: schema.pages.title,
          slug: schema.pages.slug,
        })
        .from(schema.pages)
        .where(
          sql`${schema.pages.content}::text like ${pattern} or ${schema.pages.published}::text like ${pattern}`,
        )
        .limit(20);
    const { siteComponents } = schema;
    const [tallies, own, held] = await Promise.all([
      counts([form.id]),
      holding(needle),
      // Reusable components (PRD 78) whose draft or published main shows
      // it, a deleted one left out: it's on every page they're placed on.
      db
        .select({ id: siteComponents.id, name: siteComponents.name })
        .from(siteComponents)
        .where(
          and(
            isNull(siteComponents.deletedAt),
            sql`(${siteComponents.draft}::text like ${needle} or ${siteComponents.published}::text like ${needle})`,
          ),
        )
        .orderBy(siteComponents.name),
    ]);
    // Those pages, named with the component, after the pages that show
    // it themselves.
    const placed = await Promise.all(
      held.map(async (component) =>
        (await holding(`%"component": "${component.id}"%`)).map((page) => ({
          ...page,
          title: `${page.title} (in ${component.name})`,
        })),
      ),
    );
    const pages = [...own, ...placed.flat()]
      .filter(
        (page, index, all) =>
          all.findIndex((other) => other.id === page.id) === index,
      )
      .slice(0, 20);
    const draft = definitionOf(form.draft);
    const published = form.published ? definitionOf(form.published) : null;
    // Each layout is read once (PRD 87, part B).
    const { layout, unreadable } = saved
      ? { layout: saved, unreadable: false }
      : readLayout(form.layout, draft);
    const publishedLayout = published
      ? layoutOf(form.publishedLayout, published)
      : null;
    return {
      ...summary(
        form,
        tallies.get(form.id),
        published
          ? layoutsDiffer(layout, draft, publishedLayout, published)
          : true,
      ),
      draft,
      published,
      screens: screensOf(form.screens),
      ...(unreadableScreens(form.screens).length
        ? { unreadableScreens: unreadableScreens(form.screens) }
        : {}),
      publishedScreens: form.published
        ? screensOf(form.publishedScreens)
        : null,
      // The Form screen's layout (PRD 87, part B), in line with its
      // definition.
      layout,
      ...(unreadable ? { unreadableLayout: true } : {}),
      publishedLayout,
      quiz: readFormQuiz(form.quiz),
      pages: pages.map((page) => ({
        id: page.id,
        title: page.title,
        // An overlay (PRD 79, part C) has no address of its own.
        path: isOverlaySlug(page.slug)
          ? "Overlay"
          : page.slug === "home"
            ? "/"
            : `/${page.slug}`,
      })),
    };
  }

  async function touch(
    id: string,
    values: Partial<typeof forms.$inferInsert>,
    /** The draft layout stored with `values`, read already. */
    saved?: FormLayout,
  ): Promise<FormDetail> {
    const [updated] = await db
      .update(forms)
      .set({ ...values, updatedAt: now() })
      .where(eq(forms.id, id))
      .returning();
    if (!updated) throw new FormError(404, "Form not found");
    return detail(updated, saved);
  }

  /**
   * What puts a form's draft, screens and layout live: Publish's own
   * values, and the layout that goes live.
   */
  function goLive(form: typeof forms.$inferSelect) {
    const draft = formDefinitionSchema.parse(form.draft);
    const screens = screensOf(form.screens);
    const { layout, unreadable } = readLayout(form.layout, draft);
    // The fields alone would go live in its place: a layout this
    // version can't read waits for Build to start a new one.
    if (unreadable)
      throw new FormError(
        409,
        "This form's layout can't be read, so publishing would lose it. Start a new layout in Build, then publish.",
      );
    // A case study on a screen, or between the fields, needs its
    // client's yes, as on a page.
    for (const screen of Object.values(screens)) assertStoriesApproved(screen);
    if (layout) assertStoriesApproved(layout);
    return {
      layout,
      values: {
        published: draft,
        // The screens and the layout go live with the definition (PRD
        // 87). The draft keeps the layout that went live, in line, so
        // the two match until the next change.
        publishedScreens: screens,
        ...(layout ? { layout } : {}),
        publishedLayout: layout,
        // Quiz mode (PRD 99, part B1) goes live with the questions.
        publishedQuiz: form.quiz ?? null,
        publishedAt: now(),
        status:
          form.status === "closed" ? ("closed" as const) : ("live" as const),
      },
    };
  }

  /** Visitors' answers that count towards the daily cap, in the last day. */
  async function answersToday(formId: string) {
    const [today] = await db
      .select({ total: sql<number>`count(*)` })
      .from(formSubmissions)
      .where(
        and(
          eq(formSubmissions.formId, formId),
          ne(formSubmissions.status, "spam"),
          // Leads an admin typed in don't use up visitors' allowance.
          eq(formSubmissions.source, "visitor"),
          sql`${formSubmissions.createdAt} >= ${now()}::timestamptz - interval '1 day'`,
        ),
      );
    return Number(today?.total ?? 0);
  }

  async function verifyTurnstile(token: string | undefined, ip: string | null) {
    if (!turnstile) return true;
    if (!token) return false;
    try {
      const body = new URLSearchParams({
        secret: turnstile.secretKey,
        response: token,
      });
      if (ip) body.set("remoteip", ip);
      const response = await transport(
        "https://challenges.cloudflare.com/turnstile/v0/siteverify",
        { method: "POST", body, signal: AbortSignal.timeout(5000) },
      );
      const result = (await response.json()) as { success?: boolean };
      return result.success === true;
    } catch (error) {
      // Cloudflare unreachable: let the answer through rather than lose it.
      logger?.warn(
        { errorName: error instanceof Error ? error.name : "Error" },
        "Turnstile verification failed to run",
      );
      return true;
    }
  }

  /**
   * Where an answer came from, as the inbox shows it. A form that keeps
   * only its answers (a sandbox's, the showcases': PRD 106) keeps the page
   * and the overlay it was sent from, and nothing about who sent it.
   */
  async function context(
    input: FormSubmitInput,
    meta: SubmitMeta,
    spamReason: string | null,
    answersOnly: boolean,
  ): Promise<SubmissionContext> {
    const utm = answersOnly ? {} : compact(input.utm);
    const clickIds = answersOnly ? {} : compact(input.clickIds);
    let firstTouch: SubmissionContext["firstTouch"] = null;
    let variants: SubmissionContext["variants"] = [];
    // The overlay it was sent from (PRD 79, part C): kept only when it's a
    // published overlay, under the title visitors saw.
    const sentFrom = input.overlay
      ? db
          .select({
            id: schema.pages.id,
            title: sql<string | null>`${schema.pages.published}->>'title'`,
          })
          .from(schema.pages)
          .where(
            and(
              eq(schema.pages.id, input.overlay),
              overlayPages,
              isNotNull(schema.pages.publishedAt),
            ),
          )
          .limit(1)
      : [];
    if (meta.visitorId && !answersOnly) {
      const [[touchRow], assigned] = await Promise.all([
        db
          .select()
          .from(schema.firstTouches)
          .where(eq(schema.firstTouches.visitorId, meta.visitorId))
          .limit(1),
        db
          .select({
            experiment: schema.experiments.name,
            variant: schema.experimentVariants.name,
          })
          .from(schema.experimentAssignments)
          .innerJoin(
            schema.experiments,
            eq(
              schema.experiments.id,
              schema.experimentAssignments.experimentId,
            ),
          )
          .innerJoin(
            schema.experimentVariants,
            eq(
              schema.experimentVariants.id,
              schema.experimentAssignments.variantId,
            ),
          )
          .where(
            and(
              eq(schema.experimentAssignments.visitorId, meta.visitorId),
              inArray(schema.experiments.status, ["running", "paused"]),
            ),
          )
          .limit(20),
      ]);
      if (touchRow)
        firstTouch = {
          landingPath: touchRow.landingPath,
          referrer: touchRow.referrer,
          utm: touchRow.utm,
          firstSeenAt: touchRow.firstSeenAt.toISOString(),
        };
      variants = assigned;
    }
    const [overlay] = await sentFrom;
    return {
      ...(overlay?.title
        ? { overlay: { id: overlay.id, title: overlay.title } }
        : {}),
      page: cleanPath(input.page),
      title: input.title?.slice(0, 300) || null,
      referrer:
        input.referrer && !answersOnly
          ? referrerHost(input.referrer, ownHost)
          : null,
      utm,
      clickIds,
      firstTouch,
      locale: answersOnly ? null : input.locale || null,
      device:
        meta.userAgent && !answersOnly ? deviceClass(meta.userAgent) : null,
      country: answersOnly ? null : meta.country,
      variants,
      userId: answersOnly ? null : meta.userId,
      userEmail: answersOnly ? null : meta.userEmail,
      spamReason,
      ...(input.attempt ? { attempt: input.attempt } : {}),
      ...(input.referral ? { referral: input.referral } : {}),
    };
  }

  function inboxWhere(
    formId: string,
    parsed: ReturnType<typeof submissionListQuerySchema.parse>,
  ): SQL {
    const parts: (SQL | undefined)[] = [eq(formSubmissions.formId, formId)];
    switch (parsed.status) {
      case "inbox":
        parts.push(inArray(formSubmissions.status, ["new", "read"]));
        break;
      case "all":
        parts.push(ne(formSubmissions.status, "spam"));
        break;
      case "starred":
        parts.push(eq(formSubmissions.starred, true));
        parts.push(ne(formSubmissions.status, "spam"));
        break;
      default:
        parts.push(eq(formSubmissions.status, parsed.status));
    }
    if (parsed.q)
      parts.push(
        sql`(${formSubmissions.searchText} like ${contains(parsed.q)} or ${formSubmissions.email} like ${contains(parsed.q)})`,
      );
    if (parsed.from)
      parts.push(sql`${formSubmissions.createdAt} >= ${parsed.from}::date`);
    if (parsed.to)
      parts.push(
        sql`${formSubmissions.createdAt} < ${parsed.to}::date + interval '1 day'`,
      );
    // Sent from inside one overlay (PRD 88, part C).
    if (parsed.overlay)
      parts.push(
        sql`${formSubmissions.context} -> 'overlay' ->> 'id' = ${parsed.overlay}`,
      );
    return and(...parts) as SQL;
  }

  /** The email and search text stored beside a submission's answers. */
  function indexes(
    definition: FormDefinition,
    answers: Record<string, unknown>,
  ) {
    const fields = formFields(definition);
    const emailField = fields.find(
      (field) => field.type === "email" && answers[field.key],
    );
    return {
      email: emailField ? String(answers[emailField.key]).toLowerCase() : null,
      searchText: fields
        .map((field) => formatFormValue(field, answers[field.key]))
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .slice(0, 20_000),
    };
  }

  /** Answers an admin typed, checked like the browser checks them. */
  function adminAnswers(definition: FormDefinition, input: SubmissionWrite) {
    const fields = formFields(definition);
    const check = checkAdminAnswers(fields, input.answers);
    if (check.ok) return check.values;
    const [key, message] = Object.entries(check.errors)[0] ?? ["", ""];
    const field = fields.find((item) => item.key === key);
    throw new FormError(400, field ? `${field.label}: ${message}` : message);
  }

  /**
   * Tells everyone who listens that an answer arrived: the stored
   * `form.submitted` event (experiment goals) and the form's listeners
   * (destinations and webhooks). A sandbox form's answers (PRD 106) stay
   * in its inbox: they go nowhere else, and as a try of a form rather than
   * a lead, they never count as a conversion. Never throws.
   */
  async function announce(
    form: FormSubmitted["form"],
    entry: FormSubmitted["submission"] & {
      visitorId: string | null;
      userId: string | null;
    },
  ) {
    if (form.definition.settings.sandbox) return;
    void events?.enqueue([
      {
        name: "form.submitted",
        source: "server",
        visitorId: entry.visitorId,
        userId: entry.userId,
        sessionId: null,
        path: entry.context.page,
        referrer: entry.context.referrer,
        properties: { form: form.id },
        occurredAt: entry.createdAt,
      },
    ]);
    const { visitorId, userId: _user, ...submission } = entry;
    for (const listener of listeners) {
      try {
        await listener({ form, submission }, { visitorId });
      } catch (error) {
        logger?.warn(
          { errorName: error instanceof Error ? error.name : "Error" },
          "A form submission listener failed",
        );
      }
    }
  }

  const toSubmission = (
    entry: typeof formSubmissions.$inferSelect,
  ): Submission => ({
    id: entry.id,
    formId: entry.formId,
    status: entry.status as SubmissionStatus,
    starred: entry.starred,
    email: entry.email,
    answers: entry.answers,
    context: entry.context as SubmissionContext,
    createdAt: entry.createdAt.toISOString(),
  });

  /** The fields the inbox shows: the live form's, else the draft's. */
  const columns = (form: typeof forms.$inferSelect) =>
    formFields(liveDefinition(form)).filter(
      (field) => !isContentField(field.type),
    );

  /** A live form's quiz, when it's one that can be taken. */
  const liveQuiz = liveQuizOf;

  /** Refuses a quiz whose course lessons aren't open to this person. */
  async function checkGate(formId: string, userId: string | null) {
    if (quizGate && !(await quizGate(formId, userId)))
      throw new FormError(
        403,
        "This quiz opens with its lesson. Open the lesson first.",
      );
  }

  async function quizTally(formId: string, userId: string) {
    const [tally] = await db
      .select({
        attempts: count(),
        best: sql<number | null>`max(${formQuizAttempts.score})::int`,
        passed: sql<boolean>`coalesce(bool_or(${formQuizAttempts.passed}), false)`,
      })
      .from(formQuizAttempts)
      .where(
        and(
          eq(formQuizAttempts.formId, formId),
          eq(formQuizAttempts.userId, userId),
        ),
      );
    return {
      attempts: Number(tally?.attempts ?? 0),
      best: tally?.best ?? null,
      passed: tally?.passed ?? false,
    };
  }

  return {
    onSubmitted(listener: FormSubmittedListener) {
      listeners.push(listener);
    },

    /** Hears each quiz try scored (PRD 99, part B1): courses complete lessons. */
    onQuizScored(listener: (scored: QuizScored) => Promise<unknown>) {
      quizListeners.push(listener);
    },

    /**
     * Who may load and take a live quiz (PRD 99, part B1): courses refuse
     * one whose lessons aren't open to the person.
     */
    gateQuizzes(gate: QuizGate) {
      quizGate = gate;
    },

    /** Where someone stands with a live quiz: their tries and best score. */
    async quizStanding(
      id: string,
      userId: string | null,
    ): Promise<QuizStanding> {
      const form = await row(id);
      const quiz = liveQuiz(form);
      if (!quiz) throw new FormError(404, "This form isn't a quiz");
      if (!userId)
        return {
          signedIn: false,
          attempts: 0,
          attemptsLeft: quiz.attempts,
          passed: false,
          best: null,
        };
      const tally = await quizTally(form.id, userId);
      return {
        signedIn: true,
        attempts: tally.attempts,
        attemptsLeft:
          quiz.attempts === null
            ? null
            : Math.max(0, quiz.attempts - tally.attempts),
        passed: tally.passed,
        best: tally.best,
      };
    },

    /** Hears a form being deleted, after it's gone. */
    onRemoved(listener: (formId: string) => Promise<void>) {
      removedListeners.push(listener);
    },

    async list(): Promise<FormSummary[]> {
      const [rows, tallies] = await Promise.all([
        db.select().from(forms).orderBy(desc(forms.updatedAt)),
        counts(),
      ]);
      return rows.map((form) => summary(form, tallies.get(form.id)));
    },

    async get(id: string) {
      return detail(await row(id));
    },

    // An agent's draft (PRD 74) brings its own definition; an overlay's
    // starter (PRD 95), its Thank you screen too.
    async create(
      input: FormCreate,
      actorId: string | null,
      definition?: FormDefinition,
      screens?: FormScreens,
    ) {
      return insertDraft(
        input.name,
        input.slug ?? input.name,
        definition ?? formTemplate(input.template).definition(),
        actorId,
        screens,
      );
    },

    async update(id: string, input: FormUpdate) {
      const form = await row(id);
      if (input.updatedAt && input.updatedAt !== form.updatedAt.toISOString())
        throw new FormError(
          409,
          "Someone else changed this form. Reload to see their version.",
        );
      const values: Partial<typeof forms.$inferInsert> = {};
      if (input.name) values.name = input.name;
      if (input.draft) values.draft = input.draft;
      if (input.screens) values.screens = input.screens;
      // A layout saved with the definition (PRD 87, part B) names its
      // steps and fields, and is checked again once in line with it,
      // before it's stored. A definition written alone (an agent, the
      // API) leaves the stored layout as it is: reads, Publish and the
      // live form bring it in line, so nothing between the fields is lost
      // to a write, and putting the old ids back puts every block back.
      let saved: FormLayout | undefined;
      if (input.quiz) values.quiz = input.quiz;
      if (input.layout) {
        const definition = input.draft ?? definitionOf(form.draft);
        const issues = formLayoutIssues(input.layout, definition);
        if (issues.length > 0) throw new FormError(400, issues[0] as string);
        const checked = formLayoutSchema.safeParse(
          reconcileFormLayout(input.layout, definition),
        );
        if (!checked.success)
          throw new FormError(
            400,
            checked.error.issues[0]?.message ?? "That layout can't be saved",
          );
        saved = checked.data;
        values.layout = saved;
      }
      if (input.slug && input.slug !== form.slug) {
        const [clash] = await db
          .select({ id: forms.id })
          .from(forms)
          .where(eq(forms.slug, input.slug))
          .limit(1);
        if (clash) throw new FormError(409, "Another form uses that slug");
        values.slug = input.slug;
      }
      return touch(form.id, values, saved);
    },

    async publish(id: string) {
      const form = await row(id);
      if ((await unchosenDownloads(db, [form.id])).size)
        throw new FormError(409, unchosenDownload("This form"));
      const { values, layout } = goLive(form);
      return touch(form.id, values, layout ?? undefined);
    },

    /**
     * Publishes forms inside another publish's transaction (PRD 88, part
     * A): a page or overlay and the draft forms on it go live together, or
     * none of them do. Returns each form published, for the audit log.
     */
    async publishWithin(tx: Transaction, ids: readonly string[]) {
      const wanted = [...new Set(ids)];
      if (!wanted.length) return [];
      const rows = await tx
        .select()
        .from(forms)
        .where(inArray(forms.id, wanted))
        .for("update");
      const unchosen = await unchosenDownloads(tx, wanted);
      const published: { id: string; name: string }[] = [];
      for (const id of wanted) {
        const form = rows.find((item) => item.id === id);
        if (!form)
          throw new FormError(
            404,
            "A form to publish with it was deleted. Reload, then publish again.",
          );
        if (unchosen.has(form.id))
          throw new FormError(409, unchosenDownload(`“${form.name}”`));
        let live: ReturnType<typeof goLive>;
        try {
          live = goLive(form);
        } catch (error) {
          // Said of the form, as the page or overlay publishes.
          if (error instanceof HTTPException)
            throw new FormError(
              error.status === 404 ? 404 : 409,
              `“${form.name}”: ${error.message}`,
            );
          throw error;
        }
        await tx
          .update(forms)
          .set({ ...live.values, updatedAt: now() })
          .where(eq(forms.id, form.id));
        published.push({ id: form.id, name: form.name });
      }
      return published;
    },

    async close(id: string) {
      const form = await row(id);
      if (!form.published)
        throw new FormError(409, "Publish the form before closing it");
      return touch(form.id, { status: "closed" });
    },

    async reopen(id: string) {
      const form = await row(id);
      return touch(form.id, { status: form.published ? "live" : "draft" });
    },

    async duplicate(id: string, actorId: string | null) {
      const form = await row(id);
      const name = `${form.name} copy`.slice(0, 120);
      // A layout this version can't read is copied as it is, for one
      // that can.
      const { layout, unreadable } = readLayout(
        form.layout,
        definitionOf(form.draft),
      );
      return insertDraft(
        name,
        name,
        form.draft,
        actorId,
        screensOf(form.screens),
        unreadable ? form.layout : layout,
        form.quiz ?? null,
      );
    },

    async remove(id: string) {
      const form = await row(id);
      await files?.removeForForm(form.id);
      await db.delete(forms).where(eq(forms.id, form.id));
      for (const listener of removedListeners) await listener(form.id);
    },

    /** Stores a file a visitor picked for a live form's file field. */
    async upload(
      id: string,
      fieldKey: string,
      filename: string,
      request: Request,
    ) {
      const form = await row(id);
      if (form.status !== "live" || !form.published)
        throw new FormError(409, "This form isn't taking answers right now.");
      const field = formFields(definitionOf(form.published)).find(
        (item) => item.key === fieldKey && item.type === "file",
      );
      if (!field) throw new FormError(404, "This form has no such file field.");
      if (!files)
        throw new FormError(409, "This form can't take files right now.");
      return files.store(form, field, filename, request);
    },

    /** A file sent to this form, for an admin to download or view. */
    async file(formId: string, fileId: string, inline = false) {
      const form = await row(formId);
      if (!files) throw new FormError(404, "That file isn't here");
      return files.forAdmin(form.id, fileId, inline);
    },

    /** A sent file, through a webhook's signed link. */
    async linkedFile(fileId: string, exp?: string, sig?: string) {
      if (!files) throw new FormError(404, "That file isn't here");
      return files.forLink(fileId, exp, sig);
    },

    /** Deletes uploads never sent and files left without a submission. */
    sweepFiles: () => files?.sweep() ?? Promise.resolve(0),

    /**
     * What a Form block renders: the live definition, by id or slug. A
     * quiz that completes course lessons is refused (403) to anyone none
     * of them is open to; `who` is the signed-in person, asked only then.
     */
    async publicForm(
      id: string,
      who: () => Promise<string | null> = async () => null,
    ): Promise<PublicForm> {
      const form = await row(id);
      if (liveQuiz(form)) await checkGate(form.id, await who());
      const definition =
        form.status === "draft" || !form.published
          ? null
          : definitionOf(form.published);
      return {
        id: form.id,
        slug: form.slug,
        status: form.status as PublicForm["status"],
        definition,
        // Never the draft's: an unpublished screen stays unseen.
        screens: definition ? screensOf(form.publishedScreens) : {},
        // The live layout (PRD 87, part B), in line with the live fields.
        layout: definition ? layoutOf(form.publishedLayout, definition) : null,
        // Past the cap, answers would only be filed under Spam, so the
        // form shows its Closed screen instead (PRD 87, part A). A quiz's
        // signed-in tries aren't capped (PRD 99, part B1).
        full:
          form.status === "live" && definition && !liveQuiz(form)
            ? (await answersToday(form.id)) >= definition.settings.dailyCap
            : false,
        turnstileSiteKey: turnstile?.siteKey ?? null,
        // Quiz mode (PRD 99, part B1): never the answers.
        quiz: (() => {
          const quiz = definition ? liveQuiz(form) : null;
          return quiz && definition
            ? {
                passMark: quiz.passMark,
                attempts: quiz.attempts,
                questions: quizQuestions(formFields(definition), quiz).length,
              }
            : null;
        })(),
      };
    },

    async submit(
      id: string,
      input: FormSubmitInput,
      meta: SubmitMeta,
    ): Promise<FormSubmitResult> {
      const form = await row(id);
      if (form.status !== "live" || !form.published)
        throw new FormError(409, "This form isn't taking answers right now.");
      // A quiz (PRD 99, part B1) is taken signed in: its tries are counted
      // per person, and a course hears who passed.
      const quiz = liveQuiz(form);
      if (quiz && !meta.userId)
        throw new FormError(401, "Sign in to take this quiz.");
      // A quiz for course lessons is taken only by someone one is open to.
      if (quiz) await checkGate(form.id, meta.userId);
      meta.limit?.(!!quiz);
      // The same answers again (Try again after a lost reply): the first
      // send already arrived, so it isn't stored or sent on twice.
      const repeat = async (): Promise<FormSubmitResult | null> => {
        if (!input.attempt) return null;
        const [earlier] = await db
          .select({ id: formSubmissions.id, status: formSubmissions.status })
          .from(formSubmissions)
          .where(
            and(
              eq(formSubmissions.formId, form.id),
              sql`${formSubmissions.context}->>'attempt' = ${input.attempt}`,
            ),
          )
          .limit(1);
        if (!earlier) return null;
        if (earlier.status === "spam") {
          // A quiz try is never answered with a thank-you it didn't earn.
          if (quiz)
            throw new FormError(
              409,
              "That try wasn't counted. Reload the page and send your answers again.",
            );
          return { ok: true, id: null };
        }
        if (!quiz) return { ok: true, id: earlier.id };
        // A quiz's first send was scored: the same mark again.
        const [tried] = await db
          .select({ result: formQuizAttempts.result })
          .from(formQuizAttempts)
          .where(eq(formQuizAttempts.submissionId, earlier.id))
          .limit(1);
        const mark = quizResultSchema.safeParse(tried?.result);
        return {
          ok: true,
          id: earlier.id,
          ...(mark.success ? { quiz: withheldAnswers(mark.data) } : {}),
        };
      };
      const earlier = await repeat();
      if (earlier) return earlier;
      if (
        quiz &&
        meta.userId &&
        quiz.attempts !== null &&
        (await quizTally(form.id, meta.userId)).attempts >= quiz.attempts
      )
        throw new FormError(409, outOfTries);
      const definition = definitionOf(form.published);
      const check = checkFormAnswers(definition, input.answers);
      if (!check.ok) return { ok: false, errors: check.errors };
      const sent = await filesFor(form.id, definition, check.values);
      if (!sent.ok) return { ok: false, errors: sent.errors };

      let spamReason: string | null = null;
      if (quiz) {
        // A signed-in quiz try (PRD 99, part B1) skips the daily cap and
        // the fill timer: a class takes a quiz at once, and a retake can
        // be quick. Its tries and the per-person rate limit hold it back
        // instead. A failed bot check refuses it with a message, so it's
        // never answered with a thank-you and no mark.
        if (input.nickname?.trim())
          throw new FormError(
            400,
            "This try couldn't be sent. Reload the page and try again.",
          );
        if (!(await verifyTurnstile(input.turnstileToken, meta.ip)))
          throw new FormError(
            403,
            "Complete the check above the button, then send your answers again.",
          );
      } else if (input.nickname?.trim())
        spamReason = "Filled a field hidden from people";
      else if (
        input.elapsedMs === undefined ||
        input.elapsedMs < formLimits.fillMs
      )
        spamReason = "Sent faster than a person could";
      else if (!(await verifyTurnstile(input.turnstileToken, meta.ip)))
        spamReason = "Failed the Turnstile check";
      else if ((await answersToday(form.id)) >= definition.settings.dailyCap)
        spamReason = "Over the form's daily limit";

      // A bot's uploads aren't kept: they're swept with the unsent ones.
      const bot =
        spamReason === "Filled a field hidden from people" ||
        spamReason === "Sent faster than a person could";
      const answers = sent.values;
      const { email, searchText } = indexes(definition, answers);
      const submissionId = crypto.randomUUID();
      const createdAt = now();
      // A quiz counts each person's tries, so it always knows who.
      const answersOnly = !quiz && formKeepsAnswersOnly(definition.settings);
      const stored = await context(input, meta, spamReason, answersOnly);
      // Scored on the server against every question with an answer set:
      // one a rule hid comes back unanswered and counts as wrong, so
      // steering the rules can't raise a score.
      let scored: QuizResult | null = null;
      if (quiz && meta.userId)
        scored = scoreQuiz(formFields(definition), quiz, answers, null);
      const kept = await db
        .transaction(async (tx) => {
          await tx.insert(formSubmissions).values({
            id: submissionId,
            formId: form.id,
            status: spamReason ? "spam" : "new",
            answers,
            context: stored,
            email,
            searchText,
            visitorId: answersOnly ? null : meta.visitorId,
            userId: answersOnly ? null : meta.userId,
            createdAt,
          });
          if (scored && quiz && meta.userId) {
            // One try at a time per person, so two at once can't both
            // take the last one.
            await tx.execute(
              sql`select pg_advisory_xact_lock(99, hashtext(${`${form.id}:${meta.userId}`}))`,
            );
            const [taken] = await tx
              .select({ count: count() })
              .from(formQuizAttempts)
              .where(
                and(
                  eq(formQuizAttempts.formId, form.id),
                  eq(formQuizAttempts.userId, meta.userId),
                ),
              );
            const used = Number(taken?.count ?? 0);
            if (quiz.attempts !== null && used >= quiz.attempts)
              throw new OutOfTries();
            scored.attemptsLeft =
              quiz.attempts === null ? null : quiz.attempts - used - 1;
            await tx.insert(formQuizAttempts).values({
              id: crypto.randomUUID(),
              formId: form.id,
              userId: meta.userId,
              submissionId,
              score: scored.score,
              passed: scored.passed,
              result: scored,
              createdAt,
            });
          }
          // Two sends of one upload at once: the first keeps the file.
          if (!files || !sent.ids.length || bot) return true;
          const claimed = await files.attach(
            tx,
            form.id,
            submissionId,
            sent.ids,
          );
          if (claimed !== sent.ids.length) throw new FilesTaken();
          return true;
        })
        .catch((error: unknown) => {
          if (error instanceof FilesTaken) return false;
          if (error instanceof OutOfTries) throw new FormError(409, outOfTries);
          // The same attempt arriving twice at once: the unique index lets
          // one in, and this one answers as the first did.
          if (input.attempt && isUniqueViolation(error))
            return "repeat" as const;
          throw error;
        });
      if (kept === "repeat") {
        const first = await repeat();
        if (!first) throw new Error("A repeated attempt has no first send");
        return first;
      }
      if (!kept) return { ok: false, errors: sent.taken };
      // Spam is kept for review but never counted or sent on.
      if (spamReason) return { ok: true, id: null };

      await announce(
        { id: form.id, name: form.name, slug: form.slug, definition },
        {
          id: submissionId,
          answers,
          context: stored,
          email,
          createdAt,
          visitorId: meta.visitorId,
          // An answer kept on its own counts on the site, not against
          // the account that sent it.
          userId: answersOnly ? null : meta.userId,
        },
      );
      if (!scored || !meta.userId) return { ok: true, id: submissionId };
      for (const listener of quizListeners) {
        try {
          await listener({
            formId: form.id,
            userId: meta.userId,
            score: scored.score,
            passed: scored.passed,
          });
        } catch (error) {
          logger?.warn(
            { errorName: error instanceof Error ? error.name : "Error" },
            "A quiz listener failed",
          );
        }
      }
      return { ok: true, id: submissionId, quiz: withheldAnswers(scored) };
    },

    async submissions(
      formId: string,
      query: SubmissionListQuery,
      privacy: Privacy = fullView,
    ): Promise<SubmissionList> {
      const form = await row(formId);
      const parsed = submissionListQuerySchema.parse(query);
      // A read-only account's search matches only the demo's own answers,
      // by each answer's own id: a sample form's answers are still real.
      const where = and(
        inboxWhere(form.id, parsed),
        privacy.limitsSearch(parsed.q)
          ? sampleRow(formSubmissions.id)
          : undefined,
      ) as SQL;
      const [rows, [total], tally] = await Promise.all([
        db
          .select()
          .from(formSubmissions)
          .where(where)
          .orderBy(desc(formSubmissions.createdAt))
          .limit(parsed.pageSize)
          .offset((parsed.page - 1) * parsed.pageSize),
        db
          .select({ total: sql<number>`count(*)` })
          .from(formSubmissions)
          .where(where),
        db
          .select({
            status: formSubmissions.status,
            total: sql<number>`count(*)`,
            starred: sql<number>`count(*) filter (where ${formSubmissions.starred})`,
          })
          .from(formSubmissions)
          .where(eq(formSubmissions.formId, form.id))
          .groupBy(formSubmissions.status),
      ]);
      const by = (status: string) =>
        Number(tally.find((entry) => entry.status === status)?.total ?? 0);
      const counts = {
        new: by("new"),
        read: by("read"),
        archived: by("archived"),
        spam: by("spam"),
        inbox: by("new") + by("read"),
        all: by("new") + by("read") + by("archived"),
        starred: tally
          .filter((entry) => entry.status !== "spam")
          .reduce((sum, entry) => sum + Number(entry.starred), 0),
      };
      const fields = columns(form);
      return {
        submissions: rows.map((found) =>
          submissionShown(toSubmission(found), fields, privacy),
        ),
        fields,
        counts,
        total: Number(total?.total ?? 0),
        page: parsed.page,
        pageSize: parsed.pageSize,
      };
    },

    /**
     * One submission; opening a new one marks it read, unless a read-only
     * account opens it: reading changes nothing.
     */
    async submission(
      formId: string,
      submissionId: string,
      privacy: Privacy = fullView,
    ) {
      const form = await row(formId);
      const found = await submissionRow(form.id, submissionId);
      if (privacy.masks)
        return submissionShown(toSubmission(found), columns(form), privacy);
      if (found.status !== "new") return toSubmission(found);
      const [read] = await db
        .update(formSubmissions)
        .set({ status: "read" })
        .where(eq(formSubmissions.id, found.id))
        .returning();
      return toSubmission(read ?? found);
    },

    /** A submission an admin types in, from a call or an email. */
    async addSubmission(formId: string, input: SubmissionWrite, admin: Admin) {
      const form = await row(formId);
      const definition = liveDefinition(form);
      const answers = adminAnswers(definition, input);
      const [created] = await db
        .insert(formSubmissions)
        .values({
          id: crypto.randomUUID(),
          formId: form.id,
          source: "admin",
          // Whoever typed it in has read it.
          status: "read",
          answers,
          context: {
            page: null,
            title: null,
            referrer: null,
            utm: {},
            clickIds: {},
            firstTouch: null,
            locale: null,
            device: null,
            country: null,
            variants: [],
            userId: null,
            userEmail: null,
            spamReason: null,
            addedBy: admin,
          } satisfies SubmissionContext,
          ...indexes(definition, answers),
          createdAt: now(),
        })
        .returning();
      if (!created) throw new FormError(404, "Form not found");
      return toSubmission(created);
    },

    /**
     * Changes a submission's answers. Answers to fields the form no longer
     * has are kept, since the edit can't show them.
     */
    async editSubmission(
      formId: string,
      submissionId: string,
      input: SubmissionWrite,
      admin: Admin,
    ) {
      const form = await row(formId);
      const definition = liveDefinition(form);
      const found = await submissionRow(form.id, submissionId);
      // Files stay as the visitor sent them.
      const keys = new Set(
        formFields(definition)
          .filter((field) => field.type !== "file")
          .map((field) => field.key),
      );
      const answers = {
        ...Object.fromEntries(
          Object.entries(found.answers).filter(([key]) => !keys.has(key)),
        ),
        ...adminAnswers(definition, input),
      };
      const [changed] = await db
        .update(formSubmissions)
        .set({
          answers,
          context: {
            ...(found.context as SubmissionContext),
            editedBy: { ...admin, at: now().toISOString() },
          },
          ...indexes(definition, answers),
        })
        .where(eq(formSubmissions.id, found.id))
        .returning();
      return toSubmission(changed ?? found);
    },

    async bulk(formId: string, input: SubmissionBulk) {
      const form = await row(formId);
      const where = and(
        eq(formSubmissions.formId, form.id),
        inArray(formSubmissions.id, input.ids),
      );
      if (input.action === "delete") {
        const ids = (
          await db
            .select({ id: formSubmissions.id })
            .from(formSubmissions)
            .where(where)
        ).map((entry) => entry.id);
        await files?.removeForSubmissions(ids);
        const removed = await db
          .delete(formSubmissions)
          .where(where)
          .returning({ id: formSubmissions.id });
        return { updated: removed.length };
      }
      if (input.action === "restore") {
        // An answer the spam check caught goes out once when it's restored,
        // as if it had just arrived. Claiming it in the UPDATE means two
        // quick restores send it once; an admin's own spam flag never had
        // `spamReason`, and it went out when it arrived.
        const caught = await db
          .update(formSubmissions)
          .set({
            status: "read",
            context: sql`${formSubmissions.context} || jsonb_build_object('restoredAt', ${now().toISOString()}::text)`,
          })
          .where(
            and(
              where,
              eq(formSubmissions.status, "spam"),
              eq(formSubmissions.source, "visitor"),
              sql`${formSubmissions.context}->>'spamReason' is not null`,
              sql`${formSubmissions.context}->>'restoredAt' is null`,
            ),
          )
          .returning();
        const changed = await db
          .update(formSubmissions)
          .set({ status: "read" })
          .where(where)
          .returning({ id: formSubmissions.id });
        const definition = liveDefinition(form);
        for (const entry of caught)
          await announce(
            { id: form.id, name: form.name, slug: form.slug, definition },
            {
              id: entry.id,
              answers: entry.answers,
              context: entry.context as SubmissionContext,
              email: entry.email,
              createdAt: entry.createdAt,
              visitorId: entry.visitorId,
              userId: entry.userId,
            },
          );
        return { updated: changed.length };
      }
      const set: Partial<typeof formSubmissions.$inferInsert> =
        input.action === "star"
          ? { starred: true }
          : input.action === "unstar"
            ? { starred: false }
            : {
                status: {
                  read: "read",
                  new: "new",
                  archive: "archived",
                  spam: "spam",
                }[input.action],
              };
      const changed = await db
        .update(formSubmissions)
        .set(set)
        .where(where)
        .returning({ id: formSubmissions.id });
      return { updated: changed.length };
    },

    async csv(formId: string, query: SubmissionListQuery) {
      const form = await row(formId);
      const parsed = submissionListQuerySchema.parse({ ...query, page: 1 });
      const rows = await db
        .select()
        .from(formSubmissions)
        .where(inboxWhere(form.id, parsed))
        .orderBy(desc(formSubmissions.createdAt))
        .limit(formLimits.exportRows);
      const fields = columns(form);
      const header = [
        "Submitted at",
        "Status",
        "Starred",
        ...fields.map((field) => field.label || field.key),
        "Page",
        "Referrer",
        "UTM source",
        "UTM medium",
        "UTM campaign",
        "UTM term",
        "UTM content",
        "gclid",
        "fbclid",
        "msclkid",
        "First landing page",
        "First referrer",
        "First UTM source",
        "First UTM campaign",
        "Country",
        "Device",
        "Language",
        "Test variants",
        "Signed-in user",
        "Overlay",
      ];
      return toCsv([
        header,
        ...rows.map((entry) => {
          const ctx = entry.context as SubmissionContext;
          return [
            entry.createdAt.toISOString(),
            entry.status,
            entry.starred ? "yes" : "",
            ...fields.map((field) =>
              field.type === "file" && files
                ? fileAnswers(entry.answers[field.key])
                    .map(
                      (file) =>
                        `${file.name} (${files.adminLink(form.id, file.id)})`,
                    )
                    .join("\n")
                : formatFormValue(field, entry.answers[field.key]),
            ),
            ctx.page,
            ctx.referrer,
            ctx.utm?.source,
            ctx.utm?.medium,
            ctx.utm?.campaign,
            ctx.utm?.term,
            ctx.utm?.content,
            ctx.clickIds?.gclid,
            ctx.clickIds?.fbclid,
            ctx.clickIds?.msclkid,
            ctx.firstTouch?.landingPath,
            ctx.firstTouch?.referrer,
            ctx.firstTouch?.utm?.utm_source,
            ctx.firstTouch?.utm?.utm_campaign,
            ctx.country,
            ctx.device,
            ctx.locale,
            (ctx.variants ?? [])
              .map((item) => `${item.experiment}: ${item.variant}`)
              .join("; "),
            ctx.userEmail,
            ctx.overlay?.title,
          ];
        }),
      ]);
    },

    async results(formId: string, days: number): Promise<FormResults> {
      const form = await row(formId);
      const since = new Date(now().getTime() - days * 86_400_000);
      const definition = liveDefinition(form);
      const visitors = (name: string, extra?: SQL) => sql`
        select count(distinct coalesce(visitor_id, id))::int as n
        from analytics_events
        where name = ${name} and properties->>'form' = ${form.id}
          and occurred_at >= ${since}
          ${extra ? sql`and ${extra}` : sql``}`;
      const one = async (query: SQL) =>
        Number((await db.execute<{ n: number }>(query)).rows[0]?.n ?? 0);
      // Visitors who had the event in the window and then sent the form.
      const sentAfter = (name: string) => sql`
        select count(distinct s.visitor_id)::int as n
        from form_submissions s
        where s.form_id = ${form.id} and s.status <> 'spam'
          and s.created_at >= ${since}
          and s.visitor_id in (
            select visitor_id from analytics_events
            where name = ${name} and properties->>'form' = ${form.id}
              and occurred_at >= ${since} and visitor_id is not null)`;
      const [
        views,
        closedViews,
        starts,
        sentAfterView,
        sentAfterStart,
        stepRows,
        dailyRows,
        sourceRows,
        [submitted],
      ] = await Promise.all([
        one(visitors("form_viewed")),
        one(visitors("form_viewed", sql`properties->>'closed' = 'true'`)),
        one(visitors("form_started")),
        one(sentAfter("form_viewed")),
        one(sentAfter("form_started")),
        db.execute<{ step: string; n: number }>(sql`
            select properties->>'step' as step,
              count(distinct coalesce(visitor_id, id))::int as n
            from analytics_events
            where name = 'form_step_completed'
              and properties->>'form' = ${form.id}
              and occurred_at >= ${since}
            group by 1`),
        db.execute<{ day: string; views: number; submissions: number }>(sql`
            with days as (
              select generate_series(
                date_trunc('day', ${since}::timestamptz),
                date_trunc('day', ${now()}::timestamptz),
                interval '1 day'
              ) as day
            )
            select to_char(d.day, 'YYYY-MM-DD') as day,
              (select count(distinct coalesce(visitor_id, id))::int
                 from analytics_events
                 where name = 'form_viewed'
                   and properties->>'form' = ${form.id}
                   and occurred_at >= d.day
                   and occurred_at < d.day + interval '1 day') as views,
              (select count(*)::int from form_submissions s
                 where s.form_id = ${form.id} and s.status <> 'spam'
                   and s.source = 'visitor'
                   and s.created_at >= d.day
                   and s.created_at < d.day + interval '1 day') as submissions
            from days d
            order by d.day`),
        db.execute<{ source: string; submissions: number }>(sql`
            select coalesce(nullif(context->'utm'->>'source', ''),
                            nullif(context->>'referrer', ''),
                            'Direct') as source,
              count(*)::int as submissions
            from form_submissions
            where form_id = ${form.id} and status <> 'spam'
              and source = 'visitor'
              and created_at >= ${since}
            group by 1
            order by 2 desc
            limit 8`),
        db
          .select({ total: sql<number>`count(*)` })
          .from(formSubmissions)
          .where(
            and(
              eq(formSubmissions.formId, form.id),
              ne(formSubmissions.status, "spam"),
              // Answers admins typed in came from no visit.
              eq(formSubmissions.source, "visitor"),
              sql`${formSubmissions.createdAt} >= ${since}`,
            ),
          ),
      ]);
      const submissions = Number(submitted?.total ?? 0);
      const completed = new Map(
        stepRows.rows.map((entry) => [entry.step, Number(entry.n)]),
      );
      const steps = definition.steps.map((step, index) => ({
        id: step.id,
        title: step.title || `Step ${index + 1}`,
        // The last step is finished by sending, counted among starters.
        completed:
          index === definition.steps.length - 1
            ? sentAfterStart
            : (completed.get(step.id) ?? 0),
      }));
      return {
        days,
        views,
        closedViews,
        starts,
        submissions,
        sentAfterView,
        sentAfterStart,
        steps,
        daily: dailyRows.rows.map((entry) => ({
          day: entry.day,
          views: Number(entry.views),
          submissions: Number(entry.submissions),
        })),
        sources: sourceRows.rows.map((entry) => ({
          source: entry.source,
          submissions: Number(entry.submissions),
        })),
      };
    },

    /**
     * Its scored questions' scores (PRD 95): NPS, CSAT, PMF, thumbs and
     * each choice's share, from every answer in the window not filed as
     * spam, the newest `formScoreLimit` at most (`total` counts them all).
     * With an overlay, only the answers sent from it. A read-only caller
     * counts real people's answers without the words they typed (PRD 114).
     */
    async scores(
      formId: string,
      days: number,
      overlayId?: string,
      privacy: Privacy = fullView,
    ): Promise<FormScores> {
      const form = await row(formId);
      const definition = liveDefinition(form);
      // No question with a score: nothing to read.
      if (!formFields(definition).some(formFieldScore))
        return { days, submissions: 0, total: 0, scores: [] };
      const until = now();
      const since = new Date(until.getTime() - days * 86_400_000);
      // A form that keeps only its answers keeps no visit to compare.
      const tracks =
        formFields(definition).some(formAsksWhereFrom) &&
        !formKeepsAnswersOnly(definition.settings);
      const counted = and(
        eq(formSubmissions.formId, form.id),
        ne(formSubmissions.status, "spam"),
        sql`${formSubmissions.createdAt} >= ${since}`,
        // Not one an admin typed in, as Results leaves those out too.
        sql`${formSubmissions.context} ->> 'addedBy' is null`,
        overlayId
          ? sql`${formSubmissions.context} -> 'overlay' ->> 'id' = ${overlayId}`
          : undefined,
      );
      const rows = await db
        .select({
          id: formSubmissions.id,
          answers: formSubmissions.answers,
          createdAt: formSubmissions.createdAt,
          page: sql<string | null>`${formSubmissions.context} ->> 'page'`,
          // Where the visit came from, only for "How did you hear about us?".
          referrer: sql<string | null>`${
            tracks ? sql`${formSubmissions.context} ->> 'referrer'` : sql`null`
          }`,
          utm: sql<Record<string, string> | null>`${
            tracks ? sql`${formSubmissions.context} -> 'utm'` : sql`null`
          }`,
        })
        .from(formSubmissions)
        .where(counted)
        .orderBy(desc(formSubmissions.createdAt))
        .limit(formScoreLimit);
      const total =
        rows.length < formScoreLimit
          ? rows.length
          : ((
              await db
                .select({ total: count() })
                .from(formSubmissions)
                .where(counted)
            )[0]?.total ?? rows.length);
      return {
        days,
        submissions: rows.length,
        total,
        scores: computeFormScores(
          definition,
          rows.map((entry) => ({
            answers: scoredAnswersShown(
              (entry.answers ?? {}) as Record<string, unknown>,
              entry.id,
              formFields(definition),
              privacy,
            ),
            createdAt: entry.createdAt,
            page: privacy.emailsIn(entry.page, entry.id),
            tracked: tracks
              ? overlaySourceOf(entry.referrer, entry.utm ?? {})
              : null,
          })),
          { since, now: until },
        ),
      };
    },
  };
}

export type Forms = ReturnType<typeof createForms>;
