/*
 * The site audit's findings in Admin → Automations (PRD 82, part B): Run
 * now with its progress, the counts (each a filter in the URL), the
 * problems grouped by page with a link to fix each one, and the pages
 * nobody has changed in a while. The audit itself runs on the server.
 */
import {
  ageText,
  type SiteAudit,
  type SiteAuditGroup,
  type SiteAuditIssue,
  type SiteAuditIssueKind,
  type SiteAuditPage,
  type SiteAuditProgress,
  type SiteLanguageCode,
  siteAuditGroupIds,
  siteAuditGroupLabels,
  siteAuditGroupOf,
  siteAuditLimits,
  siteAuditProblems,
  siteAuditSkippedText,
  siteAuditStartSchema,
  staleDaysText,
  vitalsLimits,
} from "@repo/contracts";
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Progress,
  SettingsCard,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearch } from "@tanstack/react-router";
import {
  ArrowUpRight,
  CircleCheck,
  CloudOff,
  FileWarning,
  Gauge,
  Hash,
  Hourglass,
  ImageOff,
  type LucideIcon,
  PartyPopper,
  Play,
  ScanSearch,
  TextQuote,
  Unlink,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import { relativeTime } from "../account/shared";
import { adminKey, siteAuditOptions } from "./queries";

type Filter = SiteAuditGroup | "stale";

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count.toLocaleString()} ${count === 1 ? one : many}`;

const kindIcons: Record<SiteAuditIssueKind, LucideIcon> = {
  "broken-link": Unlink,
  "unpublished-link": Unlink,
  "broken-anchor": Hash,
  "missing-alt": ImageOff,
  "missing-description": TextQuote,
  "long-description": TextQuote,
  "slow-page": Gauge,
  "unreachable-link": CloudOff,
  "unchecked-page": FileWarning,
};
const filterIcons: Record<Filter, LucideIcon> = {
  links: Unlink,
  alt: ImageOff,
  descriptions: TextQuote,
  speed: Gauge,
  unreachable: CloudOff,
  unchecked: FileWarning,
  stale: Hourglass,
};
/** Worth a look rather than broken: shown in amber, not red. */
const warnings = new Set<Filter>([
  "speed",
  "unreachable",
  "unchecked",
  "stale",
]);
const warningKinds = new Set<SiteAuditIssueKind>([
  "slow-page",
  "unreachable-link",
  "unchecked-page",
]);
/** Tiles shown only when they count something: these are rare. */
const rare = new Set<Filter>(["unreachable", "unchecked"]);
/** Columns from the small breakpoint, by how many tiles show. */
const tileColumns: Record<number, string> = {
  5: "sm:grid-cols-5",
  6: "sm:grid-cols-3",
  7: "sm:grid-cols-4",
};
const filterLabels: Record<Filter, string> = {
  ...siteAuditGroupLabels,
  stale: "Pages to refresh",
};
const filters: Filter[] = [...siteAuditGroupIds, "stale"];

/** What a page is, when it isn't a plain page; the header and footer are named in the title. */
function kindLabel(page: SiteAuditPage) {
  const code = page.language?.toUpperCase();
  const inLanguage = (label: string) => (code ? `${label} · ${code}` : label);
  switch (page.kind) {
    case "translation":
      return inLanguage("Translation");
    case "header":
    case "footer":
      return code ? `On ${code} pages` : "On every page";
    case "not-found":
      return inLanguage("Not-found page");
    case "overlay":
      return inLanguage("Overlay");
    case "answer":
      return inLanguage("Answer");
    default:
      return null;
  }
}

/**
 * Opens the page, translation or answer in its editor; with `node`, a
 * page's editor opens at that block (selected, scrolled to, on a
 * breakpoint that shows it).
 */
function EditorLink({
  page,
  node,
  children,
  className,
}: {
  page: Pick<SiteAuditPage, "kind" | "pageId" | "language">;
  node?: string;
  children: ReactNode;
  className?: string;
}) {
  if (!page.pageId || page.kind === "other") return null;
  // A translation's code is one the site offers; the editor checks it.
  const language = (page.language ?? undefined) as SiteLanguageCode;
  if (page.kind === "answer")
    return language ? (
      <Link
        to="/admin/answers/$answerId/translations/$language"
        params={{ answerId: page.pageId, language }}
        className={className}
      >
        {children}
      </Link>
    ) : (
      <Link
        to="/admin/answers/$answerId/edit"
        params={{ answerId: page.pageId }}
        className={className}
      >
        {children}
      </Link>
    );
  return (
    <Link
      to="/admin/pages/$pageId/edit"
      params={{ pageId: page.pageId }}
      search={{ language, node }}
      className={className}
    >
      {children}
    </Link>
  );
}

const fixLink =
  "inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-(--fr-card-border) px-2 font-[550] text-[12px] text-foreground no-underline hover:bg-(--fr-input) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:self-start";

/** Where a problem is: the Layers name and a few words to spot it by. */
function whereText(issue: SiteAuditIssue) {
  if (!issue.block) return null;
  return issue.block.text
    ? `${issue.block.name} · “${issue.block.text}”`
    : issue.block.name;
}

function IssueRow({
  page,
  issue,
}: {
  page: SiteAuditPage;
  issue: SiteAuditIssue;
}) {
  const Icon = kindIcons[issue.kind];
  const where = whereText(issue);
  const slow = issue.kind === "slow-page";
  const warning = warningKinds.has(issue.kind);
  return (
    <li className="flex items-start gap-2.5 border-(--fr-card-border) border-t py-2.5 max-sm:flex-col max-sm:gap-1.5">
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <Icon
          aria-hidden
          className={`mt-0.5 size-3.5 shrink-0 ${warning ? "text-(--fr-warning)" : "text-destructive"}`}
        />
        <div className="grid min-w-0 gap-0.5">
          <span className="break-words text-foreground leading-[1.5]">
            {issue.message}
          </span>
          {where && (
            <span className="break-words text-(--fr-text-muted) text-[12px] leading-[1.5]">
              In Layers: {where}
            </span>
          )}
        </div>
      </div>
      <div className="max-sm:pl-6">
        {slow ? (
          <Link
            to="/admin/analytics"
            search={{ view: "speed", range: 28 }}
            className={fixLink}
          >
            See speed <ArrowUpRight aria-hidden className="size-3" />
          </Link>
        ) : (
          <EditorLink page={page} node={issue.block?.id} className={fixLink}>
            Open in editor <ArrowUpRight aria-hidden className="size-3" />
          </EditorLink>
        )}
      </div>
    </li>
  );
}

function PageFindings({
  page,
  issues,
  more,
}: {
  page: SiteAuditPage;
  issues: SiteAuditIssue[];
  more: number;
}) {
  const kind = kindLabel(page);
  return (
    <li
      aria-label={page.title}
      className="grid rounded-lg border border-(--fr-card-border) px-3 pt-2.5"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pb-2.5">
        <span className="min-w-0 break-words font-[550] text-foreground">
          {page.title}
        </span>
        {kind && <Badge variant="neutral">{kind}</Badge>}
        <Badge variant="count">{issues.length + more}</Badge>
        {page.path && (
          <a
            href={page.path}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-w-0 items-center gap-0.5 break-all font-mono text-(--fr-text-muted) text-[12px] hover:text-foreground hover:underline"
          >
            {page.path}
            <ArrowUpRight aria-hidden className="size-3 shrink-0" />
            <span className="sr-only">(opens the live page)</span>
          </a>
        )}
      </div>
      <ul aria-label={`Problems on ${page.title}`} className="grid">
        {issues.map((issue) => (
          <IssueRow
            // One per kind, block and address on a page; slow pages differ by message.
            key={`${issue.kind}|${issue.block?.id ?? ""}|${issue.target ?? ""}|${issue.message}`}
            page={page}
            issue={issue}
          />
        ))}
      </ul>
      {more > 0 && (
        <p className="border-(--fr-card-border) border-t py-2 text-(--fr-text-muted)">
          And {plural(more, "more problem")} on this page.
        </p>
      )}
    </li>
  );
}

function CountTiles({
  audit,
  active,
}: {
  audit: SiteAudit;
  active: Filter | undefined;
}) {
  const shown = filters.filter(
    (filter) => !rare.has(filter) || audit.counts[filter] > 0,
  );
  const odd = shown.length % 2 === 1;
  return (
    <nav aria-label="Filter findings">
      <ul
        className={`grid grid-cols-2 gap-2 ${tileColumns[shown.length] ?? "sm:grid-cols-4"}`}
      >
        {shown.map((filter) => {
          const count = audit.counts[filter];
          const Icon = count ? filterIcons[filter] : CircleCheck;
          const on = active === filter;
          const tone = !count
            ? "text-success"
            : warnings.has(filter)
              ? "text-(--fr-warning)"
              : "text-destructive";
          return (
            <li
              key={filter}
              className={`min-w-0 ${odd ? "last:max-sm:col-span-2" : ""}`}
            >
              <Link
                to="/admin/automations"
                search={{
                  recipe: "site-audit",
                  issues: on ? undefined : filter,
                }}
                replace
                resetScroll={false}
                aria-current={on ? "true" : undefined}
                aria-label={`${filterLabels[filter]}: ${count}${on ? ", showing only these" : ""}`}
                className={`grid h-full gap-0.5 rounded-lg border px-3 py-2.5 no-underline outline-none transition-colors hover:bg-(--fr-input)/60 focus-visible:ring-2 focus-visible:ring-ring ${on ? "border-foreground/40 bg-(--fr-input)/60" : "border-(--fr-card-border)"}`}
              >
                <span className="flex items-center gap-1.5 text-(--fr-text-muted)">
                  <Icon aria-hidden className={`size-3.5 shrink-0 ${tone}`} />
                  <span className="truncate">{filterLabels[filter]}</span>
                </span>
                <span className="font-[550] text-[15px] text-foreground tabular-nums">
                  {count.toLocaleString()}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function AllClear({ audit }: { audit: SiteAudit }) {
  return (
    <div
      role="status"
      className="flex items-start gap-3 rounded-lg border border-success/20 bg-success-dimmed px-3.5 py-3"
    >
      <PartyPopper
        aria-hidden
        className="mt-0.5 size-5 shrink-0 text-success"
      />
      <div className="grid gap-0.5">
        <p className="font-[550] text-foreground">All clear</p>
        <p className="text-(--fr-text-muted) leading-[1.6]">
          Every link lands, every image has alt text, every page has a
          description that fits, and no page is slow for real visitors.{" "}
          {plural(audit.checked.pages, "page")} and{" "}
          {plural(audit.checked.links, "link")} checked.
        </p>
      </div>
    </div>
  );
}

function StaleList({ audit }: { audit: SiteAudit }) {
  const span = staleDaysText(audit.staleDays);
  return (
    <section aria-labelledby="stale-heading" className="grid gap-2">
      <div className="grid gap-0.5">
        <h3 id="stale-heading" className="font-[550] text-foreground">
          Pages to refresh
        </h3>
        <p className="text-(--fr-text-muted) leading-[1.6]">
          {audit.counts.stale
            ? `Published pages nobody has changed in ${span}. Worth a read: prices, dates, names and screenshots go stale.`
            : `Every published page has changed in the last ${span}.`}
        </p>
      </div>
      {audit.stale.length > 0 && (
        <ul aria-label="Pages to refresh" className="grid">
          {audit.stale.map((page) => (
            <li
              key={page.pageId}
              className="flex items-center gap-3 border-(--fr-card-border) border-t py-2 max-sm:flex-col max-sm:items-start max-sm:gap-1.5"
            >
              <div className="grid min-w-0 flex-1 gap-0.5">
                <span className="break-words text-foreground">
                  {page.title}
                </span>
                <span className="break-all text-(--fr-text-muted) text-[12px]">
                  <span className="font-mono">{page.path}</span> · unchanged for{" "}
                  {ageText(page.days)}
                </span>
              </div>
              <EditorLink
                page={{ kind: "page", pageId: page.pageId, language: null }}
                className={fixLink}
              >
                Open in editor <ArrowUpRight aria-hidden className="size-3" />
              </EditorLink>
            </li>
          ))}
        </ul>
      )}
      {audit.counts.stale > audit.stale.length && (
        <p className="text-(--fr-text-muted)">
          And {plural(audit.counts.stale - audit.stale.length, "more page")}.
        </p>
      )}
    </section>
  );
}

function Findings({
  audit,
  active,
}: {
  audit: SiteAudit;
  active: Filter | undefined;
}) {
  const problems = siteAuditProblems(audit.counts);
  const group = active && active !== "stale" ? active : null;
  const pages = audit.pages
    .map((page) => ({
      page,
      issues: group
        ? page.issues.filter((issue) => siteAuditGroupOf(issue.kind) === group)
        : page.issues,
      // The ones left out can be of any kind, so a filter doesn't count them.
      more: group ? 0 : page.more,
    }))
    .filter((entry) => entry.issues.length > 0);
  const showProblems = active !== "stale";
  const showStale = !group;
  return (
    <div className="grid gap-4">
      {showProblems &&
        (problems === 0 ? (
          <AllClear audit={audit} />
        ) : group && pages.length === 0 ? (
          <p className="flex items-center gap-2 text-(--fr-text-muted)">
            <CircleCheck aria-hidden className="size-4 text-success" />
            No {filterLabels[group].toLowerCase()} found.
          </p>
        ) : (
          <ul aria-label="Problems by page" className="grid gap-2.5">
            {pages.map((entry) => (
              <PageFindings
                key={`${entry.page.kind}-${entry.page.pageId ?? entry.page.path}-${entry.page.language ?? ""}`}
                {...entry}
              />
            ))}
          </ul>
        ))}
      {showProblems && audit.truncated && (
        <p className="text-(--fr-text-muted)">
          Only the first problems are listed
          {audit.pagesLeftOut > 0 &&
            `, and ${plural(audit.pagesLeftOut, "more page")} with problems ${audit.pagesLeftOut === 1 ? "isn't" : "aren't"} shown`}
          ; the counts cover every one. Fix these and run the audit again to see
          the rest.
        </p>
      )}
      {showStale && <StaleList audit={audit} />}
      <p className="text-(--fr-text-muted) text-[12px] leading-[1.6]">
        {audit.externalChecked > 0 &&
          `Links to other sites: ${plural(audit.externalChecked, "address", "addresses")} checked, each once. `}
        {siteAuditSkippedText(audit)} A page is only called slow once it has{" "}
        {vitalsLimits.minSamples.toLocaleString()} speed readings from real
        visitors in the last {siteAuditLimits.speedDays} days.
      </p>
    </div>
  );
}

/** Who started the audit running now. */
function starterText(running: SiteAuditProgress) {
  if (running.startedBy) return running.startedBy;
  return running.trigger === "schedule" ? "the schedule" : "another admin";
}

function Running({ running }: { running: SiteAuditProgress }) {
  const { links } = running;
  const reading = running.total > 0 && running.checked >= running.total;
  const value = links
    ? links.total > 0
      ? (links.checked / links.total) * 100
      : undefined
    : running.total > 0 && !reading
      ? (running.checked / running.total) * 100
      : undefined;
  return (
    <div className="grid gap-2 rounded-lg bg-(--fr-input)/60 p-3">
      <Progress label="Site audit progress" value={value} />
      <p role="status" className="text-(--fr-text-muted)">
        {links
          ? `Checking links to other sites: ${links.checked.toLocaleString()} of ${links.total.toLocaleString()}…`
          : running.total === 0
            ? "Reading the live site…"
            : reading
              ? "Reading visitor speed and page history…"
              : `Checking page ${Math.min(running.checked + 1, running.total).toLocaleString()} of ${running.total.toLocaleString()}…`}{" "}
        <span className="break-all">Started by {starterText(running)}.</span>
      </p>
    </div>
  );
}

export function SiteAuditCard({
  readOnly,
  channelsOn,
}: {
  readOnly: boolean;
  channelsOn: boolean;
}) {
  const queryClient = useQueryClient();
  const state = useQuery(siteAuditOptions);
  const { issues: active } = useSearch({ from: "/admin/automations" });
  // The run this page is watching: the last saved run before it started,
  // so its end can tell a new result from one that never came.
  const watching = useRef<{ before: string | null } | null>(null);
  // A watched run that ended without saving anything, not even a failure.
  const [lost, setLost] = useState(false);
  const run = useMutation({
    mutationFn: () =>
      post(
        "/api/admin/automations/site-audit/run",
        siteAuditStartSchema,
        undefined,
      ),
    onMutate: () => {
      const current = queryClient.getQueryData(siteAuditOptions.queryKey);
      watching.current ??= { before: current?.run?.id ?? null };
      setLost(false);
    },
    onSuccess: ({ alreadyRunning, ...next }) => {
      if (alreadyRunning && next.running)
        toast.warning(
          `Already running, started by ${starterText(next.running)}`,
        );
      queryClient.setQueryData(siteAuditOptions.queryKey, next);
    },
    onError: (error) => {
      watching.current = null;
      toast.error(error.message);
    },
  });
  // When a run this page watched ends, the recipe's last run and the run
  // log catch up, and a note says how it went: finished only when a new
  // result was saved.
  const running = state.data?.running ?? null;
  const pending = run.isPending;
  useEffect(() => {
    if (!state.data) return;
    if (running) {
      watching.current ??= { before: state.data.run?.id ?? null };
      setLost(false);
      return;
    }
    if (!watching.current || pending) return;
    const { before } = watching.current;
    watching.current = null;
    void queryClient.invalidateQueries({
      queryKey: [...adminKey, "automations"],
    });
    const saved = state.data.run && state.data.run.id !== before;
    if (saved && !state.data.failed) {
      toast.success("Site audit finished");
      return;
    }
    toast.error("The site audit didn't finish");
    if (!state.data.failed) setLost(true);
  }, [running, pending, state.data, queryClient]);

  const busy = Boolean(running) || run.isPending;
  const runButton = !readOnly && (
    <Button
      size="sm"
      variant={state.data?.audit ? "secondary" : "primary"}
      loading={busy}
      disabled={busy}
      onClick={() => run.mutate()}
    >
      <Play /> {busy ? "Running…" : "Run now"}
    </Button>
  );
  const audit = state.data?.audit ?? null;
  return (
    <SettingsCard
      title="Findings"
      description="What the latest audit found on the live site, page by page, with a link to fix each problem."
    >
      {state.isPending ? (
        <Loading />
      ) : state.isError ? (
        <QueryError error={state.error} retry={() => state.refetch()} />
      ) : (
        <div className="grid gap-3.5">
          {(audit || running) && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="min-w-0 flex-1 text-(--fr-text-muted) leading-[1.5]">
                {audit ? (
                  <>
                    Checked{" "}
                    <time
                      dateTime={audit.checkedAt}
                      title={new Date(audit.checkedAt).toLocaleString()}
                    >
                      {relativeTime(audit.checkedAt)}
                    </time>
                    : {plural(audit.checked.pages, "page")},{" "}
                    {plural(audit.checked.links, "link")} and{" "}
                    {plural(audit.checked.images, "image")}.
                  </>
                ) : (
                  "The first audit is running."
                )}{" "}
                {!readOnly &&
                  (channelsOn
                    ? "Run now sends to the channels that are on."
                    : "Nothing is sent until a channel is on.")}
              </p>
              {runButton}
            </div>
          )}
          {running && <Running running={running} />}
          {!running && state.data.failed ? (
            <Alert tone="danger" title="The last audit didn't finish">
              {state.data.failed.message}{" "}
              <span className="text-(--fr-text-muted)">
                ({relativeTime(state.data.failed.at)})
              </span>
            </Alert>
          ) : (
            !running &&
            lost && (
              <Alert tone="danger" title="The last audit didn't finish">
                It stopped without saving a result, so nothing was sent. Run it
                again.
              </Alert>
            )
          )}
          {audit ? (
            <>
              <CountTiles audit={audit} active={active} />
              <Findings audit={audit} active={active} />
            </>
          ) : (
            !running && (
              <EmptyState
                icon={<ScanSearch />}
                title="No audit yet"
                description={
                  readOnly
                    ? "Once an admin runs it, or it runs on its schedule, what it finds shows here."
                    : "Check every published page for broken links, images without alt text, missing descriptions and slow pages. It runs in the background: a few seconds for most sites, a few minutes with many links to other sites."
                }
                action={runButton || undefined}
              />
            )
          )}
        </div>
      )}
    </SettingsCard>
  );
}
