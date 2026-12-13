import { refusedLinksMessage } from "@repo/contracts";
import type { Admin } from "../admin/service.js";
import type { Ads } from "../ads/service.js";
import type { Affiliates } from "../affiliates/service.js";
import type { AgentJobs } from "../agent-jobs/service.js";
import type { Annotations } from "../annotations/service.js";
import type { Answers } from "../answers/service.js";
import type { Auth } from "../auth/auth.js";
import type { AutomationFlows } from "../automations/flows.js";
import type { PeopleSegments } from "../automations/segments.js";
import type { Automations } from "../automations/service.js";
import type { Billing } from "../billing/service.js";
import type { Bookings } from "../bookings/service.js";
import type { CommentsService } from "../comments/service.js";
import type { CommunityBelonging } from "../community/belong.js";
import type { CommunityEventsService } from "../community/events.js";
import type { Community } from "../community/service.js";
import type { Components } from "../components/service.js";
import type { CourseImports } from "../courses/imports.js";
import type { Courses } from "../courses/service.js";
import type { CourseTranslations } from "../courses/translations.js";
import type { Credits } from "../credits/service.js";
import type { Design } from "../design/service.js";
import type { DesignTasks } from "../design-tasks/service.js";
import type { DocsCoverageService } from "../docs/coverage.js";
import type { PublicDocs } from "../docs/service.js";
import type { EmailDesigns } from "../email/designs.js";
import type { EventDesigns } from "../events/designs.js";
import type { EventReports } from "../events/reports.js";
import type { Opportunities } from "../experiments/opportunities.js";
import type { Experiments } from "../experiments/service.js";
import type { MetaEventsService } from "../feeds/events.js";
import type { Feeds } from "../feeds/service.js";
import type { Forms } from "../forms/service.js";
import type { Glossary } from "../glossary/service.js";
import type { Handbook } from "../handbook/service.js";
import type { AppEvents } from "../hooks/service.js";
import type { Licenses } from "../licenses/service.js";
import type { QrCodes } from "../links/codes.js";
import type { Links } from "../links/service.js";
import type { McpAnalytics } from "../mcp-analytics/index.js";
import { mcpAnalyticsTools } from "../mcp-analytics/tools.js";
import type { Media } from "../media/service.js";
import type { Messages } from "../messages/service.js";
import type { Newsletter } from "../newsletter/index.js";
import type { PostTranslations } from "../newsletter/translations.js";
import type { Overlays } from "../overlays/service.js";
import type { PageEdits } from "../pages/edits.js";
import type { Pages } from "../pages/service.js";
import type { PageTranslations } from "../pages/translations.js";
import type { Paywalls } from "../paywalls/service.js";
import type { PageRules } from "../personalisation/service.js";
import type { Ship } from "../ship/service.js";
import type { SiteStatusService } from "../site-status/service.js";
import type { SiteStylesStore } from "../site-styles/service.js";
import type { StatusService } from "../status/service.js";
import type { OrderAdmin } from "../store/order-admin.js";
import type { Store } from "../store/service.js";
import type { SupportAgent } from "../support/agent.js";
import type { Support } from "../support/service.js";
import { accountTools, affiliateAdminTools } from "./account-tools.js";
import { adTools } from "./ad-tools.js";
import { agentJobTools } from "./agent-job-tools.js";
import { type AiAgentsReader, aiAgentsTools } from "./ai-agents-tools.js";
import { annotationTools } from "./annotation-tools.js";
import { answerTools } from "./answer-tools.js";
import { automationTools } from "./automation-tools.js";
import { bookingTools } from "./booking-tools.js";
import { commentTools } from "./comment-tools.js";
import { communityTools } from "./community-tools.js";
import { componentTools } from "./component-tools.js";
import { courseTools } from "./course-tools.js";
import { designTaskTools } from "./design-task-tools.js";
import { designTools } from "./design-tools.js";
import { emailDesignTools } from "./email-design-tools.js";
import { eventTools } from "./event-tools.js";
import {
  experimentReadTools,
  experimentWriteTools,
} from "./experiment-tools.js";
import { feedTools } from "./feed-tools.js";
import { glossaryTools } from "./glossary-tools.js";
import { handbookSiteTools } from "./handbook-site-tools.js";
import { hookTools } from "./hook-tools.js";
import { itemDesignTools } from "./item-design-tools.js";
import { licenseTools } from "./license-tools.js";
import { linkTools } from "./link-tools.js";
import { refusedLinks } from "./links.js";
import { mediaFormTools } from "./media-form-tools.js";
import { messageTools } from "./message-tools.js";
import { newsletterTools } from "./newsletter-tools.js";
import { overlayTools } from "./overlay-tools.js";
import { pageEditTools, pageImportTools } from "./page-tools.js";
import { paywallTools } from "./paywall-tools.js";
import { postTranslationTools } from "./post-translation-tools.js";
import { type AgentTool, AgentToolFailure } from "./registry.js";
import { type RevenueReader, revenueTools } from "./revenue-tools.js";
import { shipTools } from "./ship-tools.js";
import { statusTools } from "./status-tools.js";
import { storeTools } from "./store-tools.js";
import { supportTools } from "./support-tools.js";

