/*
 * Members-only content for agents (PRD 94): list the paywalls and what's
 * locked, read Admin → Paywalls' overview, and set who can see a page or an
 * answer and how many free reads visitors get. The writes change the live
 * site at once, as the admin screens do, so like every write tool they're
 * off until an admin turns them on in Admin → Agent tools; each call is
 * audited as the screen's change is (page.access_changed,
 * answer.access_changed, paywall.meter_changed). A paywall's design is an
 * overlay's: its words are the page tools' (get_page_text,
 * propose_page_edit).
 */
import {
  accessRuleKind,
  accessRuleKindLabels,
  answerAccessSchema,
  meterResetWords,
  meterSettingsSchema,
  opensAtWords,
  pageAccessSchema,
  paywallDisplayLabels,
  ruleSentence,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { Paywalls } from "../paywalls/service.js";
import { type AgentTool, AgentToolFailure, defineTool } from "./registry.js";

const readOnly = { readOnlyHint: true, destructiveHint: false } as const;
// Locking a page hides it from visitors at once; Everyone opens it again.
const changesAccess = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: true,
} as const;

const setInputSchema = z
  .object({
    pageId: z
      .string()
      .min(1)
      .max(200)
      .describe("The page's id, from list_pages or list_locked_pages"),
    access: pageAccessSchema
      .nullable()
      .describe(
        'Who can see it: { "rule": null } for Everyone (stays open in a locked folder); a rule ({ "signedIn": true }, { "paid": true }, { "email": true } for anyone who gives their email, { "plans": ["pro"] }, { "feature": "apiAccess" } or { "products": ["<product id>"] } for people who bought one of them) with "paywall" (a paywall id from list_paywalls, or null for the site\'s default), "visible" (how many of its first sections show above the paywall, 0 to 20), optionally "meter": true (visitors may open it with one of their free reads a month) and "opensAt" (an ISO date and time, with its offset, after which it\'s open to everyone: early access); or null to follow its folder again.',
      ),
  })
  .strict();

const answerInputSchema = z
  .object({
    answerId: z
      .string()
      .min(1)
      .max(200)
      .describe("The answer's id, from list_answers"),
    access: answerAccessSchema
      .nullable()
      .describe(
        'Who can read its full answer (the question and short answer always show): a rule ({ "signedIn": true }, { "paid": true }, { "email": true }, { "plans": ["pro"] }, { "feature": "apiAccess" } or { "products": ["<product id>"] }) with "paywall" (an id from list_paywalls, or null for the default), optionally "meter": true (a free read opens it) and "opensAt" (an ISO date and time with its offset: open to everyone after it); or null to open it to everyone.',
      ),
  })
  .strict();

