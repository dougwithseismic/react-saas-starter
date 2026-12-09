/*
 * Results by link (PRD 149): the people each short link or QR code brought
 * into the test, by variant, and apart from them the people a link pinned
 * to one variant. Pinned people never count in the test's results, chance
 * to win or allocation; this is where they show.
 */
import {
  type Experiment,
  type ExperimentLinkResults,
  type ExperimentSegmentGroup,
  experimentLimits,
} from "@repo/contracts";
import { SeriesSwatch } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Compass, Link2, Pin } from "lucide-react";
import { Loading, QueryError } from "../../components/query-state";
import { linkName } from "../links/shared";
import {
  count,
  experimentLinksOptions,
  percent,
  plural,
  segmentsOptions,
} from "./queries";

function LinkName({
  link,
}: {
  link: { linkId: string; key: string; title: string };
}) {
  return (
    <Link
      to="/admin/links/$linkId/stats"
      params={{ linkId: link.linkId }}
      className="min-w-0 truncate font-[550] text-foreground hover:underline"
    >
      {linkName(link)}
    </Link>
  );
}

/**
 * For a bandit that learns per link (PRD 149 part B): the variant it steers
 * this link's visitors to, or that it's still splitting them.
 */
function LinkLeader({ group }: { group: ExperimentSegmentGroup }) {
  const leader = group.variants.find(
    (variant) => variant.variantId === group.leaderId,
  );
  return (
    <p className="flex items-start gap-2 text-(--fr-text-muted) leading-[1.6]">
      <Compass aria-hidden className="mt-1 size-3.5 shrink-0" />
      {leader ? (
        <span>
          Best for this link:{" "}
          <strong className="font-[550] text-foreground">{leader.name}</strong>{" "}
          ({percent(leader.best, 0)} likely)
        </span>
      ) : (
        <span>
          Splitting this link's visitors until each variant has{" "}
          {experimentLimits.minVisitors} of them
        </span>
      )}
    </p>
  );
}

function LinkCard({
  link,
  total,
  group,
}: {
  link: ExperimentLinkResults["links"][number];
  total: number;
  group?: ExperimentSegmentGroup;
}) {
  return (
    <section
      aria-label={linkName(link)}
      className="grid min-w-0 content-start gap-2.5 rounded-(--fr-radius-card) border border-border bg-(--fr-card) p-3 shadow-(--fr-card-shadow)"
    >
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <LinkName link={link} />
        <span className="text-(--fr-text-muted) tabular-nums">
          {plural(link.visitors, "visitor")}
          {total > 0 && ` · ${percent(link.visitors / total, 0)} of the test`}
          {link.visitors > 0 &&
            ` · ${percent(link.conversions / link.visitors)} convert`}
        </span>
      </div>
      <ul className="grid gap-2">
        {link.variants.map((variant, index) => (
          <li
            key={variant.variantId}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3"
          >
            <span className="flex min-w-0 items-center gap-2">
              <SeriesSwatch index={index} />
              <span className="truncate">{variant.name}</span>
            </span>
            <span className="text-right text-(--fr-text-muted) tabular-nums">
              <span className="text-foreground">
                {variant.visitors ? percent(variant.rate) : "—"}
              </span>{" "}
              of {count(variant.visitors)}
            </span>
          </li>
        ))}
      </ul>
      {group && <LinkLeader group={group} />}
    </section>
  );
}

function PinnedLinks({ rows }: { rows: ExperimentLinkResults["pinnedLinks"] }) {
  if (rows.length === 0) return null;
  return (
    <section
      aria-labelledby="pinned-by-links"
      data-pinned-links=""
      className="grid gap-2 rounded-(--fr-radius) bg-(--fr-input) p-3 leading-[1.6]"
    >
      <h3
        id="pinned-by-links"
        className="flex items-center gap-2 font-[550] text-foreground"
      >
        <Pin aria-hidden className="size-3.5 text-(--fr-text-muted)" />
        Pinned by links (not in the test)
      </h3>
      <ul className="grid gap-1">
        {rows.map((row) => (
          <li
            key={`${row.linkId}:${row.variantId}`}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3"
          >
            <span className="flex min-w-0 items-baseline gap-1.5">
              <LinkName link={row} />
              <span className="shrink-0 text-(--fr-text-muted)">
                → {row.variantName}
              </span>
            </span>
            <span className="text-right text-(--fr-text-muted) tabular-nums">
              {count(row.visitors)} ·{" "}
              {row.visitors ? percent(row.conversions / row.visitors) : "—"}{" "}
              convert
            </span>
          </li>
        ))}
      </ul>
      <p className="text-(--fr-text-muted)">
        These links open one variant, so everyone they sent saw it whatever the
        test would have picked. Their conversions and revenue still count for
        the site, never for the test.
      </p>
    </section>
  );
}

export function LinkResults({ experiment }: { experiment: Experiment }) {
  const query = useQuery(
    experimentLinksOptions(experiment.id, experiment.status),
  );
  // A bandit learning per link: what it steers each link's visitors to.
  const learning = useQuery({
    ...segmentsOptions(experiment.id, "link", experiment.status),
    enabled: experiment.context === "link",
  });
  if (query.isPending) return <Loading />;
  if (query.isError)
    return <QueryError error={query.error} retry={() => query.refetch()} />;
  const { links, pinnedLinks, assignments, pinned } = query.data;
  const total = assignments - pinned;
  const groups = new Map(
    (learning.data?.groups ?? []).map((group) => [group.value, group]),
  );
  return (
    <>
      {links.length === 0 && pinnedLinks.length === 0 ? (
        <div className="grid h-[120px] place-content-center rounded-(--fr-radius) border border-border border-dashed px-4 text-center text-(--fr-text-muted)">
          No visitors from short links or QR codes yet.
        </div>
      ) : links.length > 0 ? (
        <div className="grid grid-cols-2 gap-2.5 max-lg:grid-cols-1">
          {links.map((link) => (
            <LinkCard
              key={link.linkId}
              link={link}
              total={total}
              group={groups.get(link.linkId)}
            />
          ))}
        </div>
      ) : null}
      <PinnedLinks rows={pinnedLinks} />
      <p className="text-(--fr-text-muted) leading-[1.6]">
        The link someone followed when they first saw the test. Visitors who
        came another way aren't listed. Each link is a slice of the test; a
        winner is still called on the overall result.
      </p>
    </>
  );
}

/**
 * Above the results once links pin more than a tenth of the test's people:
 * they're left out, so the test has that many fewer to judge by.
 */
export function PinnedNote({ experiment }: { experiment: Experiment }) {
  const query = useQuery(
    experimentLinksOptions(experiment.id, experiment.status),
  );
  const data = query.data;
  if (!data || data.assignments === 0) return null;
  const share = data.pinned / data.assignments;
  if (share <= experimentLimits.pinnedNote) return null;
  return (
    <p
      role="note"
      data-pinned-note=""
      className="flex items-start gap-2.5 rounded-(--fr-radius) bg-(--fr-warning-dimmed) p-3 leading-[1.6]"
    >
      <Link2
        aria-hidden
        className="mt-0.5 size-3.5 shrink-0 text-(--fr-warning)"
      />
      <span>
        <strong className="font-[550]">
          {percent(share, 0)} of this test's visitors came by a link that opens
          one variant.
        </strong>{" "}
        They're left out of these results, so the test has fewer people to judge
        by. By link, under By audience, shows them.
      </span>
    </p>
  );
}
