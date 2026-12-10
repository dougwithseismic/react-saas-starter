/*
 * Admin → Emails as one list (PRD 146, part B): every email the product
 * sends, read from where each lives, with who it goes to, whether it's on
 * and when it last went. Account mail and the reports come from the
 * catalog, templates from the library; posts, campaigns, welcome emails
 * and automation emails are read here, a few queries for the lot. Each is
 * drawn by the renderer that sends it, as its own editor previews it.
 */
import {
  accountEmailId,
  type EmailCatalogEntry,
  type EmailKind,
  type EmailList,
  type EmailListItem,
  type EmailListState,
  type EmailRendered,
  emailListBlockedNote,
  emailListId,
  emailListLimits,
  emailListRefOf,
  emailListReports,
  type FlowTriggerType,
  flowAllSteps,
  segmentAudienceLabels,
  welcomeEmailIdSchema,
  welcomeEmailIds,
  welcomeEmailRef,
} from "@repo/contracts";
import {
  and,
  count,
  type Database,
  desc,
  eq,
  inArray,
  isNotNull,
  max,
  ne,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { readFlow } from "../automations/flow-engine.js";
import { renderFlowEmail } from "../automations/flow-mail.js";
import type { Newsletter } from "../newsletter/index.js";
import {
  broadcastsOf,
  engagementOf,
  readSettings,
  type SendRow,
  segmentOf,
} from "../newsletter/service.js";
import { contentOf as welcomeContent } from "../newsletter/welcome.js";
import type { EmailCatalog } from "./catalog.js";
import type { EmailLibrary } from "./library.js";
import type { EmailTemplates } from "./templates.js";

const {
  automationFlows: flows,
  automationFlowSteps: flowSteps,
  automationRuns: runs,
  newsletterDeliveries: deliveries,
  newsletterPosts: posts,
  newsletterSends: sends,
  newsletterWelcomeEmails: welcomeEmails,
  peopleSegments: segments,
} = schema;

type Person = { id: string; email: string; name: string };

export type EmailListDeps = {
  db: Database;
  env: { APP_ORIGIN: string; APP_NAME: string };
  catalog: Pick<EmailCatalog, "list" | "preview">;
  library: Pick<EmailLibrary, "list" | "preview">;
  templates: Pick<EmailTemplates, "list">;
  newsletter: {
    posts: Pick<Newsletter["posts"], "row" | "contentOf">;
    sending: Pick<Newsletter["sending"], "block" | "previewHtml">;
  };
};

/** Who an automation's emails reach, by what starts it. */
const flowAudience: Record<FlowTriggerType, string> = {
  signed_up: "People who sign up",
  subscribed: "New subscribers",
  bought: "People who buy from the store",
  plan_started: "People who start a paid plan",
  plan_cancelled: "People who cancel a paid plan",
  course_enrolled: "Students who enrol in a course",
  course_finished: "Students who finish a course",
  event_attended: "People who attend an event",
  tag_added: "People given a tag",
  inactive: "People who go quiet",
  plan_changed: "People who change plan",
  payment_failed: "People whose payment fails",
  checkout_abandoned: "People who leave a store checkout",
  ticket_bought: "People who buy a ticket",
  ticket_checked_in: "People let in at an event's door",
};

const notFound = () =>
  new HTTPException(404, { message: "That email isn't there any more" });

const rendered = (subject: string, html: string): EmailRendered => ({
  subject,
  html,
  bytes: Buffer.byteLength(html),
});

const iso = (at: Date | null | undefined) => at?.toISOString() ?? null;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
/** The catalog's "Off: why" as the why alone. */
const why = (entry: EmailCatalogEntry) =>
  entry.on ? null : capital(entry.status.replace(/^Off: /, ""));
/** What sending's block means for marketing mail, in a row. */
const blocked = emailListBlockedNote;

type Draft = Omit<EmailListItem, "id" | "results"> &
  Partial<Pick<EmailListItem, "results">>;
const item = (draft: Draft): EmailListItem => ({
  id: emailListId(draft.ref),
  results: null,
  ...draft,
});

/** A post's or campaign's state, from its own and its broadcast's. */
function sendState(
  status: string,
  send: SendRow | undefined,
): { state: EmailListState; note: string | null } {
  if (status === "draft") return { state: "draft", note: null };
  if (status === "scheduled") return { state: "scheduled", note: null };
  if (!send) return { state: "off", note: "Published, but not emailed" };
  switch (send.status) {
    case "queued":
    case "sending":
      return { state: "sending", note: null };
    case "paused":
      return { state: "paused", note: send.pausedReason };
    case "cancelled":
      return {
        state: "off",
        note: send.startedAt
          ? "Its send was cancelled part way"
          : "Its send was cancelled",
      };
    default:
      return { state: "sent", note: null };
  }
}

export function createEmailList(deps: EmailListDeps) {
  const {
    db,
    env,
    catalog,
    library,
    templates: accountWords,
    newsletter,
  } = deps;
  const origin = env.APP_ORIGIN.replace(/\/+$/, "");

  /** Posts or campaigns that go by email: the list's and its count's. */
  const byEmail = (kind: "post" | "campaign") =>
    and(
      eq(posts.kind, kind),
      ne(posts.delivery, "web"),
      ne(posts.status, "archived"),
    );
  /** Posts and campaigns that go by email, newest edits first. */
  const emailPosts = (kind: "post" | "campaign") =>
    db
      .select({
        id: posts.id,
        title: posts.title,
        subject: posts.subject,
        status: posts.status,
        segment: posts.segment,
        scheduledAt: posts.scheduledAt,
        updatedAt: posts.updatedAt,
      })
      .from(posts)
      .where(byEmail(kind))
      .orderBy(desc(posts.updatedAt))
      .limit(emailListLimits.posts);

  async function list(): Promise<EmailList> {
    // How each post's and campaign's last send went, asked as soon as
    // they're read rather than after everything else.
    const sent = Promise.all([emailPosts("post"), emailPosts("campaign")]).then(
      async ([postRows, campaignRows]) => ({
        postRows,
        campaignRows,
        broadcasts: await broadcastsOf(db, [
          ...postRows.map((row) => row.id),
          ...campaignRows.map((row) => row.id),
        ]),
      }),
    );
    const [
      known,
      templates,
      { postRows, campaignRows, broadcasts },
      [postTotal],
      welcomeRows,
      welcomeSent,
      flowRows,
      flowSent,
      reportSent,
      block,
      words,
    ] = await Promise.all([
      catalog.list(),
      library.list(),
      sent,
      db.select({ n: count() }).from(posts).where(byEmail("post")),
      db.select().from(welcomeEmails),
      db
        .select({ id: sends.welcomeEmailId, at: max(deliveries.sentAt) })
        .from(sends)
        .innerJoin(deliveries, eq(deliveries.sendId, sends.id))
        .where(and(eq(sends.kind, "welcome"), isNotNull(sends.welcomeEmailId)))
        .groupBy(sends.welcomeEmailId),
      db.select().from(flows).orderBy(desc(flows.updatedAt)),
      db
        .select({
          flowId: flowSteps.flowId,
          stepId: flowSteps.stepId,
          at: max(flowSteps.sentAt),
        })
        .from(flowSteps)
        .where(eq(flowSteps.outcome, "sent"))
        .groupBy(flowSteps.flowId, flowSteps.stepId),
      db
        .select({ recipe: runs.recipe, at: max(runs.createdAt) })
        .from(runs)
        .where(
          and(
            inArray(runs.status, ["sent", "partial"]),
            ne(runs.trigger, "test"),
            sql`${runs.channels} @> '[{"channel":"email","status":"sent"}]'::jsonb`,
          ),
        )
        .groupBy(runs.recipe),
      newsletter.sending.block(),
      accountWords.list(),
    ]);
    // What each send that went did, a cancelled one's as far as it got;
    // and the segments posts and campaigns go to.
    const gone = new Set(
      [...broadcasts.values()].filter((send) => send.startedAt),
    );
    const segmentIds = [
      ...new Set(
        [...postRows, ...campaignRows]
          .map((row) => segmentOf(row.segment).segmentId)
          .filter((id): id is string => !!id),
      ),
    ];
    const [engagement, segmentRows] = await Promise.all([
      engagementOf(db, [...gone]),
      segmentIds.length
        ? db
            .select({ id: segments.id, name: segments.name })
            .from(segments)
            .where(inArray(segments.id, segmentIds))
        : [],
    ]);
    const segmentNames = new Map(segmentRows.map((row) => [row.id, row.name]));
    /** A segment's name, or `gone` when the one picked has been deleted. */
    const segmentName = (segmentId: string | null | undefined, gone: string) =>
      segmentId ? (segmentNames.get(segmentId) ?? gone) : null;
    const byId = new Map(known.emails.map((entry) => [entry.id, entry]));
    // An account email's last edit, so its preview redraws after one.
    const editedAt = new Map(
      words.templates.map((each) => [each.kind, each.updatedAt]),
    );

    const account = known.emails
      .filter((entry) => entry.stream === "account")
      .map((entry) => {
        const emailKind = entry.id.slice("account.".length) as EmailKind;
        return item({
          stream: "account",
          ref: { kind: "account", emailKind },
          name: entry.label,
          subject: "",
          context: entry.sentBy,
          to: entry.to,
          state: entry.on ? "on" : "off",
          note: why(entry),
          scheduledAt: null,
          lastSentAt: null,
          logged: false,
          updatedAt: editedAt.get(emailKind) ?? null,
          edited: entry.edited,
        });
      });

    const sentPost = (row: (typeof postRows)[number]) => {
      const send = broadcasts.get(row.id);
      return {
        ...sendState(row.status, send),
        scheduledAt: row.status === "scheduled" ? iso(row.scheduledAt) : null,
        lastSentAt: iso(send?.startedAt),
        logged: true,
        updatedAt: iso(row.updatedAt),
        edited: false,
        results:
          send && gone.has(send)
            ? {
                recipients: send.recipients,
                opens: engagement.get(send.id)?.opens ?? 0,
                clicks: engagement.get(send.id)?.clicks ?? 0,
              }
            : null,
      };
    };
    const newsletterPosts = postRows.map((row) => {
      const segment = segmentOf(row.segment);
      const topics = segment.topics.length
        ? `, ${plural(segment.topics.length, "topic")}`
        : "";
      const inSegment = segmentName(segment.segmentId, "a segment that's gone");
      return item({
        stream: "newsletter",
        ref: { kind: "post", postId: row.id },
        name: row.title || "Untitled post",
        subject: row.subject || row.title,
        context: "Newsletter post",
        to: `${segmentAudienceLabels[segment.audience]}${inSegment ? ` in ${inSegment}` : ""}${topics}`,
        ...sentPost(row),
      });
    });
    const welcomeAt = new Map(welcomeSent.map((row) => [row.id, row.at]));
    const welcomes = welcomeRows
      .flatMap((row) => {
        const id = welcomeEmailIdSchema.safeParse(row.id);
        return id.success && (row.enabled || row.subject.trim())
          ? [{ ...row, id: id.data }]
          : [];
      })
      // As the grow page lists them: new subscribers' first, then paid.
      .sort(
        (a, b) => welcomeEmailIds.indexOf(a.id) - welcomeEmailIds.indexOf(b.id),
      )
      .map((row) => {
        const { sequence, step } = welcomeEmailRef(row.id);
        const paid = sequence === "paid";
        const when =
          row.delayDays === 0
            ? "straight away"
            : `after ${plural(row.delayDays, "day")}`;
        return item({
          stream: "newsletter",
          ref: { kind: "welcome", welcomeId: row.id },
          name:
            row.subject || `${paid ? "Paid welcome" : "Welcome"} email ${step}`,
          subject: row.subject,
          context: `${paid ? "Paid welcome" : "Welcome"} email ${step}, ${when}`,
          to: paid ? "New paid subscribers" : "New subscribers",
          state: row.enabled && !block ? "on" : "off",
          note: !row.enabled ? "Turned off" : block ? blocked : null,
          scheduledAt: null,
          lastSentAt: iso(welcomeAt.get(row.id)),
          logged: true,
          updatedAt: iso(row.updatedAt),
          edited: false,
        });
      });

    const campaigns = campaignRows.map((row) => {
      const name = segmentName(
        segmentOf(row.segment).segmentId,
        "A segment that's gone",
      );
      return item({
        stream: "campaigns",
        ref: { kind: "campaign", campaignId: row.id },
        name: row.title || "Untitled campaign",
        subject: row.subject,
        context: "Campaign",
        to: name ?? "No segment picked yet",
        ...sentPost(row),
      });
    });

    const stepSent = new Map(
      flowSent.map((row) => [`${row.flowId}:${row.stepId}`, row.at]),
    );
    const journeys = flowRows.flatMap((row) => {
      const flow = readFlow(row);
      if (!flow) return [];
      const emails = flowAllSteps(flow.steps).filter(
        (step) => step.type === "email",
      );
      return emails.map((step, index) => {
        const { state, note } =
          flow.status === "on"
            ? block
              ? { state: "off" as const, note: blocked }
              : { state: "on" as const, note: null }
            : flow.status === "draft"
              ? { state: "draft" as const, note: null }
              : { state: "off" as const, note: "The automation is off" };
        return item({
          stream: "automations",
          ref: { kind: "flow", flowId: flow.id, stepId: step.id },
          name: step.subject || "Untitled email",
          subject: step.subject,
          context:
            emails.length > 1
              ? `${flow.name}, email ${index + 1} of ${emails.length}`
              : flow.name,
          to: flowAudience[flow.trigger.type],
          state,
          note,
          scheduledAt: null,
          lastSentAt: iso(stepSent.get(`${flow.id}:${step.id}`)),
          logged: true,
          updatedAt: iso(row.updatedAt),
          edited: false,
        });
      });
    });
    const reportAt = new Map(reportSent.map((row) => [row.recipe, row.at]));
    const reports = emailListReports.flatMap((id) => {
      const entry = byId.get(id);
      if (!entry) return [];
      return [
        item({
          stream: "automations",
          ref: { kind: "report", id },
          name: entry.label,
          subject: "",
          context: entry.sentBy,
          to: entry.to,
          state: entry.on ? "on" : "off",
          note: why(entry),
          scheduledAt: null,
          lastSentAt: iso(reportAt.get(id.slice("reports.".length))),
          logged: true,
          updatedAt: null,
          edited: false,
        }),
      ];
    });

    const starters = templates.starters.map((starter) =>
      item({
        stream: "templates",
        ref: { kind: "starter", key: starter.key },
        name: starter.name,
        subject: starter.subject,
        context: starter.description,
        to: "Emails started from it",
        state: "starter",
        note: null,
        scheduledAt: null,
        lastSentAt: null,
        logged: false,
        updatedAt: null,
        edited: false,
      }),
    );
    const saved = templates.saved.map((template) =>
      item({
        stream: "templates",
        ref: { kind: "saved", templateId: template.id },
        name: template.name,
        subject: template.subject,
        context: "Saved by your team",
        to: "Emails started from it",
        state: "saved",
        note: null,
        scheduledAt: null,
        lastSentAt: null,
        logged: false,
        updatedAt: template.updatedAt,
        edited: false,
      }),
    );

    return {
      emails: [
        ...account,
        ...newsletterPosts,
        ...welcomes,
        ...campaigns,
        ...journeys,
        ...reports,
        ...starters,
        ...saved,
      ],
      morePosts: Math.max(0, (postTotal?.n ?? 0) - postRows.length),
    };
  }

  /** A post or campaign as its subscribers get it, the whole of it. */
  async function postPreview(id: string, kind: "post" | "campaign") {
    const found = await newsletter.posts.row(id);
    if (found.kind !== kind) throw notFound();
    const content = await newsletter.posts.contentOf(found);
    const { subject, html } = await newsletter.sending.previewHtml(
      content,
      "full",
    );
    return rendered(subject, html);
  }

  /**
   * One email of the list drawn as it sends, filled as a test fills it,
   * with the admin asking as its reader.
   */
  async function preview(id: string, by: Person): Promise<EmailRendered> {
    const ref = emailListRefOf(id);
    if (!ref) throw notFound();
    switch (ref.kind) {
      case "account":
        return catalog.preview(accountEmailId(ref.emailKind), by);
      case "report":
        return catalog.preview(ref.id, by);
      case "starter":
        return library.preview(ref.key);
      case "saved":
        return library.preview(ref.templateId);
      case "post":
        return postPreview(ref.postId, "post");
      case "campaign":
        return postPreview(ref.campaignId, "campaign");
      case "welcome": {
        const [row] = await db
          .select()
          .from(welcomeEmails)
          .where(eq(welcomeEmails.id, ref.welcomeId));
        if (!row) throw notFound();
        const { subject, html } = await newsletter.sending.previewHtml(
          welcomeContent(row),
          "full",
        );
        return rendered(subject, html);
      }
      case "flow": {
        const [row] = await db
          .select()
          .from(flows)
          .where(eq(flows.id, ref.flowId));
        const step = flowAllSteps(row ? (readFlow(row)?.steps ?? []) : []).find(
          (each) => each.id === ref.stepId,
        );
        if (step?.type !== "email") throw notFound();
        const { settings } = await readSettings(db);
        const message = await renderFlowEmail({
          step,
          name: by.name,
          to: by.email,
          from: "",
          siteName: env.APP_NAME,
          origin,
          postalAddress: settings.postalAddress,
          links: null,
        });
        return rendered(message.subject, message.html);
      }
    }
  }

  return { list, preview };
}

export type EmailListService = ReturnType<typeof createEmailList>;
