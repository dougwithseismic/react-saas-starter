import {
  headFor,
  isCompareShareFrame,
  isPreviewLinkPath,
  isReadOnly,
  isSitePath,
  opensAdmin,
  siteLanguage,
} from "@repo/contracts";
import { Button, EmptyState, Toaster } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import {
  createRootRoute,
  createRoute,
  createRouter,
  HeadContent,
  Link,
  lazyRouteComponent,
  Outlet,
  type RouterHistory,
  redirect,
  useLoaderData,
  useNavigate,
  useRouterState,
} from "@tanstack/react-router";
import { Compass, TriangleAlert } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { MissingExtensionPage } from "../features/app-extensions/define";
import buyerWebApp from "./extensions";

const AccountPage = lazy(() => import("../features/account/page"));
const AffiliatePage = lazy(() => import("../features/affiliates/page"));
const AffiliateAdminPage = lazy(() => import("../features/admin/affiliates"));
const AdminOverviewPage = lazy(() => import("../features/admin/overview"));
const AdminDocsPage = lazy(() => import("../features/admin/docs"));
const AdminDocsCoveragePage = lazy(
  () => import("../features/admin/docs-coverage"),
);
const AdminUsersPage = lazy(() => import("../features/admin/users"));
const AdminOrganisationsPage = lazy(
  () => import("../features/admin/organisations"),
);
const AdminSubscriptionsPage = lazy(
  () => import("../features/admin/subscriptions"),
);
// Gift memberships sold (PRD 121).
const AdminGiftsPage = lazy(() => import("../features/admin/gifts"));
const AdminPagesPage = lazy(() => import("../features/admin/pages"));
const AdminOverlaysPage = lazy(() => import("../features/admin/overlays"));
const NewOverlayPage = lazy(() => import("../features/admin/overlay-new"));
const OverlayResultsPage = lazy(
  () => import("../features/admin/overlay-results"),
);
const AdminExperimentsPage = lazy(
  () => import("../features/admin/experiments"),
);
const AdminExperimentPage = lazy(() => import("../features/admin/experiment"));
const NewExperimentPage = lazy(
  () => import("../features/admin/experiment-new"),
);
const AdminAgentsPage = lazy(() => import("../features/admin/agents"));
const AdminAgentAnalyticsPage = lazy(
  () => import("../features/admin/agents-analytics"),
);
const AdminAgentJobsPage = lazy(() => import("../features/admin/agent-jobs"));
const AdminAnalyticsPage = lazy(() => import("../features/admin/analytics"));
// Who's on the site now (PRD 141).
const AdminLivePage = lazy(() => import("../features/admin/live"));
const AdminAuditPage = lazy(() => import("../features/admin/audit"));
const AdminSetupPage = lazy(() => import("../features/admin/setup"));
const AdminAlertsPage = lazy(() => import("../features/admin/alerts"));
const AdminStatusPage = lazy(() => import("../features/admin/status"));
const AdminAutomationsPage = lazy(
  () => import("../features/admin/automations"),
);
// Automations for people (PRD 123, part A)
const AutomationFlowsPage = lazy(() => import("../features/automations/list"));
const AutomationFlowPage = lazy(() => import("../features/automations/editor"));
const PeopleSegmentsPage = lazy(
  () => import("../features/automations/segments"),
);
const PeopleSegmentPage = lazy(() => import("../features/automations/segment"));
const AdminMediaPage = lazy(() => import("../features/media/library"));
const AdminDevelopersPage = lazy(() => import("../features/admin/developers"));
// Runtime feature flags & gradual rollouts (PRD 166)
const AdminFlagsPage = lazy(() => import("../features/flags/admin/page"));
// Activation checklist, customer health radar & in-app NPS (PRD 170)
const AdminHealthPage = lazy(() => import("../features/health/admin/page"));
// Credit / token wallet & prepaid top-up packs (PRD 169)
const AdminCreditsPage = lazy(() => import("../features/credits/admin/page"));
const AdminDesignPage = lazy(() => import("../features/design/page"));
const WorkshopComponentPage = lazy(
  () => import("../features/design/component-view"),
);
const ReviewBoardPage = lazy(
  () => import("../features/design/ship/board-page"),
);
const WorkshopFramePage = lazy(() => import("../features/design/frame"));
const UiKitFramePage = lazy(() => import("../features/design/kit-frame"));
const DesignCompare = lazy(() => import("../features/design/compare/view"));
const DesignCompareFrame = lazy(
  () => import("../features/design/compare/frame"),
);
const SharedCompare = lazy(() => import("../features/design/compare/shared"));
const SharedEmail = lazy(() => import("../features/email-editor/shared"));
const SharedCompareFrame = lazy(() =>
  import("../features/design/compare/frame").then((module) => ({
    default: module.SharedCompareFramePage,
  })),
);
const AdminIntegrationsPage = lazy(
  () => import("../features/admin/integrations"),
);
const AdminSiteSettingsPage = lazy(
  () => import("../features/admin/site-settings"),
);
const AdminAudiencePage = lazy(() => import("../features/audience/admin"));
// Admin → Paywalls (PRD 94, part B): what's locked and what it earns.
const AdminPaywallsPage = lazy(() => import("../features/paywalls/overview"));
const AdminFormsPage = lazy(() => import("../features/forms/admin/list"));
// Admin → Links (PRD 148): short links, their QR codes and their stats.
const AdminLinksPage = lazy(() => import("../features/links/list"));
const AdminLinkPage = lazy(() => import("../features/links/link"));
const AdminLinkStatsPage = lazy(() => import("../features/links/stats"));
const NewFormPage = lazy(() => import("../features/forms/admin/new"));
const FormPage = lazy(() => import("../features/forms/admin/form"));
const AdminStorePage = lazy(() => import("../features/store/admin/products"));
const AdminStoreProductPage = lazy(
  () => import("../features/store/admin/product"),
);
// Courses (PRD 99, part A)
const AdminCoursesPage = lazy(() => import("../features/courses/admin/list"));
const AdminEventsPage = lazy(() => import("../features/events/admin/list"));
const AdminEventPage = lazy(() => import("../features/events/admin/editor"));
// Paid one-to-one sessions (PRD 153, part A)
const AdminBookingsPage = lazy(() => import("../features/bookings/admin/page"));
// Community (PRD 102, part A1)
const AdminCommunityPage = lazy(
  () => import("../features/community/admin/page"),
);
// Comments on lessons and posts (PRD 101, part B)
const AdminCommentsPage = lazy(() => import("../features/comments/admin"));
// Verified reviews (PRD 129)
const AdminReviewsPage = lazy(() => import("../features/reviews/admin"));
// Public roadmap & MRR-weighted feature voting (PRD 167)
const PublicRoadmapPage = lazyRouteComponent(
  () => import("../features/roadmap/page"),
);
const AdminRoadmapPage = lazy(() => import("../features/roadmap/admin/page"));
// Support chat's inbox (PRD 140): the list, and a conversation beside it.
const AdminSupportPage = lazy(() => import("../features/admin/support/inbox"));
const AdminSupportConversation = lazy(
  () => import("../features/admin/support/conversation"),
);
const AdminSupportSettingsPage = lazy(
  () => import("../features/admin/support/settings"),
);
// Support's Reports (PRD 143, part B1): how the team did, and a CSV.
const AdminSupportReportsPage = lazy(
  () => import("../features/admin/support/reports"),
);
// The app's Support page (PRD 140, part B1): their own conversations.
const AppSupportPage = lazy(() => import("../features/support/page"));
const AdminCoursePage = lazy(() => import("../features/courses/admin/course"));
// Course import (PRD 99, part C2)
const AdminCourseImportPage = lazy(
  () => import("../features/courses/admin/import"),
);
const AdminStoreCategoriesPage = lazy(
  () => import("../features/store/admin/categories"),
);
const AdminStoreSettingsPage = lazy(
  () => import("../features/store/admin/settings"),
);
// Product and category designs (PRD 156, part A2)
const AdminStoreDesignsPage = lazy(
  () => import("../features/store/admin/designs"),
);
const AdminStoreDiscountsPage = lazy(
  () => import("../features/store/admin/discounts"),
);
// Orders (PRD 93, part C)
const AdminStoreOrdersPage = lazy(
  () => import("../features/store/admin/orders"),
);
const AdminStoreOrderPage = lazy(() => import("../features/store/admin/order"));
// License keys (PRD 150, part A)
const AdminLicensesPage = lazy(() => import("../features/licenses/admin-list"));
const AdminLicensePage = lazy(
  () => import("../features/licenses/admin-license"),
);
const AdminNewsletterPage = lazy(
  () => import("../features/newsletter/admin/posts"),
);
const AdminNewsletterPostPage = lazy(
  () => import("../features/newsletter/admin/editor"),
);
const AdminNewsletterSendingPage = lazy(
  () => import("../features/newsletter/admin/sending"),
);
// Every email and the design they're drawn in (PRD 145, part A)
const AdminEmailsPage = lazy(() => import("../features/email/admin/emails"));
// Emails in the page editor (PRD 146): a campaign, a template, an
// automation's email, and the email styles, each full window.
const CampaignEmailPage = lazy(() =>
  import("../features/email-editor/kinds").then((module) => ({
    default: module.CampaignEmailPage,
  })),
);
// A newsletter post designed on the canvas (PRD 146, part C).
const PostEmailPage = lazy(() =>
  import("../features/email-editor/post-kind").then((module) => ({
    default: module.PostEmailPage,
  })),
);
// A message to an event's attendees on the canvas (PRD 147, part C2).
const EventMessagePage = lazy(() =>
  import("../features/email-editor/event-message-kind").then((module) => ({
    default: module.EventMessagePage,
  })),
);
const TemplateEmailPage = lazy(() =>
  import("../features/email-editor/kinds").then((module) => ({
    default: module.TemplateEmailPage,
  })),
);
const AutomationEmailPage = lazy(() =>
  import("../features/email-editor/kinds").then((module) => ({
    default: module.AutomationEmailPage,
  })),
);
// An account email on the canvas (PRD 146, part C).
const AccountEmailPage = lazy(() =>
  import("../features/email-editor/account-kind").then((module) => ({
    default: module.AccountEmailPage,
  })),
);
// Welcome emails and referrals (PRD 100, part B)
const AdminNewsletterGrowPage = lazy(
  () => import("../features/newsletter/admin/grow"),
);
// Newsletter import from Substack, beehiiv, Ghost and Kit (PRD 100, part C1)
const AdminNewsletterImportPage = lazy(
  () => import("../features/newsletter/admin/import"),
);
// The podcast's show and feeds (PRD 122, part A)
const AdminNewsletterPodcastPage = lazy(
  () => import("../features/newsletter/admin/podcast"),
);
const AdminFeedsPage = lazy(() => import("../features/feeds/admin/list"));
const AdminFeedPage = lazy(() => import("../features/feeds/admin/feed"));
const AdminMetaEventsPage = lazy(
  () => import("../features/feeds/admin/events"),
);
const VariantEditor = lazy(
  () => import("../features/experiments/variant-editor"),
);
const CompareVariants = lazy(() => import("../features/experiments/compare"));
const PageEditor = lazy(() => import("../features/editor/editor"));
// The app's and the admin's chrome load with their screens, never on the
// site's pages; their routes start loading them with the session check.
const ImpersonationBanner = lazy(() =>
  import("../features/admin/impersonation-banner").then((module) => ({
    default: module.ImpersonationBanner,
  })),
);
const AppShell = lazyRouteComponent(
  () => import("../features/shell/app-shell"),
  "AppShell",
);
const AdminShell = lazyRouteComponent(
  () => import("../features/admin/shell"),
  "AdminShell",
);
// Preloaded by the router, so a server-rendered page swaps in already drawn.
const SiteView = lazyRouteComponent(() => import("../features/site/page"));
const PreviewView = lazy(() => import("../features/site/preview"));
const BillingPage = lazy(() => import("../features/billing/page"));
const SsoPage = lazy(() => import("../features/sso/page"));
const AuthForm = lazy(() =>
  import("../features/auth/forms").then((module) => ({
    default: module.AuthForm,
  })),
);
const TwoFactorPage = lazy(() =>
  import("../features/auth/two-factor").then((module) => ({
    default: module.TwoFactorPage,
  })),
);
const OnboardingPage = lazy(() => import("../features/onboarding/page"));
const DashboardPage = lazy(() => import("../features/dashboard/page"));
const DesignSystemPage = lazy(() => import("../features/design-system/page"));
const ToolsIndex = closedOr(
  lazyRouteComponent(() => import("../features/tools/index-page")),
  SiteView,
);
const ToolView = closedOr(
  lazyRouteComponent(() => import("../features/tools/page")),
  SiteView,
);

