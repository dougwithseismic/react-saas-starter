import { opensAdmin } from "@repo/contracts";
import { Button, Feedback } from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
  redirect,
  useNavigate,
  useRouterState,
} from "@tanstack/react-router";
import { Menu } from "lucide-react";
import { lazy, useEffect, useRef } from "react";

const AccountPage = lazy(() => import("../features/account/page"));
const AffiliatePage = lazy(() => import("../features/affiliates/page"));
const AffiliateAdminPage = lazy(() => import("../features/admin/affiliates"));
const AdminOverviewPage = lazy(() => import("../features/admin/overview"));
const AdminDocsPage = lazy(() => import("../features/admin/docs"));
const AdminUsersPage = lazy(() => import("../features/admin/users"));
const AdminOrganisationsPage = lazy(
  () => import("../features/admin/organisations"),
);
const AdminSubscriptionsPage = lazy(
  () => import("../features/admin/subscriptions"),
);
const AdminPagesPage = lazy(() => import("../features/admin/pages"));
const AdminExperimentsPage = lazy(
  () => import("../features/admin/experiments"),
);
const AdminExperimentPage = lazy(() => import("../features/admin/experiment"));
const NewExperimentPage = lazy(
  () => import("../features/admin/experiment-new"),
);
const AdminAgentsPage = lazy(() => import("../features/admin/agents"));
const AdminAnalyticsPage = lazy(() => import("../features/admin/analytics"));
const VariantEditor = lazy(
  () => import("../features/experiments/variant-editor"),
);
const PageEditor = lazy(() => import("../features/editor/editor"));
const SiteView = lazy(() => import("../features/site/page"));
const BillingPage = lazy(() => import("../features/billing/page"));
const AuthForm = lazy(() =>
  import("../features/auth/forms").then((module) => ({
    default: module.AuthForm,
  })),
);

import { PageLoading } from "../components/query-state";
import {
  adminListSearch,
  affiliateAdminSearch,
  docsSearch,
  experimentListSearch,
  newExperimentSearch,
} from "../features/admin/search";
import { AdminGate, AdminShell } from "../features/admin/shell";
import {
  captureReferral,
  sendReferralVisit,
} from "../features/affiliates/referral";
import { affiliateJoinSearch } from "../features/affiliates/search";
import { AgentTools } from "../features/agent-tools/provider";
import { sessionOptions } from "../features/auth/queries";
import { PaymentBanner } from "../features/billing/banner";
import { billingSearch } from "../features/billing/search";
import { useChangelogNews } from "../features/changelog/queries";
import { loadSite } from "../features/site/queries";

const InvitationPage = lazy(
  () => import("../features/organisations/invitation"),
);
const OrganisationsPage = lazy(() => import("../features/organisations/page"));

import { analyticsSearch } from "../features/analytics/queries";
import { reportVisit, watchGoalClicks } from "../features/experiments/runtime";
import { organisationSearch } from "../features/organisations/search";
import {
  analytics,
  analyticsPath,
  watchEngagement,
  watchLinkClicks,
} from "../lib/analytics";
import { ApiError, authClient, unwrap } from "../lib/auth-client";
import { onRemoteAuthChange, publishAuthChange } from "../lib/auth-events";
import { queryClient } from "../lib/query-client";
import { useUiStore } from "../stores/ui-store";

