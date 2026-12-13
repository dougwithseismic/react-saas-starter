import {
  type AnalyticsWindow,
  type AutomationRecipe,
  adminApiKeyListSchema,
  adminLiveSchema,
  adminOrganisationListSchema,
  adminOverviewSchema,
  adminPaymentProvidersOverviewSchema,
  adminPlatformOverviewSchema,
  adminProfileSchema,
  adminRetentionReportSchema,
  adminSubscriptionListSchema,
  adminUserDetailSchema,
  adminUserListSchema,
  alertSettingsSchema,
  appJobListSchema,
  auditListSchema,
  automationListSchema,
  automationRunListSchema,
  backgroundWorkerListSchema,
  developersOverviewSchema,
  docsCoverageSchema,
  type HookRunQuery,
  handbookListSchema,
  handbookPageSchema,
  handbookSearchSchema,
  hookRunDetailSchema,
  hookRunListSchema,
  isEmailKey,
  type JobRunQuery,
  jobRunListSchema,
  liveLimits,
  type OutboxQuery,
  outboxEventDetailSchema,
  outboxEventListSchema,
  overlayLinkersSchema,
  overlayListSchema,
  overlayResultsSchema,
  overlayRulesSchema,
  pageEditListSchema,
  pageListSchema,
  pagePreviewLinkListSchema,
  pageRedirectListSchema,
  pageRuleListSchema,
  pageSchedulesSchema,
  pageSchema,
  pageTemplateListSchema,
  pageTranslationListSchema,
  pageTranslationSchema,
  pageVersionListSchema,
  pageVersionSchema,
  setupChecklistSchema,
  siteAuditStateSchema,
  siteCodeSchema,
  siteConsentSchema,
  siteCountrySchema,
  siteFileListSchema,
  siteHeadersSchema,
  siteLanguagesSchema,
  siteRedirectListSchema,
  siteSettingsSchema,
  webhookDeliveryListSchema,
  webhookEndpointListSchema,
  weeklyReportSchema,
} from "@repo/contracts";
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { adminKey } from "./key";
import type { AuditSearch } from "./search";

export { adminKey };

const pageSize = 50;

function listPath(path: string, search: { q?: string; page?: number }) {
  const params = new URLSearchParams({ pageSize: String(pageSize) });
  if (search.q) params.set("q", search.q);
  if (search.page) params.set("page", String(search.page));
  return `${path}?${params}`;
}

export const overviewOptions = queryOptions({
  queryKey: [...adminKey, "overview"],
  queryFn: ({ signal }) =>
    api("/api/admin/overview", adminOverviewSchema, signal),
});

// Who's on the site now (PRD 141): Admin → Live asks every 10 seconds, the
// Right now strip on Overview every 30 (it passes its own interval).
export const liveOptions = queryOptions({
  queryKey: [...adminKey, "live"],
  queryFn: ({ signal }) => api("/api/admin/live", adminLiveSchema, signal),
  refetchInterval: liveLimits.refreshMs,
});

export const usersOptions = (search: { q?: string; page?: number }) =>
  queryOptions({
    queryKey: [...adminKey, "users", search.q ?? "", search.page ?? 1],
    queryFn: ({ signal }) =>
      api(listPath("/api/admin/users", search), adminUserListSchema, signal),
    placeholderData: (previous) => previous,
  });

export const userOptions = (id: string) =>
  queryOptions({
    queryKey: [...adminKey, "user", id],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/users/${encodeURIComponent(id)}`,
        adminUserDetailSchema,
        signal,
      ),
  });

/** A member's profile in Admin → Users (PRD 101, part A2). */
export const userProfilePath = (id: string) =>
  `/api/admin/members/profiles/${encodeURIComponent(id)}`;
export const userProfileOptions = (id: string) =>
  queryOptions({
    queryKey: [...adminKey, "user", id, "profile"],
    queryFn: ({ signal }) =>
      api(userProfilePath(id), adminProfileSchema, signal),
  });

/** Admin → Setup (PRD 47): what's set up and what's left. */
export const setupOptions = queryOptions({
  queryKey: [...adminKey, "setup"],
  queryFn: ({ signal }) =>
    api("/api/admin/setup", setupChecklistSchema, signal),
});

export const alertsOptions = queryOptions({
  queryKey: [...adminKey, "alerts"],
  queryFn: ({ signal }) =>
    api("/api/admin/alerts", alertSettingsSchema, signal),
});

/** Admin → Automations (PRD 82): the recipes and what channels can use. */
export const automationsOptions = queryOptions({
  queryKey: [...adminKey, "automations"],
  queryFn: ({ signal }) =>
    api("/api/admin/automations", automationListSchema, signal),
});

export const automationRunsOptions = (
  recipe: AutomationRecipe,
  limit: number,
) =>
  queryOptions({
    queryKey: [...adminKey, "automations", recipe, "runs", limit],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/automations/${recipe}/runs?limit=${limit}`,
        automationRunListSchema,
        signal,
      ),
  });

