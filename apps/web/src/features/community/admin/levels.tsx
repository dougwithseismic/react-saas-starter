/*
 * Admin → Community → Levels (PRD 102, part C): the nine levels' names and
 * the points each starts at, what each kind of contribution is worth, how
 * many of one person's reactions count toward another's points in a day,
 * and whether members see the leaderboard. Then a member's points by kind,
 * with corrections an admin adds or takes away, each with a reason the
 * audit log keeps.
 */
import {
  adjustmentLabel,
  type CommunityLevels,
  type CommunityPointKind,
  communityLevelsSchema,
  communityPointKinds,
  communityPointLabels,
  pointAdjustmentInputSchema,
  pointsLabel,
} from "@repo/contracts";
import {
  Badge,
  Button,
  Field,
  Input,
  SettingsCard,
  Switch,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { ApiError } from "../../../lib/auth-client";
import { formatDate } from "../../billing/copy";
import { useDebounced } from "../../organisations/create";
import {
  adminLevelsOptions,
  adminPoints,
  communityKey,
  memberPointsOptions,
  pointsKey,
  pointsSearchOptions,
} from "../queries";

/** The form's values as typed, so a cleared box reads as empty, not 0. */
type Draft = {
  names: string[];
  thresholds: string[];
  points: Record<CommunityPointKind, string>;
  reactionCap: string;
  leaderboard: boolean;
};

/** Each kind of point, worked out from its value. */
const byKind = <T,>(value: (kind: CommunityPointKind) => T) =>
  Object.fromEntries(
    communityPointKinds.map((kind) => [kind, value(kind)]),
  ) as Record<CommunityPointKind, T>;

const draftOf = (levels: CommunityLevels): Draft => ({
  names: [...levels.names],
  thresholds: levels.thresholds.map(String),
  points: byKind((kind) => String(levels.points[kind])),
  reactionCap: String(levels.reactionCap),
  leaderboard: levels.leaderboard,
});

const numberOf = (typed: string) =>
  typed.trim() === "" ? Number.NaN : Number(typed);

const levelsOf = (draft: Draft) => ({
  names: draft.names,
  thresholds: draft.thresholds.map(numberOf),
  points: byKind((kind) => numberOf(draft.points[kind])),
  reactionCap: numberOf(draft.reactionCap),
  leaderboard: draft.leaderboard,
});

function LevelsForm({
  saved,
  readOnly,
}: {
  saved: CommunityLevels;
  readOnly: boolean;
}) {
  const client = useQueryClient();
  const id = useId();
  const [draft, setDraft] = useState(() => draftOf(saved));
  const parsed = communityLevelsSchema.safeParse(levelsOf(draft));
  const errorAt = (...path: (string | number)[]) => {
    const issue = parsed.error?.issues.find(
      (each) =>
        each.path.length === path.length &&
        path.every((part, i) => each.path[i] === part),
    );
    if (!issue) return null;
    return issue.code === "invalid_type"
      ? "Enter a whole number"
      : issue.message;
  };
  const changed =
    JSON.stringify(levelsOf(draft)) !==
    JSON.stringify(levelsOf(draftOf(saved)));
  const save = useMutation({
    mutationFn: (levels: CommunityLevels) => adminPoints.saveLevels(levels),
    onSuccess: (levels) => {
      client.setQueryData(adminLevelsOptions.queryKey, levels);
      void client.invalidateQueries({ queryKey: pointsKey });
      void client.invalidateQueries({ queryKey: communityKey });
      toast.success("Saved");
    },
    onError: (failure) => toast.error(failure.message),
  });
  const thresholdsError =
    errorAt("thresholds") ??
    draft.thresholds.map((_, i) => errorAt("thresholds", i)).find(Boolean) ??
    null;
  const namesError =
    draft.names.map((_, i) => errorAt("names", i)).find(Boolean) ?? null;
  return (
    <form
      className="grid gap-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (parsed.success) save.mutate(parsed.data);
      }}
    >
      <fieldset className="grid gap-2" disabled={readOnly}>
        <legend className="mb-1 font-[550] text-foreground">
          Levels and the points each starts at
        </legend>
        <div className="grid grid-cols-[auto_minmax(0,1fr)_96px] items-center gap-x-2 gap-y-1.5">
          <span className="text-(--fr-text-muted) text-[11px]">Level</span>
          <span className="text-(--fr-text-muted) text-[11px]">Name</span>
          <span className="text-(--fr-text-muted) text-[11px]">From</span>
          {draft.names.map((name, i) => {
            const level = i + 1;
            const nameError = errorAt("names", i);
            return (
              <div key={level} className="contents">
                <span className="w-5 text-center text-muted-foreground tabular-nums">
                  {level}
                </span>
                <Input
                  aria-label={`Level ${level}'s name`}
                  aria-invalid={nameError ? true : undefined}
                  maxLength={40}
                  value={name}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      names: draft.names.map((each, at) =>
                        at === i ? event.target.value : each,
                      ),
                    })
                  }
                />
                <Input
                  aria-label={`Points to reach level ${level}`}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  disabled={level === 1}
                  value={draft.thresholds[i] ?? ""}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      thresholds: draft.thresholds.map((each, at) =>
                        at === i ? event.target.value : each,
                      ),
                    })
                  }
                />
              </div>
            );
          })}
        </div>
        {(thresholdsError || namesError) && (
          <p className="text-[11px] text-destructive" role="alert">
            {thresholdsError ?? namesError}
          </p>
        )}
      </fieldset>
      <fieldset className="grid gap-3" disabled={readOnly}>
        <legend className="mb-1 font-[550] text-foreground">
          What earns points
        </legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {communityPointKinds.map((kind) => (
            <Field
              key={kind}
              label={communityPointLabels[kind]}
              htmlFor={`${id}-${kind}`}
              error={errorAt("points", kind)}
            >
              <Input
                id={`${id}-${kind}`}
                type="number"
                inputMode="numeric"
                min={0}
                max={1000}
                value={draft.points[kind]}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    points: { ...draft.points, [kind]: event.target.value },
                  })
                }
              />
            </Field>
          ))}
          <Field
            label="Reactions from one person that count, a day"
            htmlFor={`${id}-cap`}
            hint="Past this, one member's reactions to another's posts that day earn nothing, so a friend can't hand out points."
            error={errorAt("reactionCap")}
          >
            <Input
              id={`${id}-cap`}
              type="number"
              inputMode="numeric"
              min={1}
              max={100}
              value={draft.reactionCap}
              onChange={(event) =>
                setDraft({ ...draft, reactionCap: event.target.value })
              }
            />
          </Field>
        </div>
      </fieldset>
      <div className="flex items-start gap-3">
        <Switch
          id={`${id}-board`}
          checked={draft.leaderboard}
          disabled={readOnly}
          onCheckedChange={(on) => setDraft({ ...draft, leaderboard: on })}
          className="mt-0.5"
        />
        <label htmlFor={`${id}-board`} className="grid gap-0.5">
          <span className="font-[550] text-foreground">
            Show the leaderboard
          </span>
          <span className="text-muted-foreground">
            The ten members with the most points over 7 days, 30 days and all
            time, on the community's Leaderboard page. Levels show either way.
          </span>
        </label>
      </div>
      {!readOnly && (
        <span className="flex flex-wrap items-center gap-2">
          <Button
            type="submit"
            variant="secondary"
            disabled={!parsed.success || !changed}
            loading={save.isPending}
          >
            Save levels
          </Button>
          {changed && (
            <Button
              type="button"
              variant="ghost"
              disabled={save.isPending}
              onClick={() => setDraft(draftOf(saved))}
            >
              Undo changes
            </Button>
          )}
        </span>
      )}
    </form>
  );
}