// Answers library (PRD 34)
// Public pages render on the server, so they load with the route, not React.lazy.
const AnswersLibraryPage = closedOr(
  lazyRouteComponent(() => import("../features/answers/library")),
  SiteView,
);
const AnswerPageView = lazyRouteComponent(
  () => import("../features/answers/answer"),
);
// Drawn from the published Answer system page (PRD 159, part A) when live,
// falling back to AnswerView when unpublished.
function AnswerPageOrSite() {
  const data = useLoaderData({ strict: false }) as
    | { kind?: string }
    | undefined;
  return data?.kind === "site" ? <SiteView /> : <AnswerPageView />;
}
AnswerPageOrSite.preload = AnswerPageView.preload;
const AnswerPage = closedOr(AnswerPageOrSite, SiteView);
const AnswersNotFound = lazyRouteComponent(
  () => import("../features/answers/not-found"),
  "AnswersNotFound",
);
const AnswersTopicPage = closedOr(
  lazyRouteComponent(() => import("../features/answers/topic")),
  SiteView,
);
const AnswersAuthorPage = closedOr(
  lazyRouteComponent(() => import("../features/answers/author")),
  SiteView,
);
// Public docs (PRD 40), rendered on the server like the answers.
const DocsIndexPage = closedOr(
  lazyRouteComponent(() => import("../features/docs/index-page")),
  SiteView,
);
const DocPage = closedOr(
  lazyRouteComponent(() => import("../features/docs/doc-page")),
  SiteView,
);
const DocsChangesPage = closedOr(
  lazyRouteComponent(() => import("../features/docs/changes-page")),
  SiteView,
);
const DocsNotFound = lazyRouteComponent(
  () => import("../features/docs/not-found"),
  "DocsNotFound",
);
// The glossary (PRD 96), rendered on the server like the answers.
const GlossaryIndexPage = closedOr(
  lazyRouteComponent(() => import("../features/glossary/index-page")),
  SiteView,
);
const GlossaryTermPageView = lazyRouteComponent(
  () => import("../features/glossary/term-page"),
);
// Drawn from the published Glossary term system page (PRD 159, part A) when
// live, falling back to TermView when unpublished.
function GlossaryTermPageOrSite() {
  const data = useLoaderData({ strict: false }) as
    | { kind?: string }
    | undefined;
  return data?.kind === "site" ? <SiteView /> : <GlossaryTermPageView />;
}
GlossaryTermPageOrSite.preload = GlossaryTermPageView.preload;
const GlossaryTermPage = closedOr(GlossaryTermPageOrSite, SiteView);
const GlossaryNotFound = lazyRouteComponent(
  () => import("../features/glossary/not-found"),
  "GlossaryNotFound",
);
// A course's certificate of completion (PRD 99, part B2), on the server.
const CertificatePage = closedOr(
  lazyRouteComponent(() => import("../features/courses/certificate-page")),
  SiteView,
);
const CertificateNotFound = lazyRouteComponent(
  () => import("../features/courses/certificate-page"),
  "CertificateNotFound",
);
// The store's cart and checkout (PRD 93, part B), drawn in the browser.
const CartPage = closedOr(
  lazyRouteComponent(() => import("../features/store/cart/cart-page")),
  SiteView,
);
const CheckoutPage = closedOr(
  lazyRouteComponent(() => import("../features/store/cart/checkout-page")),
  SiteView,
);
const CheckoutCompletePage = closedOr(
  lazyRouteComponent(() => import("../features/store/cart/complete-page")),
  SiteView,
);
const CheckoutResumePage = closedOr(
  lazyRouteComponent(() => import("../features/store/cart/resume-page")),
  SiteView,
);
// Gift memberships (PRD 121): buying one, the giver's own, and a gift's link.
const GiftBuyPage = closedOr(
  lazyRouteComponent(() => import("../features/gifts/buy-page")),
  SiteView,
);
const MyGiftsPage = closedOr(
  lazyRouteComponent(() => import("../features/gifts/mine-page")),
  SiteView,
);
const GiftRedeemPage = closedOr(
  lazyRouteComponent(() => import("../features/gifts/redeem-page")),
  SiteView,
);
// A ticket's page (PRD 147, part B1), by its signed link.
const TicketPage = closedOr(
  lazyRouteComponent(() => import("../features/events/ticket-page")),
  SiteView,
);
// Paid one-to-one sessions (PRD 153, part A): the sessions, a session's
// times, and a booking's page by its signed link.
const BookListPage = closedOr(
  lazyRouteComponent(() => import("../features/bookings/book-list")),
  SiteView,
);
// A type's page: the site's, from its Booking type page, once that's
// published (PRD 156, part D); until then the app's own.
const BookTypePage = lazyRouteComponent(
  () => import("../features/bookings/book-page"),
);
function BookTypeOrSite() {
  return bookRoute.useLoaderData() ? <SiteView /> : <BookTypePage />;
}
// closedOr preloads SiteView.
BookTypeOrSite.preload = BookTypePage.preload;
const BookPage = closedOr(BookTypeOrSite, SiteView);
const BookingPage = closedOr(
  lazyRouteComponent(() => import("../features/bookings/booking-page")),
  SiteView,
);
const AdminGlossaryPage = lazy(() => import("../features/glossary/admin/list"));
const AdminGlossaryImportPage = lazy(
  () => import("../features/glossary/admin/import"),
);
const GlossaryEditor = lazy(() => import("../features/glossary/admin/editor"));
const GlossaryTranslationEditor = lazy(
  () => import("../features/glossary/admin/translation-editor"),
);
const AdminAnswersPage = lazy(() => import("../features/answers/admin/list"));
const AnswerEditor = lazy(() => import("../features/answers/admin/editor"));
const AnswerTranslationEditor = lazy(
  () => import("../features/answers/admin/translation-editor"),
);

import { Optional } from "../components/optional";
import { PageLoading } from "../components/query-state";
import { AdminGate } from "../features/admin/gate";
import {
  adminCoursesSearch,
  adminEventSearch,
  adminEventsSearch,
  adminListSearch,
  adminSubscriptionsSearch,
  affiliateAdminSearch,
  agentAnalyticsSearch,
  agentJobsSearch,
  auditSearch,
  automationsSearch,
  compareSearch,
  developersSearch,
  docsCoverageSearch,
  docsSearch,
  experimentListSearch,
  experimentSearch,
  integrationsSearch,
  linkStatsSearch,
  linksSearch,
  mediaSearch,
  newExperimentSearch,
  overlayGallerySearch,
  overlayListSearch,
  overlayResultsSearch,
  pagesSearch,
} from "../features/admin/search";
import {
  adminSupportReportsSearch,
  adminSupportSearch,
} from "../features/admin/support/search";
import {
  captureReferral,
  sendReferralVisit,
} from "../features/affiliates/referral";
import { affiliateJoinSearch } from "../features/affiliates/search";
import { AgentToolsHost } from "../features/agent-tools/host";
// Answers library (PRD 34)
import { adminAnswersSearch } from "../features/answers/admin/search";
import {
  answerHead,
  authorHead,
  libraryHead,
  loadAnswer,
  loadAuthor,
  loadLibrary,
  loadTopic,
  topicHead,
} from "../features/answers/routes";
import { answersSearch } from "../features/answers/search";
import { rememberFriend } from "../features/audience/api";
import { audienceSearch, emailLinkSearch } from "../features/audience/search";
import { loadSiteBrand } from "../features/auth/brand";
import { sessionOptions } from "../features/auth/queries";
import {
  accountSearch,
  authSearch,
  dashboardSearch,
  onboardingSearch,
  redirectSearch,
  signInDoneSearch,
} from "../features/auth/search";
import { StepUpDialog } from "../features/auth/step-up-dialog";
import { flowSearch } from "../features/automations/search";
import { billingSearch } from "../features/billing/search";
import {
  loadBooking,
  loadBookingType,
  loadBookingTypes,
} from "../features/bookings/routes";
import { adminBookingsSearch } from "../features/bookings/search";
import { adminCommentsSearch } from "../features/comments/search";
import { LiveUpdatesHost } from "../features/community/live-host";
import {
  certificateHead,
  loadCertificate,
} from "../features/courses/certificate-route";
import {
  adminCourseSearch,
  courseImportSearch,
} from "../features/courses/search";
import {
  compareFramePath,
  compareFrameSearch,
  comparePath,
  compareShareFramePagePath,
  compareShareFrameSearch,
  compareSharePagePath,
  compareShareSearch,
  designCompareSearch,
} from "../features/design/compare/search";
import {
  designSearch,
  inScreenFrame,
  uiKitFramePath,
  uiKitFrameSearch,
  workshopFramePath,
  workshopFrameSearch,
  workshopSearch,
} from "../features/design/search";
import { reviewBoardSearch } from "../features/design/ship/search";
import {
  docHead,
  docsChangesHead,
  docsHead,
  loadDoc,
  loadDocs,
  loadDocsChanges,
} from "../features/docs/routes";
import { docsSearch as publicDocsSearch } from "../features/docs/search";
import { emailListSearch } from "../features/email/admin/list-search";
import { doorSearch } from "../features/events/door/search";
import { loadTicket } from "../features/events/ticket-route";
import { useMetaPixel } from "../features/feeds/pixel";
import { formSearch, newFormSearch } from "../features/forms/search";
import {
  giftBuySearch,
  loadGiftBuy,
  loadGiftView,
  loadMyGifts,
  myGiftsSearch,
} from "../features/gifts/routes";
import {
  glossaryIndexHead,
  glossaryTermHead,
  loadGlossary,
  loadGlossaryTerm,
} from "../features/glossary/routes";
import {
  adminGlossarySearch,
  glossaryImportSearch,
  glossarySearch,
} from "../features/glossary/search";
import { InstallHost } from "../features/install/host";
import { adminLicensesSearch } from "../features/licenses/search";
import {
  landingAfterSignIn,
  noteNavigation,
  signInDonePath,
} from "../features/members/landing";
import { membersLandingOptions } from "../features/members/queries";
import {
  newsletterGrowSearch,
  newsletterImportSearch,
  newsletterPostSearch,
  newsletterPostsSearch,
  newsletterPreferencesSearch,
  newsletterSendingSearch,
} from "../features/newsletter/search";
import { OfflineHost } from "../features/offline/host";
import { adminReviewsSearch } from "../features/reviews/search";
import { leaveSiteCode } from "../features/site/code";
import { siteHead } from "../features/site/head";
import { forgetShown } from "../features/site/paywall/shown";
import {
  previewHead,
  previewOptions,
  previewSearch,
} from "../features/site/preview-query";
import { loadSite } from "../features/site/queries";
import {
  closedGuard,
  closedHead,
  closedOr,
} from "../features/site-status/closed";
import { CartHost } from "../features/store/cart/host";
import {
  cartHead,
  checkoutCompleteSearch,
  loadCart,
  loadCartChrome,
  loadCheckout,
} from "../features/store/cart/routes";
import {
  storeCategoriesSearch,
  storeDesignsSearch,
  storeOrdersSearch,
  storeProductsSearch,
} from "../features/store/search";
import { SupportLauncher } from "../features/support/host";
import { appSupportSearch } from "../features/support/search";
import { drafts as supportDrafts } from "../features/support/state";
import { presentSearch } from "../features/tools/params";
import { tools } from "../features/tools/registry";
import {
  loadTool,
  loadToolSite,
  toolHead,
  toolsIndexHead,
} from "../features/tools/routes";

const InvitationPage = lazy(
  () => import("../features/organisations/invitation"),
);
const OrganisationLayout = lazy(
  () => import("../features/organisations/layout"),
);
const OrganisationGeneral = lazy(
  () => import("../features/organisations/general"),
);
const OrganisationMembers = lazy(
  () => import("../features/organisations/members"),
);
const OrganisationAuditPage = lazy(
  () => import("../features/organisations/audit"),
);
const OrganisationApiPage = lazy(() => import("../features/org-api/page"));

import { analyticsSearch } from "../features/analytics/search";
import {
  pageEditorSearch,
  variantEditorSearch,
} from "../features/editor/search";
import {
  captureLinkToken,
  reportVisit,
  watchGoalClicks,
} from "../features/experiments/runtime";
import {
  organisationSearch,
  workspaceAuditSearch,
} from "../features/organisations/search";
import { settleActiveOrganisation } from "../features/organisations/switch";
import { legacyOrganisationHref } from "../features/organisations/tabs";
import { TourHost } from "../features/tour/host";
import { tourSearch } from "../features/tour/steps";
import {
  analytics,
  analyticsPath,
  watchEngagement,
  watchLinkClicks,
} from "../lib/analytics";
import { useFirstPartyTags } from "../lib/analytics-tags";
import { watchArrivals } from "../lib/arrival";
import {
  ApiError,
  type authClient,
  onTwoFactorRequired,
} from "../lib/auth-client";
import { onRemoteAuthChange } from "../lib/auth-events";
import { useConsent } from "../lib/consent";
import { isEmbeddedPreview } from "../lib/embed-frame";
import { routeHead } from "../lib/head";
import { watchPresence } from "../lib/presence";
import { queryClient } from "../lib/query-client";
import { isBrowser, siteOrigin, useHydrated } from "../lib/ssr";
import { isStaleBuildError, reloadOntoNewBuild } from "../lib/stale-build";
import { useUiStore } from "../stores/ui-store";