export const weeklyPreviewOptions = queryOptions({
  queryKey: [...adminKey, "automations", "weekly-report", "preview"],
  queryFn: ({ signal }) =>
    api(
      "/api/admin/automations/weekly-report/preview",
      weeklyReportSchema,
      signal,
    ),
});

/**
 * The site audit (PRD 82, part B): the latest findings, and while an audit
 * runs, its progress, polled each second until it's done.
 */
export const siteAuditOptions = queryOptions({
  queryKey: [...adminKey, "automations", "site-audit", "latest"],
  queryFn: ({ signal }) =>
    api(
      "/api/admin/automations/site-audit/latest",
      siteAuditStateSchema,
      signal,
    ),
  refetchInterval: (query) => (query.state.data?.running ? 1000 : false),
});

/** Admin → Integrations (PRD 67): webhook endpoints, never their secrets. */
export const webhooksOptions = queryOptions({
  queryKey: [...adminKey, "webhooks"],
  queryFn: ({ signal }) =>
    api("/api/admin/webhooks", webhookEndpointListSchema, signal),
});

export const webhookDeliveriesOptions = (endpointId: string) =>
  queryOptions({
    queryKey: [...adminKey, "webhooks", endpointId, "deliveries"],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/webhooks/${encodeURIComponent(endpointId)}/deliveries`,
        webhookDeliveryListSchema,
        signal,
      ),
  });

/**
 * Admin → Developers (PRD 105): the hooks in code by event, and the guards.
 * Runs refresh while one is going, so a retry or test settles on screen.
 */
export const retentionReportOptions = queryOptions({
  queryKey: [...adminKey, "subscriptions", "retention"],
  queryFn: ({ signal }) =>
    api(
      "/api/admin/subscriptions/retention",
      adminRetentionReportSchema,
      signal,
    ),
});

export const paymentProvidersOptions = queryOptions({
  queryKey: [...adminKey, "subscriptions", "providers"],
  queryFn: ({ signal }) =>
    api(
      "/api/admin/subscriptions/providers",
      adminPaymentProvidersOverviewSchema,
      signal,
    ),
});

export const workersOptions = queryOptions({
  queryKey: [...adminKey, "developers", "workers"],
  queryFn: ({ signal }) =>
    api("/api/admin/developers/workers", backgroundWorkerListSchema, signal),
  refetchInterval: 15_000,
});

export const adminApiKeysOptions = queryOptions({
  queryKey: [...adminKey, "developers", "api-keys"],
  queryFn: ({ signal }) =>
    api("/api/admin/api-keys", adminApiKeyListSchema, signal),
});

export const developersOptions = queryOptions({
  queryKey: [...adminKey, "developers"],
  queryFn: ({ signal }) =>
    api("/api/admin/developers/hooks", developersOverviewSchema, signal),
});

export const hookRunsOptions = (query: HookRunQuery) =>
  queryOptions({
    queryKey: [...adminKey, "developers", "runs", query],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(query))
        if (value) params.set(key, value);
      return api(
        `/api/admin/developers/runs${params.size ? `?${params}` : ""}`,
        hookRunListSchema,
        signal,
      );
    },
    placeholderData: keepPreviousData,
    refetchInterval: (state) =>
      state.state.data?.runs.some((run) => run.running) ? 2000 : false,
  });

export const hookRunOptions = (runId: string) =>
  queryOptions({
    queryKey: [...adminKey, "developers", "run", runId],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/developers/runs/${encodeURIComponent(runId)}`,
        hookRunDetailSchema,
        signal,
      ),
    refetchInterval: (state) => (state.state.data?.running ? 1000 : false),
  });