/** The services tools call, so authorization and rules stay in their modules. */
export type AgentToolServices = {
  auth: Auth;
  admin: Admin;
  affiliates: Affiliates;
  billing: Billing;
  credits?: Pick<Credits, "client">;
  experiments: Experiments;
  // What to test next (PRD 65), ranked from the site's own data.
  opportunities: Opportunities;
  pages: Pages;
  // Page translations (PRD 54): agents translate, the server calls no model.
  translations: PageTranslations;
  // Copy edits agents propose for review in the editor (PRD 58).
  pageEdits: PageEdits;
  pageRules: PageRules;
  // The handbook in `docs/handbook`; its tools answer 503 without one.
  handbook?: Handbook;
  // The site audit from Admin → Automations (PRD 82, part B): read-only.
  automations?: Pick<Automations, "latestAudit">;
  // Automations for people (PRD 123, part A): agents read them and write drafts.
  automationFlows?: AutomationFlows;
  // Emails on the canvas (PRD 146, part C): agents read, change and check
  // any email's blocks, and send themselves a test.
  emailDesigns?: EmailDesigns;
  // Segments of people (part B): agents read them for conditions and branches.
  peopleSegments?: PeopleSegments;
  // The answers library, which agents research and draft (PRD 59).
  answers: Answers;
  // The media library (PRD 75): agents find images and write alt text.
  media: Media;
  // The forms admins build (PRD 73): agents read answers and draft forms (PRD 74).
  forms: Forms;
  // Every published address on the site (pages, answers, docs, tools), for
  // checking an agent draft's links.
  siteAddresses: () => Promise<ReadonlySet<string>>;
  // Coming soon and maintenance mode (PRD 92): read by admins, switched
  // by owners and admins (not the read-only demo).
  siteStatus?: Pick<SiteStatusService, "admin" | "set" | "record">;
  // The site's origin, so a full address on it counts as a site link.
  origin?: string;
  // Overlays (PRD 88, part C): list, start from a starter, change settings.
  overlays?: Overlays;
  // Members-only content (PRD 94): list paywalls and locks, set access.
  paywalls?: Paywalls;
  // The glossary (PRD 96): agents read, draft and find missing terms.
  glossary?: Glossary;
  // Reusable components (PRD 78): read them and place them on drafts;
  // Explore (PRD 109) saves an agent's variants as drafts.
  components?: Pick<Components, "list" | "get" | "update">;
  // Courses (PRD 99): read a course, start one, add a lesson.
  courses?: Courses;
  // A course page's translations, and the import's dry run (PRD 99, part C2).
  courseTranslations?: CourseTranslations;
  courseImports?: Pick<CourseImports, "check">;
  // The newsletter (PRD 100): agents draft posts, ask for a send an admin
  // confirms, and read results and sending health.
  newsletter?: Pick<Newsletter, "posts" | "sending">;
  // A post's translations (PRD 100, part C2): agents save drafts.
  postTranslations?: Pick<PostTranslations, "get" | "save">;
  // The community (PRD 102, part A2): the week, drafts for an admin to
  // publish, and the moderation queue for moderators.
  community?: Community;
  // Comments on lessons and posts (PRD 101, part B): read them, the queue
  // and members' feedback, and moderate.
  memberComments?: CommentsService;
  // Events (PRD 102, part B): an agent drafts one for an admin to publish.
  communityEvents?: Pick<
    CommunityEventsService,
    "create" | "update" | "attendees"
  >;
  /** Event reports (PRD 147, part C3). */
  eventReports?: EventReports;
  /** Event page designs (PRD 155, part C): listed and chosen. */
  eventDesigns?: Pick<EventDesigns, "list" | "names" | "choose">;
  // Levels and points (PRD 102, part C): read and set the levels, read a
  // member's points and correct them.
  communityBelonging?: CommunityBelonging;
  // Direct messages (PRD 118, part A): a member reads their own.
  messages?: Pick<Messages, "inbox" | "conversation">;
  // Hooks (PRD 105): read the events, the hooks and their runs.
  appEvents?: AppEvents;
  // Product feeds and Meta's events (PRD 103): start and change feeds,
  // read their health and the events' status.
  feeds?: Feeds;
  // Short links and their QR codes (PRD 148, part B2).
  links?: Links;
  qrCodes?: QrCodes;
  // License keys (PRD 150, part B): list and read them, disable and
  // re-enable one.
  licenses?: Licenses;
  meta?: MetaEventsService;
  // Ad spend and return on ad spend (PRD 103, part B): read it.
  ads?: Ads;
  // MRR and what else was paid (PRD 127): read it.
  revenue?: RevenueReader;
  // AI agent & crawler analytics (PRD 186): read it.
  aiAgents?: AiAgentsReader;
  // The store (PRD 93, part C): read products, draft one or a
  // description, draft a bundle and read how bundles sell (part D1),
  // summarise the orders. No tool touches an order.
  store?: Pick<
    Store,
    | "listProducts"
    | "product"
    | "draftProduct"
    | "suggestDescription"
    | "bundleResults"
    | "designs"
  >;
  storeOrders?: Pick<OrderAdmin, "summary">;
  // The design map (PRD 107): the manifest and the site's pages, read-only.
  design?: Design;
  // MCP usage (PRD 113): the Analytics tab's numbers, read-only.
  mcpAnalytics?: McpAnalytics;
  // Explore (PRD 109): the design tasks admins ask their agents for, and
  // the site's styles a task's context includes.
  designTasks?: DesignTasks;
  siteStyles?: Pick<SiteStylesStore, "state">;
  // Annotate (PRD 111): the notes pinned on components.
  annotations?: Annotations;
  // The status page (PRD 72): read the checks, draft incident updates.
  status?: StatusService;
  // Ship (PRD 112, part B): review boards, for pull requests and briefs.
  ship?: Ship;
  // The public docs' coverage (PRD 117): what no doc covers, and the docs
  // whose sources changed after them, so agents can pick docs work.
  docsCoverage?: Pick<DocsCoverageService, "report">;
  // Your agent answers support (PRD 142): the inbox, the agent's drafts
  // and replies, and the public docs it searches with Answers.
  support?: Pick<Support, "inbox" | "conversation" | "savedReplies">;
  supportAgent?: SupportAgent;
  publicDocs?: Pick<PublicDocs, "search">;
  // Jobs automations and schedules leave for the site's agent (PRD 152).
  agentJobs?: AgentJobs;
  // Bookings (PRD 153, part B): read bookings, types and availability;
  // cancel one with an admin's approval.
  bookings?: Bookings;
};

