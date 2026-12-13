import type { OpenAPIHono } from "@hono/zod-openapi";
import type { ResolvedPlatformModules } from "@repo/contracts";
import type { AppEnv } from "../lib/context.js";
import type { Logger } from "../lib/logger.js";
import type { TaskScheduler } from "../lib/scheduler.js";
import type { AdminApiKeys } from "../modules/admin-api/service.js";
import type { Ads } from "../modules/ads/service.js";
import type { Alerts } from "../modules/alerts/service.js";
import type { AiCrawlerTracker } from "../modules/analytics/ai-crawlers.js";
import type { Attribution } from "../modules/analytics/attribution.js";
import type { EventStore } from "../modules/analytics/store.js";
import type { Annotations } from "../modules/annotations/service.js";
import type { Answers } from "../modules/answers/service.js";
import type { ApiSecurityService } from "../modules/api-security/service.js";
import type { Audience } from "../modules/audience/service.js";
import type { Audit } from "../modules/audit/service.js";
import type { AutomationFlows } from "../modules/automations/flows.js";
import type { Automations } from "../modules/automations/service.js";
import type { CommentsService } from "../modules/comments/service.js";
import type { CommunityEventsService } from "../modules/community/events.js";
import type { CommunityPush } from "../modules/community/push.js";
import type { Community } from "../modules/community/service.js";
import type { Components } from "../modules/components/service.js";
import type { CourseImports } from "../modules/courses/imports.js";
import type { Courses } from "../modules/courses/service.js";
import type { CourseTranslations } from "../modules/courses/translations.js";
import type { Credits } from "../modules/credits/service.js";
import type { DataExports } from "../modules/data-export/service.js";
import type { Design } from "../modules/design/service.js";
import type { DesignTasks } from "../modules/design-tasks/service.js";
import type { PublicDocs } from "../modules/docs/service.js";
import type { Events } from "../modules/events/service.js";
import type { MetaEventsService } from "../modules/feeds/events.js";
import type { Feeds } from "../modules/feeds/service.js";
import type { Flags } from "../modules/flags/service.js";
import type { Destinations } from "../modules/forms/destinations.js";
import type { Forms } from "../modules/forms/service.js";
import type { Glossary } from "../modules/glossary/service.js";
import type { OpenApiLike } from "../modules/handbook/reference.js";
import type { Handbook } from "../modules/handbook/service.js";
import type { HealthService } from "../modules/health/service.js";
import type { AppEvents } from "../modules/hooks/service.js";
import type { QrCodes } from "../modules/links/codes.js";
import type { ShortDomainService } from "../modules/links/domain.js";
import type { Links } from "../modules/links/service.js";
import type { LinkSwitch } from "../modules/links/switch.js";
import type { McpAnalytics } from "../modules/mcp-analytics/index.js";
import type { Media } from "../modules/media/service.js";
import type { Profiles } from "../modules/members/profiles.js";
import type { Messages } from "../modules/messages/service.js";
import type { Newsletter } from "../modules/newsletter/index.js";
import type { PostTranslations } from "../modules/newsletter/translations.js";
import type { Notifications } from "../modules/notifications/service.js";
import type { OrgApiKeys } from "../modules/org-api/keys.js";
import type { OrgWebhooks } from "../modules/org-api/webhooks.js";
import type { SiteFacts } from "../modules/overlays/site.js";
import type { PageComments } from "../modules/pages/comments.js";
import type { PageAccess } from "../modules/pages/gate.js";
import type { PagePresenceStore } from "../modules/pages/presence.js";
import type { PageSchedulesService } from "../modules/pages/schedules.js";
import type { Pages } from "../modules/pages/service.js";
import type { Readers } from "../modules/paywalls/readers.js";
import type { PageRules } from "../modules/personalisation/service.js";
import type { PlatformService } from "../modules/platform/service.js";
import type { Realtime } from "../modules/realtime/hub.js";
import type { RoadmapService } from "../modules/roadmap/service.js";
import type { SeoSource } from "../modules/seo/files.js";
import type { SiteRedirects } from "../modules/seo/redirects.js";
import type { SiteSearch } from "../modules/seo/search.js";
import type { SiteSettingsStore } from "../modules/seo/settings.js";
import type { SiteFiles } from "../modules/seo/site-files.js";
import type { SiteInfo } from "../modules/seo/sources.js";
import type { Ship } from "../modules/ship/service.js";
import type { SiteGate } from "../modules/site-status/gate.js";
import type { SiteStatusService } from "../modules/site-status/service.js";
import type { GoogleFonts } from "../modules/site-styles/google-fonts.js";
import type { SiteStylesStore } from "../modules/site-styles/service.js";
import type { StatusService } from "../modules/status/service.js";
import type { Store } from "../modules/store/service.js";
import type { Support } from "../modules/support/service.js";
import type { Videos } from "../modules/videos/service.js";
import type { Webhooks } from "../modules/webhooks/service.js";

