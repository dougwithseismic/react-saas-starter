/*
 * Admin → Agents → Jobs (PRD 152): work automations and schedules leave
 * for the site's own agent, which claims it over MCP the next time it
 * checks in. The schedules come first, with the ready-made jobs (part B),
 * then the routine that checks in every hour, then the run log, newest first,
 * filtered by status in the URL, with the chosen job in an inspector. Only
 * admins change anything; viewers read people masked. The server enforces
 * all of it.
 */
import {
  type AgentJob,
  type AgentJobSchedule,
  type AgentJobScheduleInput,
  type AgentJobStatus,
  agentJobLimits,
  agentJobScheduleInputSchema,
  agentJobScheduleSchema,
  agentJobScheduleText,
  agentJobSchema,
  agentJobStatuses,
  agentJobStatusLabels,
  readOnlyMessage,
  weekdayNames,
} from "@repo/contracts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  CheckboxField,
  createDataTableColumnHelper,
  DataTable,
  Feedback,
  Field,
  Input,
  PanelSection,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Textarea,
} from "@repo/ui";
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { Play, Plus } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post, remove } from "../../lib/api";
import {
  agentJobOptions,
  agentJobSchedulesOptions,
  agentJobsKey,
  agentJobsOptions,
} from "../agent-tools/queries";
import { CheckInRoutine, ReadyMadeJobs } from "./agent-job-templates";
import { AgentsTabs, when } from "./agents-shared";
import { useReadOnly } from "./export-link";
import { Fact, Inspector, ListToolbar } from "./list";

const statusVariant: Record<
  AgentJobStatus,
  "tint" | "neutral" | "warning" | "destructive" | "success"
> = {
  waiting: "warning",
  claimed: "tint",
  done: "success",
  failed: "destructive",
  cancelled: "neutral",
  expired: "neutral",
};

function StatusBadge({ status }: { status: AgentJobStatus }) {
  return (
    <Badge variant={statusVariant[status]}>
      {agentJobStatusLabels[status]}
    </Badge>
  );
}

const hours = Array.from({ length: 24 }, (_, hour) => hour);
const hourText = (hour: number) => `${String(hour).padStart(2, "0")}:00 UTC`;
const blank: AgentJobScheduleInput = {
  name: "",
  instructions: "",
  cadence: "weekly",
  weekday: 1,
  hour: 8,
  enabled: true,
};

function useScheduleChange() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (
      change:
        | { kind: "create"; input: AgentJobScheduleInput }
        | {
            kind: "update";
            id: string;
            input: Partial<AgentJobScheduleInput>;
          }
        | { kind: "delete"; id: string }
        | { kind: "run"; id: string },
    ): Promise<unknown> => {
      const path = (id: string) =>
        `/api/admin/agent-jobs/schedules/${encodeURIComponent(id)}`;
      switch (change.kind) {
        case "create":
          return post(
            "/api/admin/agent-jobs/schedules",
            agentJobScheduleSchema,
            change.input,
          );
        case "update":
          return post(
            path(change.id),
            agentJobScheduleSchema,
            change.input,
            "PATCH",
          );
        case "delete":
          return remove(path(change.id));
        case "run":
          return post(`${path(change.id)}/run`, agentJobSchema);
      }
    },
    onSuccess: () =>
      void queryClient.invalidateQueries({ queryKey: agentJobsKey }),
  });
}