export function LevelsCard({ readOnly }: { readOnly: boolean }) {
  const query = useQuery(adminLevelsOptions);
  return (
    <section id="levels">
      <SettingsCard
        find="community.levels"
        title="Levels"
        description="Members earn points when others find what they post useful, and climb nine levels. Points are counted from what happened, so a removed post or a reaction taken back takes its points with it, and new values here apply to everything already earned. A space or a course can open at a level."
      >
        {query.isError ? (
          <QueryError error={query.error} retry={() => query.refetch()} />
        ) : !query.data ? (
          <Loading />
        ) : (
          <LevelsForm
            key={query.dataUpdatedAt}
            saved={query.data}
            readOnly={readOnly}
          />
        )}
      </SettingsCard>
    </section>
  );
}

function MemberPoints({
  userId,
  readOnly,
}: {
  userId: string;
  readOnly: boolean;
}) {
  const client = useQueryClient();
  const ids = { points: useId(), reason: useId() };
  const query = useQuery(memberPointsOptions(userId));
  const [points, setPoints] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const adjust = useMutation({
    mutationFn: (input: { points: number; reason: string }) =>
      adminPoints.adjust(userId, input),
    onSuccess: (after) => {
      client.setQueryData(memberPointsOptions(userId).queryKey, after);
      // The member's own answer is set above; the list's points changed.
      void client.invalidateQueries({ queryKey: [...pointsKey, "search"] });
      void client.invalidateQueries({ queryKey: communityKey });
      setPoints("");
      setReason("");
      toast.success("Points corrected");
    },
    onError: (failure) =>
      failure instanceof ApiError && failure.status < 500
        ? setError(failure.message)
        : toast.error(failure.message),
  });
  if (query.isError)
    return <QueryError error={query.error} retry={() => query.refetch()} />;
  if (!query.data) return <Loading />;
  const member = query.data;
  return (
    <div className="grid gap-3 rounded-lg bg-(--fr-panel-subtle,transparent) py-2">
      <dl className="grid gap-1">
        {[...communityPointKinds, "adjustment" as const].map((kind) => (
          <div key={kind} className="flex justify-between gap-3">
            <dt className="text-muted-foreground">
              {kind === "adjustment"
                ? adjustmentLabel
                : communityPointLabels[kind]}
            </dt>
            <dd className="tabular-nums">{member.breakdown[kind]}</dd>
          </div>
        ))}
        <div className="flex justify-between gap-3 font-[550] text-foreground">
          <dt>
            Level {member.level}: {member.name}
          </dt>
          <dd className="tabular-nums">{pointsLabel(member.points)}</dd>
        </div>
      </dl>
      {member.adjustments.length > 0 && (
        <ul className="grid gap-1">
          {member.adjustments.map((each) => (
            <li key={each.id} className="text-muted-foreground">
              <span className="text-foreground tabular-nums">
                {each.points > 0 ? `+${each.points}` : each.points}
              </span>{" "}
              · {each.reason} · {each.by ? `${each.by}, ` : ""}
              {formatDate(each.at)}
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (
        <form
          className="grid gap-3 sm:grid-cols-[120px_1fr_auto] sm:items-end"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            const input = pointAdjustmentInputSchema.safeParse({
              points: numberOf(points),
              reason,
            });
            if (!input.success) {
              const issue = input.error.issues[0];
              return setError(
                issue?.code === "invalid_type"
                  ? "Enter a whole number, less than 0 to take points away"
                  : (issue?.message ?? "Check the points and the reason"),
              );
            }
            adjust.mutate(input.data);
          }}
        >
          <Field
            label="Points"
            htmlFor={ids.points}
            hint="Below 0 takes away"
            error={error}
          >
            <Input
              id={ids.points}
              type="number"
              inputMode="numeric"
              value={points}
              onChange={(event) => {
                setPoints(event.target.value);
                setError(null);
              }}
            />
          </Field>
          <Field label="Reason" htmlFor={ids.reason}>
            <Input
              id={ids.reason}
              maxLength={200}
              value={reason}
              placeholder="Traded reactions with another member"
              onChange={(event) => {
                setReason(event.target.value);
                setError(null);
              }}
            />
          </Field>
          <Button type="submit" variant="secondary" loading={adjust.isPending}>
            Correct
          </Button>
        </form>
      )}
    </div>
  );
}

export function PointsCard({ readOnly }: { readOnly: boolean }) {
  const id = useId();
  const [q, setQ] = useState("");
  const search = useQuery(pointsSearchOptions(useDebounced(q.trim())));
  const [open, setOpen] = useState<string | null>(null);
  const people = search.data?.people ?? [];
  return (
    <SettingsCard
      title="Members' points"
      description="Look a member up to see where their points came from. A correction adds or takes away points beside what they earned, with a reason the audit log keeps."
    >
      <Field label="Find a member" htmlFor={id} hint="Name or email">
        <Input
          id={id}
          type="search"
          autoComplete="off"
          value={q}
          onChange={(event) => setQ(event.target.value)}
        />
      </Field>
      {search.isError ? (
        <QueryError error={search.error} retry={() => search.refetch()} />
      ) : !search.data ? (
        <Loading />
      ) : people.length === 0 ? (
        <p className="text-muted-foreground">
          {q.trim() ? "Nobody matches." : "Nobody has points yet."}
        </p>
      ) : (
        <ul className="grid divide-y divide-(--fr-panel-divider)">
          {people.map((person) => (
            <li key={person.id} className="grid gap-1 py-2">
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className="font-[550] text-foreground">
                    {person.name}
                  </span>
                  <span className="break-all text-(--fr-text-muted)">
                    {person.email}
                  </span>
                </span>
                <Badge variant="neutral">Level {person.level}</Badge>
                <span className="tabular-nums text-muted-foreground">
                  {pointsLabel(person.points)}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-expanded={open === person.id}
                  onClick={() => setOpen(open === person.id ? null : person.id)}
                >
                  {open === person.id ? "Close" : "Points"}
                </Button>
              </span>
              {open === person.id && (
                <MemberPoints userId={person.id} readOnly={readOnly} />
              )}
            </li>
          ))}
        </ul>
      )}
    </SettingsCard>
  );
}
