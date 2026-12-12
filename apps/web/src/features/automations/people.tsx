/*
 * Who's in an automation (PRD 123, part A): the people at each step, done
 * or gone, filtered from the URL (?status=&step=), 50 at a time; and the
 * latest step outcomes. Viewers get addresses masked by the server.
 */
import {
  type FlowActivity,
  type FlowRun,
  type FlowStep,
  flowPlaces,
  flowRunStatuses,
} from "@repo/contracts";
import {
  Badge,
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsCard,
} from "@repo/ui";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useId } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { relativeTime } from "../account/shared";
import { flowActivityOptions, flowPeopleOptions } from "./queries";
import type { FlowSearch } from "./search";
import { stepName } from "./shared";

const statusLabels: Record<FlowRun["status"], string> = {
  active: "In it now",
  done: "Done",
  left: "Left",
};
const statusBadges: Record<FlowRun["status"], "tint" | "success" | "neutral"> =
  { active: "tint", done: "success", left: "neutral" };

const outcomeBadges: Record<
  FlowActivity["outcome"],
  { label: string; variant: "success" | "neutral" | "destructive" | "tint" }
> = {
  done: { label: "Done", variant: "success" },
  sent: { label: "Sent", variant: "tint" },
  skipped: { label: "Skipped", variant: "neutral" },
  failed: { label: "Failed", variant: "destructive" },
};

function Time({ at, children }: { at: string; children: string }) {
  return (
    <time dateTime={at} title={new Date(at).toLocaleString()}>
      {children} {relativeTime(at)}
    </time>
  );
}

/** The step's name now, or that it's been taken out since. */
function useStepName(steps: FlowStep[]) {
  const places = flowPlaces(steps);
  return (stepId: string | null) => {
    if (!stepId) return null;
    const place = places.get(stepId);
    return place ? stepName(place) : "A step that's been removed";
  };
}

function PersonRow({ person, step }: { person: FlowRun; step: string | null }) {
  return (
    <li className="grid gap-0.5 border-(--fr-card-border) border-b py-2.5 first:pt-0.5 last:border-b-0 last:pb-0.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="min-w-0 break-all font-[550] text-foreground">
          {person.email}
        </span>
        {person.name && (
          <span className="min-w-0 break-words text-(--fr-text-muted)">
            {person.name}
          </span>
        )}
        <Badge variant={statusBadges[person.status]}>
          {statusLabels[person.status]}
        </Badge>
      </div>
      {step && <p className="min-w-0 break-words text-foreground">{step}</p>}
      <p className="flex flex-wrap gap-x-3 text-(--fr-text-muted) text-[12px]">
        <Time at={person.startedAt}>Started</Time>
        {person.status === "active" && person.dueAt && (
          <Time at={person.dueAt}>Next step due</Time>
        )}
        {person.finishedAt && (
          <Time at={person.finishedAt}>
            {person.status === "left" ? "Left" : "Finished"}
          </Time>
        )}
      </p>
      {person.reason && (
        <p className="min-w-0 break-words text-(--fr-text-muted) leading-[1.5]">
          {person.reason}
        </p>
      )}
    </li>
  );
}

const allStatuses = "__all__";
const anyStep = "__any__";

