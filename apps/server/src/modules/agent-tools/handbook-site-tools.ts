import {
  docPath,
  docsCoverageKindInfo,
  docsCoverageToolInputSchema,
  docsCoversField,
  handbookSearchQuerySchema,
  handbookSlugSchema,
  pagePath,
  siteAuditExcerpt,
  siteAuditLimits,
  siteModeCopy,
  siteModePhrase,
  siteStatusInputSchema,
  siteTimeLabel,
} from "@repo/contracts";
import { z } from "zod";
import type { Automations } from "../automations/service.js";
import type { DocsCoverageService } from "../docs/coverage.js";
import type { Handbook } from "../handbook/service.js";
import type { SiteStatusService } from "../site-status/service.js";
import {
  type AgentTool,
  AgentToolFailure,
  defineTool,
  noInput,
} from "./registry.js";

const readOnly = { readOnlyHint: true, destructiveHint: false } as const;
const writes = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
} as const;

/** Site audit, site status (coming soon / maintenance), handbook, and docs coverage tools. */
export function handbookSiteTools(services: {
  automations?: Pick<Automations, "latestAudit">;
  siteStatus?: Pick<SiteStatusService, "admin" | "set" | "record">;
  handbook?: Handbook;
  docsCoverage?: Pick<DocsCoverageService, "report">;
}): AgentTool[] {
  const siteStatus = () => {
    if (!services.siteStatus)
      throw new AgentToolFailure(
        "TOOL_ERROR",
        "The site's status isn't loaded on this server",
        503,
      );
    return services.siteStatus;
  };
  const statusAnswer = (
    state: Awaited<ReturnType<SiteStatusService["admin"]>>,
  ) => ({
    mode: state.mode,
    name: siteModeCopy[state.mode].name,
    launchAt: state.launchAt,
    launchLabel: state.launchAt
      ? siteTimeLabel(state.launchAt, state.timeZone)
      : null,
    backBy: state.backBy,
    backByLabel: state.backBy
      ? siteTimeLabel(state.backBy, state.timeZone)
      : null,
    timeZone: state.timeZone,
    changedAt: state.changedAt,
    changedBy: state.changedBy,
    settings: "/admin/site/status",
    editors: {
      comingSoon: state.pages.comingSoon
        ? `/admin/pages/${encodeURIComponent(state.pages.comingSoon)}/edit`
        : null,
      maintenance: state.pages.maintenance
        ? `/admin/pages/${encodeURIComponent(state.pages.maintenance)}/edit`
        : null,
    },
    open: state.open.map((page) => ({
      title: page.title,
      path: pagePath(page.slug),
      legal: page.legal,
    })),
  });
  const handbook = () => {
    if (!services.handbook)
      throw new AgentToolFailure(
        "TOOL_ERROR",
        "The handbook isn't loaded on this server",
        503,
      );
    return services.handbook;
  };

  return [
    // The site audit (PRD 82, part B): what an admin's last audit found, for
    // proposing fixes with the page tools. The server calls no model.
    defineTool({
      name: "get_site_audit",
      title: "Get the site audit",
      description:
        "Returns the latest site audit from Admin → Automations: when it ran, its counts (broken links on the site and to other sites, links to other sites that couldn't be reached, images without alt text, meta descriptions missing or too long, slow pages from real visitors, pages to refresh), its first problems grouped by page, most first (at most 25 pages and 150 problems; `more` and `pagesLeftOut` count the rest, and the counts cover everything) (each a plain sentence with the block's layer name and a few words of its text, the link or image address, and the page's editor path), and the published pages nobody has changed in staleDays. Read-only: it runs nothing; an admin runs the audit in Admin → Automations. Use it with get_page_text and propose_page_edit to propose fixes, a description or a link's label, and fix any typos you spot while reading the page; propose_page_edit changes text only, so name broken links and images for an admin to fix in the editor, and write alt text for library images with set_media_alt. A link to another site that couldn't be reached may be that site's bad day: name it for an admin to check rather than proposing to remove it. audit is null before the first audit; running is true while one runs.",
      audience: "admin",
      input: noInput,
      annotations: readOnly,
      demo: "content",
      async handler() {
        if (!services.automations)
          throw new AgentToolFailure(
            "TOOL_ERROR",
            "Automations aren't loaded on this server",
            503,
          );
        const state = await services.automations.latestAudit();
        return {
          // The first pages and problems; the counts cover everything.
          audit: state.audit
            ? siteAuditExcerpt(state.audit, {
                pages: siteAuditLimits.agentPages,
                issues: siteAuditLimits.agentIssues,
                stale: siteAuditLimits.agentStale,
              })
            : null,
          running: state.running !== null,
          failed: state.failed,
        };
      },
    }),

    // Coming soon and maintenance mode (PRD 92). Switching the status takes
    // the whole site down or up, so an agent does it only when asked.
    defineTool({
      name: "get_site_status",
      title: "Get the site's status",
      description: `Returns the site's status: live (everyone sees the site), coming-soon (visitors see the coming soon page with a waitlist; launchAt, when set, takes the site live by itself) or maintenance (visitors see the maintenance page with a 503; backBy is when they're told it's back). Also who changed it and when, the editor paths of the two system pages, and the pages that stay open whatever the status (legal pages, and pages an admin kept open). Times are ISO, with a label in the site's time zone (Site settings).`,
      audience: "admin",
      input: noInput,
      annotations: readOnly,
      demo: "content",
      async handler() {
        const state = await siteStatus().admin();
        return statusAnswer(state);
      },
    }),
    defineTool({
      name: "set_site_status",
      title: "Set the site's status",
      description: `Switches the whole site to live, coming-soon or maintenance. Only when an admin asks for it in so many words: coming-soon and maintenance hide the site from every visitor (signed-in admins still see it). launchAt (coming-soon only) takes the site live by itself at that time; backBy (maintenance only) is shown to visitors and sent as Retry-After. Times are ISO with an offset, in the future and within a year. Owners and admins only; recorded in the audit log.`,
      audience: "admin",
      input: siteStatusInputSchema,
      annotations: { ...writes, destructiveHint: true, idempotentHint: true },
      async handler(input, { session }) {
        const service = siteStatus();
        const change = await service.set(session.user.id, input);
        await service.record(
          { id: session.user.id, email: session.user.email },
          change,
          { source: "agent" },
        );
        const state = await service.admin();
        return {
          ...statusAnswer(state),
          message:
            change.to.mode === "live"
              ? "The site is live. Everyone sees it."
              : `The site is in ${siteModePhrase(change.to.mode)}. Visitors see the ${siteModeCopy[change.to.mode].name.toLowerCase()} page; signed-in admins still see the site.`,
        };
      },
    }),

    // The handbook: how every part of the product works and how to change it.
    defineTool({
      name: "list_handbook_pages",
      title: "List handbook pages",
      description:
        "Lists the handbook's pages: how each part of this product works, where it lives in the code, how to change it and the rules not to break. Read a page with read_handbook_page.",
      audience: "admin",
      input: noInput,
      annotations: readOnly,
      demo: "content",
      async handler() {
        const pages = await handbook().list();
        return {
          pages: pages.map(({ slug, title, summary, area }) => ({
            slug,
            title,
            summary,
            area,
          })),
        };
      },
    }),
    defineTool({
      name: "read_handbook_page",
      title: "Read a handbook page",
      description:
        "Returns one handbook page as Markdown, by its slug from list_handbook_pages. The page 'reference' lists every API route, environment variable and page block.",
      audience: "admin",
      input: z
        .object({
          slug: handbookSlugSchema.describe("The page's slug, e.g. billing"),
        })
        .strict(),
      annotations: readOnly,
      demo: "content",
      async handler(input) {
        const page = await handbook().page(input.slug);
        if (!page)
          throw new AgentToolFailure(
            "NOT_FOUND",
            `There's no handbook page called ${input.slug}`,
            404,
          );
        return {
          slug: page.slug,
          title: page.title,
          source: page.source,
          markdown: page.markdown,
        };
      },
    }),
    defineTool({
      name: "search_handbook",
      title: "Search the handbook",
      description:
        "Finds handbook pages that mention a word or phrase, with the nearest heading and the matching line.",
      audience: "admin",
      input: handbookSearchQuerySchema.strict(),
      annotations: readOnly,
      demo: "content",
      async handler(input) {
        return { results: await handbook().search(input.q) };
      },
    }),
    // The public docs' coverage (PRD 117).
    defineTool({
      name: "docs_coverage",
      title: "Docs coverage",
      description:
        "Lists what the public docs (docs/public in the repo) don't cover yet, by kind: features, app and admin screens, settings, agent tools, API areas and server environment variables, each as covered of total with the uncovered items' keys. Also lists the stale docs: those whose source files changed on main after the doc itself, with each change's date, commit line and files. Pick docs work from it: the largest gap or the stalest doc. A doc declares what it covers with `covers-<kind>` lines in its frontmatter.",
      audience: "admin",
      input: docsCoverageToolInputSchema,
      annotations: readOnly,
      demo: "content",
      async handler(input) {
        if (!services.docsCoverage)
          throw new AgentToolFailure(
            "TOOL_ERROR",
            "The docs aren't loaded on this server",
            503,
          );
        const report = await services.docsCoverage.report();
        const limit = input.limit ?? 50;
        return {
          pages: report.pages,
          updatedAt: report.updatedAt,
          staleAsOf: report.staleAsOf,
          kinds: report.kinds
            .filter((each) => !input.kind || each.kind === input.kind)
            .map((each) => ({
              kind: each.kind,
              label: docsCoverageKindInfo[each.kind].label,
              frontmatter: docsCoversField(each.kind),
              covered: each.covered,
              total: each.total,
              uncovered: each.uncovered.slice(0, limit),
              more: Math.max(0, each.uncovered.length - limit),
            })),
          stale: report.stale.map((page) => ({
            ...page,
            path: docPath(page.slug),
          })),
          problems: report.problems,
          undeclared: report.undeclared,
        };
      },
    }),
  ];
}