function Root() {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const lastPage = useRef<string | null>(null);
  const session = useQuery(sessionOptions);
  useEffect(() => {
    if (session.isSuccess) analytics.identify(session.data?.user.id ?? null);
  }, [session.isSuccess, session.data?.user.id]);
  useEffect(() => {
    if (!session.isSuccess || lastPage.current === pathname) return;
    lastPage.current = pathname;
    const path = analyticsPath(pathname);
    analytics.track("page_viewed", { path });
  }, [pathname, session.isSuccess]);
  // Engagement counts only for a page view that was recorded.
  useEffect(
    () =>
      session.isSuccess ? watchEngagement(analyticsPath(pathname)) : undefined,
    [pathname, session.isSuccess],
  );
  const theme = useUiStore((state) => state.theme);
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    function update() {
      document.documentElement.dataset.theme =
        theme === "system" ? (media.matches ? "dark" : "light") : theme;
    }
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [theme]);
  useEffect(() => onRemoteAuthChange(() => void router.invalidate()), []);
  // index.html shows a loading bar until the first screen is ready.
  useEffect(() => document.getElementById("boot-loading")?.remove(), []);
  return (
    <>
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <Outlet />
      <AgentTools />
    </>
  );
}
function Public() {
  return (
    <>
      <header className="site-header">
        <Link to="/" className="brand">
          React SaaS Starter
        </Link>
        <Link to="/account">Your account</Link>
      </header>
      <Outlet />
    </>
  );
}
function Protected() {
  const session = useQuery(sessionOptions),
    navigate = useNavigate(),
    ui = useUiStore(),
    changelogNews = useChangelogNews();
  const signOut = useMutation({
    mutationFn: async () => unwrap(await authClient.signOut()),
    onSuccess: async () => {
      analytics.track("signed_out");
      analytics.reset();
      await queryClient.cancelQueries();
      queryClient.clear();
      publishAuthChange();
      await navigate({ to: "/sign-in" });
    },
  });
  useEffect(() => {
    if (session.isSuccess && !session.data) void navigate({ to: "/sign-in" });
  }, [session.isSuccess, session.data, navigate]);
  return (
    <div className="shell">
      {ui.navigationOpen && (
        <button
          type="button"
          className="mobile-backdrop"
          aria-label="Close navigation"
          onClick={ui.closeNavigation}
        />
      )}
      <aside className={`sidebar ${ui.navigationOpen ? "open" : ""}`}>
        <Link className="brand" to="/">
          React SaaS Starter
        </Link>
        <nav aria-label="Main navigation">
          <Link to="/account" onClick={ui.closeNavigation}>
            Account
          </Link>
          <Link to="/organisations" onClick={ui.closeNavigation}>
            Organisations
          </Link>
          <Link to="/affiliates" onClick={ui.closeNavigation}>
            Affiliates
          </Link>
          {opensAdmin(session.data?.user.role) && (
            <Link to="/admin" onClick={ui.closeNavigation}>
              Admin
            </Link>
          )}
          <Link
            to="/$"
            params={{ _splat: "changelog" }}
            onClick={ui.closeNavigation}
          >
            What's new
            {changelogNews && (
              <span className="nav-dot">
                <span className="sr-only">(new)</span>
              </span>
            )}
          </Link>
        </nav>
        <div className="sidebar-footer">
          <p className="user">{session.data?.user.email}</p>
          <label>
            Theme
            <select
              value={ui.theme}
              onChange={(event) =>
                ui.setTheme(event.target.value as "system" | "light" | "dark")
              }
            >
              <option value="system">System</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>
          <Feedback error={signOut.error?.message} />
          <Button
            variant="secondary"
            disabled={signOut.isPending}
            onClick={() => signOut.mutate()}
          >
            Sign out
          </Button>
        </div>
      </aside>
      <div className="app-main">
        <header className="app-header">
          <Button
            className="menu-toggle"
            variant="secondary"
            aria-label="Toggle navigation"
            aria-expanded={ui.navigationOpen}
            onClick={ui.toggleNavigation}
          >
            <Menu size={18} />
          </Button>
          <span>Account and organisation settings</span>
        </header>
        <PaymentBanner />
        <Outlet />
      </div>
    </div>
  );
}
const root = createRootRoute({
  component: Root,
  notFoundComponent: () => (
    <main id="main-content" className="page">
      <h1>Page not found</h1>
      <Link to="/">Return home</Link>
    </main>
  ),
  errorComponent: ({ error, reset }) => (
    <main id="main-content" className="page">
      <Feedback
        error={error instanceof Error ? error.message : "Something went wrong."}
      />
      <Button onClick={reset}>Try again</Button>
    </main>
  ),
});
const publicRoute = createRoute({
  getParentRoute: () => root,
  id: "public",
  component: Public,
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
});
const authRoutes = (
  ["sign-in", "sign-up", "forgot-password", "reset-password"] as const
).map((mode) =>
  createRoute({
    getParentRoute: () => publicRoute,
    path: `/${mode}`,
    component: () => <AuthForm mode={mode} />,
  }),
);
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
}
const protectedRoute = createRoute({
  getParentRoute: () => root,
  id: "protected",
  component: Protected,
  beforeLoad: ({ location }) => requireSession(location),
});
const account = createRoute({
  getParentRoute: () => protectedRoute,
  path: "/account",
  component: AccountPage,
});
const organisations = createRoute({
  getParentRoute: () => protectedRoute,
  path: "/organisations",
  component: OrganisationsPage,
  validateSearch: (search) => organisationSearch.parse(search),
});
const billing = createRoute({
  getParentRoute: () => protectedRoute,
  path: "/organisations/$organisationId/billing",
  component: BillingPage,
  validateSearch: (search) => billingSearch.parse(search),
});
const affiliates = createRoute({
  getParentRoute: () => protectedRoute,
  path: "/affiliates",
  component: AffiliatePage,
  validateSearch: (search) => affiliateJoinSearch.parse(search),
});
// The admin panel has its own Framer-style chrome. The role only decides what
// is shown; the server refuses every admin call from anyone else.
const adminRoute = createRoute({
  getParentRoute: () => root,
  path: "/admin",
  component: () => (
    <AdminGate>
      <AdminShell />
    </AdminGate>
  ),
  beforeLoad: ({ location }) => requireSession(location),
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
  validateSearch: (search) => adminListSearch.parse(search),
});
const adminPages = createRoute({
  getParentRoute: () => adminRoute,
  path: "pages",
  component: AdminPagesPage,
  validateSearch: (search) => adminListSearch.parse(search),
});
const adminAnalytics = createRoute({
  getParentRoute: () => adminRoute,
  path: "analytics",
  component: AdminAnalyticsPage,
  validateSearch: (search) => analyticsSearch.parse(search),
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
});
const adminDocs = createRoute({
  getParentRoute: () => adminRoute,
  path: "docs",
  component: AdminDocsPage,
  validateSearch: (search) => docsSearch.parse(search),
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
// The editor fills the window, outside the admin shell.
const pageEditor = createRoute({
  getParentRoute: () => root,
  path: "/admin/pages/$pageId/edit",
  component: () => (
    <AdminGate>
      <PageEditor />
    </AdminGate>
  ),
  beforeLoad: ({ location }) => requireSession(location),
});
const variantEditor = createRoute({
  getParentRoute: () => root,
  path: "/admin/experiments/$experimentId/variants/$variantId/edit",
  component: () => (
    <AdminGate>
      <VariantEditor />
    </AdminGate>
  ),
  beforeLoad: ({ location }) => requireSession(location),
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
export const router = createRouter({
  routeTree: root.addChildren([
    publicRoute.addChildren(authRoutes),
    siteHome,
    sitePage,
    legacyPage,
    protectedRoute.addChildren([
      account,
      organisations,
      billing,
      affiliates,
      invitation,
    ]),
    adminRoute.addChildren([
      adminOverview,
      adminUsers,
      adminOrganisations,
      adminSubscriptions,
      adminPages,
      adminAnalytics,
      adminExperiments,
      adminNewExperiment,
      adminExperiment,
      affiliateAdmin,
      adminDocs,
      adminDocsPage,
      adminAgents,
    ]),
    pageEditor,
    variantEditor,
  ]),
  defaultPreload: "intent",
  defaultPendingComponent: PageLoading,
  defaultViewTransition: true,
  scrollRestoration: true,
});
// The router starts a view transition per navigation and never observes its
// `ready` promise. A navigation that interrupts another skips the first
// transition, which rejects `ready` with "Transition was skipped" and shows up
// as an unhandled error. Skipping is expected, so observe it here.
if (typeof document !== "undefined" && document.startViewTransition) {
  const start = document.startViewTransition.bind(document);
  document.startViewTransition = ((update) => {
    const transition = start(update);
    transition.ready.catch((error: unknown) => {
      if (!(error instanceof DOMException && error.name === "AbortError"))
        throw error;
    });
    return transition;
  }) as typeof document.startViewTransition;
}
router.subscribe("onResolved", ({ toLocation }) =>
  reportVisit(toLocation.pathname),
);
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
