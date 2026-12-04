/*
 * Overlays for agents (PRD 88, part C): list them, start one from a
 * gallery starter, and change a draft's settings. Each calls the overlays
 * service, so the admin's rules hold: the same validation, admin only, and
 * every write is audited as an agent tool call. Their words and layers are
 * the page tools' (get_page_text, propose_page_edit, save_page_translation),
 * since an overlay is a page. Pausing stays with a person in Admin
 * → Overlays: it changes the live site at once.
 */
import {
  isOverlaySlug,
  overlayCreateSchema,
  overlayDesignSummary,
  overlayGoalLabels,
  overlayHref,
  overlayOpensSummary,
  overlayRate,
  overlaySettingsOf,
  overlaySettingsSchema,
  overlayStarters,
  overlayStatusLabels,
  overlayStatusOf,
  type PageContent,
  pageContentInputSchema,
} from "@repo/contracts";
import { z } from "zod";
import type { Overlays } from "../overlays/service.js";
import type { Pages } from "../pages/service.js";
import { type AgentTool, AgentToolFailure, defineTool } from "./registry.js";

const readOnly = { readOnlyHint: true, destructiveHint: false } as const;
const writes = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
} as const;

/** Settings an agent may not change: Pause and Resume are a person's. */
const personOnly = new Set(["paused", "pausedLinks"]);
/** Every setting's name, from the defaults. */
const settingKeys = new Set(Object.keys(overlaySettingsSchema.parse({})));

const settingsInputSchema = z
  .object({
    pageId: z.string().min(1).max(200).describe("The overlay's id"),
    settings: z
      .record(z.string(), z.unknown())
      .refine((value) => Object.keys(value).length > 0, "Nothing to change")
      .describe(
        "The settings to change, by name, as list_overlays returns them under `settings`. A top-level setting you send replaces it; inside an object (triggers, frequency, pages, audience, teaser, backdrop) only the keys you send change. `paused` and `pausedLinks` are refused: a person pauses an overlay in Admin → Overlays.",
      ),
    baseUpdatedAt: z
      .string()
      .datetime({ offset: true })
      .optional()
      .describe(
        "The draft's updatedAt from list_overlays; when the draft changed since, the call is refused with CONFLICT",
      ),
  })
  .strict();

const createInputSchema = z
  .object({
    starter: z
      .enum(overlayStarters)
      .describe(
        "The gallery starter, like newsletter, content-upgrade, nps, heard-about, page-helpful, limited-offer, new-feature, refer-friend, free-delivery or first-order, or a blank of a kind (blank-modal, blank-drawer, blank-banner, blank-fullscreen, blank-corner, blank-inline). Words in braces in its copy, like {date}, are for you to fill in before it goes live; first-order's {code} and {discount} come from the code a person chooses for its Discount code block in the editor",
      ),
    title: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .optional()
      .describe(
        "Its name in the admin; without one it takes the starter's, numbered when that's taken",
      ),
    formId: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .describe(
        "For a starter with a form: the form it shows (list_forms). Without one, a draft form is made for it.",
      ),
  })
  .strict();

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