/** A schedule's fields: new, or one being changed. */
function ScheduleForm({
  schedule,
  onDone,
}: {
  schedule: AgentJobSchedule | null;
  onDone: () => void;
}) {
  const change = useScheduleChange();
  const ids = { name: useId(), instructions: useId(), cadence: useId() };
  const [draft, setDraft] = useState<AgentJobScheduleInput>(
    schedule
      ? {
          name: schedule.name,
          instructions: schedule.instructions,
          cadence: schedule.cadence,
          weekday: schedule.weekday,
          hour: schedule.hour,
          enabled: schedule.enabled,
        }
      : blank,
  );
  const [tried, setTried] = useState(false);
  const checked = agentJobScheduleInputSchema.safeParse(draft);
  const errorOf = (key: keyof AgentJobScheduleInput) =>
    tried && !checked.success
      ? (checked.error.issues.find((issue) => issue.path[0] === key)?.message ??
        null)
      : null;
  const set = (patch: Partial<AgentJobScheduleInput>) =>
    setDraft((prev) => ({ ...prev, ...patch }));
  return (
    <form
      aria-label={schedule ? `Change ${schedule.name}` : "New schedule"}
      className="grid gap-3 rounded-md border border-border bg-panel p-4"
      onSubmit={(event) => {
        event.preventDefault();
        setTried(true);
        if (!checked.success) return;
        change.mutate(
          schedule
            ? { kind: "update", id: schedule.id, input: checked.data }
            : { kind: "create", input: checked.data },
          { onSuccess: onDone },
        );
      }}
    >
      <Field label="Name" htmlFor={ids.name} error={errorOf("name")}>
        <Input
          id={ids.name}
          value={draft.name}
          maxLength={agentJobLimits.nameMax}
          placeholder="Weekly support summary"
          onChange={(event) => set({ name: event.target.value })}
        />
      </Field>
      <Field
        label="Instructions for your agent"
        htmlFor={ids.instructions}
        error={errorOf("instructions")}
        hint={`${draft.instructions.length}/${agentJobLimits.instructionsMax}`}
      >
        <Textarea
          id={ids.instructions}
          rows={4}
          value={draft.instructions}
          maxLength={agentJobLimits.instructionsMax}
          placeholder="Summarise this week's support conversations and draft an answer for the question asked most."
          onChange={(event) => set({ instructions: event.target.value })}
        />
      </Field>
      <div className="grid grid-cols-3 gap-3 max-sm:grid-cols-1">
        <Field label="How often" htmlFor={ids.cadence}>
          <Select
            value={draft.cadence}
            onValueChange={(value) =>
              set({ cadence: value as "daily" | "weekly" })
            }
          >
            <SelectTrigger id={ids.cadence} className="w-full min-w-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="daily">Every day</SelectItem>
              <SelectItem value="weekly">Every week</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        {draft.cadence === "weekly" && (
          <Field label="Day">
            <Select
              value={String(draft.weekday)}
              onValueChange={(value) => set({ weekday: Number(value) })}
            >
              <SelectTrigger aria-label="Day" className="w-full min-w-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {weekdayNames.map((name, day) => (
                  <SelectItem key={name} value={String(day)}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        )}
        <Field label="At" hint="The site has no time zone setting.">
          <Select
            value={String(draft.hour)}
            onValueChange={(value) => set({ hour: Number(value) })}
          >
            <SelectTrigger aria-label="At" className="w-full min-w-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {hours.map((hour) => (
                <SelectItem key={hour} value={String(hour)}>
                  {hourText(hour)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
      <CheckboxField
        label="Leave jobs on schedule"
        description="Unticked, it leaves none until you turn it on; Run now still works."
        checked={draft.enabled}
        onCheckedChange={(value) => set({ enabled: value === true })}
      />
      <div className="flex gap-2.5">
        <Button type="submit" disabled={change.isPending}>
          {schedule ? "Save" : "Add schedule"}
        </Button>
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
      </div>
      <Feedback error={change.error?.message} />
    </form>
  );
}

function Schedules({ readOnly }: { readOnly: boolean }) {
  const list = useQuery(agentJobSchedulesOptions);
  const change = useScheduleChange();
  // "new", a schedule's id being changed, or nothing.
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<AgentJobSchedule | null>(null);
  const schedules = list.data?.schedules ?? [];
  const full =
    schedules.length >= (list.data?.limit ?? agentJobLimits.schedules);
  return (
    <section aria-label="Schedules" className="grid gap-3 p-5">
      <div className="flex flex-wrap items-center gap-2.5">
        <h2 className="font-[550] text-foreground">Schedules</h2>
        <span className="flex-1 text-(--fr-text-muted)">
          Each leaves a job for your agent every day or week, at an hour in UTC.
        </span>
        <Button
          variant="secondary"
          disabled={readOnly || full || editing === "new"}
          title={
            readOnly
              ? readOnlyMessage
              : full
                ? `${agentJobLimits.schedules} schedules at most`
                : undefined
          }
          onClick={() => setEditing("new")}
        >
          <Plus />
          New schedule
        </Button>
      </div>
      {editing === "new" && (
        <ScheduleForm schedule={null} onDone={() => setEditing(null)} />
      )}
      {list.isError ? (
        <QueryError error={list.error} retry={() => list.refetch()} />
      ) : !list.data ? (
        <Loading />
      ) : schedules.length === 0 && editing !== "new" ? (
        <p className="text-(--fr-text-muted)">
          No schedules yet. Add a ready-made job below or write your own, and an
          automation's <strong>Ask your agent</strong> step leaves jobs too.
        </p>
      ) : (
        <ul className="grid gap-2">
          {schedules.map((schedule) =>
            editing === schedule.id ? (
              <li key={schedule.id}>
                <ScheduleForm
                  schedule={schedule}
                  onDone={() => setEditing(null)}
                />
              </li>
            ) : (
              <li
                key={schedule.id}
                aria-label={schedule.name}
                className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-border bg-panel px-4 py-3"
              >
                <div className="grid min-w-0 flex-1 gap-0.5">
                  <span className="font-[550] text-foreground">
                    {schedule.name}
                  </span>
                  <span className="text-(--fr-text-muted)">
                    {agentJobScheduleText(schedule)}
                    {schedule.enabled && schedule.nextDueAt
                      ? ` · next ${when(schedule.nextDueAt)}`
                      : " · off"}
                    {schedule.lastJob &&
                      ` · last job ${agentJobStatusLabels[schedule.lastJob.status].toLowerCase()}`}
                  </span>
                </div>
                <Switch
                  aria-label={`${schedule.name} on`}
                  checked={schedule.enabled}
                  disabled={readOnly || change.isPending}
                  onCheckedChange={(enabled) =>
                    change.mutate({
                      kind: "update",
                      id: schedule.id,
                      input: { enabled },
                    })
                  }
                />
                <div className="flex gap-1.5">
                  <Button
                    variant="secondary"
                    disabled={readOnly || change.isPending}
                    title={readOnly ? readOnlyMessage : undefined}
                    onClick={() =>
                      change.mutate({ kind: "run", id: schedule.id })
                    }
                  >
                    <Play />
                    Run now
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={readOnly}
                    onClick={() => setEditing(schedule.id)}
                  >
                    Edit
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={readOnly}
                    onClick={() => setDeleting(schedule)}
                  >
                    Delete
                  </Button>
                </div>
              </li>
            ),
          )}
        </ul>
      )}
      <Feedback error={change.error?.message} />
      {list.data && <ReadyMadeJobs schedules={schedules} readOnly={readOnly} />}
      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
      >
        <AlertDialogContent>
          <AlertDialogTitle>Delete {deleting?.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            It leaves no more jobs. The jobs it left stay in the log.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                deleting && change.mutate({ kind: "delete", id: deleting.id })
              }
            >
              Delete schedule
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

/** Who an automation's job is about; a schedule's is about nobody. */
function aboutText(job: AgentJob) {
  if (!job.person) return "—";
  return job.person.name
    ? `${job.person.name} (${job.person.email})`
    : job.person.email;
}

function JobInspector({
  job,
  readOnly,
  onClose,
}: {
  job: AgentJob;
  readOnly: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const cancel = useMutation({
    mutationFn: () =>
      post(
        `/api/admin/agent-jobs/${encodeURIComponent(job.id)}/cancel`,
        agentJobSchema,
      ),
    onSuccess: () =>
      void queryClient.invalidateQueries({ queryKey: agentJobsKey }),
  });
  const open = job.status === "waiting" || job.status === "claimed";
  return (
    <Inspector title={job.title} onClose={onClose}>
      <PanelSection title="Job">
        <Fact label="Status">
          <StatusBadge status={job.status} />
        </Fact>
        <Fact label="From">
          {job.source === "automation" && job.flowId ? (
            <Link
              to="/admin/automations/people/$flowId"
              params={{ flowId: job.flowId }}
              className="truncate underline underline-offset-2"
            >
              Automation: {job.title}
            </Link>
          ) : job.source === "automation" ? (
            `Automation: ${job.title}`
          ) : (
            `Schedule: ${job.title}`
          )}
        </Fact>
        <Fact label="About">
          <span className="truncate">{aboutText(job)}</span>
        </Fact>
        <Fact label="Due">{when(job.dueAt)}</Fact>
        <Fact label="Claims">{job.claims}</Fact>
        <Fact label="Claimed by">
          <span className="truncate">
            {job.claimedBy
              ? `${job.claimedBy.name} (${job.claimedBy.email})`
              : "—"}
          </span>
        </Fact>
        {job.leaseUntil && (
          <Fact label="Lease ends">{when(job.leaseUntil)}</Fact>
        )}
        <Fact label="Finished">{when(job.finishedAt)}</Fact>
      </PanelSection>
      <PanelSection title="Instructions">
        <p className="whitespace-pre-wrap px-2.5 text-foreground leading-[1.5]">
          {job.instructions}
        </p>
      </PanelSection>
      <PanelSection title="What your agent said">
        <p className="whitespace-pre-wrap px-2.5 text-foreground leading-[1.5]">
          {job.summary ?? "Nothing yet."}
        </p>
      </PanelSection>
      {open && (
        <PanelSection title="Stop it">
          <div className="grid gap-2 px-2.5">
            <p className="text-muted-foreground">
              A cancelled job can't be claimed or finished. Anything your agent
              already did, or left waiting for approval, stays.
            </p>
            <div>
              <Button
                variant="danger"
                disabled={readOnly || cancel.isPending}
                title={readOnly ? readOnlyMessage : undefined}
                onClick={() => cancel.mutate()}
              >
                Cancel job
              </Button>
            </div>
            <Feedback error={cancel.error?.message} />
          </div>
        </PanelSection>
      )}
    </Inspector>
  );
}

const agentJobHelper = createDataTableColumnHelper<AgentJob>();

export default function AdminAgentJobsPage() {
  const search = useSearch({ from: "/admin/agents/jobs" });
  const navigate = useNavigate({ from: "/admin/agents/jobs" });
  const readOnly = useReadOnly();
  const list = useInfiniteQuery(agentJobsOptions(search.status));
  const jobs = useMemo(
    () => list.data?.pages.flatMap((page) => page.jobs) ?? [],
    [list.data],
  );
  const counts = list.data?.pages[0]?.counts;
  const total = counts
    ? Object.values(counts).reduce((sum, n) => sum + n, 0)
    : undefined;
  const listed = jobs.find((job) => job.id === search.job);
  // A job named in the URL that isn't on the page (an older one, or a
  // link from a tool) is read on its own.
  const single = useQuery({
    ...agentJobOptions(search.job ?? ""),
    enabled: !!search.job && !listed && !!list.data,
  });
  const selected = listed ?? (search.job ? single.data : undefined);
  const select = (job: string | undefined) =>
    void navigate({ search: (prev) => ({ ...prev, job }) });

  const columns = useMemo(
    () => [
      agentJobHelper.accessor("createdAt", {
        header: "Left",
        cell: (info) => (
          <span className="tabular-nums">{when(info.getValue())}</span>
        ),
      }),
      agentJobHelper.accessor("title", {
        header: "Job",
        cell: (info) => {
          const job = info.row.original;
          return (
            <span className="grid min-w-0 max-w-[320px]">
              <span className="truncate text-foreground">{job.title}</span>
              <span className="truncate text-(--fr-text-muted)">
                {job.source === "automation" ? "Automation" : "Schedule"}
                {" · "}
                {job.instructions}
              </span>
            </span>
          );
        },
      }),
      agentJobHelper.display({
        id: "about",
        header: "About",
        enableSorting: false,
        cell: (info) => (
          <span className="block max-w-[220px] truncate">
            {aboutText(info.row.original)}
          </span>
        ),
      }),
      agentJobHelper.accessor("status", {
        header: "Status",
        cell: (info) => <StatusBadge status={info.getValue()} />,
      }),
      agentJobHelper.display({
        id: "claimedBy",
        header: "Claimed by",
        enableSorting: false,
        cell: (info) => (
          <span className="block max-w-[200px] truncate">
            {info.row.original.claimedBy?.name ?? "—"}
          </span>
        ),
      }),
    ],
    [],
  );

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <ListToolbar title="Agents" total={total} titleOnPhones={false}>
          <AgentsTabs />
        </ListToolbar>
        <div className="min-h-0 flex-1 overflow-auto">
          <Schedules readOnly={readOnly} />
          <CheckInRoutine
            claimedBefore={
              counts
                ? counts.claimed + counts.done + counts.failed > 0
                : undefined
            }
          />
          <section
            aria-label="Jobs"
            className="border-border border-t px-5 py-4"
          >
            <div className="mb-3 flex flex-wrap items-center gap-2.5">
              <h2 className="font-[550] text-foreground">Jobs</h2>
              <span className="flex-1 text-(--fr-text-muted)">
                Your agent claims them over MCP when it checks in; the server
                runs no model.
              </span>
            </div>
            {list.isError ? (
              <QueryError error={list.error} retry={() => list.refetch()} />
            ) : !list.data ? (
              <Loading />
            ) : (
              <>
                <DataTable
                  data={jobs}
                  columns={columns}
                  getRowId={(job) => job.id}
                  pageSize={10}
                  ariaLabel="Agent jobs"
                  searchPlaceholder="Search jobs…"
                  globalFilterFn={(job, query) =>
                    job.title.toLowerCase().includes(query) ||
                    job.instructions.toLowerCase().includes(query) ||
                    aboutText(job).toLowerCase().includes(query) ||
                    job.status.toLowerCase().includes(query)
                  }
                  onRowClick={(job) => select(job.id)}
                  isRowSelected={(job) => search.job === job.id}
                  toolbar={
                    <Select
                      value={search.status ?? "all"}
                      onValueChange={(value) =>
                        void navigate({
                          search: (prev) => ({
                            ...prev,
                            status:
                              value === "all"
                                ? undefined
                                : (value as AgentJobStatus),
                          }),
                        })
                      }
                    >
                      <SelectTrigger
                        aria-label="Status"
                        className="w-auto min-w-36"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">
                          All jobs{total !== undefined ? ` (${total})` : ""}
                        </SelectItem>
                        {agentJobStatuses.map((status) => (
                          <SelectItem key={status} value={status}>
                            {agentJobStatusLabels[status]}
                            {counts ? ` (${counts[status]})` : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  }
                  emptyState={
                    search.status
                      ? `No ${agentJobStatusLabels[search.status].toLowerCase()} jobs.`
                      : "No jobs yet. A schedule or an automation's Ask your agent step leaves them here."
                  }
                />
                {list.hasNextPage && (
                  <div className="pt-3">
                    <Button
                      variant="secondary"
                      disabled={list.isFetchingNextPage}
                      onClick={() => void list.fetchNextPage()}
                    >
                      Show older jobs
                    </Button>
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      </div>
      {selected && (
        <JobInspector
          key={selected.id}
          job={selected}
          readOnly={readOnly}
          onClose={() => select(undefined)}
        />
      )}
    </div>
  );
}