/**
 * Composes every domain tool registrar into the starting tool registry.
 * Each handler calls its module's service with the caller's session, never the database.
 */
export function startingTools(services: AgentToolServices): AgentTool[] {
  const {
    auth,
    admin,
    affiliates,
    billing,
    experiments,
    opportunities,
    pages,
    translations,
    pageEdits,
    pageRules,
    answers,
    media,
    forms,
  } = services;

  /** Refuses a draft whose links leave the site for pages it didn't cite. */
  const checkLinks = async (texts: string[], sources: { url: string }[]) => {
    const paths = await services.siteAddresses();
    const refused = refusedLinks(texts, {
      paths,
      sources,
      origin: services.origin,
    });
    if (refused.length)
      throw new AgentToolFailure(
        "INVALID_INPUT",
        refusedLinksMessage(refused),
        400,
      );
    return paths;
  };

  return [
    ...accountTools({ auth, admin, affiliates, billing, pages }),
    ...experimentReadTools({ experiments, opportunities }),
    ...affiliateAdminTools({ affiliates }),
    ...pageEditTools({ pages, translations, pageEdits }),
    ...answerTools({ answers, pages, checkLinks }),
    ...pageImportTools({
      pages,
      components: services.components,
      origin: services.origin,
      checkLinks,
    }),
    ...experimentWriteTools({ experiments, pages, pageRules }),
    ...mediaFormTools({ media, forms, origin: services.origin }),
    ...handbookSiteTools({
      automations: services.automations,
      siteStatus: services.siteStatus,
      handbook: services.handbook,
      docsCoverage: services.docsCoverage,
    }),
    // Overlays (PRD 88, part C).
    ...overlayTools({ overlays: services.overlays, pages }),
    // Members-only content (PRD 94).
    ...paywallTools({ paywalls: services.paywalls }),
    // Reusable components (PRD 78).
    ...componentTools({ components: services.components }),
    // The glossary (PRD 96).
    ...glossaryTools({ glossary: services.glossary, answers, checkLinks }),
    // Courses (PRD 99).
    ...courseTools({
      courses: services.courses,
      translations: services.courseTranslations,
      imports: services.courseImports,
    }),
    ...newsletterTools({ newsletter: services.newsletter, checkLinks }),
    // Translated posts (PRD 100, part C2).
    ...postTranslationTools({ translations: services.postTranslations }),
    // The community (PRD 102, part A2).
    ...communityTools({
      community: services.community,
      events: services.communityEvents,
      belonging: services.communityBelonging,
    }),
    // Events: drafted, published, their sales and attendees (PRD 147, C3).
    ...eventTools({
      community: services.community,
      events: services.communityEvents,
      reports: services.eventReports,
      designs: services.eventDesigns,
    }),
    // Emails on the canvas (PRD 146, part C).
    ...emailDesignTools({ designs: services.emailDesigns }),
    // Automations for people (PRD 123, part A): drafts only.
    ...automationTools({
      flows: services.automationFlows,
      segments: services.peopleSegments,
    }),
    // A member's own messages (PRD 118, part A).
    ...messageTools({
      community: services.community,
      messages: services.messages,
    }),
    // Comments on lessons and posts (PRD 101, part B).
    ...commentTools({ comments: services.memberComments }),
    // Hooks (PRD 105).
    ...hookTools({ appEvents: services.appEvents }),
    // Product feeds and Meta's events (PRD 103).
    ...feedTools({ feeds: services.feeds, meta: services.meta }),
    ...linkTools({ links: services.links, qrCodes: services.qrCodes }),
    // License keys (PRD 150, part B).
    ...licenseTools({ licenses: services.licenses }),
    // Return on ad spend (PRD 103, part B).
    ...adTools({ ads: services.ads }),
    // Revenue (PRD 127).
    ...revenueTools({ revenue: services.revenue }),
    // AI agent & crawler analytics (PRD 186).
    ...aiAgentsTools({ aiAgents: services.aiAgents }),
    // The store (PRD 93, part C).
    ...storeTools({ store: services.store, orders: services.storeOrders }),
    // Product and category designs (PRD 156, part A2).
    ...itemDesignTools({
      source: "product",
      designs: services.store?.designs.product,
      chosen: { action: "store.product_design_chosen", targetType: "product" },
      review: (id) => `/admin/store/products/${encodeURIComponent(id)}`,
    }),
    ...itemDesignTools({
      source: "category",
      designs: services.store?.designs.category,
      chosen: {
        action: "store.category_design_chosen",
        targetType: "category",
      },
      review: (id) =>
        `/admin/store/categories?category=${encodeURIComponent(id)}`,
    }),
    // Course designs (PRD 156, part C2).
    ...itemDesignTools({
      source: "course",
      designs: services.courses?.designs,
      chosen: { action: "course.design_chosen", targetType: "course" },
      review: (id) => `/admin/courses/${encodeURIComponent(id)}?tab=details`,
    }),
    // The design map (PRD 107).
    ...designTools({ design: services.design }),
    // MCP usage (PRD 113).
    ...mcpAnalyticsTools({ mcpAnalytics: services.mcpAnalytics }),
    // Explore's design tasks (PRD 109).
    ...designTaskTools({
      tasks: services.designTasks,
      components: services.components,
      design: services.design,
      siteStyles: services.siteStyles,
      origin: services.origin,
    }),
    // Notes on components (PRD 111).
    ...annotationTools({
      annotations: services.annotations,
      origin: services.origin,
    }),
    // The status page (PRD 72).
    ...statusTools({ status: services.status }),
    // Ship's pull requests and briefs (PRD 112, part B).
    ...shipTools({
      ship: services.ship,
      tasks: services.designTasks,
      origin: services.origin,
    }),
    // Support, answered by the owner's agent (PRD 142).
    ...supportTools({
      support: services.support,
      agent: services.supportAgent,
      answers: services.answers,
      docs: services.publicDocs,
      origin: services.origin,
    }),
    // Jobs for your agent (PRD 152).
    ...agentJobTools({ jobs: services.agentJobs, origin: services.origin }),
    // Bookings (PRD 153, part B).
    ...bookingTools({ bookings: services.bookings }),
  ];
}