/** The overlay tools, appended to the starting tools. */
export function overlayTools({
  overlays,
  pages,
}: {
  overlays?: Overlays;
  pages: Pick<Pages, "get" | "update">;
}): AgentTool[] {
  const service = () => {
    if (!overlays)
      throw new AgentToolFailure(
        "TOOL_ERROR",
        "Overlays aren't available here",
        503,
      );
    return overlays;
  };
  const entry = (
    overlay: Awaited<ReturnType<Overlays["list"]>>[number],
    priority: number,
  ) => {
    const status = overlayStatusOf(overlay);
    return {
      id: overlay.id,
      title: overlay.title,
      name: overlay.name,
      link: overlayHref(overlay.name),
      status,
      statusLabel: overlayStatusLabels[status],
      goal: overlayGoalLabels[overlay.goal],
      priority,
      summary: overlay.settings
        ? `${overlayDesignSummary(overlay.settings)}. ${overlayOpensSummary(overlay.settings)}.`
        : "Its settings are broken: open it in the editor",
      hasUnpublishedChanges: overlay.hasUnpublishedChanges,
      scheduledAt: overlay.scheduledAt,
      updatedAt: overlay.updatedAt,
      lastSevenDays: {
        shows: overlay.week.shows,
        conversions: overlay.week.conversions,
        rate: overlayRate(overlay.week.shows, overlay.week.conversions),
      },
      settings: overlay.settings,
      editor: `/admin/pages/${encodeURIComponent(overlay.id)}/edit`,
      results: `/admin/overlays/${encodeURIComponent(overlay.id)}`,
    };
  };

  return [
    defineTool({
      name: "list_overlays",
      title: "List overlays",
      description:
        "Lists the site's overlays (modals, slide-ins, banners, full-screen and corner pop-ups) in priority order, highest first: each one's id, name, link (`#overlay-<name>` opens it from any page), status (Live, Draft, Scheduled or Paused), goal, a plain summary of how it looks and what opens it, its last 7 days' shows, conversions and rate, and its settings and updatedAt for update_overlay_settings. Read and change its words with get_page_text and propose_page_edit, and translate it with save_page_translation, by its id.",
      audience: "admin",
      input: z.object({}).strict(),
      annotations: readOnly,
      demo: "content",
      async handler() {
        const list = await service().list();
        return {
          overlays: list.map((overlay, index) => entry(overlay, index + 1)),
        };
      },
    }),
    defineTool({
      name: "create_overlay",
      title: "Create an overlay",
      description:
        "Starts a new draft overlay from a gallery starter, with the starter's layers, look and settings. It's never published and opens nothing on the site until a person reviews and publishes it in the editor. Change its settings with update_overlay_settings and its words with propose_page_edit.",
      audience: "admin",
      input: createInputSchema,
      annotations: writes,
      async handler(input, { session, auditAlso }) {
        // As the route does: a draft form made for it is in the form's own
        // history, and the page says an agent drafted it.
        const overlay = await service().create(
          session.user.id,
          overlayCreateSchema.parse(input),
          {
            byAgent: true,
            madeForm: (form) =>
              auditAlso({
                action: "form.created",
                targetType: "form",
                targetId: form.id,
                targetLabel: form.name,
                details: { name: form.name, for: "overlay" },
              }),
          },
        );
        return {
          overlay: entry(overlay, 0),
          message: `Made "${overlay.title}" as a draft. A person reviews and publishes it in the editor.`,
        };
      },
    }),
    defineTool({
      name: "update_overlay_settings",
      title: "Update an overlay's settings",
      description:
        "Changes a draft overlay's settings: its kind, position and size, what opens it, who sees it, how often, how it closes, its teaser and the rest, checked as the editor checks them. Only the draft changes: visitors see it once a person publishes it. Refused with CONFLICT when the draft changed since your baseUpdatedAt.",
      audience: "admin",
      input: settingsInputSchema,
      annotations: writes,
      async handler(input, { session }) {
        const page = await pages.get(input.pageId).catch(() => null);
        if (!page || !isOverlaySlug(page.slug))
          throw new AgentToolFailure(
            "NOT_FOUND",
            "There's no overlay with that id. Find one with list_overlays.",
            404,
          );
        const refused = Object.keys(input.settings).filter((key) =>
          personOnly.has(key),
        );
        if (refused.length)
          throw new AgentToolFailure(
            "INVALID_INPUT",
            "Pausing changes the live site at once, so a person pauses and resumes an overlay in Admin → Overlays",
            400,
          );
        const unknown = Object.keys(input.settings).filter(
          (key) => !settingKeys.has(key),
        );
        if (unknown.length)
          throw new AgentToolFailure(
            "INVALID_INPUT",
            `An overlay has no setting ${unknown.map((key) => `"${key}"`).join(", ")}. Use the names list_overlays returns under settings.`,
            400,
          );
        const current = overlaySettingsOf(page.content);
        if (!current)
          throw new AgentToolFailure(
            "INVALID_INPUT",
            "This overlay's settings are broken. A person opens it in the editor to fix them.",
            400,
          );
        const merged: Record<string, unknown> = { ...current };
        for (const [key, value] of Object.entries(input.settings)) {
          const before = merged[key];
          merged[key] =
            isObject(before) && isObject(value)
              ? { ...before, ...value }
              : value;
        }
        const parsed = overlaySettingsSchema.safeParse(merged);
        if (!parsed.success) {
          const issue = parsed.error.issues[0];
          throw new AgentToolFailure(
            "INVALID_INPUT",
            `${issue?.path.length ? `${issue.path.join(".")}: ` : ""}${issue?.message ?? "Those settings aren't valid"}`,
            400,
          );
        }
        const content = page.content as PageContent;
        const root = content.ROOT as { props?: Record<string, unknown> };
        // The live paused state is the person's; it's kept on save too.
        const next = pageContentInputSchema.safeParse({
          ...content,
          ROOT: {
            ...root,
            props: {
              ...root.props,
              overlay: {
                ...parsed.data,
                paused: current.paused,
                pausedLinks: current.pausedLinks,
              },
            },
          },
        });
        // Its blocks are saved again with the settings: one the site would
        // refuse now (a link saved before the check) is fixed first.
        if (!next.success)
          throw new AgentToolFailure(
            "INVALID_INPUT",
            next.error.issues[0]?.message ?? "The overlay can't be saved",
            400,
          );
        const saved = await pages.update(session.user.id, page.id, {
          content: next.data,
          baseUpdatedAt: input.baseUpdatedAt,
        });
        const overlay = await service().summary(saved.id);
        return {
          overlay: entry(overlay, 0),
          message: `Saved "${overlay.title}"'s settings to its draft. A person publishes it for visitors to see.`,
        };
      },
    }),
  ];
}
