/*
 * The newsletter for agents (PRD 100, part A): draft and edit posts, ask
 * for one to go out, and read results and sending health. An agent never
 * sends: schedule_post only puts a time forward, and an admin confirms it
 * in the editor. Each write calls the newsletter's service, so its rules
 * hold (agents edit drafts only; a save from an older copy is refused), and
 * like every write tool it's off until an admin turns it on.
 */
import {
  newsletterLimits,
  opensLabel,
  pollInputSchema,
  postAccessSchema,
  postDeliveries,
  postPath,
  segmentSchema,
  subjectTestSchema,
} from "@repo/contracts";
import { z } from "zod";
import type { Newsletter } from "../newsletter/index.js";
import { type AgentTool, AgentToolFailure, defineTool } from "./registry.js";

const readOnly = { readOnlyHint: true, destructiveHint: false } as const;
const writes = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
} as const;

const postId = z
  .string()
  .min(1)
  .max(200)
  .describe("The post's id, from draft_post or Admin → Newsletter");

const fields = {
  subtitle: z.string().trim().max(newsletterLimits.subtitle).optional(),
  body: z
    .string()
    .max(newsletterLimits.body)
    .optional()
    .describe("Markdown: the post, or the part everyone reads"),
  paidBody: z
    .string()
    .max(newsletterLimits.body)
    .optional()
    .describe(
      "Markdown below the paywall break: only readers who pass `access` get it, on the web and by email. Empty for a post without a break.",
    ),
  access: postAccessSchema
    .nullable()
    .optional()
    .describe(
      'Who reads below the break, e.g. {"rule":{"paid":true},"paywall":null}. Null removes the break.',
    ),
  topicIds: z
    .array(z.string().min(1).max(200))
    .max(newsletterLimits.topics)
    .optional()
    .describe("Topic ids, as the answers library's topics"),
  delivery: z
    .enum(postDeliveries)
    .optional()
    .describe("both (the default), web only, or email only"),
  subject: z.string().trim().max(newsletterLimits.subject).optional(),
  // A subject line test (part B).
  subjectB: z
    .string()
    .trim()
    .max(newsletterLimits.subject)
    .optional()
    .describe("A second subject line, for a subject test"),
  subjectTest: subjectTestSchema
    .nullable()
    .optional()
    .describe(
      'A subject line test, e.g. {"sample":20,"waitHours":4}: each subject goes to half the sample, and after the wait the one with more clicks goes to the rest. Needs subjectB. Null turns it off.',
    ),
  preheader: z.string().trim().max(newsletterLimits.preheader).optional(),
  seoTitle: z.string().trim().max(newsletterLimits.seoTitle).optional(),
  seoDescription: z
    .string()
    .trim()
    .max(newsletterLimits.seoDescription)
    .optional(),
  segment: segmentSchema
    .optional()
    .describe(
      "Who it emails: audience all, free or paid, topics (empty: every subscriber), and segmentId: a saved segment of people from list_segments to narrow it to, or null",
    ),
  poll: pollInputSchema
    .nullable()
    .optional()
    .describe(
      'A poll at the end of what each reader gets, e.g. {"question":"Which next?","answers":[{"label":"Annual plans"},{"label":"Team seats"}]}: 2 to 10 answers, multiple for several each, closesAt (ISO 8601) to stop voting, results "voters" (after they vote) or "admins". Readers vote on the page or with one click in the email. To edit, send each kept answer with its id from the last result, or its votes go. Null removes it.',
    ),
  sources: z
    .array(z.object({ url: z.url().max(2000) }).strict())
    .max(30)
    .default([])
    .describe(
      "Pages elsewhere the post links to. A link off this site that isn't here is refused.",
    ),
};

const draftInputSchema = z
  .object({
    title: z.string().trim().min(1).max(newsletterLimits.title),
    ...fields,
  })
  .strict();
const updateInputSchema = z
  .object({
    postId,
    updatedAt: z
      .string()
      .describe(
        "The updatedAt draft_post or update_post returned; an older copy is refused with CONFLICT",
      ),
    title: z.string().trim().min(1).max(newsletterLimits.title).optional(),
    ...fields,
  })
  .strict();
const scheduleInputSchema = z
  .object({
    postId,
    at: z.iso
      .datetime({ offset: true })
      .describe("When it should go out, in the future (ISO 8601)"),
  })
  .strict();
const resultsInputSchema = z.object({ postId }).strict();