function Root() {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const searchStr = useRouterState({
    select: (state) => state.location.searchStr,
  });
  const lastPage = useRef<string | null>(null);
  const session = useQuery(sessionOptions);
  // An admin acting as someone isn't them: nothing is tracked meanwhile.
  // Nor is anything on a preview link, a draft's (PRD 81, part B) or a
  // shared compare's (PRD 110, part B).
  const impersonating = Boolean(session.data?.session.impersonatedBy);
  const previewing = isPreviewLinkPath(pathname);
  // The workshop's frames (PRD 108) draw one component, the UI kit's public
  // ones (part C2) too, and compare's (PRD 110) one side of a page:
  // untracked, without the app's overlays, in the theme the frame picks.
  const framed =
    pathname === workshopFramePath ||
    pathname === uiKitFramePath ||
    pathname === compareFramePath ||
    isCompareShareFrame(pathname);
  // An embedded preview frame (Admin → Design screen preview, A/B compare
  // preview pane, or embedded variant/overlay preview, PRD 161) renders the
  // route untracked and hides top-level app chrome once hydrated so SSR HTML
  // still matches cleanly.
  const hydrated = useHydrated();
  const embeddedPreview = inScreenFrame || isEmbeddedPreview(searchStr);
  const screen = embeddedPreview && hydrated;
  const untracked = impersonating || previewing || framed || embeddedPreview;
  useEffect(() => analytics.pause(untracked), [untracked]);
  useEffect(() => {
    if (session.isSuccess) analytics.identify(session.data?.user.id ?? null);
  }, [session.isSuccess, session.data?.user.id]);
  // With the cookie banner on opt-in, the page counts once the visitor
  // says yes (PRD 80, part D).
  const consent = useConsent();
  const tracked = consent.allowed;
  useEffect(() => {
    if (!session.isSuccess || !tracked || lastPage.current === pathname) return;
    lastPage.current = pathname;
    const path = analyticsPath(pathname);
    analytics.track("page_viewed", { path });
  }, [pathname, session.isSuccess, tracked]);
  // Meta's pixel (PRD 103): on site, cart and checkout pages, after a yes.
  // Meta's pixel needs more: a yes the opt-in banner asked for (PRD 103).
  useMetaPixel({
    pathname,
    tracked: consent.marketing,
    untracked,
    sessionReady: session.isSuccess,
  });
  // First-party GTM / GA4 script proxy loader (PRD 162, part C).
  useFirstPartyTags({
    tracked,
    untracked,
    sessionReady: session.isSuccess,
  });
  // Engagement counts only for a page view that was recorded.
  useEffect(
    () =>
      session.isSuccess && tracked
        ? watchEngagement(analyticsPath(pathname))
        : undefined,
    [pathname, session.isSuccess, tracked],
  );
  // Before an answer to the opt-in banner, the tab is counted in Admin →
  // Live, apart from its visitors, and never listed (PRD 141); a yes lists
  // the visitor instead, and a no counts nothing. Admins aren't counted, as
  // analytics doesn't count them, and the read-only demo only on the
  // site's pages, as its events are.
  const siteOnly = isReadOnly(session.data?.user.role);
  const unlisted =
    session.isSuccess &&
    session.data?.user.role !== "admin" &&
    !untracked &&
    !tracked &&
    consent.mode === "opt-in" &&
    consent.required !== false &&
    consent.choice !== "yes" &&
    consent.choice !== "no" &&
    (!siteOnly || isSitePath(analyticsPath(pathname)));
  useEffect(
    () => (unlisted ? watchPresence({ site: siteOnly }) : undefined),
    [unlisted, siteOnly],
  );
  const theme = useUiStore((state) => state.theme);
  useEffect(() => {
    if (framed) return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    function update() {
      document.documentElement.dataset.theme =
        theme === "system" ? (media.matches ? "dark" : "light") : theme;
    }
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [theme, framed]);
  // Signed out or in elsewhere: nothing of the last person's stays here,
  // what they were writing to support included.
  useEffect(
    () =>
      onRemoteAuthChange(() => {
        supportDrafts.clear();
        void router.invalidate();
      }),
    [],
  );
  // index.html shows a loading bar until the first screen is ready.
  // A server-rendered page is hydrated or replaced by now: show any
  // experiment.
  useEffect(() => {
    document.getElementById("boot-loading")?.remove();
    const root = document.getElementById("root");
    root?.removeAttribute("data-ssr");
    root?.removeAttribute("data-ssr-hold");
  }, []);
  if (framed) return <Outlet />;
  return (
    <>
      <RouterHead />
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      {hydrated && impersonating && (
        <Optional>
          <Suspense fallback={null}>
            <ImpersonationBanner />
          </Suspense>
        </Optional>
      )}
      <Outlet />
      {!screen && (
        <>
          <Toaster theme={theme} />
          <StepUpDialog admin={opensAdmin(session.data?.user.role)} />
          <AgentToolsHost />
          <Optional>
            <TourHost />
          </Optional>
          <Optional>
            <CartHost />
          </Optional>
          <Optional>
            <InstallHost />
          </Optional>
          <Optional>
            <OfflineHost />
          </Optional>
          <LiveUpdatesHost />
          <Optional>
            <SupportLauncher />
          </Optional>
        </>
      )}
    </>
  );
}
/**
 * The router's head tags. The server writes the first page's head itself
 * (PRD 33), so these draw only after hydration, which must match the server's
 * HTML; then the server's copy goes.
 */
function RouterHead() {
  const hydrated = useHydrated();
  useEffect(() => {
    if (!hydrated) return;
    for (const tag of document.head.querySelectorAll("[data-ssr-head]"))
      tag.remove();
  }, [hydrated]);
  return hydrated ? <HeadContent /> : null;
}
/** Signed-in pages sit in the app shell; a lost session goes to sign-in. */
function Protected() {
  const session = useQuery(sessionOptions);
  const navigate = useNavigate();
  useEffect(() => {
    if (session.isSuccess && !session.data) void navigate({ to: "/sign-in" });
  }, [session.isSuccess, session.data, navigate]);
  return <AppShell />;
}
const root = createRootRoute({
  component: Root,
  // Custom code from the live site never runs in the app (PRD 80).
  beforeLoad: ({ location }) => leaveSiteCode(location),
  // Any screen can carry the demo tour's step (PRD 56).
  validateSearch: (search) => tourSearch.parse(search),
  head: () => ({
    meta: [
      { title: "Workspace" },
      { name: "description", content: "Account and organisation workspace" },
    ],
  }),
  notFoundComponent: () => (
    <main id="main-content" className="grid min-h-dvh place-items-center p-6">
      <EmptyState
        icon={<Compass />}
        title="Page not found"
        description="The link may be broken, or the page may have moved."
        action={
          <Button asChild>
            <Link to="/">Return home</Link>
          </Button>
        }
        secondary={
          <Button asChild variant="ghost">
            <Link to="/dashboard">Go to your dashboard</Link>
          </Button>
        }
      />
    </main>
  ),
  errorComponent: RootError,
});
// A tab on the build before a deploy reloads onto the new one; anything
// else says what went wrong in words, never a validator's raw output.
function RootError({ error, reset }: { error: unknown; reset: () => void }) {
  const stale = isStaleBuildError(error);
  const [reloading, setReloading] = useState(stale);
  useEffect(() => {
    if (stale && !reloadOntoNewBuild()) setReloading(false);
  }, [stale]);
  if (reloading) return null;
  const readable =
    error instanceof Error &&
    !(error instanceof z.ZodError) &&
    !error.message.trimStart().startsWith("[");
  return (
    <main id="main-content" className="grid min-h-dvh place-items-center p-6">
      <EmptyState
        icon={<TriangleAlert />}
        title={stale ? "This page has been updated" : "Something went wrong"}
        description={
          stale
            ? "Reload to get the latest version."
            : readable
              ? error.message
              : "The page couldn't load."
        }
        action={
          stale ? (
            <Button onClick={() => window.location.reload()}>Reload</Button>
          ) : (
            <Button onClick={reset}>Try again</Button>
          )
        }
      />
    </main>
  );
}
const publicRoute = createRoute({
  getParentRoute: () => root,
  id: "public",
});
// The public site: pages from the page editor, at their own addresses. The
// router waits for the page so the view transition crossfades to it.
const siteHome = createRoute({
  getParentRoute: () => root,
  path: "/",
  component: SiteView,
  // Keep the current page on screen until the next one is ready.
  pendingMs: 60_000,
  // A preload skips experiment assignment, so the real visit loads again; the
  // page itself comes from the query cache.
  preloadStaleTime: 0,
  loader: ({ location, preload }) =>
    loadSite(location.pathname, location.searchStr, preload),
  head: ({ loaderData, match }) => siteHead(loaderData, match.pathname),
});
const sitePage = createRoute({
  getParentRoute: () => root,
  path: "$",
  component: SiteView,
  // Keep the current page on screen until the next one is ready.
  pendingMs: 60_000,
  // A preload skips experiment assignment, so the real visit loads again; the
  // page itself comes from the query cache.
  preloadStaleTime: 0,
  loader: ({ location, preload }) =>
    loadSite(location.pathname, location.searchStr, preload),
  head: ({ loaderData, match }) => siteHead(loaderData, match.pathname),
});
// A preview link (PRD 81, part B): a page's draft for anyone with the link.
// The loader fetches it for the title; the view says when it's expired.
// `viewing` (PRD 94) shows an admin a locked page as that visitor.
const previewPage = createRoute({
  getParentRoute: () => root,
  path: "/preview/$token",
  validateSearch: (search) => previewSearch.parse(search),
  component: function Preview() {
    return (
      <PreviewView
        token={previewPage.useParams().token}
        viewing={previewPage.useSearch().viewing}
      />
    );
  },
  pendingMs: 60_000,
  loaderDeps: ({ search }) => ({ viewing: search.viewing }),
  loader: ({ params, deps }) =>
    queryClient
      .ensureQueryData(previewOptions(params.token, deps.viewing))
      .catch(() => null),
  head: ({ loaderData }) => previewHead(loaderData),
});
// A shared email (PRD 146, part C): an email as it would arrive, for
// anyone with the link.
const sharedEmail = createRoute({
  getParentRoute: () => root,
  path: "/preview/email/$token",
  component: function Shared() {
    return <SharedEmail token={sharedEmail.useParams().token} />;
  },
  head: () => previewHead(null),
});
// A shared compare (PRD 110, part B): two sides of a page for anyone with
// the link, and the frame that draws each. Public: the server reads which
// sides from the link, never from the address.
const sharedCompare = createRoute({
  getParentRoute: () => root,
  path: compareSharePagePath,
  validateSearch: (search) => compareShareSearch.parse(search),
  component: function Shared() {
    return <SharedCompare token={sharedCompare.useParams().token} />;
  },
  head: () => previewHead(null),
});
const sharedCompareFrame = createRoute({
  getParentRoute: () => root,
  path: compareShareFramePagePath,
  validateSearch: (search) => compareShareFrameSearch.parse(search),
  component: function SharedFrame() {
    return <SharedCompareFrame token={sharedCompareFrame.useParams().token} />;
  },
  head: () => previewHead(null),
});
// Free tools: public, inputs in the search params, nothing stored.
// While the site isn't live (PRD 92), visitors see its coming soon or
// maintenance page at these addresses too.
const closedSite = { beforeLoad: closedGuard } as const;
const toolsIndex = createRoute({
  getParentRoute: () => root,
  path: "/tools",
  component: ToolsIndex,
  ...closedSite,
  head: ({ loaderData, match }) =>
    closedHead(match.pathname) ?? toolsIndexHead(loaderData),
  loader: ({ context }) => (context.siteClosed ? undefined : loadToolSite()),
});
const toolRoutes = tools.map((tool) =>
  createRoute({
    getParentRoute: () => root,
    path: `/tools/${tool.slug}`,
    component: ToolView,
    ...closedSite,
    validateSearch: (search) => presentSearch(tool.search, search),
    head: ({ loaderData, match }) =>
      closedHead(match.pathname) ?? toolHead(tool, loaderData),
    loader: ({ context }) => (context.siteClosed ? undefined : loadTool(tool)),
    // Typing changes the search; the header and footer don't need reloading.
    staleTime: Number.POSITIVE_INFINITY,
  }),
);

// Answers library (PRD 34): the library, an answer, a topic and an author.
// The search box changes `q` without reloading the page; results come from
// the query cache.
const answersCommon = {
  getParentRoute: () => root,
  pendingMs: 60_000,
  notFoundComponent: AnswersNotFound,
  ...closedSite,
} as const;
const answersLibrary = createRoute({
  ...answersCommon,
  path: "/answers",
  component: AnswersLibraryPage,
  validateSearch: (search) => answersSearch.parse(search),
  loader: ({ context, location }) =>
    context.siteClosed
      ? undefined
      : loadLibrary(answersSearch.parse(location.search)),
  head: ({ loaderData, match }) =>
    closedHead(match.pathname) ?? libraryHead(loaderData),
});
const answerRoute = createRoute({
  ...answersCommon,
  path: "/answers/$slug",
  component: AnswerPage,
  // A preload doesn't use a free read, so the visit loads again (see
  // features/paywalls/preload.ts); the answer comes from the query cache.
  preloadStaleTime: 0,
  loader: ({ context, params, location, preload }) =>
    context.siteClosed
      ? undefined
      : loadAnswer(params.slug, null, location, preload),
  head: ({ loaderData, match }) =>
    closedHead(match.pathname) ?? answerHead(loaderData),
});
// A published translation (PRD 60) under its language's prefix. Only a
// language code matches, so any other address falls through to the site's
// pages; an answer with no translation into it is a 404.
const knownLanguage = <T extends { lang: string }>(params: T) =>
  siteLanguage(params.lang)?.code === params.lang ? params : false;
const translatedAnswer = createRoute({
  ...answersCommon,
  path: "/$lang/answers/$slug",
  params: { parse: (params) => knownLanguage(params) },
  component: AnswerPage,
  preloadStaleTime: 0,
  loader: ({ context, params, location, preload }) =>
    context.siteClosed
      ? undefined
      : loadAnswer(params.slug, params.lang, location, preload),
  head: ({ loaderData, match }) =>
    closedHead(match.pathname) ?? answerHead(loaderData),
});
const answersTopic = createRoute({
  ...answersCommon,
  path: "/topics/$slug",
  component: AnswersTopicPage,
  validateSearch: (search) => answersSearch.parse(search),
  loader: ({ context, params, location }) =>
    context.siteClosed
      ? undefined
      : loadTopic(params.slug, answersSearch.parse(location.search)),
  head: ({ loaderData, match }) =>
    closedHead(match.pathname) ?? topicHead(loaderData),
});
const answersAuthor = createRoute({
  ...answersCommon,
  path: "/authors/$slug",
  component: AnswersAuthorPage,
  loader: ({ context, params }) =>
    context.siteClosed ? undefined : loadAuthor(params.slug),
  head: ({ loaderData, match }) =>
    closedHead(match.pathname) ?? authorHead(loaderData),
});
// The glossary (PRD 96): the A–Z index, whose search filters the loaded
// terms as you type, and a term.
const glossaryCommon = {
  getParentRoute: () => root,
  pendingMs: 60_000,
  notFoundComponent: GlossaryNotFound,
  ...closedSite,
} as const;
const glossaryIndex = createRoute({
  ...glossaryCommon,
  path: "/glossary",
  component: GlossaryIndexPage,
  validateSearch: (search) => glossarySearch.parse(search),
  loader: ({ context, location }) =>
    context.siteClosed
      ? undefined
      : loadGlossary(glossarySearch.parse(location.search)),
  head: ({ loaderData, match }) =>
    closedHead(match.pathname) ?? glossaryIndexHead(loaderData),
});
const glossaryTerm = createRoute({
  ...glossaryCommon,
  path: "/glossary/$slug",
  component: GlossaryTermPage,
  loader: ({ context, params, location, preload }) =>
    context.siteClosed
      ? undefined
      : loadGlossaryTerm(params.slug, null, location, preload),
  head: ({ loaderData, match }) =>
    closedHead(match.pathname) ?? glossaryTermHead(loaderData),
});
// The glossary in a language the site offers (part B): its translated
// terms, a 404 when none is; a term with no translation into it is a 404.
const translatedGlossaryIndex = createRoute({
  ...glossaryCommon,
  path: "/$lang/glossary",
  params: { parse: (params) => knownLanguage(params) },
  component: GlossaryIndexPage,
  validateSearch: (search) => glossarySearch.parse(search),
  loader: ({ context, location, params }) =>
    context.siteClosed
      ? undefined
      : loadGlossary(glossarySearch.parse(location.search), params.lang),
  head: ({ loaderData, match }) =>
    closedHead(match.pathname) ?? glossaryIndexHead(loaderData),
});
const translatedGlossaryTerm = createRoute({
  ...glossaryCommon,
  path: "/$lang/glossary/$slug",
  params: { parse: (params) => knownLanguage(params) },
  component: GlossaryTermPage,
  loader: ({ context, params, location, preload }) =>
    context.siteClosed
      ? undefined
      : loadGlossaryTerm(params.slug, params.lang, location, preload),
  head: ({ loaderData, match }) =>
    closedHead(match.pathname) ?? glossaryTermHead(loaderData),
});
// Public docs (PRD 40): the index with its search, and a doc.
const docsCommon = {
  getParentRoute: () => root,
  pendingMs: 60_000,
  notFoundComponent: DocsNotFound,
  ...closedSite,
} as const;
const docsIndex = createRoute({
  ...docsCommon,
  path: "/docs",
  component: DocsIndexPage,
  validateSearch: (search) => publicDocsSearch.parse(search),
  loaderDeps: ({ search }) => ({ q: search.q }),
  loader: ({ context, deps }) =>
    context.siteClosed ? undefined : loadDocs(deps),
  head: ({ loaderData, match }) =>
    closedHead(match.pathname) ?? docsHead(loaderData),
});
// What changed in the docs (PRD 117).
const docsChanges = createRoute({
  ...docsCommon,
  path: "/docs/changes",
  component: DocsChangesPage,
  loader: ({ context }) => (context.siteClosed ? undefined : loadDocsChanges()),
  head: ({ loaderData, match }) =>
    closedHead(match.pathname) ?? docsChangesHead(loaderData),
});
const docRoute = createRoute({
  ...docsCommon,
  path: "/docs/$slug",
  component: DocPage,
  loader: ({ context, params }) =>
    context.siteClosed ? undefined : loadDoc(params.slug),
  head: ({ loaderData, match }) =>
    closedHead(match.pathname) ?? docHead(loaderData),
});
const translatedDoc = createRoute({
  ...docsCommon,
  path: "/$lang/docs/$slug",
  params: { parse: (params) => knownLanguage(params) },
  component: DocPage,
  loader: ({ context, params }) =>
    context.siteClosed ? undefined : loadDoc(params.slug, params.lang),
  head: ({ loaderData, match }) =>
    closedHead(match.pathname) ?? docHead(loaderData),
});
const authRoutes = (
  ["sign-in", "sign-up", "forgot-password", "reset-password"] as const
).map((mode) =>
  createRoute({
    getParentRoute: () => publicRoute,
    path: `/${mode}`,
    component: () => <AuthForm mode={mode} />,
    validateSearch: (search) => authSearch.parse(search),
    // Where a sign-in from the site lands (PRD 101), ready before it's
    // done; and the site's brand, known before the page first draws.
    loader: async () => {
      if (!isBrowser) return;
      void queryClient.prefetchQuery(membersLandingOptions);
      await loadSiteBrand();
    },
  }),
);
const twoFactor = createRoute({
  getParentRoute: () => publicRoute,
  path: "/two-factor",
  component: () => <TwoFactorPage redirect={twoFactor.useSearch().redirect} />,
  validateSearch: (search) => redirectSearch.parse(search),
  loader: () => (isBrowser ? loadSiteBrand() : undefined),
});
// A password sign-in that needs a second factor moves on without a reload.
onTwoFactorRequired(() => {
  const redirect = new URLSearchParams(window.location.search).get("redirect");
  void router.navigate({
    to: "/two-factor",
    search: { redirect: redirect ?? undefined },
  });
});
// A social, magic-link or SSO sign-in from the site comes back here, so
// where it lands is decided once it's known who signed in (PRD 101).
const signInDone = createRoute({
  getParentRoute: () => root,
  path: signInDonePath,
  validateSearch: (search) => signInDoneSearch.parse(search),
  beforeLoad: async ({ search }) => {
    if (!isBrowser) return;
    const destination = new URL(
      await landingAfterSignIn(null, search.from ?? null),
      window.location.origin,
    );
    throw redirect({
      to: destination.pathname,
      search: Object.fromEntries(destination.searchParams),
      replace: true,
    });
  },
});
async function requireSession(location: { href: string }) {
  let session: Awaited<ReturnType<typeof authClient.getSession>>["data"] = null;
  try {
    session = await queryClient.fetchQuery(sessionOptions);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401)
      throw redirect({ to: "/sign-in", search: { redirect: location.href } });
    throw error;
  }
  if (!session)
    throw redirect({ to: "/sign-in", search: { redirect: location.href } });
  return session;
}
const protectedRoute = createRoute({
  getParentRoute: () => root,
  id: "protected",
  component: Protected,
  beforeLoad: async ({ location }) => {
    const [session] = await Promise.all([
      requireSession(location),
      AppShell.preload?.(),
    ]);
    // New accounts set up their workspace first. Invitations skip it: joining
    // a team is the onboarding. The read-only demo can't save, so it skips too.
    if (
      !session.user.onboardedAt &&
      !isReadOnly(session.user.role) &&
      !location.pathname.startsWith("/invitations/")
    )
      throw redirect({
        to: "/onboarding",
        search: {
          redirect:
            location.pathname === "/dashboard" ? undefined : location.href,
        },
      });
  },
});
const onboarding = createRoute({
  getParentRoute: () => root,
  path: "/onboarding",
  component: OnboardingPage,
  validateSearch: (search) => onboardingSearch.parse(search),
  beforeLoad: async ({ location }) => {
    await requireSession(location);
  },
  // The site's brand in its header, as on the sign-up page before it.
  loader: () => (isBrowser ? loadSiteBrand() : undefined),
});
// Every component and pattern, with usage notes. Public, so designers and
// agents can open it without an account.
const designSystem = createRoute({
  getParentRoute: () => root,
  path: "/design-system",
  component: DesignSystemPage,
});
const dashboard = createRoute({
  getParentRoute: () => protectedRoute,
  path: "/dashboard",
  component: DashboardPage,
  validateSearch: (search) => dashboardSearch.parse(search),
});
const account = createRoute({
  getParentRoute: () => protectedRoute,
  path: "/account",
  component: AccountPage,
  validateSearch: (search) => accountSearch.parse(search),
});
// Organisation settings (PRD 90): the active organisation, a tab per
// address. `?organisationId=` switches to that organisation first.
const organisation = createRoute({
  getParentRoute: () => protectedRoute,
  path: "/organisation",
  component: OrganisationLayout,
  validateSearch: (search) => organisationSearch.parse(search),
  // Not on a hover's preload: switching is for when you actually go there.
  beforeLoad: async ({ location, search, preload }) => {
    if (preload) return;
    return {
      organisationSwitch: await settleActiveOrganisation(
        location,
        search.organisationId,
      ),
    };
  },
});
const organisationGeneral = createRoute({
  getParentRoute: () => organisation,
  path: "/",
  component: OrganisationGeneral,
});
const organisationMembers = createRoute({
  getParentRoute: () => organisation,
  path: "/members",
  component: OrganisationMembers,
});
const billing = createRoute({
  getParentRoute: () => organisation,
  path: "/billing",
  component: BillingPage,
  validateSearch: (search) => billingSearch.parse(search),
});
const sso = createRoute({
  getParentRoute: () => organisation,
  path: "/sso",
  component: SsoPage,
});
// An organisation's own audit log (PRD 68).
const organisationAudit = createRoute({
  getParentRoute: () => organisation,
  path: "/audit",
  component: OrganisationAuditPage,
  validateSearch: (search) => workspaceAuditSearch.parse(search),
});
// Organisation-scoped API keys & self-serve org webhooks (PRD 164).
const organisationApi = createRoute({
  getParentRoute: () => organisation,
  path: "/api",
  component: OrganisationApiPage,
});
// The old Organisations page's addresses, in emails and bookmarks:
// `/organisations` and `/organisations/<id>/<billing|sso|audit>`.
const toOrganisation = ({
  location,
}: {
  location: { pathname: string; searchStr: string; hash: string };
}) => {
  throw redirect({
    href: legacyOrganisationHref(
      location.pathname,
      location.searchStr,
      location.hash,
    ),
    replace: true,
  });
};
const legacyOrganisations = createRoute({
  getParentRoute: () => root,
  path: "/organisations",
  beforeLoad: toOrganisation,
});
const legacyOrganisation = createRoute({
  getParentRoute: () => root,
  path: "/organisations/$",
  beforeLoad: toOrganisation,
});
// The app's Support page (PRD 140, part B1): their conversations with the
// team, the open one in the path and a new one at /new. Under /account, not
// /support: a site may well have a page of its own there. It is the chat,
// so the bubble doesn't show on it (support/surface.ts).
const appSupport = createRoute({
  getParentRoute: () => protectedRoute,
  // Written out (it is `supportPagePath`): the design manifest reads route
  // paths as written, and docs coverage finds the screen by it.
  path: "/account/support",
  component: AppSupportPage,
  validateSearch: (search) => appSupportSearch.parse(search),
  staticData: { supportChat: true },
});
// The page reads which of these matched (useMatch); they draw nothing of
// their own.
const appSupportNew = createRoute({
  getParentRoute: () => appSupport,
  path: "new",
});
const appSupportConversation = createRoute({
  getParentRoute: () => appSupport,
  path: "$conversationId",
});
const affiliates = createRoute({
  getParentRoute: () => protectedRoute,
  path: "/affiliates",
  component: AffiliatePage,
  validateSearch: (search) => affiliateJoinSearch.parse(search),
});
// Buyer-owned custom member screens registered in apps/web/src/app/extensions.tsx (PRD 183).
const appExtensionPage = createRoute({
  getParentRoute: () => protectedRoute,
  path: "/app/$slug",
  component: function AppExtensionHost() {
    const { slug } = appExtensionPage.useParams();
    const entry = buyerWebApp.appBySlug.get(slug);
    if (!entry) return <MissingExtensionPage kind="app" slug={slug} />;
    const Page = entry.component;
    return <Page />;
  },
});
// The admin panel has its own Framer-style chrome. The role only decides what
// is shown; the server refuses every admin call from anyone else.
const adminRoute = createRoute({
  getParentRoute: () => root,
  path: "/admin",
  component: () => (
    <AdminGate contentEditors>
      <AdminShell />
    </AdminGate>
  ),
  beforeLoad: async ({ location }) => {
    await Promise.all([requireSession(location), AdminShell.preload?.()]);
  },
});
const adminOverview = createRoute({
  getParentRoute: () => adminRoute,
  path: "/",
  component: AdminOverviewPage,
});
const adminUsers = createRoute({
  getParentRoute: () => adminRoute,
  path: "users",
  component: AdminUsersPage,
  validateSearch: (search) => adminListSearch.parse(search),
});
const adminOrganisations = createRoute({
  getParentRoute: () => adminRoute,
  path: "organisations",
  component: AdminOrganisationsPage,
  validateSearch: (search) => adminListSearch.parse(search),
});
const adminSubscriptions = createRoute({
  getParentRoute: () => adminRoute,
  path: "subscriptions",
  component: AdminSubscriptionsPage,
  validateSearch: (search) => adminSubscriptionsSearch.parse(search),
});
const adminGifts = createRoute({
  getParentRoute: () => adminRoute,
  path: "gifts",
  component: AdminGiftsPage,
  validateSearch: (search) => adminListSearch.parse(search),
});
const adminPages = createRoute({
  getParentRoute: () => adminRoute,
  path: "pages",
  component: AdminPagesPage,
  validateSearch: (search) => pagesSearch.parse(search),
});
// Overlays (PRD 79, part C): listed apart from pages, edited in the editor.
const adminOverlays = createRoute({
  getParentRoute: () => adminRoute,
  path: "overlays",
  component: AdminOverlaysPage,
  validateSearch: (search) => overlayListSearch.parse(search),
});
const adminNewOverlay = createRoute({
  getParentRoute: () => adminRoute,
  path: "overlays/new",
  component: NewOverlayPage,
  validateSearch: (search) => overlayGallerySearch.parse(search),
});
// An overlay's results (PRD 88, part C).
const adminOverlayResults = createRoute({
  getParentRoute: () => adminRoute,
  path: "overlays/$overlayId",
  component: OverlayResultsPage,
  validateSearch: (search) => overlayResultsSearch.parse(search),
});
const adminSite = createRoute({
  getParentRoute: () => adminRoute,
  path: "site",
  component: AdminSiteSettingsPage,
});
// Each part of site settings is its own page; one component draws them all.
const adminSiteCode = createRoute({
  getParentRoute: () => adminRoute,
  path: "site/code",
  component: AdminSiteSettingsPage,
});
const adminSiteCookies = createRoute({
  getParentRoute: () => adminRoute,
  path: "site/cookies",
  component: AdminSiteSettingsPage,
});
const adminSiteLanguages = createRoute({
  getParentRoute: () => adminRoute,
  path: "site/languages",
  component: AdminSiteSettingsPage,
});
const adminSiteCountries = createRoute({
  getParentRoute: () => adminRoute,
  path: "site/countries",
  component: AdminSiteSettingsPage,
});
const adminSiteRedirects = createRoute({
  getParentRoute: () => adminRoute,
  path: "site/redirects",
  component: AdminSiteSettingsPage,
});
const adminSiteHeaders = createRoute({
  getParentRoute: () => adminRoute,
  path: "site/headers",
  component: AdminSiteSettingsPage,
});
const adminSiteFiles = createRoute({
  getParentRoute: () => adminRoute,
  path: "site/files",
  component: AdminSiteSettingsPage,
});
// Coming soon and maintenance mode (PRD 92).
const adminSiteStatus = createRoute({
  getParentRoute: () => adminRoute,
  path: "site/status",
  component: AdminSiteSettingsPage,
});
// Members' home (PRD 101).
const adminSiteMembers = createRoute({
  getParentRoute: () => adminRoute,
  path: "site/members",
  component: AdminSiteSettingsPage,
});
// The community's address (PRD 102, part A1).
const adminSiteCommunity = createRoute({
  getParentRoute: () => adminRoute,
  path: "site/community",
  component: AdminSiteSettingsPage,
});
// Everything the site owns as a zip, and the four lists (PRD 134).
const adminSiteExport = createRoute({
  getParentRoute: () => adminRoute,
  path: "site/export",
  component: AdminSiteSettingsPage,
});
const adminAnalytics = createRoute({
  getParentRoute: () => adminRoute,
  path: "analytics",
  component: AdminAnalyticsPage,
  validateSearch: (search) => analyticsSearch.parse(search),
});
// Who's on the site now (PRD 141, part A).
const adminLive = createRoute({
  getParentRoute: () => adminRoute,
  path: "live",
  component: AdminLivePage,
});
const adminExperiments = createRoute({
  getParentRoute: () => adminRoute,
  path: "experiments",
  component: AdminExperimentsPage,
  validateSearch: (search) => experimentListSearch.parse(search),
});
const adminNewExperiment = createRoute({
  getParentRoute: () => adminRoute,
  path: "experiments/new",
  component: NewExperimentPage,
  validateSearch: (search) => newExperimentSearch.parse(search),
});
const adminExperiment = createRoute({
  getParentRoute: () => adminRoute,
  path: "experiments/$experimentId",
  component: AdminExperimentPage,
  validateSearch: (search) => experimentSearch.parse(search),
});
const adminDocs = createRoute({
  getParentRoute: () => adminRoute,
  path: "docs",
  component: AdminDocsPage,
  validateSearch: (search) => docsSearch.parse(search),
});
// The public docs' coverage (PRD 117); the handbook has no page by its name.
const adminDocsCoverage = createRoute({
  getParentRoute: () => adminRoute,
  path: "docs/coverage",
  component: AdminDocsCoveragePage,
  validateSearch: (search) => docsCoverageSearch.parse(search),
});
const adminDocsPage = createRoute({
  getParentRoute: () => adminRoute,
  path: "docs/$slug",
  component: AdminDocsPage,
  validateSearch: (search) => docsSearch.parse(search),
});
const adminAgents = createRoute({
  getParentRoute: () => adminRoute,
  path: "agents",
  component: AdminAgentsPage,
  validateSearch: (search) => adminListSearch.parse(search),
});
// Agents → Analytics (PRD 113)
const adminAgentAnalytics = createRoute({
  getParentRoute: () => adminRoute,
  path: "agents/analytics",
  component: AdminAgentAnalyticsPage,
  validateSearch: (search) => agentAnalyticsSearch.parse(search),
});
// Agents → Jobs (PRD 152)
const adminAgentJobs = createRoute({
  getParentRoute: () => adminRoute,
  path: "agents/jobs",
  component: AdminAgentJobsPage,
  validateSearch: (search) => agentJobsSearch.parse(search),
});
const adminSetup = createRoute({
  getParentRoute: () => adminRoute,
  path: "setup",
  component: AdminSetupPage,
});
const adminAlerts = createRoute({
  getParentRoute: () => adminRoute,
  path: "alerts",
  component: AdminAlertsPage,
});
// The status page's incidents (PRD 72)
const adminStatus = createRoute({
  getParentRoute: () => adminRoute,
  path: "status",
  component: AdminStatusPage,
});
// Automations (PRD 82)
const adminAutomations = createRoute({
  getParentRoute: () => adminRoute,
  path: "automations",
  component: AdminAutomationsPage,
  validateSearch: (search) => automationsSearch.parse(search),
});
// Automations for people (PRD 123, part A): the list, and one in its editor
// with the People card's filter in the URL.
const adminAutomationFlows = createRoute({
  getParentRoute: () => adminRoute,
  path: "automations/people",
  component: AutomationFlowsPage,
});
const adminAutomationFlow = createRoute({
  getParentRoute: () => adminRoute,
  path: "automations/people/$flowId",
  component: AutomationFlowPage,
  validateSearch: (search) => flowSearch.parse(search),
});
// Segments of people (part B): the list, and one in its editor (`new` for
// one not saved yet).
const adminPeopleSegments = createRoute({
  getParentRoute: () => adminRoute,
  path: "automations/segments",
  component: PeopleSegmentsPage,
});
const adminPeopleSegment = createRoute({
  getParentRoute: () => adminRoute,
  path: "automations/segments/$segmentId",
  component: PeopleSegmentPage,
});
// Outbound webhooks (PRD 67)
const adminMedia = createRoute({
  getParentRoute: () => adminRoute,
  path: "media",
  component: AdminMediaPage,
  validateSearch: (search) => mediaSearch.parse(search),
});
const adminIntegrations = createRoute({
  getParentRoute: () => adminRoute,
  path: "integrations",
  component: AdminIntegrationsPage,
  validateSearch: (search) => integrationsSearch.parse(search),
});
// Hooks and guards in code (PRD 105)
const adminDevelopers = createRoute({
  getParentRoute: () => adminRoute,
  path: "developers",
  component: AdminDevelopersPage,
  validateSearch: (search) => developersSearch.parse(search),
});
// Runtime feature flags & gradual rollouts (PRD 166)
const adminFlags = createRoute({
  getParentRoute: () => adminRoute,
  path: "flags",
  component: AdminFlagsPage,
});
// Customer health score churn radar & NPS feedback (PRD 170)
const adminHealthSearch = z.object({
  tab: z.enum(["radar", "nps"]).optional().catch(undefined),
});
const adminHealth = createRoute({
  getParentRoute: () => adminRoute,
  path: "health",
  component: AdminHealthPage,
  validateSearch: (search) => adminHealthSearch.parse(search),
});
// Credit / token wallet & prepaid top-up packs (PRD 169)
const adminCredits = createRoute({
  getParentRoute: () => adminRoute,
  path: "credits",
  component: AdminCreditsPage,
});
// Buyer-owned custom Admin screens registered in apps/web/src/app/extensions.tsx (PRD 183).
const adminAppExtensionPage = createRoute({
  getParentRoute: () => adminRoute,
  path: "app/$slug",
  component: function AdminAppExtensionHost() {
    const { slug } = adminAppExtensionPage.useParams();
    const entry = buyerWebApp.adminBySlug.get(slug);
    if (!entry) return <MissingExtensionPage kind="admin" slug={slug} />;
    const Page = entry.component;
    return <Page />;
  },
});
// The design workspace (PRD 107): every page and component on a canvas.
const adminDesign = createRoute({
  getParentRoute: () => adminRoute,
  path: "design",
  component: AdminDesignPage,
  validateSearch: (search) => designSearch.parse(search),
});
// A component alone, at three widths, in all its states (PRD 108).
const adminDesignComponent = createRoute({
  getParentRoute: () => adminRoute,
  path: "design/c/$id",
  component: WorkshopComponentPage,
  validateSearch: (search) => workshopSearch.parse(search),
});
// A review board: each change's before and after (PRD 112).
const adminDesignBoard = createRoute({
  getParentRoute: () => adminRoute,
  path: "design/boards/$boardId",
  component: ReviewBoardPage,
  validateSearch: (search) => reviewBoardSearch.parse(search),
});
const adminAudit = createRoute({
  getParentRoute: () => adminRoute,
  path: "audit",
  component: AdminAuditPage,
  validateSearch: (search) => auditSearch.parse(search),
});
// Answers library (PRD 34)
const adminAnswers = createRoute({
  getParentRoute: () => adminRoute,
  path: "answers",
  component: AdminAnswersPage,
  validateSearch: (search) => adminAnswersSearch.parse(search),
});
// The glossary (PRD 96)
const adminGlossary = createRoute({
  getParentRoute: () => adminRoute,
  path: "glossary",
  component: AdminGlossaryPage,
  validateSearch: (search) => adminGlossarySearch.parse(search),
});
// Import from a CSV, Framer or Webflow (part B).
const adminGlossaryImport = createRoute({
  getParentRoute: () => adminRoute,
  path: "glossary/import",
  component: AdminGlossaryImportPage,
  validateSearch: (search) => glossaryImportSearch.parse(search),
});
const adminAudience = createRoute({
  getParentRoute: () => adminRoute,
  path: "audience",
  component: AdminAudiencePage,
  validateSearch: (search) => audienceSearch.parse(search),
});
const adminPaywalls = createRoute({
  getParentRoute: () => adminRoute,
  path: "paywalls",
  component: AdminPaywallsPage,
});
// Forms (PRD 73). The editor has its own panels, so it opens full screen.
const adminLinks = createRoute({
  getParentRoute: () => adminRoute,
  path: "links",
  component: AdminLinksPage,
  validateSearch: (search) => linksSearch.parse(search),
});
const adminLink = createRoute({
  getParentRoute: () => adminRoute,
  path: "links/$linkId",
  component: AdminLinkPage,
});
const adminLinkStats = createRoute({
  getParentRoute: () => adminRoute,
  path: "links/$linkId/stats",
  component: AdminLinkStatsPage,
  validateSearch: (search) => linkStatsSearch.parse(search),
});
const adminForms = createRoute({
  getParentRoute: () => adminRoute,
  path: "forms",
  component: AdminFormsPage,
  validateSearch: (search) => adminListSearch.parse(search),
});
const adminNewForm = createRoute({
  getParentRoute: () => adminRoute,
  path: "forms/new",
  component: NewFormPage,
  validateSearch: (search) => newFormSearch.parse(search),
});
const formEditor = createRoute({
  getParentRoute: () => root,
  path: "/admin/forms/$formId",
  validateSearch: (search) => formSearch.parse(search),
  component: () => (
    <AdminGate search>
      <div className="flex h-dvh flex-col bg-panel text-foreground">
        <FormPage />
      </div>
    </AdminGate>
  ),
  beforeLoad: async ({ location }) => {
    await requireSession(location);
  },
});
// Store (PRD 93, part A): products, categories and settings, each at its
// own address; a product opens inside the admin shell.
const adminStore = createRoute({
  getParentRoute: () => adminRoute,
  path: "store",
  component: AdminStorePage,
  validateSearch: (search) => storeProductsSearch.parse(search),
});
const adminStoreCategories = createRoute({
  getParentRoute: () => adminRoute,
  path: "store/categories",
  component: AdminStoreCategoriesPage,
  validateSearch: (search) => storeCategoriesSearch.parse(search),
});
const adminStoreDesigns = createRoute({
  getParentRoute: () => adminRoute,
  path: "store/designs",
  component: AdminStoreDesignsPage,
  validateSearch: (search) => storeDesignsSearch.parse(search),
});
const adminStoreSettings = createRoute({
  getParentRoute: () => adminRoute,
  path: "store/settings",
  component: AdminStoreSettingsPage,
});
const adminStoreDiscounts = createRoute({
  getParentRoute: () => adminRoute,
  path: "store/discounts",
  component: AdminStoreDiscountsPage,
});
const adminStoreProduct = createRoute({
  getParentRoute: () => adminRoute,
  path: "store/products/$productId",
  component: AdminStoreProductPage,
});
// Orders (PRD 93, part C): the list with its search and filter in the URL,
// and an order's page.
const adminStoreOrders = createRoute({
  getParentRoute: () => adminRoute,
  path: "store/orders",
  component: AdminStoreOrdersPage,
  validateSearch: (search) => storeOrdersSearch.parse(search),
});
const adminStoreOrder = createRoute({
  getParentRoute: () => adminRoute,
  path: "store/orders/$orderId",
  component: AdminStoreOrderPage,
});
// License keys (PRD 150, part A): the list with its search and status in
// the URL, and a key's page.
const adminStoreLicenses = createRoute({
  getParentRoute: () => adminRoute,
  path: "store/licenses",
  component: AdminLicensesPage,
  validateSearch: (search) => adminLicensesSearch.parse(search),
});
const adminStoreLicense = createRoute({
  getParentRoute: () => adminRoute,
  path: "store/licenses/$licenseId",
  component: AdminLicensePage,
});
// Feeds (PRD 103, part A): the product feeds Meta fetches, one feed's
// rules and health, and Meta's pixel and server events.
const adminStoreFeeds = createRoute({
  getParentRoute: () => adminRoute,
  path: "store/feeds",
  component: AdminFeedsPage,
});
const adminStoreFeedEvents = createRoute({
  getParentRoute: () => adminRoute,
  path: "store/feeds/events",
  component: AdminMetaEventsPage,
});
const adminStoreFeed = createRoute({
  getParentRoute: () => adminRoute,
  path: "store/feeds/$feedId",
  component: AdminFeedPage,
});
// Courses (PRD 99, part A): the list, and a course's outline, details
// and access, each tab at its own address.
const adminCourses = createRoute({
  getParentRoute: () => adminRoute,
  path: "courses",
  component: AdminCoursesPage,
  validateSearch: (search) => adminCoursesSearch.parse(search),
});
const adminCourse = createRoute({
  getParentRoute: () => adminRoute,
  path: "courses/$courseId",
  component: AdminCoursePage,
  validateSearch: (search) => adminCourseSearch.parse(search),
});
// Import from Kajabi or Teachable (part C2). A fixed segment, so it wins
// over a course id.
const adminCourseImport = createRoute({
  getParentRoute: () => adminRoute,
  path: "courses/import",
  component: AdminCourseImportPage,
  validateSearch: (search) => courseImportSearch.parse(search),
});
// Events (PRD 147, part A): every event, whoever it's for, and each on
// its own page ("new" for a new one).
const adminEvents = createRoute({
  getParentRoute: () => adminRoute,
  path: "events",
  component: AdminEventsPage,
  validateSearch: (search) => adminEventsSearch.parse(search),
});
const adminEvent = createRoute({
  getParentRoute: () => adminRoute,
  path: "events/$eventId",
  component: AdminEventPage,
  validateSearch: (search) => adminEventSearch.parse(search),
});
// Bookings (PRD 153, part A): the bookings, the types and the hours, the
// tab and upcoming or past in the URL.
const adminBookings = createRoute({
  getParentRoute: () => adminRoute,
  path: "bookings",
  component: AdminBookingsPage,
  validateSearch: (search) => adminBookingsSearch.parse(search),
});
// Community (PRD 102, part A1): spaces, groups and moderators.
const adminCommunity = createRoute({
  getParentRoute: () => adminRoute,
  path: "community",
  component: AdminCommunityPage,
});
// Comments (PRD 101, part B): the queue, every comment, and settings.
const adminComments = createRoute({
  getParentRoute: () => adminRoute,
  path: "comments",
  component: AdminCommentsPage,
  validateSearch: (search) => adminCommentsSearch.parse(search),
});
// Reviews (PRD 129): every review with Hide, and the settings.
const adminReviews = createRoute({
  getParentRoute: () => adminRoute,
  path: "reviews",
  component: AdminReviewsPage,
  validateSearch: (search) => adminReviewsSearch.parse(search),
});
// Public roadmap & MRR-weighted feature voting (PRD 167).
const roadmapRoute = createRoute({
  getParentRoute: () => root,
  path: "/roadmap",
  head: () =>
    routeHead(
      headFor({
        origin: siteOrigin(),
        path: "/roadmap",
        title: "Product Roadmap",
        description:
          "See what we're building next, upvote feature requests, and share feedback.",
      }),
    ),
  component: PublicRoadmapPage,
});
const adminRoadmap = createRoute({
  getParentRoute: () => adminRoute,
  path: "roadmap",
  component: AdminRoadmapPage,
});
// Support (PRD 140): the inbox, with the open conversation in the path.
const adminSupport = createRoute({
  getParentRoute: () => adminRoute,
  path: "support",
  component: AdminSupportPage,
  validateSearch: (search) => adminSupportSearch.parse(search),
});
const adminSupportConversation = createRoute({
  getParentRoute: () => adminSupport,
  path: "$conversationId",
  component: AdminSupportConversation,
});
// Where the bubble shows: its own page, not a conversation of the inbox.
const adminSupportSettings = createRoute({
  getParentRoute: () => adminRoute,
  path: "support/settings",
  component: AdminSupportSettingsPage,
});
// Reports, its range in the address (`?days=30`).
const adminSupportReports = createRoute({
  getParentRoute: () => adminRoute,
  path: "support/reports",
  component: AdminSupportReportsPage,
  validateSearch: (search) => adminSupportReportsSearch.parse(search),
});
// Newsletter (PRD 100, part A): posts, sending, and a post in the editor.
const adminNewsletter = createRoute({
  getParentRoute: () => adminRoute,
  path: "newsletter",
  component: AdminNewsletterPage,
  validateSearch: (search) => newsletterPostsSearch.parse(search),
});
const adminNewsletterSending = createRoute({
  getParentRoute: () => adminRoute,
  path: "newsletter/sending",
  component: AdminNewsletterSendingPage,
  validateSearch: (search) => newsletterSendingSearch.parse(search),
});
const adminNewsletterGrow = createRoute({
  getParentRoute: () => adminRoute,
  path: "newsletter/grow",
  component: AdminNewsletterGrowPage,
  validateSearch: (search) => newsletterGrowSearch.parse(search),
});
const adminNewsletterImport = createRoute({
  getParentRoute: () => adminRoute,
  path: "newsletter/import",
  component: AdminNewsletterImportPage,
  validateSearch: (search) => newsletterImportSearch.parse(search),
});
const adminNewsletterPodcast = createRoute({
  getParentRoute: () => adminRoute,
  path: "newsletter/podcast",
  component: AdminNewsletterPodcastPage,
});
const adminNewsletterPost = createRoute({
  getParentRoute: () => adminRoute,
  path: "newsletter/$postId",
  component: AdminNewsletterPostPage,
  validateSearch: (search) => newsletterPostSearch.parse(search),
});
// Admin → Emails (PRD 145, part A): every email in one
// list, by stream, with Campaigns and Templates as its views (PRD 146,
// part B).
const adminEmails = createRoute({
  getParentRoute: () => adminRoute,
  path: "email",
  component: AdminEmailsPage,
  validateSearch: (search) => emailListSearch.parse(search),
});
// Templates' and Campaigns' own addresses before PRD 146, in bookmarks
// and links: the list's view of each.
const adminEmailLibrary = createRoute({
  getParentRoute: () => adminRoute,
  path: "email/library",
  beforeLoad: () => {
    throw redirect({
      to: "/admin/email",
      search: { view: "templates" },
      replace: true,
    });
  },
});
const adminCampaigns = createRoute({
  getParentRoute: () => adminRoute,
  path: "email/campaigns",
  beforeLoad: () => {
    throw redirect({
      to: "/admin/email",
      search: { view: "campaigns" },
      replace: true,
    });
  },
});
// The list's address before PRD 145, in bookmarks.
const adminEmailTemplates = createRoute({
  getParentRoute: () => adminRoute,
  path: "email/templates",
  beforeLoad: () => {
    throw redirect({ to: "/admin/email", replace: true });
  },
});
// The landing pages of the audience's email links: never indexed.
const landing = (page: "ConfirmPage" | "UnsubscribePage" | "DownloadPage") =>
  lazyRouteComponent(() => import("../features/audience/landing"), page);