/** Optional pre-wired services passed into `apiRoutes` (primarily from `app.ts` and tests). */
export type ApiRoutesOptions = {
  // Shared logger for every module mounted below (one Pino instance per app).
  logger?: Logger;
  // Reusable components (PRD 78); `pages` expands their instances.
  components?: Components;
  pages?: Pages;
  handbook?: Handbook;
  // The public docs (PRD 40) and the API's OpenAPI document, for the
  // docs' coverage (PRD 117): Admin → Docs and the docs_coverage tool.
  publicDocs?: PublicDocs;
  openApi?: () => Promise<OpenApiLike>;
  events?: EventStore;
  aiCrawlers?: AiCrawlerTracker;
  audit?: Audit;
  dataExports?: DataExports;
  siteSettings?: SiteSettingsStore;
  // Site styles (PRD 77, part B); shared with the public site's info.
  siteStyles?: SiteStylesStore;
  site?: SiteInfo;
  redirects?: (path: string) => Promise<string | null>;
  answers?: Answers;
  // The glossary (PRD 96).
  glossary?: Glossary;
  audience?: Audience;
  attribution?: Attribution;
  alerts?: Alerts;
  pageRules?: PageRules;
  webhooks?: Webhooks;
  forms?: Forms;
  // The media library (PRD 75).
  media?: Media;
  destinations?: Destinations;
  // Automations (PRD 82).
  automations?: Automations;
  // Comments and presence in the page editor (PRD 83).
  comments?: PageComments;
  presence?: PagePresenceStore;
  // Redirects admins add (PRD 80); shared with the page renderer.
  siteRedirects?: SiteRedirects;
  // Files at fixed addresses (PRD 80, part E); shared with the SEO routes.
  siteFiles?: SiteFiles;
  // The site's own search (PRD 80, part F); cleared with the renderer.
  siteSearch?: SiteSearch;
  // Who may see a password-protected page (PRD 80); shared with the page
  // renderer.
  access?: PageAccess;
  // Public content listed outside these routes (the docs), so agents'
  // drafts may link to it.
  seoSources?: SeoSource[];
  // Scheduled publishing (PRD 81, part B); the server runs it every
  // minute and clears the rendered pages after.
  pageSchedules?: PageSchedulesService;
  // Coming soon and maintenance mode (PRD 92); shared with the page
  // renderer, which clears its pages when the status changes.
  siteStatus?: SiteStatusService;
  siteGate?: SiteGate;
  // The store's catalogue (PRD 93).
  store?: Store;
  // Courses (PRD 99), sharing the pages' lesson locks.
  courses?: Courses;
  // Courses in the site's other languages (PRD 99, part C2).
  courseTranslations?: CourseTranslations;
  // Course import from Kajabi and Teachable (PRD 99, part C2); tests
  // give one that does fewer rows in the request.
  courseImports?: CourseImports;
  // Google families copied into the library (PRD 77); tests stub Google.
  googleFonts?: GoogleFonts;
  // The newsletter (PRD 100); the server's sends from its ticker.
  newsletter?: Newsletter;
  // Automations for people (PRD 123, part A); the server ticks them.
  automationFlows?: AutomationFlows;
  // Support chat (PRD 140); the server's emails unread replies.
  support?: Support;
  // The short domain and links read from other tools (PRD 148, part C);
  // tests give ones with a fake host, probe and fetch.
  shortDomain?: ShortDomainService;
  linkSwitch?: LinkSwitch;
  // Short links (PRD 148); the server ticks swaps and health checks.
  links?: Links;
  // QR codes in the site's brand (PRD 148); tests give their own.
  qrCodes?: QrCodes;
  // Posts in the site's other languages (PRD 100, part C2), shared with
  // the sitemap and search.
  postTranslations?: PostTranslations;
  // Hooks and guards from apps/server/src/app (PRD 105).
  appEvents?: AppEvents;
  // Meta's pixel and Conversions API events (PRD 103); its Purchase
  // listener is on billing, so the app and the server share one.
  meta?: MetaEventsService;
  // Product feeds (PRD 103); the server builds them on a schedule.
  feeds?: Feeds;
  // Ad spend and return on ad spend (PRD 103, part B); the app's records
  // its Meta visits, and the server imports spend daily.
  ads?: Ads;
  // Free reads and "Free with your email" (PRD 94, part B); shared with
  // the page renderer, which counts a metered page's render.
  readers?: Readers;
  // Admin → Design (PRD 107): the design manifest and the site's pages.
  design?: Design;
  // Explore's design tasks (PRD 109); tests give one with their own storage.
  designTasks?: DesignTasks;
  // Notes on components (PRD 111), sent to the agent as design tasks.
  annotations?: Annotations;
  // Video analytics (PRD 132); tests give one with their own clock.
  videos?: Videos;
  profiles?: Profiles;
  // Ship's change sets, review boards and Publish (PRD 112).
  ship?: Ship;
  // The community (PRD 102); tests give one with their own link previews.
  community?: Community;
  memberComments?: CommentsService;
  communityEvents?: CommunityEventsService;
  // Events for anyone (PRD 147); tests give one with their own sender.
  publicEvents?: Events;
  communityPush?: CommunityPush;
  realtime?: Realtime;
  messages?: Messages;
  notifications?: Notifications;
  // MCP analytics (PRD 113); tests give a fake PostHog client.
  mcpAnalytics?: McpAnalytics;
  // The status page (PRD 72); the server's ticker runs its checks.
  status?: StatusService;
  // Public roadmap & MRR-weighted feature voting board (PRD 167).
  roadmap?: RoadmapService;
  // The changelog's newest date and the Social proof counts (PRD 95,
  // part B), as the pages read them, for an overlay opened by link.
  siteFacts?: SiteFacts;
  // Hears of caches in here to clear with the rendered pages after a
  // change to the site (the overlays visitors are shown).
  onSiteChange?: (clear: () => void) => void;
  // Periodic server background task scheduler, for live health inspection (PRD 163).
  scheduler?: Pick<TaskScheduler, "snapshot">;
  // Runtime feature flags & gradual rollouts (PRD 166).
  flags?: Flags;
  // Organisation-scoped API keys and self-serve org webhooks (PRD 164).
  orgWebhooks?: OrgWebhooks;
  orgApiKeys?: OrgApiKeys;
  // Activation checklist, customer health radar & in-app NPS (PRD 170).
  health?: HealthService;
  // Credit / token wallet & prepaid top-up packs (PRD 169).
  credits?: Credits;
  // Scoped Admin API keys (PRD 172).
  adminApiKeys?: AdminApiKeys;
  // MCP & API security policy and telemetry (PRD 175).
  apiSecurity?: ApiSecurityService;
  // Declarative platform module manifest & service (PRD 182).
  modules?: ResolvedPlatformModules;
  platform?: PlatformService;
};

/** A cohesive domain registrar mounting a subset of routes onto the shared OpenAPIHono app. */
export type RouteRegistrar<C> = (app: OpenAPIHono<AppEnv>, ctx: C) => void;