export function newsletterTools({
  newsletter,
  checkLinks,
}: {
  newsletter?: Pick<Newsletter, "posts" | "sending">;
  /** The link guard every draft passes. */
  checkLinks: (texts: string[], sources: { url: string }[]) => Promise<unknown>;
}): AgentTool[] {
  const service = () => {
    if (!newsletter)
      throw new AgentToolFailure(
        "TOOL_ERROR",
        "The newsletter isn't available here",
        503,
      );
    return newsletter;
  };
  const editor = (id: string) => `/admin/newsletter/${encodeURIComponent(id)}`;
  return [
    defineTool({
      name: "draft_post",
      title: "Draft a newsletter post",
      description:
        "Writes a new newsletter post as a draft: title, Markdown body, and optionally a paid part below a paywall break with its lock, a poll, topics, the email's subject (and a second one to test) and preview line, SEO fields and the segment it emails. Never publishes or sends: a person does that in Admin → Newsletter. Links must point to published pages on this site or to a URL in sources; others are refused.",
      audience: "admin",
      input: draftInputSchema,
      annotations: writes,
      async handler(input, { session }) {
        const { title, sources, ...rest } = input;
        await checkLinks([rest.body ?? "", rest.paidBody ?? ""], sources);
        const created = await service().posts.create(
          session.user.id,
          { title },
          { agent: true },
        );
        const post = await service().posts.update(
          session.user.id,
          created.id,
          rest,
          { agent: true },
        );
        return {
          post: {
            id: post.id,
            path: postPath(post.slug),
            status: post.status,
            updatedAt: post.updatedAt,
            poll: post.poll,
          },
          editor: editor(post.id),
          message: `Drafted "${post.title}". Nothing is published or sent until a person does it in Admin → Newsletter.`,
        };
      },
    }),
    defineTool({
      name: "update_post",
      title: "Edit a newsletter draft",
      description:
        "Edits a newsletter post that's still a draft, with the updatedAt draft_post or the last update_post returned. Only the fields sent change. A post that's scheduled, published or archived is a person's to change: refused. Refused with CONFLICT when someone saved it since (a person editing wins).",
      audience: "admin",
      input: updateInputSchema,
      annotations: writes,
      async handler(input, { session }) {
        const { postId: id, updatedAt, sources, ...rest } = input;
        await checkLinks([rest.body ?? "", rest.paidBody ?? ""], sources);
        const post = await service().posts.update(
          session.user.id,
          id,
          { ...rest, baseUpdatedAt: updatedAt },
          { agent: true },
        );
        return {
          post: {
            id: post.id,
            path: postPath(post.slug),
            status: post.status,
            updatedAt: post.updatedAt,
            poll: post.poll,
          },
          editor: editor(post.id),
        };
      },
    }),
    defineTool({
      name: "schedule_post",
      title: "Ask for a newsletter post to go out",
      description:
        "Puts a draft forward to go out at a time in the future. It doesn't schedule or send anything: an admin sees the request in Admin → Newsletter and confirms it (or picks another time), after the pre-send check and a test send.",
      audience: "admin",
      input: scheduleInputSchema,
      annotations: writes,
      async handler(input, { session, auditAlso }) {
        const post = await service().posts.requestSchedule(
          session.user.id,
          input.postId,
          input.at,
        );
        auditAlso({
          action: "newsletter.schedule_requested",
          targetType: "newsletter_post",
          targetId: post.id,
          targetLabel: post.title,
          details: { at: input.at },
        });
        return {
          post: { id: post.id, status: post.status },
          scheduleRequest: post.scheduleRequest,
          editor: editor(post.id),
          message:
            "Asked for it to go out then. An admin confirms it in the editor; until then nothing is scheduled.",
        };
      },
    }),
    defineTool({
      name: "post_results",
      title: "Read a newsletter post's results",
      description: `What a post's send did: delivered, bounces, complaints and their rate, unsubscribes, ${opensLabel.toLowerCase()} with machine opens counted apart, clicks per link with scanners left out, subscribers it brought, a subject test's two subjects and winner, the revenue its readers brought (visits, sign-ups, plans and orders, first and last touch), and its poll's votes per answer, on the site and from the email. Opens are inflated by Apple Mail's privacy proxy: judge a post by its clicks.`,
      audience: "admin",
      input: resultsInputSchema,
      annotations: readOnly,
      async handler(input) {
        const results = await service().sending.results(input.postId);
        return {
          ...results,
          opensNote:
            "Opens include Apple Mail privacy opens and scanners; machine counts the ones that look automatic. Use clicks to compare posts.",
        };
      },
    }),
    defineTool({
      name: "newsletter_health",
      title: "Check the newsletter's sending health",
      description:
        "Whether the newsletter can send, and how its sending is doing: the provider, the sending domain's SPF, DKIM, DMARC and return path records (with what to add), why sending is blocked if it is, the warm-up's daily cap, sends, bounces and the complaint rate over 30 days against the 0.1% target and 0.3% ceiling, any pause, and suppressed addresses by reason.",
      audience: "admin",
      input: z.object({}).strict(),
      annotations: readOnly,
      async handler() {
        const overview = await service().sending.overview();
        return {
          provider: overview.provider,
          blocked: overview.blocked,
          domain: overview.settings.domain,
          records: overview.dns?.records.map((record) => ({
            label: record.label,
            type: record.type,
            name: record.name,
            value: record.value,
            status: record.status,
            required: record.required,
            note: record.note,
          })),
          checkedAt: overview.dns?.checkedAt ?? null,
          warmup: overview.warmup,
          health: overview.health,
          suppressions: overview.suppressions,
        };
      },
    }),
  ];
}