const emailHead =
  (title: string, description: string) =>
  ({ match }: { match: { pathname: string } }) =>
    routeHead(
      headFor({
        origin: siteOrigin(),
        path: match.pathname,
        title,
        description,
        noindex: true,
      }),
    );
const emailConfirm = createRoute({
  getParentRoute: () => root,
  path: "/email/confirm",
  validateSearch: (search) => emailLinkSearch.parse(search),
  head: emailHead(
    "Confirm your subscription",
    "Confirm your email subscription.",
  ),
  component: landing("ConfirmPage"),
});
const emailUnsubscribe = createRoute({
  getParentRoute: () => root,
  path: "/email/unsubscribe",
  validateSearch: (search) => emailLinkSearch.parse(search),
  head: emailHead("Unsubscribe", "Stop getting our emails."),
  component: landing("UnsubscribePage"),
});
const emailDownload = createRoute({
  getParentRoute: () => root,
  path: "/email/download",
  validateSearch: (search) => emailLinkSearch.parse(search),
  head: emailHead("Your download", "Open the download you asked for."),
  component: landing("DownloadPage"),
});
// A certificate of completion (PRD 99, part B2): its link is the proof,
// rendered whole on the server for share previews, never indexed.
const certificateRoute = createRoute({
  getParentRoute: () => root,
  path: "/certificates/$certificateId",
  component: CertificatePage,
  notFoundComponent: CertificateNotFound,
  pendingMs: 60_000,
  ...closedSite,
  loader: ({ context, params }) =>
    context.siteClosed ? undefined : loadCertificate(params.certificateId),
  head: ({ loaderData, match }) =>
    closedHead(match.pathname) ?? certificateHead(loaderData),
});
// The store's cart and checkout (PRD 93, part B): a visitor's own, so the
// server sends the shell and nothing here is indexed.
const cartRoute = createRoute({
  getParentRoute: () => root,
  path: "/cart",
  component: CartPage,
  ...closedSite,
  loader: ({ context }) => (context.siteClosed ? undefined : loadCart()),
  head: ({ match }) =>
    closedHead(match.pathname) ??
    cartHead("Your cart", "What's in your cart.", match.pathname),
});
const checkoutRoute = createRoute({
  getParentRoute: () => root,
  path: "/checkout",
  component: CheckoutPage,
  ...closedSite,
  loader: ({ context }) => (context.siteClosed ? undefined : loadCheckout()),
  head: ({ match }) =>
    closedHead(match.pathname) ??
    cartHead("Checkout", "Pay for your order.", match.pathname),
});
const checkoutCompleteRoute = createRoute({
  getParentRoute: () => root,
  path: "/checkout/complete",
  component: CheckoutCompletePage,
  ...closedSite,
  validateSearch: (search) => checkoutCompleteSearch.parse(search),
  loader: ({ context }) => (context.siteClosed ? undefined : loadCartChrome()),
  head: ({ match }) =>
    closedHead(match.pathname) ??
    cartHead("Thank you", "Your order.", match.pathname),
});
// An abandoned checkout's resume link (PRD 151): a secret, never indexed.
const checkoutResumeRoute = createRoute({
  getParentRoute: () => root,
  path: "/checkout/resume/$token",
  component: CheckoutResumePage,
  ...closedSite,
  loader: ({ context }) => (context.siteClosed ? undefined : loadCartChrome()),
  head: ({ match }) =>
    closedHead(match.pathname) ??
    cartHead("Your cart", "Come back to your cart.", match.pathname),
});
// Gift memberships (PRD 121): the server sends the shell for all three
// (appPaths), and none is indexed; a gift's link is a secret.
const giftBuyRoute = createRoute({
  getParentRoute: () => root,
  path: "/gift",
  component: GiftBuyPage,
  ...closedSite,
  validateSearch: (search) => giftBuySearch.parse(search),
  loader: ({ context }) => (context.siteClosed ? undefined : loadGiftBuy()),
  head: ({ match }) =>
    closedHead(match.pathname) ??
    cartHead(
      "Give a membership",
      "Give someone a term of a plan.",
      match.pathname,
    ),
});
const myGiftsRoute = createRoute({
  getParentRoute: () => root,
  path: "/gifts",
  component: MyGiftsPage,
  validateSearch: (search) => myGiftsSearch.parse(search),
  beforeLoad: async (options) => {
    const closed = await closedGuard(options);
    if (!closed.siteClosed) await requireSession(options.location);
    return closed;
  },
  loader: ({ context }) => (context.siteClosed ? undefined : loadMyGifts()),
  head: ({ match }) =>
    closedHead(match.pathname) ??
    cartHead("Your gifts", "Memberships you've given.", match.pathname),
});
const giftRedeemRoute = createRoute({
  getParentRoute: () => root,
  path: "/gift/$token",
  component: GiftRedeemPage,
  ...closedSite,
  loader: ({ context, params }) =>
    context.siteClosed ? undefined : loadGiftView(params.token),
  head: ({ match }) =>
    closedHead(match.pathname) ??
    cartHead("A gift for you", "A membership, given.", match.pathname),
});
// A ticket (PRD 147, part B1): the server sends the shell (appPaths), and
// it's never indexed; its link is the ticket.
const ticketRoute = createRoute({
  getParentRoute: () => root,
  path: "/tickets/$token",
  component: TicketPage,
  ...closedSite,
  loader: ({ context, params }) =>
    context.siteClosed ? undefined : loadTicket(params.token),
  head: ({ match }) =>
    closedHead(match.pathname) ??
    cartHead("Your ticket", "A ticket for an event.", match.pathname),
});
// Booking a session (PRD 153, part A): the server sends the shell for all
// three (appPaths), and none is indexed; a booking's link is a secret.
const bookListRoute = createRoute({
  getParentRoute: () => root,
  path: "/book",
  component: BookListPage,
  ...closedSite,
  loader: ({ context }) =>
    context.siteClosed ? undefined : loadBookingTypes(),
  head: ({ match }) =>
    closedHead(match.pathname) ??
    cartHead("Book a session", "Choose a session and a time.", match.pathname),
});
const bookRoute = createRoute({
  getParentRoute: () => root,
  path: "/book/$slug",
  component: BookPage,
  ...closedSite,
  // A preload skips the page's experiments, so the visit loads again.
  preloadStaleTime: 0,
  loader: ({ context, params, location, preload }) =>
    context.siteClosed ? null : loadBookingType(params.slug, location, preload),
  head: ({ loaderData, match }) =>
    closedHead(match.pathname) ??
    (loaderData
      ? siteHead(loaderData, match.pathname)
      : cartHead(
          "Book a session",
          "Choose a time that suits you.",
          match.pathname,
        )),
});
const bookingRoute = createRoute({
  getParentRoute: () => root,
  path: "/bookings/$token",
  component: BookingPage,
  ...closedSite,
  loader: ({ context, params }) =>
    context.siteClosed ? undefined : loadBooking(params.token),
  head: ({ match }) =>
    closedHead(match.pathname) ??
    cartHead("Your booking", "A booked session.", match.pathname),
});
// The door (PRD 147, part C1): an admin's by the event's id, door staff's
// by a signed link. Outside the app shell, made for a phone; never indexed.
const doorRoute = createRoute({
  getParentRoute: () => root,
  path: "/door/$id",
  validateSearch: (search) => doorSearch.parse(search),
  head: ({ match }) =>
    routeHead(
      headFor({
        origin: siteOrigin(),
        path: match.pathname,
        title: "The door",
        description: "Letting people in to an event.",
        noindex: true,
      }),
    ),
  component: lazyRouteComponent(() => import("../features/events/door/page")),
});
// The after-event email's "How was it?" (PRD 147, part C2): the score in
// the link is kept as it opens. Its link is the answer; never indexed.
const feedbackRoute = createRoute({
  getParentRoute: () => root,
  path: "/feedback/$token",
  head: ({ match }) =>
    routeHead(
      headFor({
        origin: siteOrigin(),
        path: match.pathname,
        title: "How was it?",
        description: "Say how an event went.",
        noindex: true,
      }),
    ),
  component: lazyRouteComponent(
    () => import("../features/events/messages/feedback-page"),
  ),
});
// An order's invoice (PRD 147, part C3): a sheet to print, outside the
// site's frame. Its link is the invoice; never indexed.
const invoiceRoute = createRoute({
  getParentRoute: () => root,
  path: "/invoices/$token",
  head: ({ match }) =>
    routeHead(
      headFor({
        origin: siteOrigin(),
        path: match.pathname,
        title: "Invoice",
        description: "An order's invoice.",
        noindex: true,
      }),
    ),
  component: lazyRouteComponent(() => import("../features/store/invoice-page")),
});
// The "stop these" link in a message to an event's attendees (PRD 147,
// part C2).
const emailEvents = createRoute({
  getParentRoute: () => root,
  path: "/email/events",
  head: emailHead(
    "Stop messages about this event",
    "Stop the messages an organiser sends to an event's attendees.",
  ),
  component: lazyRouteComponent(
    () => import("../features/events/messages/stop-page"),
  ),
});
// The "Manage what you get" link in every newsletter email (PRD 100).
const emailPreferences = createRoute({
  getParentRoute: () => root,
  path: "/email/preferences",
  validateSearch: (search) => newsletterPreferencesSearch.parse(search),
  head: emailHead(
    "Manage what you get",
    "Choose the newsletter topics you get, or stop them.",
  ),
  component: lazyRouteComponent(
    () => import("../features/newsletter/preferences"),
  ),
});
// A newsletter poll's answer links (PRD 120): the token is the vote.
const emailPoll = createRoute({
  getParentRoute: () => root,
  path: "/email/poll",
  head: emailHead("Your vote", "Your vote in the newsletter's poll."),
  component: lazyRouteComponent(
    () => import("../features/newsletter/poll-email"),
  ),
});
// The "Refer a friend" link in every newsletter email (PRD 100, part B).
const emailReferrals = createRoute({
  getParentRoute: () => root,
  path: "/email/referrals",
  validateSearch: (search) => newsletterPreferencesSearch.parse(search),
  head: emailHead(
    "Refer a friend",
    "Your newsletter referral link and what it has unlocked.",
  ),
  component: lazyRouteComponent(
    () => import("../features/newsletter/referrals"),
  ),
});
// The "turn these off" link in a course's reminders (PRD 99, part B1).
const emailCourseReminders = createRoute({
  getParentRoute: () => root,
  path: "/email/course-reminders",
  head: emailHead(
    "Course reminders",
    "Turn off a course's lesson and quiet-week reminders.",
  ),
  component: lazyRouteComponent(() => import("../features/courses/reminders")),
});
// The "stop these" link in a review request (PRD 129).
const emailReviewRequests = createRoute({
  getParentRoute: () => root,
  path: "/email/review-requests",
  head: emailHead(
    "Review requests",
    "Stop the emails that ask you for a review.",
  ),
  component: lazyRouteComponent(
    () => import("../features/reviews/requests-page"),
  ),
});
// Where a review request lands (PRD 129): the member's asks and reviews,
// with a thing's form open. Theirs alone, so it asks for a session.
const accountReviews = createRoute({
  getParentRoute: () => root,
  path: "/account/reviews",
  beforeLoad: ({ location }) => requireSession(location),
  head: emailHead("Your reviews", "Review what you bought or finished."),
  component: lazyRouteComponent(() => import("../features/reviews/write-page")),
});
// What's saved on this phone for offline (PRD 137). The device's alone, so
// it needs no session: offline, the service worker opens it when a page
// isn't saved.
const accountOffline = createRoute({
  getParentRoute: () => root,
  path: "/account/offline",
  head: emailHead("Saved on this phone", "Lessons saved for offline."),
  component: lazyRouteComponent(() => import("../features/offline/saved-page")),
});
// The "stop these emails" link in an automation's email (PRD 123, part A).
const emailAutomations = createRoute({
  getParentRoute: () => root,
  path: "/email/automations",
  head: emailHead(
    "Stop these emails",
    "Stop the automatic emails sent when something happens on your account.",
  ),
  component: lazyRouteComponent(
    () => import("../features/automations/email-link"),
  ),
});
// The "turn these off" link in a community email (PRD 102, part A2).
const emailCommunity = createRoute({
  getParentRoute: () => root,
  path: "/email/community",
  head: emailHead(
    "Community emails",
    "Turn off the community digest or a kind of community email.",
  ),
  component: lazyRouteComponent(
    () => import("../features/community/email-link"),
  ),
});
const affiliateAdmin = createRoute({
  getParentRoute: () => adminRoute,
  path: "affiliates",
  component: () => (
    <div className="flex-1 overflow-y-auto">
      <AffiliateAdminPage />
    </div>
  ),
  validateSearch: (search) => affiliateAdminSearch.parse(search),
});
// What the component view draws in its iframes: the component alone.
const designFrame = createRoute({
  getParentRoute: () => root,
  path: workshopFramePath,
  validateSearch: (search) => workshopFrameSearch.parse(search),
  component: () => (
    <AdminGate>
      <WorkshopFramePage />
    </AdminGate>
  ),
  beforeLoad: async ({ location }) => {
    await requireSession(location);
  },
});
// What the site's /ui-kit page draws in its iframes (PRD 108, part C2): a
// UI kit component alone, for anyone, as the workshop's frame draws it.
const uiKitFrame = createRoute({
  getParentRoute: () => root,
  path: uiKitFramePath,
  validateSearch: (search) => uiKitFrameSearch.parse(search),
  component: UiKitFramePage,
});
// Compare (PRD 110): two sides of a page, live, full window like the editor,
// and the frame that draws each side.
const designCompare = createRoute({
  getParentRoute: () => root,
  path: comparePath,
  validateSearch: (search) => designCompareSearch.parse(search),
  component: () => (
    <AdminGate search>
      <DesignCompare />
    </AdminGate>
  ),
  beforeLoad: async ({ location }) => {
    await requireSession(location);
  },
});
const designCompareFrame = createRoute({
  getParentRoute: () => root,
  path: compareFramePath,
  validateSearch: (search) => compareFrameSearch.parse(search),
  component: () => (
    <AdminGate>
      <DesignCompareFrame />
    </AdminGate>
  ),
  beforeLoad: async ({ location }) => {
    await requireSession(location);
  },
});
// The editor fills the window, outside the admin shell.
const pageEditor = createRoute({
  getParentRoute: () => root,
  path: "/admin/pages/$pageId/edit",
  validateSearch: (search) => pageEditorSearch.parse(search),
  component: () => (
    <AdminGate contentEditors search>
      <PageEditor />
    </AdminGate>
  ),
  beforeLoad: async ({ location }) => {
    await requireSession(location);
  },
});
// An email in the page editor (PRD 146), full window like it.
const campaignEmail = createRoute({
  getParentRoute: () => root,
  path: "/admin/email/campaigns/$campaignId",
  component: () => (
    <AdminGate search>
      <CampaignEmailPage />
    </AdminGate>
  ),
  beforeLoad: async ({ location }) => {
    await requireSession(location);
  },
});
const postEmail = createRoute({
  getParentRoute: () => root,
  path: "/admin/newsletter/$postId/design",
  component: () => (
    <AdminGate search>
      <PostEmailPage />
    </AdminGate>
  ),
  beforeLoad: async ({ location }) => {
    await requireSession(location);
  },
});
const eventMessageEmail = createRoute({
  getParentRoute: () => root,
  path: "/admin/events/$eventId/messages/$messageId",
  component: () => (
    <AdminGate search>
      <EventMessagePage />
    </AdminGate>
  ),
  beforeLoad: async ({ location }) => {
    await requireSession(location);
  },
});
// One account email (PRD 146, part C): the kind is in the URL.
const accountEmail = createRoute({
  getParentRoute: () => root,
  path: "/admin/email/templates/$kind",
  component: () => (
    <AdminGate search>
      <AccountEmailPage />
    </AdminGate>
  ),
  beforeLoad: async ({ location }) => {
    await requireSession(location);
  },
});
const templateEmail = createRoute({
  getParentRoute: () => root,
  path: "/admin/email/library/$id",
  component: () => (
    <AdminGate search>
      <TemplateEmailPage />
    </AdminGate>
  ),
  beforeLoad: async ({ location }) => {
    await requireSession(location);
  },
});
const automationEmail = createRoute({
  getParentRoute: () => root,
  path: "/admin/automations/people/$flowId/emails/$stepId",
  component: () => (
    <AdminGate search>
      <AutomationEmailPage />
    </AdminGate>
  ),
  beforeLoad: async ({ location }) => {
    await requireSession(location);
  },
});
// The email styles' old page, which drew them on a sample: there's no
// sample now (PRD 146, part C). Every email's editor has its Styles tab,
// so bookmarks go to the list.
const emailStyles = createRoute({
  getParentRoute: () => root,
  path: "/admin/email/design",
  beforeLoad: () => {
    throw redirect({ to: "/admin/email", replace: true });
  },
});
const variantEditor = createRoute({
  getParentRoute: () => root,
  path: "/admin/experiments/$experimentId/variants/$variantId/edit",
  validateSearch: (search) => variantEditorSearch.parse(search),
  component: () => (
    <AdminGate search>
      <VariantEditor />
    </AdminGate>
  ),
  beforeLoad: async ({ location }) => {
    await requireSession(location);
  },
});
// Two variants side by side, full window like the editor.
const compareVariants = createRoute({
  getParentRoute: () => root,
  path: "/admin/experiments/$experimentId/compare",
  component: () => (
    <AdminGate search>
      <CompareVariants />
    </AdminGate>
  ),
  validateSearch: (search) => compareSearch.parse(search),
  beforeLoad: async ({ location }) => {
    await requireSession(location);
  },
});
// Answers library (PRD 34): the answer editor fills the window too.
const answerEditor = createRoute({
  getParentRoute: () => root,
  path: "/admin/answers/$answerId/edit",
  component: () => (
    <AdminGate search>
      <AnswerEditor />
    </AdminGate>
  ),
  beforeLoad: async ({ location }) => {
    await requireSession(location);
  },
});
// The glossary (PRD 96): the term editor fills the window too.
const glossaryEditor = createRoute({
  getParentRoute: () => root,
  path: "/admin/glossary/$termId/edit",
  component: () => (
    <AdminGate search>
      <GlossaryEditor />
    </AdminGate>
  ),
  beforeLoad: async ({ location }) => {
    await requireSession(location);
  },
});
// A term's translation (PRD 96, part B), full window beside its original.
const glossaryTranslationEditor = createRoute({
  getParentRoute: () => root,
  path: "/admin/glossary/$termId/translations/$language",
  component: () => (
    <AdminGate search>
      <GlossaryTranslationEditor />
    </AdminGate>
  ),
  beforeLoad: async ({ location }) => {
    await requireSession(location);
  },
});
// An answer's translation (PRD 60), full window beside its original.
const answerTranslationEditor = createRoute({
  getParentRoute: () => root,
  path: "/admin/answers/$answerId/translations/$language",
  component: () => (
    <AdminGate search>
      <AnswerTranslationEditor />
    </AdminGate>
  ),
  beforeLoad: async ({ location }) => {
    await requireSession(location);
  },
});
// Pages used to live under /p/; old links go to the page's own address.
const legacyPage = createRoute({
  getParentRoute: () => root,
  path: "/p/$slug",
  beforeLoad: ({ params }) => {
    throw redirect({ href: `/${params.slug}`, replace: true });
  },
});
const invitation = createRoute({
  getParentRoute: () => protectedRoute,
  path: "/invitations/$invitationId",
  component: InvitationPage,
});
// A visit through an affiliate's link (?ref=<code>) is recorded and the code
// taken out of the address before the router reads it.
if (isBrowser) {
  // Click and visit goals of the experiments this visitor is in.
  watchGoalClicks();
  // Every followed link, for Admin → Analytics and experiment goals.
  watchLinkClicks();
  captureReferral({
    location: window.location,
    history: window.history,
    send: sendReferralVisit,
    track: (event) => analytics.track(event),
  });
  // A short link's token (?lt=, PRD 149), kept for the page's assign.
  captureLinkToken({ location: window.location, history: window.history });
  // A newsletter referral link (?friend=<code>, PRD 100 part B), kept for
  // the signup. Separate from affiliates: it never earns a commission.
  rememberFriend();
}
const routeTree = root.addChildren([
  publicRoute.addChildren([...authRoutes, twoFactor]),
  signInDone,
  onboarding,
  designSystem,
  siteHome,
  sitePage,
  previewPage,
  sharedEmail,
  sharedCompare,
  sharedCompareFrame,
  toolsIndex,
  ...toolRoutes,
  roadmapRoute,
  legacyPage,
  answersLibrary,
  answerRoute,
  translatedAnswer,
  answersTopic,
  answersAuthor,
  glossaryIndex,
  glossaryTerm,
  translatedGlossaryIndex,
  translatedGlossaryTerm,
  docsIndex,
  docsChanges,
  docRoute,
  translatedDoc,
  emailConfirm,
  emailUnsubscribe,
  emailDownload,
  certificateRoute,
  cartRoute,
  checkoutRoute,
  giftBuyRoute,
  myGiftsRoute,
  giftRedeemRoute,
  ticketRoute,
  bookListRoute,
  bookRoute,
  bookingRoute,
  doorRoute,
  feedbackRoute,
  invoiceRoute,
  checkoutCompleteRoute,
  checkoutResumeRoute,
  emailPreferences,
  emailPoll,
  emailCourseReminders,
  emailReviewRequests,
  accountReviews,
  accountOffline,
  emailCommunity,
  emailAutomations,
  emailEvents,
  emailReferrals,
  legacyOrganisations,
  legacyOrganisation,
  protectedRoute.addChildren([
    dashboard,
    account,
    appSupport.addChildren([appSupportNew, appSupportConversation]),
    organisation.addChildren([
      organisationGeneral,
      organisationMembers,
      billing,
      sso,
      organisationAudit,
      organisationApi,
    ]),
    affiliates,
    appExtensionPage,
    invitation,
  ]),
  adminRoute.addChildren([
    adminOverview,
    adminUsers,
    adminOrganisations,
    adminSubscriptions,
    adminGifts,
    adminPages,
    adminOverlays,
    adminNewOverlay,
    adminOverlayResults,
    adminMedia,
    adminAnalytics,
    adminLive,
    adminExperiments,
    adminNewExperiment,
    adminExperiment,
    affiliateAdmin,
    adminDocs,
    adminDocsCoverage,
    adminDocsPage,
    adminAgents,
    adminAgentAnalytics,
    adminAgentJobs,
    adminAudit,
    adminSetup,
    adminAlerts,
    adminStatus,
    adminAutomations,
    adminAutomationFlows,
    adminAutomationFlow,
    adminPeopleSegments,
    adminPeopleSegment,
    adminIntegrations,
    adminDevelopers,
    adminFlags,
    adminHealth,
    adminCredits,
    adminDesign,
    adminDesignComponent,
    adminDesignBoard,
    adminSite,
    adminSiteCode,
    adminSiteCookies,
    adminSiteLanguages,
    adminSiteCountries,
    adminSiteRedirects,
    adminSiteHeaders,
    adminSiteFiles,
    adminSiteStatus,
    adminSiteMembers,
    adminSiteCommunity,
    adminSiteExport,
    adminAnswers,
    adminGlossary,
    adminGlossaryImport,
    adminAudience,
    adminPaywalls,
    adminLinks,
    adminLink,
    adminLinkStats,
    adminForms,
    adminNewForm,
    adminStore,
    adminStoreCategories,
    adminStoreDesigns,
    adminStoreSettings,
    adminStoreDiscounts,
    adminStoreProduct,
    adminStoreOrders,
    adminStoreOrder,
    adminStoreLicenses,
    adminStoreLicense,
    adminStoreFeeds,
    adminStoreFeedEvents,
    adminStoreFeed,
    adminCourses,
    adminCourseImport,
    adminCourse,
    adminNewsletter,
    adminNewsletterSending,
    adminNewsletterGrow,
    adminNewsletterImport,
    adminNewsletterPodcast,
    adminNewsletterPost,
    adminEmails,
    adminEmailLibrary,
    adminCampaigns,
    adminEmailTemplates,
    adminEvents,
    adminEvent,
    adminBookings,
    adminCommunity,
    adminComments,
    adminReviews,
    adminRoadmap,
    adminSupport.addChildren([adminSupportConversation]),
    adminSupportSettings,
    adminSupportReports,
    adminAppExtensionPage,
  ]),
  pageEditor,
  designFrame,
  uiKitFrame,
  designCompare,
  designCompareFrame,
  formEditor,
  variantEditor,
  campaignEmail,
  postEmail,
  eventMessageEmail,
  accountEmail,
  templateEmail,
  automationEmail,
  emailStyles,
  compareVariants,
  answerEditor,
  answerTranslationEditor,
  glossaryEditor,
  glossaryTranslationEditor,
]);
/**
 * One router per browser tab, or per request when the server renders a page
 * (it passes a memory history).
 */