export function paywallTools({
  paywalls,
}: {
  paywalls?: Paywalls;
}): AgentTool[] {
  const service = () => {
    if (!paywalls)
      throw new AgentToolFailure(
        "TOOL_ERROR",
        "Paywalls aren't available here",
        503,
      );
    return paywalls;
  };
  return [
    defineTool({
      name: "list_paywalls",
      title: "List paywalls",
      description:
        "Lists the site's paywalls: what visitors without access see in place of locked content, designed in Admin → Overlays like any overlay. Each one's id, title, status (draft or published), how it shows (in place, or over the page), whether it's the site's default, and its last 7 days' shows, clicks and subscriptions. Read and change its words with get_page_text and propose_page_edit by its id.",
      audience: "admin",
      input: z.object({}).strict(),
      annotations: readOnly,
      demo: "content",
      async handler() {
        const list = await service().paywalls();
        return {
          paywalls: list.map((paywall) => ({
            ...paywall,
            shows: paywallDisplayLabels[paywall.display],
            editor: `/admin/pages/${encodeURIComponent(paywall.id)}/edit`,
            results: `/admin/overlays/${encodeURIComponent(paywall.id)}`,
          })),
        };
      },
    }),
    defineTool({
      name: "list_locked_pages",
      title: "List locked pages",
      description:
        "Lists every page a lock decides: locked by its own access setting or its folder's (with the rule in words, its paywall, how many sections show above it, whether a free read opens it and when early access ends), or with Locked blocks on its draft. Also the folders that set access and the site's default paywall. Locked answers are in get_paywall_overview.",
      audience: "admin",
      input: z.object({}).strict(),
      annotations: readOnly,
      demo: "content",
      async handler() {
        return service().locked();
      },
    }),
    defineTool({
      name: "set_page_access",
      title: "Set who can see a page",
      description:
        "Sets who can see a page, on the live site at once (not a draft change): Everyone, or signed-in visitors, any paid plan, anyone who gives their email, some plans, a plan feature or people who bought one of the store's products (their ids, from list_products; putting a page on sale by itself is a person's job, in its Access settings, and naming a page's own product here doesn't put it back on sale), with the paywall the rest see and how much of the page shows above it. It can also let visitors open it with a free read a month, and open it to everyone from a moment you give with its offset (early access; get_paywall_overview says the site's time zone). Locked content is cut out on the server for visitors without access, and from search and the llms files. Off until an admin turns it on.",
      audience: "admin",
      input: setInputSchema,
      annotations: changesAccess,
      async handler(input, { session, auditAlso }) {
        try {
          const change = await service().setPageAccess(
            session.user.id,
            input.pageId,
            input.access,
          );
          auditAlso({
            action: "page.access_changed",
            targetType: "page",
            targetId: input.pageId,
            targetLabel: change.slug,
            details: {
              scope: "page",
              slug: change.slug,
              before: change.before,
              after: change.after,
            },
          });
          const rule = change.after?.rule;
          return {
            pageId: input.pageId,
            access: change.after,
            message: !change.after
              ? "It follows its folder's access again."
              : rule
                ? `Locked: ${accessRuleKindLabels[accessRuleKind(rule)]}. ${ruleSentence(rule)}`
                : "Open to everyone, even inside a locked folder.",
          };
        } catch (error) {
          if (error instanceof HTTPException)
            throw new AgentToolFailure(
              error.status === 404 ? "NOT_FOUND" : "INVALID_INPUT",
              error.message,
              error.status === 404 ? 404 : 400,
            );
          throw error;
        }
      },
    }),
    defineTool({
      name: "get_paywall_overview",
      title: "Get the paywalls overview",
      description:
        "Admin → Paywalls in one read: what's locked (pages, folders, Locked sections and answers, with their rules, free reads and early access), the free-reads setting and this month's use, what the paywalls earned over the last 30 days (shows, clicks, subscriptions and new monthly revenue from them, by paywall and by page) and how many addresses were given on paywalls. Counts are real events; an empty list means nothing happened yet.",
      audience: "admin",
      input: z.object({}).strict(),
      annotations: readOnly,
      async handler() {
        const overview = await service().overview();
        return {
          ...overview,
          meter: {
            ...overview.meter,
            message:
              overview.meter.reads === 0
                ? "Free reads are off: locked pages open only by their rule."
                : `Visitors get ${overview.meter.reads} free ${overview.meter.reads === 1 ? "read" : "reads"} a month; ${overview.meter.used} used this month by ${overview.meter.readers} ${overview.meter.readers === 1 ? "reader" : "readers"}. Counts start again on ${meterResetWords(overview.meter.resets, overview.meter.timeZone)} (${overview.meter.timeZone}).`,
          },
          answers: overview.answers.map((answer) => ({
            ...answer,
            earlyAccess: answer.access.opensAt
              ? opensAtWords(answer.access.opensAt, overview.meter.timeZone)
              : null,
          })),
        };
      },
    }),
    defineTool({
      name: "set_answer_access",
      title: "Set who can read an answer",
      description:
        "Locks or opens a published or draft answer's full text, on the live site at once: the question and short answer stay public, the rest shows only to visitors its rule lets in, behind a paywall, and is cut out of search and the llms files for everyone else. The same rules as pages, with free reads and early access. Off until an admin turns it on.",
      audience: "admin",
      input: answerInputSchema,
      annotations: changesAccess,
      async handler(input, { auditAlso }) {
        try {
          const change = await service().setAnswerAccess(
            input.answerId,
            input.access,
          );
          auditAlso({
            action: "answer.access_changed",
            targetType: "answer",
            targetId: input.answerId,
            targetLabel: change.slug,
            details: {
              slug: change.slug,
              before: change.before,
              after: change.after,
            },
          });
          const rule = change.after?.rule;
          return {
            answerId: input.answerId,
            access: change.after,
            message: rule
              ? `Locked: ${accessRuleKindLabels[accessRuleKind(rule)]}. ${ruleSentence(rule)}`
              : "Open to everyone.",
          };
        } catch (error) {
          if (error instanceof HTTPException)
            throw new AgentToolFailure(
              error.status === 404 ? "NOT_FOUND" : "INVALID_INPUT",
              error.message,
              error.status === 404 ? 404 : 400,
            );
          throw error;
        }
      },
    }),
    defineTool({
      name: "set_free_reads",
      title: "Set free reads a month",
      description:
        "Sets how many locked pages and answers a visitor may open free each calendar month (in the site's time zone), counted per account or per browser: 0 to 30, where 0 turns free reads off. Applies only to locks with free reads on (set_page_access, set_answer_access). Off until an admin turns it on.",
      audience: "admin",
      input: meterSettingsSchema,
      annotations: { ...changesAccess, destructiveHint: false },
      async handler(input, { auditAlso }) {
        try {
          const change = await service().setMeter(input);
          auditAlso({
            action: "paywall.meter_changed",
            targetType: null,
            targetId: null,
            details: { before: change.before, after: change.after },
          });
          return {
            ...change.after,
            message:
              change.after.reads === 0
                ? "Free reads are off."
                : `Visitors get ${change.after.reads} free ${change.after.reads === 1 ? "read" : "reads"} a month.`,
          };
        } catch (error) {
          if (error instanceof HTTPException)
            throw new AgentToolFailure("TOOL_ERROR", error.message, 503);
          throw error;
        }
      },
    }),
  ];
}
