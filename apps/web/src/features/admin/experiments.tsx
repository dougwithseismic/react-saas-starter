import {
  type ExperimentGoal,
  type ExperimentKind,
  type ExperimentSummary,
  experimentCreateSchema,
  experimentSchema,
  notFoundSlug,
  pagePath,
  sitePartSlugs,
} from "@repo/contracts";
import {
  Badge,
  Button,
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { useState } from "react";
import { QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import {
  count,
  experimentsKey,
  experimentsOptions,
  goalCopy,
  percent,
  statusCopy,
} from "../experiments/queries";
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
  const [error, setError] = useState<string | null>(null);
  const testable =
    pages.data?.pages.filter(
      (page) =>
        !sitePartSlugs.includes(page.slug) && page.slug !== notFoundSlug,
    ) ?? [];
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
      <DialogContent className="max-w-[440px]">
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const parsed = experimentCreateSchema.safeParse({
              name,
              kind,
              pageId: pageId || testable[0]?.id,
              goal,
              allocation,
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
          <Field label="Name">
            <Input
              autoFocus
              placeholder="Shorter hero headline"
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
          <div className="grid gap-2.5">
            <span className="text-foreground">Goal</span>
            <GoalFields goal={goal} onChange={setGoal} />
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

export default function AdminExperimentsPage() {
  const search = useSearch({ from: "/admin/experiments" });
  const navigate = useNavigate({ from: "/admin/experiments" });
  const list = useQuery(experimentsOptions);
  const term = search.q?.toLowerCase() ?? "";
  const experiments =
    list.data?.experiments.filter(
      (experiment) =>
        !term ||
        experiment.name.toLowerCase().includes(term) ||
        experiment.pageTitle.toLowerCase().includes(term),
    ) ?? [];
  const open = (id: string) =>
    void navigate({
      to: "/admin/experiments/$experimentId",
      params: { experimentId: id },
    });
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar
        title="Experiments"
        total={list.data?.experiments.length}
        search={search.q}
        onSearch={(q) =>
          void navigate({ search: (prev) => ({ ...prev, q: q || undefined }) })
        }
      >
        <NewExperimentDialog />
      </ListToolbar>
      <div className="min-h-0 flex-1 overflow-auto">
        {list.isError ? (
          <div className="p-5">
            <QueryError error={list.error} retry={() => list.refetch()} />
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Page</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="max-lg:hidden">Goal</TableHead>
                <TableHead className="text-right">Visitors</TableHead>
                <TableHead className="text-right max-md:hidden">
                  Conversion
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.data && experiments.length === 0 && (
                <EmptyRow columns={6}>
                  {term
                    ? "No experiments match."
                    : "No experiments yet. Create one to test a page or a section."}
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
                    </span>
                  </TableCell>
                  <TableCell>
                    {experiment.pageTitle}
                    <span className="ml-1.5 text-(--fr-text-muted)">
                      {experiment.kind === "block" ? "section" : "page"}
                    </span>
                  </TableCell>
                  <TableCell>
                    <ExperimentStatusBadge status={experiment.status} />
                  </TableCell>
                  <TableCell className="max-lg:hidden">
                    {goalCopy(experiment.goal)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {count(experiment.visitors)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums max-md:hidden">
                    {experiment.visitors
                      ? percent(experiment.conversions / experiment.visitors)
                      : "—"}
                  </TableCell>
                </SelectableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
    </div>
  );
}