export function createAppRouter(options: { history?: RouterHistory } = {}) {
  return createRouter({
    routeTree,
    history: options.history,
    defaultPreload: "intent",
    defaultPendingComponent: PageLoading,
    defaultViewTransition: true,
    scrollRestoration: true,
    // Design records' ids (`ui:Button`) read as they are in the address.
    pathParamsAllowedCharacters: [":"],
  });
}
export type AppRouter = ReturnType<typeof createAppRouter>;
/** The browser's router. Undefined during a server render. */
export const router = (isBrowser ? createAppRouter() : undefined) as AppRouter;
// The router starts a view transition per navigation and never observes its
// `ready` promise. A navigation that interrupts another skips the first
// transition, which rejects `ready` with "Transition was skipped" and shows up
// as an unhandled error. A navigation in a background tab rejects it with
// InvalidStateError ("Document hidden"). Both are expected, so observe them.
const skippedTransition = new Set(["AbortError", "InvalidStateError"]);
if (typeof document !== "undefined" && document.startViewTransition) {
  const start = document.startViewTransition.bind(document);
  document.startViewTransition = ((update) => {
    const transition = start(update);
    transition.ready.catch((error: unknown) => {
      if (!(error instanceof DOMException && skippedTransition.has(error.name)))
        throw error;
    });
    return transition;
  }) as typeof document.startViewTransition;
}
if (isBrowser) {
  watchArrivals(router.history);
  router.subscribe("onResolved", ({ toLocation }) =>
    reportVisit(toLocation.pathname),
  );
  // The site page a sign-in starts from (PRD 101).
  router.subscribe("onResolved", ({ fromLocation, toLocation }) =>
    noteNavigation(fromLocation, toLocation),
  );
  // A paywall counts as shown once per page view (PRD 94).
  router.subscribe("onBeforeNavigate", ({ pathChanged }) => {
    if (pathChanged) forgetShown();
  });
}
declare module "@tanstack/react-router" {
  interface Register {
    router: AppRouter;
  }
}
