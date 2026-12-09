/*
 * Admin → Automations → Segments (PRD 123, part B): saved rules about
 * people (their plan, tags, what they bought, whether they subscribe) that
 * a newsletter send can go to and an automation can check. Each row says
 * its rules in words and what uses it. Viewers read; the server refuses
 * their changes, and the button isn't shown.
 */
import {
  type PeopleSegment,
  type PeopleSegmentOptions,
  personConditionText,
} from "@repo/contracts";
import { Button, EmptyState, SettingsPage } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Plus, Users } from "lucide-react";
import { Loading, QueryError } from "../../components/query-state";
import { relativeTime } from "../account/shared";
import { AutomationsTabs } from "../admin/automations-tabs";
import { useReadOnly } from "../admin/export-link";
import { segmentListOptions } from "./queries";
import { plural } from "./shared";

/** "Their plan is Pro, and they bought anything in the last 30 days". */
function rulesText(
  rules: PeopleSegment["rules"],
  options: PeopleSegmentOptions,
) {
  const parts = rules.conditions.map((condition) =>
    personConditionText(condition, {
      plan: (id) => options.plans.find((plan) => plan.id === id)?.name ?? id,
      product: (slug) =>
        options.products.find((product) => product.slug === slug)?.title ??
        slug,
    }),
  );
  const joined = parts.join(rules.match === "all" ? ", and " : ", or ");
  return joined.charAt(0).toUpperCase() + joined.slice(1);
}

/** "2 automations and 1 post", or null when nothing uses it. */
export function usedByText(usedBy: PeopleSegment["usedBy"]) {
  const parts = [
    usedBy.automations.length &&
      plural(usedBy.automations.length, "automation"),
    usedBy.posts.length && plural(usedBy.posts.length, "unsent post"),
    usedBy.campaigns.length &&
      plural(usedBy.campaigns.length, "unsent campaign"),
  ].filter(Boolean);
  const last = parts.pop();
  return last ? [parts.join(", "), last].filter(Boolean).join(" and ") : null;
}

function SegmentRow({
  segment,
  options,
}: {
  segment: PeopleSegment;
  options: PeopleSegmentOptions;
}) {
  const used = usedByText(segment.usedBy);
  return (
    <li
      aria-label={segment.name}
      className="grid gap-1 border-(--fr-card-border) border-b px-3 py-3 last:border-b-0"
    >
      <Link
        to="/admin/automations/segments/$segmentId"
        params={{ segmentId: segment.id }}
        className="min-w-0 break-words font-[550] text-foreground hover:underline focus-visible:underline"
      >
        {segment.name}
      </Link>
      <p className="text-foreground leading-[1.5]">
        {rulesText(segment.rules, options)}.
      </p>
      <p className="text-(--fr-text-muted) leading-[1.5]">
        {used ? `Used by ${used}` : "Not used yet"}
      </p>
      <p className="text-(--fr-text-muted) text-[11px]">
        Changed {relativeTime(segment.updatedAt)}
        {segment.updatedBy ? ` by ${segment.updatedBy}` : ""}
      </p>
    </li>
  );
}

export default function PeopleSegmentsPage() {
  const list = useQuery(segmentListOptions);
  const readOnly = useReadOnly();
  const newButton = !readOnly && (
    <Button size="sm" asChild>
      <Link
        to="/admin/automations/segments/$segmentId"
        params={{ segmentId: "new" }}
      >
        <Plus /> New segment
      </Link>
    </Button>
  );
  return (
    <div className="flex-1 overflow-y-auto">
      <AutomationsTabs current="segments" />
      <SettingsPage
        className="pt-5"
        title="Segments"
        description="Groups of people by rules: their plan, their tags, what they bought and whether they subscribe. A newsletter send can go to one, and an automation can check one as a condition or a branch. Each is read fresh every time it's used."
      >
        {list.isPending ? (
          <Loading />
        ) : list.isError ? (
          <QueryError error={list.error} retry={() => list.refetch()} />
        ) : list.data.segments.length === 0 ? (
          <EmptyState
            icon={<Users />}
            title="No segments yet"
            description="Make one to send a newsletter post to just those people, or to check it in an automation."
            action={newButton || undefined}
          />
        ) : (
          <section aria-labelledby="segments-title" className="grid gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2
                id="segments-title"
                className="font-[550] text-[13px] text-foreground"
              >
                Your segments
              </h2>
              {newButton}
            </div>
            <div className="rounded-xl border border-(--fr-card-border) bg-card shadow-card">
              <ul aria-label="Segments" className="grid">
                {list.data.segments.map((segment) => (
                  <SegmentRow
                    key={segment.id}
                    segment={segment}
                    options={list.data.options}
                  />
                ))}
              </ul>
            </div>
          </section>
        )}
      </SettingsPage>
    </div>
  );
}
