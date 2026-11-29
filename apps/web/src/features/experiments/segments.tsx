/*
 * Results by audience (PRD 44): the same per-variant numbers, split by
 * device or by where visitors first came from. A test that wins on desktop
 * and loses on phones looks flat overall; this is where it shows. The server
 * computes every number; the browser only compares leaders. A bandit that
 * learns per audience (PRD 53) also says which variant each audience is
 * being steered to.
 */
import {
  type Experiment,
  type ExperimentSegment,
  type ExperimentSegmentGroup,
  experimentLimits,
  experimentSegmentLabel,
} from "@repo/contracts";
import {
  ChanceMeter,
  cn,
  Segmented,
  SegmentedItem,
  SeriesSwatch,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { Compass, Split, Users } from "lucide-react";
import { Loading, QueryError } from "../../components/query-state";
import { formatMoney } from "../billing/copy";
import { ShowToAudience } from "./audience-rules";
import { count, percent, segmentsOptions, signedPercent } from "./queries";

const label = (value: string) => experimentSegmentLabel[value] ?? value;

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
  const groups = (query.data?.groups ?? []).filter(
    (group) => group.value !== "unknown",
  );
  if (!segment || groups.length === 0) return null;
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
            const who = audienceName[group.value] ?? label(group.value);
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
                    {label(group.value)}:{" "}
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

function Verdict({ groups }: { groups: ExperimentSegmentGroup[] }) {
  const read = groups
    .filter((group) => group.value !== "unknown")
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
                  `${leader.name} on ${label(group.value).toLowerCase()} (${percent(leader.best, 0)} likely best)`,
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

export function SegmentResults({ experiment }: { experiment: Experiment }) {
  const search = useSearch({ from: "/admin/experiments/$experimentId" });
  const navigate = useNavigate({ from: "/admin/experiments/$experimentId" });
  const segment: ExperimentSegment =
    search.segment ?? experiment.context ?? "device";
  const query = useQuery(
    segmentsOptions(experiment.id, segment, experiment.status),
  );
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
          value={segment}
          onValueChange={(value) =>
            value &&
            void navigate({
              search: (prev) => ({
                ...prev,
                segment: value as ExperimentSegment,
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
        </Segmented>
      </div>
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <QueryError error={query.error} retry={() => query.refetch()} />
      ) : groups.length === 0 ? (
        <div className="grid h-[120px] place-content-center rounded-(--fr-radius) border border-border border-dashed text-(--fr-text-muted)">
          No visitors yet.
        </div>
      ) : (
        <>
          <Verdict groups={groups} />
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