export function PeopleCard({
  flowId,
  steps,
  search,
}: {
  flowId: string;
  steps: FlowStep[];
  search: FlowSearch;
}) {
  const navigate = useNavigate();
  const ids = { status: useId(), step: useId() };
  const filter = { status: search.status, step: search.step };
  const people = useInfiniteQuery(flowPeopleOptions(flowId, filter));
  const name = useStepName(steps);
  const setFilter = (change: Partial<FlowSearch>) =>
    void navigate({
      to: "/admin/automations/people/$flowId",
      params: { flowId },
      search: (current) => ({ ...current, ...change }),
      resetScroll: false,
      replace: true,
    });
  const pages = people.data?.pages ?? [];
  const list = pages.flatMap((page) => page.people);
  const total = pages[0]?.total ?? 0;
  // A step from the URL that isn't in the automation still shows as picked.
  const places = [...flowPlaces(steps).values()];
  const unknownStep =
    search.step && !places.some((place) => place.step.id === search.step);
  return (
    <section id="people" className="scroll-mt-4">
      <SettingsCard
        title="People"
        description="Everyone who's been through it, newest first. Pick a step or a status to narrow it down."
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <label htmlFor={ids.status} className="text-foreground">
              Status
            </label>
            <Select
              value={search.status ?? allStatuses}
              onValueChange={(value) =>
                setFilter({
                  status:
                    value === allStatuses
                      ? undefined
                      : (value as FlowRun["status"]),
                })
              }
            >
              <SelectTrigger id={ids.status} className="w-full min-w-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={allStatuses}>Everyone</SelectItem>
                {flowRunStatuses.map((status) => (
                  <SelectItem key={status} value={status}>
                    {statusLabels[status]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <label htmlFor={ids.step} className="text-foreground">
              Step
            </label>
            <Select
              value={search.step ?? anyStep}
              onValueChange={(value) =>
                setFilter({ step: value === anyStep ? undefined : value })
              }
            >
              <SelectTrigger id={ids.step} className="w-full min-w-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={anyStep}>Any step</SelectItem>
                {places.map((place) => (
                  <SelectItem key={place.step.id} value={place.step.id}>
                    {stepName(place)}
                  </SelectItem>
                ))}
                {unknownStep && search.step && (
                  <SelectItem value={search.step}>
                    A step that's been removed
                  </SelectItem>
                )}
              </SelectContent>
            </Select>
          </div>
        </div>
        {people.isPending ? (
          <Loading />
        ) : people.isError ? (
          <QueryError error={people.error} retry={() => people.refetch()} />
        ) : list.length === 0 ? (
          <p className="py-2 text-(--fr-text-muted)">
            {search.status || search.step
              ? "No one matches that."
              : "No one yet. Once it's on, everyone who sets it off shows here."}
          </p>
        ) : (
          <>
            <p className="text-(--fr-text-muted)">
              {total.toLocaleString()} {total === 1 ? "person" : "people"}
            </p>
            <ul aria-label="People" className="grid">
              {list.map((person) => (
                <PersonRow
                  key={person.id}
                  person={person}
                  step={name(person.stepId)}
                />
              ))}
            </ul>
            {people.hasNextPage && (
              <div className="flex justify-center">
                <Button
                  size="sm"
                  variant="ghost"
                  loading={people.isFetchingNextPage}
                  onClick={() => void people.fetchNextPage()}
                >
                  Show more ({(total - list.length).toLocaleString()} more)
                </Button>
              </div>
            )}
          </>
        )}
      </SettingsCard>
    </section>
  );
}

export function ActivityCard({
  flowId,
  steps,
}: {
  flowId: string;
  steps: FlowStep[];
}) {
  const activity = useQuery(flowActivityOptions(flowId));
  const name = useStepName(steps);
  return (
    <SettingsCard
      title="Activity"
      description="What its steps did lately, newest first: the last 50."
    >
      {activity.isPending ? (
        <Loading />
      ) : activity.isError ? (
        <QueryError error={activity.error} retry={() => activity.refetch()} />
      ) : activity.data.activity.length === 0 ? (
        <p className="py-2 text-(--fr-text-muted)">Nothing yet.</p>
      ) : (
        <ul aria-label="Activity" className="grid">
          {activity.data.activity.map((entry) => {
            const badge = outcomeBadges[entry.outcome];
            return (
              <li
                key={entry.id}
                className="grid gap-0.5 border-(--fr-card-border) border-b py-2 first:pt-0.5 last:border-b-0 last:pb-0.5"
              >
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <Badge variant={badge.variant}>{badge.label}</Badge>
                  <span className="min-w-0 break-all text-foreground">
                    {entry.email}
                  </span>
                  <time
                    dateTime={entry.at}
                    title={new Date(entry.at).toLocaleString()}
                    className="text-(--fr-text-muted)"
                  >
                    {relativeTime(entry.at)}
                  </time>
                </div>
                <p className="min-w-0 break-words text-(--fr-text-muted) leading-[1.5]">
                  {name(entry.stepId)}
                  {entry.detail ? `: ${entry.detail}` : ""}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </SettingsCard>
  );
}