const queryString = (query: Record<string, string | undefined>) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query))
    if (value) params.set(key, value);
  return params.size ? `?${params}` : "";
};

/**
 * Admin → Developers, part B: the scheduled jobs in code, refreshed while
 * one is running so Run now settles on screen.
 */
export const jobsOptions = queryOptions({
  queryKey: [...adminKey, "developers", "jobs"],
  queryFn: ({ signal }) =>
    api("/api/admin/developers/jobs", appJobListSchema, signal),
  refetchInterval: (state) =>
    state.state.data?.jobs.some((job) => job.running) ? 2000 : false,
});

export const jobRunsOptions = (query: JobRunQuery) =>
  queryOptions({
    queryKey: [...adminKey, "developers", "job-runs", query],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/developers/jobs/runs${queryString(query)}`,
        jobRunListSchema,
        signal,
      ),
    placeholderData: keepPreviousData,
    refetchInterval: (state) =>
      state.state.data?.runs.some((run) => run.status === "running")
        ? 2000
        : false,
  });

/**
 * The delivery log (PRD 105, part B2): the latest events, read or not,
 * with what their hooks, webhooks and automations did.
 */
export const outboxOptions = (query: OutboxQuery) =>
  queryOptions({
    queryKey: [...adminKey, "developers", "outbox", query],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/developers/events${queryString(query)}`,
        outboxEventListSchema,
        signal,
      ),
    placeholderData: keepPreviousData,
  });

/**
 * One event in the delivery log, with every attempt and what Replay would
 * do now; it polls while anything on it is still waiting or retrying.
 */
export const outboxEventOptions = (eventId: string) =>
  queryOptions({
    queryKey: [...adminKey, "developers", "outbox", "event", eventId],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/developers/events/${encodeURIComponent(eventId)}`,
        outboxEventDetailSchema,
        signal,
      ),
    refetchInterval: (state) =>
      state.state.data &&
      (state.state.data.runs.pending || state.state.data.deliveries.pending)
        ? 2000
        : false,
  });

/** Audiences shown a variant instead of a page (PRD 49). */
export const pageRulesOptions = (pageId: string) =>
  queryOptions({
    queryKey: [...adminKey, "page-rules", pageId],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/page-rules?pageId=${encodeURIComponent(pageId)}`,
        pageRuleListSchema,
        signal,
      ),
  });

export const auditOptions = (search: Omit<AuditSearch, "selected">) =>
  queryOptions({
    queryKey: [...adminKey, "audit", search],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ pageSize: String(pageSize) });
      for (const [key, value] of Object.entries(search))
        if (value !== undefined) params.set(key, String(value));
      return api(`/api/admin/audit?${params}`, auditListSchema, signal);
    },
    placeholderData: (previous) => previous,
  });

export const organisationsOptions = (search: { q?: string; page?: number }) =>
  queryOptions({
    queryKey: [...adminKey, "organisations", search.q ?? "", search.page ?? 1],
    queryFn: ({ signal }) =>
      api(
        listPath("/api/admin/organisations", search),
        adminOrganisationListSchema,
        signal,
      ),
    placeholderData: (previous) => previous,
  });

export const subscriptionsOptions = (search: { q?: string; page?: number }) =>
  queryOptions({
    queryKey: [...adminKey, "subscriptions", search.q ?? "", search.page ?? 1],
    queryFn: ({ signal }) =>
      api(
        listPath("/api/admin/subscriptions", search),
        adminSubscriptionListSchema,
        signal,
      ),
    placeholderData: (previous) => previous,
  });

export const pagesKey = [...adminKey, "pages"] as const;
export const pagesOptions = queryOptions({
  queryKey: pagesKey,
  queryFn: ({ signal }) => api("/api/admin/pages", pageListSchema, signal),
});

export const pageOptions = (id: string) =>
  queryOptions({
    queryKey: [...pagesKey, id],
    queryFn: ({ signal }) =>
      api(`/api/admin/pages/${encodeURIComponent(id)}`, pageSchema, signal),
  });

/** A page's versions, newest first, without content (PRD 81, part A). */
export const pageVersionsPath = (pageId: string) =>
  `/api/admin/pages/${encodeURIComponent(pageId)}/versions`;
