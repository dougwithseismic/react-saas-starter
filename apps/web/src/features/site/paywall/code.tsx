/*
 * `<Locked>` for coded pages (PRD 94): the same rule as the editor's
 * Locked block, for a part of a page written in React.
 *
 *   loader: () => loadLock({ plans: ["team"] }),
 *   ...
 *   <Locked rule={{ plans: ["team"] }}>
 *     <TeamReports />
 *   </Locked>
 *
 * The server decides: `loadLock` asks it in the route's loader, so a
 * server render draws the children only for visitors who pass, and
 * everyone else gets the paywall (the one named, else the site's
 * default) in their HTML instead. Without the loader it asks once the page
 * is in the browser, drawing nothing until it knows. The children's code
 * still ships in the page's bundle: keep data that's truly private behind
 * an API that checks access on the server too.
 *
 * Back from checkout or sign-up, the page's first `<Locked>` minds the
 * return as a site page does (PaywallReturn): it resumes the checkout,
 * waits for the webhook, tidies the address and puts the reader back.
 */
import {
  type AccessRule,
  type LockCheck,
  lockCheckSchema,
} from "@repo/contracts";
import {
  type QueryClient,
  queryOptions,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import {
  type ReactNode,
  useCallback,
  useId,
  useSyncExternalStore,
} from "react";
import { post } from "../../../lib/api";
import { queryClient } from "../../../lib/query-client";
import { visitorResolver } from "../visitor-resolver";
import { createClaims, useHeld } from "./claims";
import { PaywallReturn } from "./return";
import { FallbackPaywall, PaywallView } from "./view";

const lockCheckKey = ["site", "lock-check"] as const;

/** Whether the visitor passes `rule`, asked fresh on every page view. */
export const lockCheckOptions = (rule: AccessRule, paywall?: string | null) =>
  queryOptions({
    queryKey: [...lockCheckKey, rule, paywall ?? null],
    queryFn: () =>
      post("/api/site/lock-check", lockCheckSchema, {
        rule,
        paywall: paywall ?? null,
      }),
    staleTime: 0,
  });

/**
 * For a route's loader: decides on the server, so the first HTML already
 * has the children or the paywall. Never throws: a failed check draws
 * nothing locked.
 */
export function loadLock(
  rule: AccessRule,
  paywall?: string | null,
): Promise<LockCheck | null> {
  return queryClient
    .ensureQueryData(lockCheckOptions(rule, paywall))
    .catch(() => null);
}

// One `<Locked>` on a page draws its paywall over it; one minds the return.
const dialogs = createClaims();
const returns = createClaims();

/** The page's `<Locked>` checks, as drawn now. */
const drawnChecks = (client: QueryClient) =>
  client
    .getQueryCache()
    .findAll({ queryKey: lockCheckKey })
    .filter((query) => query.getObserversCount() > 0);
const dataOf = (query: { state: { data: unknown } }) =>
  query.state.data as LockCheck | undefined;

/** What the page's locks say, for the return: kept to a string so it's stable. */
function useLocksSummary() {
  const client = useQueryClient();
  const read = useCallback(() => {
    const checks = drawnChecks(client).map(dataOf);
    const closed = checks.filter((check) => check?.open === false);
    return JSON.stringify({
      closed: closed.length,
      paywall: closed[0]?.paywall?.id ?? null,
      signedOut: checks.some((check) => check?.signedIn === false),
    });
  }, [client]);
  const summary = useSyncExternalStore(
    (change) => client.getQueryCache().subscribe(change),
    read,
    read,
  );
  return JSON.parse(summary) as {
    closed: number;
    paywall: string | null;
    signedOut: boolean;
  };
}

/** Back from checkout or sign-up: the return, for the page's locks. */
function CodeReturn() {
  const client = useQueryClient();
  const summary = useLocksSummary();
  return (
    <PaywallReturn
      sealed={summary.closed > 0}
      paywall={summary.paywall}
      check={async () => {
        const closed = drawnChecks(client).filter(
          (query) => dataOf(query)?.open === false,
        );
        await client.refetchQueries({
          predicate: (query) => closed.includes(query),
        });
        return closed.some((query) => dataOf(query)?.open === true);
      }}
      reopen={() =>
        client.refetchQueries({ queryKey: lockCheckKey, type: "active" })
      }
      signedOutCopy={summary.signedOut}
    />
  );
}

/** The route's title, from its head: what `{page title}` stands for. */
function useRouteTitle() {
  return useRouterState({
    select: (state) => {
      for (const match of [...state.matches].reverse()) {
        for (const tag of match.meta ?? []) {
          const title = (tag as { title?: unknown } | undefined)?.title;
          if (typeof title === "string" && title) return title;
        }
      }
      return "";
    },
  });
}

export function Locked({
  rule,
  paywall,
  title,
  children,
}: {
  rule: AccessRule;
  /** The paywall's id from Admin → Overlays; the site's default without one. */
  paywall?: string;
  /** For the paywall's `{page title}`; the route's own title by default. */
  title?: string;
  children: ReactNode;
}) {
  const id = useId();
  const path = useRouterState({ select: (state) => state.location.pathname });
  const routeTitle = useRouteTitle();
  const check = useQuery(lockCheckOptions(rule, paywall));
  const shown = check.data?.paywall ?? null;
  const overPage = useHeld(
    dialogs,
    id,
    check.data?.open === false && shown?.settings.paywall.display === "page",
  );
  const minds = useHeld(returns, id, true);
  const back = minds && <CodeReturn />;
  if (!check.data) return back || null;
  if (check.data.open)
    return (
      <>
        {back}
        {children}
      </>
    );
  const lock = {
    node: id,
    rule,
    paywall: shown?.id ?? "",
    lock: "code" as const,
    pageTitle: title ?? routeTitle,
    path,
  };
  return (
    <div className="site" data-locked-code="">
      {back}
      {shown ? (
        <PaywallView
          paywall={shown}
          lock={lock}
          resolver={visitorResolver}
          overPage={overPage}
          home={path === "/" ? null : { name: "the home page", path: "/" }}
        />
      ) : (
        <FallbackPaywall lock={lock} />
      )}
    </div>
  );
}
