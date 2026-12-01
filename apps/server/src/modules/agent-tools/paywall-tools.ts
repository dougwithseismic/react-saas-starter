/*
 * Members-only content for agents (PRD 94): list the paywalls and what's
 * locked, and set who can see a page. The write changes the live site at
 * once, as Page settings → Access does, so like every write tool it's off
 * until an admin turns it on in Admin → Agent tools; each call is audited
 * as page.access_changed too. A paywall's design is an overlay's: its words
 * are the page tools' (get_page_text, propose_page_edit).
 */
import {
  accessRuleKind,
  accessRuleKindLabels,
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
        'Who can see it: { "rule": null } for Everyone (stays open in a locked folder); a rule ({ "signedIn": true }, { "paid": true }, { "plans": ["pro"] } or { "feature": "apiAccess" }) with "paywall" (a paywall id from list_paywalls, or null for the site\'s default) and "visible" (how many of its first sections show above the paywall, 0 to 20); or null to follow its folder again.',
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
        "Lists every page a lock decides: locked by its own access setting or its folder's (with the rule in words, its paywall and how many sections show above it), or with Locked blocks on its draft. Also the folders that set access and the site's default paywall.",
      audience: "admin",
      input: z.object({}).strict(),
      annotations: readOnly,
      async handler() {
        return service().locked();
      },
    }),
    defineTool({
      name: "set_page_access",
      title: "Set who can see a page",
      description:
        "Sets who can see a page, on the live site at once (not a draft change): Everyone, or signed-in visitors, any paid plan, some plans or a plan feature, with the paywall the rest see and how much of the page shows above it. Locked content is cut out on the server for visitors without access, and from search and the llms files. Off until an admin turns it on.",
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
  ];
}
