/*
 * Results by audience (PRD 44): the same per-variant numbers, split by
 * device, by where visitors first came from, or by country (PRD 61). A test
 * that wins on desktop and loses on phones looks flat overall; this is where
 * it shows. The server computes every number; the browser only compares
 * leaders. A bandit that learns per audience (PRD 53) also says which
 * variant each audience is being steered to.
 */
import {
  countryBreakdown,
  countryFlag,
  countryName,
  type Experiment,
  type ExperimentSegment,
  type ExperimentSegmentGroup,
  experimentLimits,
  segmentValueLabel,
} from "@repo/contracts";
import {
  ChanceMeter,
  cn,
  Segmented,
  SegmentedItem,
  SeriesSwatch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { Compass, Globe, Split, Users } from "lucide-react";
import { Loading, QueryError } from "../../components/query-state";
import { siteCountryOptions } from "../admin/queries";
import { formatMoney } from "../billing/copy";
import { ShowToAudience, ShowToCountry } from "./audience-rules";
import { LinkResults } from "./link-results";
import {
  count,
  percent,
  plural,
  segmentsOptions,
  signedPercent,
} from "./queries";

// "Best for phones", "Best for visitors from search".
const audienceName: Record<string, string> = {
  desktop: "desktop",
  phone: "phones",
  tablet: "tablets",
  search: "visitors from search",
  social: "visitors from social",
  direct: "direct visitors",
  other: "visitors from other sites",
};

/** How many links "Learning per link" names before pointing to By link. */
const linkLeaders = 6;

/**
 * The variant a contextual bandit steers each audience to (PRD 53): the
 * group's leader once every variant has enough visitors in it; until then
 * the group splits its traffic by weight.
 */
export function AudienceLeaders({ experiment }: { experiment: Experiment }) {
  const segment = experiment.context;
  const query = useQuery({
    ...segmentsOptions(experiment.id, segment ?? "device", experiment.status),
    enabled: !!segment,
  });
  // Small countries are added up for the table, but the bandit learns per
  // country, so "Other countries" has no leader of its own.
  const all = (query.data?.groups ?? []).filter(
    (group) =>
      group.value !== "unknown" &&
      !(segment === "country" && group.value === "other"),
  );
  if (!segment || all.length === 0) return null;
  // Links can be many: the busiest here, the rest under By audience → Link.
  const groups = segment === "link" ? all.slice(0, linkLeaders) : all;
  const label = (group: ExperimentSegmentGroup) =>
    segment === "link"
      ? (group.label ?? "A link")
      : segmentValueLabel(segment, group.value);
  return (
    <section
      aria-label="Best per audience"
      className="flex items-start gap-2.5 rounded-(--fr-radius) bg-(--fr-input) p-3 leading-[1.6]"
    >
      <Compass
        aria-hidden
        className="mt-0.5 size-3.5 shrink-0 text-(--fr-text-muted)"
      />
      <div className="grid gap-1">
        <h2 className="font-[550] text-foreground">Learning per {segment}</h2>
        <ul className="grid gap-0.5">
          {groups.map((group) => {
            const leader = group.variants.find(
              (variant) => variant.variantId === group.leaderId,
            );
            const who =
              segment === "country"
                ? `visitors in ${countryName(group.value)}`
                : segment === "link"
                  ? `visitors from ${label(group)}`
                  : (audienceName[group.value] ?? label(group));
            return (
              <li key={group.value}>
                {leader ? (
                  <>
                    Best for {who}:{" "}
                    <strong className="font-[550]">{leader.name}</strong>{" "}
                    <span className="text-(--fr-text-muted)">
                      ({percent(leader.best, 0)} likely)
                    </span>
                  </>
                ) : (
                  <>
                    {label(group)}:{" "}
                    <span className="text-(--fr-text-muted)">
                      splitting traffic until each variant has{" "}
                      {experimentLimits.minVisitors} visitors here
                    </span>
                  </>
                )}
              </li>
            );
          })}
        </ul>
        {all.length > groups.length && (
          <p className="text-(--fr-text-muted)">
            And {plural(all.length - groups.length, "more link")}: By link,
            under By audience, shows each.
          </p>
        )}
      </div>
    </section>
  );
}

/**
 * How likely an arm must be to be best before it counts as a group's leader.
 * Below this the group is close, and calling it "different" would be noise.
 */
const clearLead = 0.8;

/** The server's leader for a group, when it is clearly ahead. */
function leaderOf(group: ExperimentSegmentGroup) {
  const top = group.variants.find(
    (variant) => variant.variantId === group.leaderId,
  );
  return top && top.best >= clearLead ? top : null;
}

function Verdict({
  segment,
  groups,
}: {
  segment: ExperimentSegment;
  groups: ExperimentSegmentGroup[];
}) {
  // "on phones", "in Germany".
  const where = (value: string) =>
    segment === "country"
      ? `in ${segmentValueLabel(segment, value)}`
      : `on ${segmentValueLabel(segment, value).toLowerCase()}`;
  const read = groups
    // Neither can be targeted: no verdict for them.
    .filter((group) => group.value !== "unknown" && group.value !== "other")
    .map((group) => ({ group, leader: leaderOf(group) }))
    .filter(
      (
        entry,
      ): entry is {
        group: ExperimentSegmentGroup;
        leader: NonNullable<ReturnType<typeof leaderOf>>;
      } => entry.leader !== null,
    );
  if (read.length < 2) return null;
  const leaders = new Set(read.map((entry) => entry.leader.variantId));
  const split = leaders.size > 1;
  return (
    <div
      role="status"
      className={cn(
        "flex items-start gap-2.5 rounded-(--fr-radius) p-3 leading-[1.6]",
        split ? "bg-(--fr-warning-dimmed)" : "bg-(--fr-input)",
      )}
    >
      <Split
        aria-hidden
        className={cn(
          "mt-0.5 size-3.5 shrink-0",
          split ? "text-(--fr-warning)" : "text-(--fr-text-muted)",
        )}
      />
      <span>
        {split ? (
          <>
            <strong className="font-[550]">Different leaders: </strong>
            {read
              .map(
                ({ group, leader }) =>
                  `${leader.name} ${where(group.value)} (${percent(leader.best, 0)} likely best)`,
              )
              .join(", ")}
            . Shipping one variant to everyone may cost you a group.
          </>
        ) : (
          <>
            <strong className="font-[550]">
              {read[0]?.leader.name} leads in every group
            </strong>{" "}
            with a clear lead, so the overall result holds across them.
          </>
        )}
      </span>
    </div>
  );
}

function GroupCard({
  experiment,
  segment,
  group,
  total,
  currency,
}: {
  experiment: Experiment;
  segment: ExperimentSegment;
  group: ExperimentSegmentGroup;
  total: number;
  currency: string | null;
}) {
  const leader = leaderOf(group);
  const label = (value: string) => segmentValueLabel(segment, value);
  const perVisitor =
    experiment.reward === "revenue" && currency
      ? (variant: { revenuePerVisitor?: number }) =>
          `${formatMoney(variant.revenuePerVisitor ?? 0, currency, true)} a visitor`
      : null;
  return (
    <section
      aria-label={label(group.value)}
      className="grid content-start gap-2.5 rounded-(--fr-radius-card) border border-border bg-(--fr-card) p-3 shadow-(--fr-card-shadow)"
    >
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <h3 className="font-[550] text-foreground">{label(group.value)}</h3>
        <span className="text-(--fr-text-muted) tabular-nums">
          {count(group.visitors)} visitor{group.visitors === 1 ? "" : "s"}
          {total > 0 && ` · ${percent(group.visitors / total, 0)} of the test`}
          {group.visitors > 0 &&
            ` · ${percent(group.conversions / group.visitors)} convert`}
        </span>
      </div>
      <ul className="grid gap-2">
        {group.variants.map((variant, index) => (
          <li
            key={variant.variantId}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1"
          >
            <span className="flex min-w-0 items-center gap-2">
              <SeriesSwatch index={index} />
              <span className="truncate">{variant.name}</span>
              {leader?.variantId === variant.variantId && (
                <span className="text-(--fr-text-muted)">leads</span>
              )}
            </span>
            <span className="text-right text-(--fr-text-muted) tabular-nums">
              <span className="text-foreground">
                {variant.visitors ? percent(variant.rate) : "—"}
              </span>{" "}
              of {count(variant.visitors)}
              {perVisitor &&
                variant.visitors > 0 &&
                ` · ${perVisitor(variant)}`}
              {variant.uplift !== null &&
                variant.visitors > 0 &&
                ` · ${signedPercent(variant.uplift)}`}
            </span>
            {group.readable && (
              <span className="col-span-2 flex items-center gap-2">
                <ChanceMeter
                  label={`${variant.name} is best for ${label(group.value).toLowerCase()}`}
                  value={variant.best}
                  threshold={experimentLimits.winnerChance}
                  index={index}
                />
                <span className="w-9 text-right tabular-nums">
                  {percent(variant.best, 0)}
                </span>
              </span>
            )}
          </li>
        ))}
      </ul>
      {!group.readable && (
        <p className="flex items-start gap-1.5 text-(--fr-text-muted) leading-[1.6]">
          <Users aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          {group.value === "unknown"
            ? "Visitors from before this was recorded. Shown so the numbers add up."
            : `Too few to call: each variant needs ${experimentLimits.minVisitors} visitors here before its chance to be best means much.`}
        </p>
      )}
      <ShowToAudience
        experiment={experiment}
        segment={segment}
        value={group.value}
        leader={leader}
      />
    </section>
  );
}

/**
 * Results by country (PRD 61): a row per large country, the small ones added
 * up as "Other countries", so a test with visitors from fifty countries
 * still reads at a glance. Each row names its leader once it's clear.
 */
function CountryTable({
  experiment,
  groups,
  total,
  currency,
}: {
  experiment: Experiment;
  groups: ExperimentSegmentGroup[];
  total: number;
  currency: string | null;
}) {
  const revenue = experiment.reward === "revenue" && !!currency;
  return (
    <div className="overflow-hidden rounded-(--fr-radius-card) border border-border bg-(--fr-card) shadow-(--fr-card-shadow)">
      <Table aria-label="Results by country">
        <TableHeader>
          <TableRow className="hover:text-inherit">
            <TableHead>Country</TableHead>
            <TableHead className="text-right">Visitors</TableHead>
            <TableHead className="text-right max-sm:hidden">Convert</TableHead>
            {revenue && (
              <TableHead className="text-right max-sm:hidden">
                Per visitor
              </TableHead>
            )}
            <TableHead>Leader</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {groups.map((group) => {
            const leader = leaderOf(group);
            const named = group.value !== "other" && group.value !== "unknown";
            return (
              <TableRow key={group.value} className="last:border-b-0">
                <TableCell className="max-w-48">
                  <span className="flex min-w-0 items-center gap-2">
                    <span aria-hidden className="w-4 shrink-0 text-center">
                      {named ? (
                        countryFlag(group.value)
                      ) : (
                        <Globe className="inline size-3.5 text-(--fr-text-muted)" />
                      )}
                    </span>
                    <span
                      className={cn(
                        "truncate",
                        !named && "text-(--fr-text-muted)",
                      )}
                    >
                      {segmentValueLabel("country", group.value)}
                    </span>
                  </span>
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {count(group.visitors)}
                  {total > 0 && (
                    <span className="block text-(--fr-text-muted) text-[10px]">
                      {percent(group.visitors / total, 0)}
                    </span>
                  )}
                </TableCell>
                <TableCell className="text-right tabular-nums max-sm:hidden">
                  {group.visitors
                    ? percent(group.conversions / group.visitors)
                    : "—"}
                </TableCell>
                {revenue && (
                  <TableCell className="text-right tabular-nums max-sm:hidden">
                    {group.visitors
                      ? formatMoney(
                          (group.revenue ?? 0) / group.visitors,
                          currency,
                          true,
                        )
                      : "—"}
                  </TableCell>
                )}
                <TableCell className="max-w-44 whitespace-normal">
                  {group.value === "unknown" ? (
                    <span className="text-(--fr-text-muted)">—</span>
                  ) : leader ? (
                    <span className="flex min-w-0 items-baseline gap-1.5">
                      <span className="truncate font-[550] text-foreground">
                        {leader.name}
                      </span>
                      <span className="text-(--fr-text-muted) tabular-nums">
                        {percent(leader.best, 0)}
                      </span>
                    </span>
                  ) : (
                    <span className="text-(--fr-text-muted)">
                      {group.readable ? "Too close" : "Too few to call"}
                    </span>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

/** Above the country table while countries aren't coming in: how to start. */
function CountryNote({ groups }: { groups: ExperimentSegmentGroup[] }) {
  const country = useQuery(siteCountryOptions);
  if (!country.data) return null;
  const { header } = country.data;
  const unrecorded = groups.every((group) => group.value === "unknown");
  if (header && !unrecorded) return null;
  return (
    <p className="flex items-start gap-2.5 rounded-(--fr-radius) bg-(--fr-input) p-3 leading-[1.6]">
      <Globe
        aria-hidden
        className="mt-0.5 size-3.5 shrink-0 text-(--fr-text-muted)"
      />
      {header ? (
        <span>
          No visitor has brought the <code>{header}</code> header yet, so
          countries show as Not recorded. Check that your host adds it.
        </span>
      ) : (
        <span>
          Countries aren't recorded yet. Name your host's country header in{" "}
          <Link
            to="/admin/site/countries"
            className="text-tint hover:underline"
          >
            Site settings
          </Link>{" "}
          and new visitors are counted by country from then on.
        </span>
      )}
    </p>
  );
}

export function SegmentResults({ experiment }: { experiment: Experiment }) {
  const search = useSearch({ from: "/admin/experiments/$experimentId" });
  const navigate = useNavigate({ from: "/admin/experiments/$experimentId" });
  const view = search.segment ?? experiment.context ?? "device";
  const byLink = view === "link";
  // By link (PRD 149) has its own numbers; the rest split the test's.
  const segment: ExperimentSegment = byLink ? "device" : view;
  const query = useQuery({
    ...segmentsOptions(experiment.id, segment, experiment.status),
    enabled: !byLink,
  });
  const groups = query.data?.groups ?? [];
  const total = groups.reduce((sum, group) => sum + group.visitors, 0);
  return (
    <section aria-labelledby="by-audience" className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <h2 id="by-audience" className="mr-auto font-[550] text-foreground">
          By audience
        </h2>
        <Segmented
          type="single"
          aria-label="Split results by"
          value={view}
          onValueChange={(value) =>
            value &&
            void navigate({
              search: (prev) => ({
                ...prev,
                segment: value as ExperimentSegment | "link",
              }),
              replace: true,
              resetScroll: false,
            })
          }
          className="w-auto whitespace-nowrap"
        >
          <SegmentedItem value="device" className="px-2.5">
            Device
          </SegmentedItem>
          <SegmentedItem value="source" className="px-2.5">
            Source
          </SegmentedItem>
          <SegmentedItem value="country" className="px-2.5">
            Country
          </SegmentedItem>
          <SegmentedItem value="link" className="px-2.5">
            Link
          </SegmentedItem>
        </Segmented>
      </div>
      {byLink ? (
        <LinkResults experiment={experiment} />
      ) : query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <QueryError error={query.error} retry={() => query.refetch()} />
      ) : segment === "country" ? (
        <>
          <CountryNote groups={groups} />
          {groups.length === 0 ? (
            <div className="grid h-[120px] place-content-center rounded-(--fr-radius) border border-border border-dashed text-(--fr-text-muted)">
              No visitors yet.
            </div>
          ) : (
            <>
              <Verdict segment={segment} groups={groups} />
              <CountryTable
                experiment={experiment}
                groups={groups}
                total={total}
                currency={query.data?.currency ?? null}
              />
              <p className="text-(--fr-text-muted) leading-[1.6]">
                Country comes from the header your host adds, read when a
                visitor first sees the test. Countries past the largest{" "}
                {countryBreakdown.rows}, or under{" "}
                {percent(countryBreakdown.minShare, 0)} of the visitors whose
                country is known, are added up as Other countries. Each country
                is judged like the whole test; a winner is still called on the
                overall result.
              </p>
            </>
          )}
          <ShowToCountry experiment={experiment} />
        </>
      ) : groups.length === 0 ? (
        <div className="grid h-[120px] place-content-center rounded-(--fr-radius) border border-border border-dashed text-(--fr-text-muted)">
          No visitors yet.
        </div>
      ) : (
        <>
          <Verdict segment={segment} groups={groups} />
          <div className="grid grid-cols-2 gap-2.5 max-lg:grid-cols-1">
            {groups.map((group) => (
              <GroupCard
                key={group.value}
                experiment={experiment}
                segment={segment}
                group={group}
                total={total}
                currency={query.data?.currency ?? null}
              />
            ))}
          </div>
          <p className="text-(--fr-text-muted) leading-[1.6]">
            {segment === "device"
              ? "Device is read from the browser when a visitor first sees the test."
              : "Where a visitor first arrived from: a search engine, a social site, another site, or directly."}{" "}
            Each group is judged like the whole test; a winner is still called
            on the overall result.
          </p>
        </>
      )}
    </section>
  );
}