export const pageVersionsOptions = (pageId: string) =>
  queryOptions({
    queryKey: [...pagesKey, pageId, "versions"],
    queryFn: ({ signal }) =>
      api(pageVersionsPath(pageId), pageVersionListSchema, signal),
  });
/**
 * One version with its content, loaded as it's opened. Kept apart from the
 * pages' keys: what a version holds never changes, so refreshing the pages
 * (as a publish does) leaves it be.
 */
export const pageVersionOptions = (pageId: string, versionId: string) =>
  queryOptions({
    queryKey: ["page-versions", pageId, versionId],
    queryFn: ({ signal }) =>
      api(
        `${pageVersionsPath(pageId)}/${encodeURIComponent(versionId)}`,
        pageVersionSchema,
        signal,
      ),
    staleTime: Number.POSITIVE_INFINITY,
  });
/** A page's live preview links (PRD 81, part B), newest first. */
/** A page's, or an email's by its key (PRD 146, part C). */
export const previewLinksPath = (pageId: string) =>
  `/api/admin/${isEmailKey(pageId) ? "emails" : "pages"}/${encodeURIComponent(pageId)}/preview-links`;
export const previewLinksOptions = (pageId: string) =>
  queryOptions({
    queryKey: [...pagesKey, pageId, "preview-links"],
    queryFn: ({ signal }) =>
      api(previewLinksPath(pageId), pagePreviewLinkListSchema, signal),
  });
/** A page's scheduled publish and unpublish (PRD 81, part B). */
export const pageSchedulePath = (pageId: string) =>
  `/api/admin/pages/${encodeURIComponent(pageId)}/schedule`;
export const pageScheduleOptions = (pageId: string) =>
  queryOptions({
    queryKey: [...pagesKey, pageId, "schedule"],
    queryFn: ({ signal }) =>
      api(pageSchedulePath(pageId), pageSchedulesSchema, signal),
  });
/** Overlays (PRD 79, part C): pages without an address, listed apart. */
export const overlaysOptions = queryOptions({
  queryKey: [...adminKey, "overlays"],
  queryFn: ({ signal }) =>
    api("/api/admin/overlays", overlayListSchema, signal),
});

/** An overlay's results over a window (PRD 88, part C). */
export const overlayResultsOptions = (id: string, days: AnalyticsWindow) =>
  queryOptions({
    queryKey: [...adminKey, "overlays", id, "results", days],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/overlays/${encodeURIComponent(id)}/results?days=${days}`,
        overlayResultsSchema,
        signal,
      ),
    placeholderData: keepPreviousData,
  });

/** The pages and parts that link to an overlay, for Change the link name. */
export const overlayLinksOptions = (id: string) =>
  queryOptions({
    queryKey: [...adminKey, "overlays", id, "links"],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/overlays/${encodeURIComponent(id)}/links`,
        overlayLinkersSchema,
        signal,
      ),
  });

/** Quiet time, priority and the time zone every overlay follows (PRD 88, part B). */
export const overlayRulesOptions = queryOptions({
  queryKey: [...adminKey, "overlays", "rules"],
  queryFn: ({ signal }) =>
    api("/api/admin/overlays/rules", overlayRulesSchema, signal),
});

/** Pages saved to start new pages from (PRD 80, part H). */
export const pageTemplatesOptions = queryOptions({
  queryKey: [...adminKey, "page-templates"],
  queryFn: ({ signal }) =>
    api("/api/admin/page-templates", pageTemplateListSchema, signal),
});

/** A page's translations into the site's other languages (PRD 54). */
export const translationsPath = (pageId: string) =>
  `/api/admin/pages/${encodeURIComponent(pageId)}/translations`;
export const translationsOptions = (pageId: string) =>
  queryOptions({
    queryKey: [...pagesKey, pageId, "translations"],
    queryFn: ({ signal }) =>
      api(translationsPath(pageId), pageTranslationListSchema, signal),
  });
export const translationPath = (pageId: string, language: string) =>
  `${translationsPath(pageId)}/${encodeURIComponent(language)}`;
export const translationOptions = (pageId: string, language: string) =>
  queryOptions({
    queryKey: [...pagesKey, pageId, "translations", language],
    queryFn: ({ signal }) =>
      api(translationPath(pageId, language), pageTranslationSchema, signal),
  });

