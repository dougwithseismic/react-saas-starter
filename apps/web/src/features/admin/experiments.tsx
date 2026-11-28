import {
  type ExperimentGoal,
  type ExperimentInsight,
  type ExperimentKind,
  type ExperimentStatus,
  type ExperimentSummary,
  type ExperimentTemplateId,
  experimentCreateSchema,
  experimentLimits,
  experimentSchema,
  experimentTemplates,
  homeSlug,
  notFoundSlug,
  pagePath,
  sitePartSlugs,
} from "@repo/contracts";
import {
  Badge,
  Button,
  ChanceMeter,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
  Feedback,
  Field,
  Input,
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
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { FlaskConical, Plus } from "lucide-react";
import { useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import {
  DashboardMetrics,
  LiveTests,
  NeedsDecision,
} from "../experiments/dashboard";
import {
  count,
  dashboardOptions,
  durationCopy,
  experimentsKey,
  keyIndex,
  percent,
  signedPercent,
  statusCopy,
} from "../experiments/queries";
import { SampleSizeEstimate } from "./experiment-estimate";
import { EmptyRow, ListToolbar, SelectableRow } from "./list";
import { pagesOptions } from "./queries";

export function ExperimentStatusBadge({
  status,
}: {
  status: ExperimentSummary["status"];
}) {
  const variant =
    status === "running"
      ? "tint"
      : status === "paused"
        ? "warning"
        : status === "completed"
          ? "component"
          : "neutral";
  return <Badge variant={variant}>{statusCopy[status]}</Badge>;
}

export const selectClass =
  "h-7.5 w-full min-w-0 rounded-md border border-transparent bg-input px-[5px] text-(--fr-input-text) outline-none focus:border-(--fr-input-border-active)";

/** Goal type plus, for clicks and visits, the address it watches. */
export function GoalFields({
  goal,
  onChange,
  disabled,
}: {
  goal: ExperimentGoal;
  onChange: (goal: ExperimentGoal) => void;
  disabled?: boolean;
}) {
  const needsValue = goal.type === "click" || goal.type === "visit";
  return (
    <div className="grid gap-2.5">
      <Segmented
        type="single"
        aria-label="Goal"
        value={goal.type}
        disabled={disabled}
        onValueChange={(type) => {
          if (!type) return;
          const value = "value" in goal ? goal.value : "";
          onChange(
            type === "click" || type === "visit"
              ? { type, value: value || (type === "visit" ? "/" : "/sign-up") }
              : { type: type as "signup" | "subscribe" },
          );
        }}
      >
        <SegmentedItem value="click">Click</SegmentedItem>
        <SegmentedItem value="visit">Visit</SegmentedItem>
        <SegmentedItem value="signup">Sign-up</SegmentedItem>
        <SegmentedItem value="subscribe">Subscribe</SegmentedItem>
      </Segmented>
      {needsValue && (
        <Input
          aria-label={goal.type === "click" ? "Link address" : "Page address"}
          placeholder={goal.type === "click" ? "/sign-up" : "/pricing"}
          value={goal.value}
          disabled={disabled}
          onChange={(event) =>
            onChange({ type: goal.type, value: event.target.value })
          }
        />
      )}
      <span className="text-muted-foreground leading-[1.6]">
        {goal.type === "click"
          ? "Counts a visitor who clicks any link whose address starts with this."
          : goal.type === "visit"
            ? "Counts a visitor who opens this page after seeing the test."
            : goal.type === "signup"
              ? "Counts a visitor who creates an account after seeing the test."
              : "Counts a visitor whose organisation starts paying after seeing the test."}
      </span>
    </div>
  );
}

function NewExperimentDialog() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const pages = useQuery(pagesOptions);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<ExperimentKind>("page");
  const [pageId, setPageId] = useState("");
  const [goal, setGoal] = useState<ExperimentGoal>({
    type: "click",
    value: "/sign-up",
  });
  const [allocation, setAllocation] = useState<"split" | "bandit">("split");
  const [templateId, setTemplateId] = useState<ExperimentTemplateId | "">("");
  const [templateText, setTemplateText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const template = templateId ? experimentTemplates[templateId] : null;
  const testable =
    pages.data?.pages.filter(
      (page) =>
        !sitePartSlugs.includes(page.slug) && page.slug !== notFoundSlug,
    ) ?? [];
  // Each template has a page it's usually run on.
  const pick = (id: ExperimentTemplateId | "") => {
    setTemplateId(id);
    setTemplateText(id === "pricing" ? "Most popular" : "");
    const slug = id === "pricing" ? "pricing" : id ? homeSlug : null;
    const page = testable.find((item) => item.slug === slug);
    if (page) setPageId(page.id);
  };
  const create = useMutation({
    mutationFn: (input: unknown) =>
      post("/api/admin/experiments", experimentSchema, input),
    onSuccess: (experiment) => {
      void queryClient.invalidateQueries({ queryKey: experimentsKey });
      setOpen(false);
      void navigate({
        to: "/admin/experiments/$experimentId",
        params: { experimentId: experiment.id },
      });
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setName("");
          setTemplateId("");
          setTemplateText("");
          setError(null);
          create.reset();
        }
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <Plus />
          New experiment
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-[480px] overflow-y-auto">
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const parsed = experimentCreateSchema.safeParse({
              name: name.trim() || (template ? `${template.label} test` : ""),
              kind: template ? "page" : kind,
              pageId: pageId || testable[0]?.id,
              goal,
              allocation,
              ...(templateId
                ? { template: { id: templateId, text: templateText } }
                : {}),
            });
            if (!parsed.success) {
              setError(
                parsed.error.issues[0]?.message ?? "Check the experiment",
              );
              return;
            }
            setError(null);
            create.mutate(parsed.data);
          }}
        >
          <div className="grid gap-1">
            <DialogTitle>New experiment</DialogTitle>
            <DialogDescription>
              It starts as a draft with a control and one variant. Nothing
              changes for visitors until you start it.
            </DialogDescription>
          </div>
          <Field label="Start from">
            <select
              className={selectClass}
              value={templateId}
              onChange={(event) =>
                pick(event.target.value as ExperimentTemplateId | "")
              }
            >
              <option value="">A blank test</option>
              {Object.entries(experimentTemplates).map(([id, item]) => (
                <option key={id} value={id}>
                  {item.label}
                </option>
              ))}
            </select>
          </Field>
          {template && (
            <Field label={template.textLabel} hint={template.description}>
              <Input
                placeholder={template.placeholder}
                value={templateText}
                maxLength={200}
                onChange={(event) => setTemplateText(event.target.value)}
              />
            </Field>
          )}
          <Field label="Name">
            <Input
              autoFocus
              placeholder={
                template ? `${template.label} test` : "Shorter hero headline"
              }
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <Field label="Page">
            <select
              className={selectClass}
              value={pageId || testable[0]?.id || ""}
              onChange={(event) => setPageId(event.target.value)}
            >
              {testable.map((page) => (
                <option key={page.id} value={page.id}>
                  {page.title} ({pagePath(page.slug)})
                </option>
              ))}
            </select>
          </Field>
          {!template && (
            <div className="grid gap-2.5">
              <span className="text-foreground">What changes</span>
              <Segmented
                type="single"
                aria-label="What changes"
                value={kind}
                onValueChange={(value) =>
                  value && setKind(value as ExperimentKind)
                }
              >
                <SegmentedItem value="page">The whole page</SegmentedItem>
                <SegmentedItem value="block">One section</SegmentedItem>
              </Segmented>
              <span className="text-muted-foreground leading-[1.6]">
                {kind === "page"
                  ? "Each variant is a full copy of the page you edit in the editor."
                  : "Wrap a section in a Split test block on the page; each variant is an arm of it."}
              </span>
            </div>
          )}
          <div className="grid gap-2.5">
            <span className="text-foreground">Goal</span>
            {templateId === "cta" ? (
              <span className="text-muted-foreground leading-[1.6]">
                Clicks on the button being tested.
              </span>
            ) : (
              <GoalFields goal={goal} onChange={setGoal} />
            )}
          </div>
          <div className="grid gap-2.5">
            <span className="text-foreground">Traffic</span>
            <Segmented
              type="single"
              aria-label="Traffic"
              value={allocation}
              onValueChange={(value) =>
                value && setAllocation(value as "split" | "bandit")
              }
            >
              <SegmentedItem value="split">Fixed split</SegmentedItem>
              <SegmentedItem value="bandit">Multi-armed bandit</SegmentedItem>
            </Segmented>
          </div>
          <SampleSizeEstimate />
          <Feedback error={error ?? create.error?.message} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={create.isPending || testable.length === 0}
            >
              Create
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const tabs: { value: ExperimentStatus | "all"; label: string }[] = [
  { value: "all", label: "All" },
  { value: "running", label: "Running" },
  { value: "draft", label: "Drafts" },
  { value: "paused", label: "Paused" },
  { value: "completed", label: "Completed" },
];

function EmptyState() {
  return (
    <div className="mx-auto grid max-w-[420px] justify-items-center gap-3 px-5 py-16 text-center">
      <span className="grid size-10 place-content-center rounded-full bg-(--fr-input)">
        <FlaskConical className="size-4 text-(--fr-component)" />
      </span>
      <h2 className="font-[550] text-[14px] text-foreground">
        Find out what converts
      </h2>
      <p className="text-muted-foreground leading-[1.6]">
        Test a whole page or one section against variants you build in the
        editor. Visitors are split on the server before the page renders, and
        sign-ups and first payments count as well as clicks.
      </p>
      <NewExperimentDialog />
    </div>
  );
}

function LeaderCell({ test }: { test: ExperimentInsight }) {
  const leader = test.leader;
  if (!leader) return <span className="text-(--fr-text-muted)">—</span>;
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <SeriesSwatch index={keyIndex(leader.key)} />
      <span className="truncate">{leader.name}</span>
      {leader.uplift !== null && (
        <span className="text-muted-foreground tabular-nums">
          {signedPercent(leader.uplift)}
        </span>
      )}
    </span>
  );
}

export default function AdminExperimentsPage() {
  const search = useSearch({ from: "/admin/experiments" });
  const navigate = useNavigate({ from: "/admin/experiments" });
  const dashboard = useQuery(dashboardOptions);
  const data = dashboard.data;
  const all = data?.experiments ?? [];
  const term = search.q?.toLowerCase() ?? "";
  const status = search.status ?? "all";
  const experiments = all.filter(
    (experiment) =>
      (status === "all" || experiment.status === status) &&
      (!term ||
        experiment.name.toLowerCase().includes(term) ||
        experiment.pageTitle.toLowerCase().includes(term)),
  );
  const open = (id: string) =>
    void navigate({
      to: "/admin/experiments/$experimentId",
      params: { experimentId: id },
    });
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar
        title="Experiments"
        total={data?.experiments.length}
        search={search.q}
        onSearch={(q) =>
          void navigate({ search: (prev) => ({ ...prev, q: q || undefined }) })
        }
      >
        <NewExperimentDialog />
      </ListToolbar>
      <div className="min-h-0 flex-1 overflow-auto">
        {dashboard.isError ? (
          <div className="p-5">
            <QueryError
              error={dashboard.error}
              retry={() => dashboard.refetch()}
            />
          </div>
        ) : dashboard.isPending ? (
          <div className="p-5">
            <Loading />
          </div>
        ) : !data || all.length === 0 ? (
          <EmptyState />
        ) : (
          <>
            <div className="grid gap-6 p-5">
              <DashboardMetrics data={data} />
              <NeedsDecision tests={all} />
              <LiveTests data={data} />
            </div>
            <section aria-label="All tests" className="border-border border-t">
              <div className="flex flex-wrap items-center gap-2.5 px-5 py-2.5">
                <h2 className="font-[550] text-foreground">All tests</h2>
                <div className="flex-1" />
                <Segmented
                  type="single"
                  aria-label="Status"
                  value={status}
                  className="w-auto max-w-full overflow-x-auto whitespace-nowrap"
                  onValueChange={(value) =>
                    value &&
                    void navigate({
                      search: (prev) => ({
                        ...prev,
                        status:
                          value === "all"
                            ? undefined
                            : (value as ExperimentStatus),
                      }),
                    })
                  }
                >
                  {tabs.map((tab) => (
                    <SegmentedItem
                      key={tab.value}
                      value={tab.value}
                      className="shrink-0 px-2.5"
                    >
                      {tab.label}
                      <span className="text-(--fr-text-muted) tabular-nums">
                        {tab.value === "all"
                          ? all.length
                          : (data.counts[tab.value] ?? 0)}
                      </span>
                    </SegmentedItem>
                  ))}
                </Segmented>
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead className="max-md:hidden">Page</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="max-lg:hidden">Leader</TableHead>
                    <TableHead className="w-36 max-xl:hidden">
                      Chance best
                    </TableHead>
                    <TableHead className="text-right">Visitors</TableHead>
                    <TableHead className="text-right max-md:hidden">
                      Conversion
                    </TableHead>
                    <TableHead className="text-right max-lg:hidden">
                      Duration
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {experiments.length === 0 && (
                    <EmptyRow columns={8}>
                      {term
                        ? "No experiments match."
                        : `No ${tabs.find((tab) => tab.value === status)?.label.toLowerCase()} experiments.`}
                    </EmptyRow>
                  )}
                  {experiments.map((experiment) => (
                    <SelectableRow
                      key={experiment.id}
                      selected={false}
                      onSelect={() => open(experiment.id)}
                      onDoubleClick={() => open(experiment.id)}
                    >
                      <TableCell>
                        <span className="flex items-center gap-2">
                          {experiment.name}
                          {experiment.allocation === "bandit" && (
                            <Badge variant="label">Bandit</Badge>
                          )}
                          {experiment.flags.length > 0 && (
                            <span
                              role="img"
                              aria-label="Needs a decision"
                              title="Needs a decision"
                              className="size-1.5 shrink-0 rounded-full bg-(--fr-warning)"
                            />
                          )}
                        </span>
                      </TableCell>
                      <TableCell className="max-md:hidden">
                        {experiment.pageTitle}
                        <span className="ml-1.5 text-(--fr-text-muted)">
                          {experiment.kind === "block" ? "section" : "page"}
                        </span>
                      </TableCell>
                      <TableCell>
                        <ExperimentStatusBadge status={experiment.status} />
                      </TableCell>
                      <TableCell className="max-lg:hidden">
                        <LeaderCell test={experiment} />
                      </TableCell>
                      <TableCell className="max-xl:hidden">
                        {experiment.leader && experiment.status !== "draft" ? (
                          <span className="flex items-center gap-2">
                            <ChanceMeter
                              label={`Chance ${experiment.leader.name} is best`}
                              value={experiment.leader.best}
                              threshold={experimentLimits.winnerChance}
                              index={keyIndex(experiment.leader.key)}
                            />
                            <span className="w-8 shrink-0 text-right tabular-nums">
                              {percent(experiment.leader.best, 0)}
                            </span>
                          </span>
                        ) : (
                          <span className="text-(--fr-text-muted)">—</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {count(experiment.visitors)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums max-md:hidden">
                        {experiment.visitors
                          ? percent(
                              experiment.conversions / experiment.visitors,
                            )
                          : "—"}
                      </TableCell>
                      <TableCell className="text-right tabular-nums max-lg:hidden">
                        {durationCopy(experiment.startedAt, experiment.endedAt)}
                      </TableCell>
                    </SelectableRow>
                  ))}
                </TableBody>
              </Table>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