/** Copy edits agents proposed (PRD 58): waiting ones, for one page or all. */
export const pageEditsKey = [...adminKey, "page-edits"] as const;
export const pageEditsOptions = (pageId?: string) =>
  queryOptions({
    queryKey: [...pageEditsKey, pageId ?? "all"],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/page-edits?${new URLSearchParams(
          pageId ? { pageId, status: "pending", limit: "1" } : { limit: "20" },
        )}`,
        pageEditListSchema,
        signal,
      ),
  });

// What the public docs cover, and the docs behind their sources (PRD 117).
export const docsCoverageOptions = queryOptions({
  queryKey: [...adminKey, "docs-coverage"],
  queryFn: ({ signal }) =>
    api("/api/admin/docs/coverage", docsCoverageSchema, signal),
  // It changes only with a deploy.
  staleTime: Number.POSITIVE_INFINITY,
});

export const handbookOptions = queryOptions({
  queryKey: [...adminKey, "handbook"],
  queryFn: ({ signal }) =>
    api("/api/admin/handbook", handbookListSchema, signal),
});

export const handbookPageOptions = (slug: string) =>
  queryOptions({
    queryKey: [...adminKey, "handbook", "page", slug],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/handbook/${encodeURIComponent(slug)}`,
        handbookPageSchema,
        signal,
      ),
  });

export const handbookSearchOptions = (q: string) =>
  queryOptions({
    queryKey: [...adminKey, "handbook", "search", q],
    queryFn: ({ signal }) =>
      api(
        `/api/admin/handbook/search?${new URLSearchParams({ q })}`,
        handbookSearchSchema,
        signal,
      ),
    enabled: q.trim().length >= 2,
  });

export const siteKey = [...adminKey, "site"] as const;
export const siteSettingsOptions = queryOptions({
  queryKey: [...siteKey, "settings"],
  queryFn: ({ signal }) =>
    api("/api/admin/site/settings", siteSettingsSchema, signal),
});
export const redirectsOptions = queryOptions({
  queryKey: [...siteKey, "redirects"],
  queryFn: ({ signal }) =>
    api("/api/admin/site/redirects", pageRedirectListSchema, signal),
});
/** Custom code on every live page (PRD 80). */
export const siteCodeOptions = queryOptions({
  queryKey: [...siteKey, "code"],
  queryFn: ({ signal }) => api("/api/admin/site/code", siteCodeSchema, signal),
});
/** The cookie banner (PRD 80, part D). */
export const siteConsentOptions = queryOptions({
  queryKey: [...siteKey, "consent"],
  queryFn: ({ signal }) =>
    api("/api/admin/site/consent", siteConsentSchema, signal),
});
/** Response headers by address (PRD 80, part E). */
export const siteHeadersOptions = queryOptions({
  queryKey: [...siteKey, "headers"],
  queryFn: ({ signal }) =>
    api("/api/admin/site/headers", siteHeadersSchema, signal),
});
/** Files at fixed addresses, such as /ads.txt (PRD 80, part E). */
export const siteFilesOptions = queryOptions({
  queryKey: [...siteKey, "files"],
  queryFn: ({ signal }) =>
    api("/api/admin/site/files", siteFileListSchema, signal),
});
/** Redirects admins added (PRD 80). */
export const redirectRulesOptions = queryOptions({
  queryKey: [...siteKey, "redirect-rules"],
  queryFn: ({ signal }) =>
    api("/api/admin/site/redirect-rules", siteRedirectListSchema, signal),
});
// Country targeting (PRD 61): the proxy's country header.
export const siteCountryOptions = queryOptions({
  queryKey: [...siteKey, "country"],
  queryFn: ({ signal }) =>
    api("/api/admin/site/country", siteCountrySchema, signal),
});

/** The site's default and other languages (PRD 54). */
export const siteLanguagesOptions = queryOptions({
  queryKey: [...siteKey, "languages"],
  queryFn: ({ signal }) =>
    api("/api/admin/site/languages", siteLanguagesSchema, signal),
});

/** Declarative platform modules, custom app tables and protected zones (PRD 182). */
export const platformOverviewOptions = queryOptions({
  queryKey: [...adminKey, "developers", "platform"],
  queryFn: ({ signal }) =>
    api("/api/admin/developers/platform", adminPlatformOverviewSchema, signal),
});
