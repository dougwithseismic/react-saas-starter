/*
 * Admin → Agents: the tools agents can call on this app, over WebMCP in the
 * browser and the MCP endpoint. Admins switch tools on and off (or make a
 * tool that writes wait for their approval), approve or decline what agents
 * propose, reword tools, try them and watch the calls. The server enforces
 * all of it.
 */
import {
  type AdminAgentTool,
  type AgentProposal,
  type AgentToolAudience,
  type AgentToolCallResult,
  type AgentToolMode,
  adminAgentToolSchema,
  agentProposalLimits,
  agentProposalSchema,
  agentToolLimits,
  isSampleData,
  type PageEdit,
  sampleDataCopy,
} from "@repo/contracts";
import {
  Badge,
  Button,
  createDataTableColumnHelper,
  DataTable,
  Feedback,
  PanelSection,
  Segmented,
  SegmentedItem,
  Sparkline,
  Switch,
  Textarea,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { Check, Play, Sparkles } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { SampleDataBadge } from "../../components/sample-data";
import { post } from "../../lib/api";
import {
  adminAgentToolsOptions,
  agentProposalsOptions,
  agentToolCallsOptions,
  agentToolStatsOptions,
  agentToolsKey,
  callAgentTool,
} from "../agent-tools/queries";
import { count, shortDay } from "../experiments/queries";
import { AgentsTabs, Connection, when } from "./agents-shared";
import { Fact, Inspector, ListToolbar } from "./list";
import { overviewOptions, pageEditsKey, pageEditsOptions } from "./queries";

const audienceCopy: Record<AgentToolAudience, string> = {
  public: "Anyone",
  user: "Signed in",
  admin: "Admins",
};

function AudienceBadge({ audience }: { audience: AgentToolAudience }) {
  return (
    <Badge
      variant={
        audience === "admin"
          ? "component"
          : audience === "user"
            ? "tint"
            : "neutral"
      }
    >
      {audienceCopy[audience]}
    </Badge>
  );
}

function Tile({
  label,
  value,
  hint,
  children,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="grid min-w-0 content-start gap-1 rounded-(--fr-radius) bg-(--fr-input) px-3 pt-2.5 pb-3">
      <span className="text-(--fr-text-muted)">{label}</span>
      <span className="truncate font-[550] text-[18px] text-foreground tabular-nums leading-6">
        {value}
      </span>
      {hint && <span className="text-(--fr-text-muted)">{hint}</span>}
      {children && <div className="pt-2">{children}</div>}
    </div>
  );
}

function Metrics() {
  const stats = useQuery(agentToolStatsOptions);
  if (!stats.data) return null;
  const { activity, totals, days } = stats.data;
  const labels = days.map(shortDay);
  return (
    <div className="grid grid-cols-4 gap-2.5 max-xl:grid-cols-2 max-sm:grid-cols-1">
      <Tile
        label="Tool calls"
        value={count(totals.calls)}
        hint={`Last ${days.length} days`}
      >
        <Sparkline
          label={`Tool calls each day, last ${days.length} days`}
          values={activity.map((day) => day.calls)}
          labels={labels}
        />
      </Tile>
      <Tile
        label="Errors"
        value={count(totals.errors)}
        hint={
          totals.calls
            ? `${Math.round((totals.errors / totals.calls) * 100)}% of calls`
            : "No calls yet"
        }
      >
        <Sparkline
          label={`Failed tool calls each day, last ${days.length} days`}
          values={activity.map((day) => day.errors)}
          labels={labels}
        />
      </Tile>
      <Tile
        label="Signed-in callers"
        value={count(totals.users)}
        hint="Distinct users"
      />
      <Tile
        label="Over MCP"
        value={count(totals.mcp)}
        hint={`${count(totals.calls - totals.mcp)} from browsers and the runner`}
      />
    </div>
  );
}

function RecentCalls() {
  const calls = useQuery(agentToolCallsOptions);
  type CallRow = NonNullable<typeof calls.data>["calls"][number];
  const columns = useMemo(() => {
    const col = createDataTableColumnHelper<CallRow>();
    return [
      col.accessor("createdAt", {
        header: "When",
        cell: (info) => (
          <span className="tabular-nums">{when(info.getValue())}</span>
        ),
      }),
      col.accessor("tool", {
        header: "Tool",
        cell: (info) => (
          <span className="font-mono text-[11px]">{info.getValue()}</span>
        ),
      }),
      col.accessor((call) => call.user?.email ?? "", {
        id: "caller",
        header: "Caller",
        cell: ({ row }) =>
          row.original.user ? (
            <span className="truncate">{row.original.user.email}</span>
          ) : (
            <span className="text-(--fr-text-muted)">Signed out</span>
          ),
      }),
      col.accessor(
        (call) =>
          call.sessionKey
            ? (call.harness ?? "Unknown")
            : call.source === "mcp"
              ? "MCP"
              : "Browser / API",
        {
          id: "client",
          header: "Client",
          cell: ({ row }) => {
            const call = row.original;
            return (
              <span className="block max-w-[160px] truncate max-sm:max-w-[110px]">
                {call.sessionKey ? (
                  <Link
                    to="/admin/agents/analytics"
                    search={{ view: "sessions", session: call.sessionKey }}
                    className="underline-offset-2 hover:underline"
                  >
                    {call.harness ?? "Unknown"}
                  </Link>
                ) : call.source === "mcp" ? (
                  "MCP"
                ) : (
                  "Browser / API"
                )}
              </span>
            );
          },
        },
      ),
      col.accessor("ok", {
        header: "Result",
        cell: ({ row }) =>
          row.original.ok ? (
            <Badge variant="tint">OK</Badge>
          ) : (
            <Badge variant="destructive">{row.original.errorCode}</Badge>
          ),
      }),
      col.accessor("durationMs", {
        header: () => <span className="block text-right">Time</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {info.getValue()} ms
          </span>
        ),
      }),
    ];
  }, []);
  return (
    <section aria-label="Recent calls" className="border-border border-t">
      <div className="flex items-center gap-2.5 px-5 py-2.5">
        <h2 className="font-[550] text-foreground">Recent calls</h2>
        <span className="text-(--fr-text-muted)">
          Argument names only, unless full capture is on · kept{" "}
          {agentToolLimits.days} days
        </span>
      </div>
      {calls.isError ? (
        <div className="px-5 pb-5">
          <QueryError error={calls.error} retry={() => calls.refetch()} />
        </div>
      ) : (
        <div className="px-5 pb-5">
          <DataTable
            data={calls.data?.calls ?? []}
            columns={columns}
            getRowId={(call) => call.id}
            dense
            pageSize={10}
            hideFooterWhenSinglePage
            loading={calls.isPending || calls.isFetching}
            ariaLabel="Recent calls"
            emptyState="No calls yet."
          />
        </div>
      )}
    </section>
  );
}

const modeCopy: Record<AgentToolMode, { label: string; help: string }> = {
  off: { label: "Off", help: "Agents can't see or call it." },
  approval: {
    label: "Approval",
    help: "Agents can call it, but nothing happens until you approve.",
  },
  on: { label: "On", help: "Agents' calls run straight away." },
};

/** Off, approval or on for a tool that writes; a switch for one that reads. */
function ModeControl({
  tool,
  update,
  className,
}: {
  tool: AdminAgentTool;
  update: ReturnType<typeof useUpdateTool>;
  className?: string;
}) {
  if (!tool.writes)
    return (
      <Switch
        aria-label={`Enable ${tool.name}`}
        checked={tool.enabled}
        disabled={update.isPending}
        onClick={(event) => event.stopPropagation()}
        onCheckedChange={(enabled) =>
          update.mutate({ name: tool.name, change: { enabled } })
        }
      />
    );
  return (
    <Segmented
      type="single"
      aria-label={`What ${tool.name} does when an agent calls it`}
      value={tool.mode}
      disabled={update.isPending}
      className={className}
      onClick={(event) => event.stopPropagation()}
      onValueChange={(value) =>
        value &&
        value !== tool.mode &&
        update.mutate({
          name: tool.name,
          change: { mode: value as AgentToolMode },
        })
      }
    >
      {(tool.approvalOnly
        ? (["off", "approval"] as const)
        : // Claiming and finishing jobs (PRD 152) never wait.
          tool.noApproval
          ? (["off", "on"] as const)
          : (["off", "approval", "on"] as const)
      ).map((mode) => (
        <SegmentedItem
          key={mode}
          value={mode}
          title={modeCopy[mode].help}
          className="px-2"
        >
          {modeCopy[mode].label}
        </SegmentedItem>
      ))}
    </Segmented>
  );
}

const proposalStatus: Record<
  AgentProposal["status"],
  {
    label: string;
    variant: "tint" | "neutral" | "warning" | "destructive" | "success";
  }
> = {
  pending: { label: "Waiting", variant: "warning" },
  approved: { label: "Approved", variant: "success" },
  declined: { label: "Declined", variant: "neutral" },
  failed: { label: "Failed", variant: "destructive" },
  expired: { label: "Expired", variant: "neutral" },
  // It ran past its time limit and may have finished (PRD 105, part C1).
  unknown: { label: "Outcome unknown", variant: "warning" },
};

/** An input value as one readable line. */
function inputValue(value: unknown) {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

function useDecide() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      decision,
      reason,
    }: {
      id: string;
      decision: "approve" | "decline";
      reason?: string;
    }) =>
      post(
        `/api/admin/agent-tools/proposals/${encodeURIComponent(id)}/${decision}`,
        agentProposalSchema,
        decision === "decline" ? { reason: reason || null } : {},
      ),
    // The proposal list, the call log and the counts all move, and the
    // sidebar's waiting count. An approved propose_page_edit adds a page edit.
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: agentToolsKey }),
        queryClient.invalidateQueries({ queryKey: overviewOptions.queryKey }),
        queryClient.invalidateQueries({ queryKey: pageEditsKey }),
      ]),
  });
}

function PendingProposal({ proposal }: { proposal: AgentProposal }) {
  const decide = useDecide();
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const entries = Object.entries(proposal.input);
  // The demo seed's proposal (PRD 56) shows the flow; it can't be decided.
  const sample = isSampleData(proposal.id);
  return (
    <li className="grid gap-3 rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <span className="font-[550] text-foreground">{proposal.toolTitle}</span>
        {sample && <SampleDataBadge className="self-center" />}
        <code className="font-mono text-[11px] text-(--fr-text-muted)">
          {proposal.tool}
        </code>
        <span className="text-(--fr-text-muted)">
          {proposal.user?.email ?? "Signed out"} ·{" "}
          {proposal.source === "mcp" ? "MCP" : "Browser / API"} ·{" "}
          {when(proposal.createdAt)}
        </span>
      </div>
      {entries.length > 0 && (
        <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-1 rounded-md bg-input px-3 py-2">
          {entries.map(([key, value]) => (
            <div key={key} className="contents">
              <dt className="font-mono text-[11px] text-(--fr-text-muted) leading-5">
                {key}
              </dt>
              <dd className="break-words text-foreground leading-5">
                {inputValue(value)}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {sample && (
        <p className="text-muted-foreground leading-[1.6]">
          {sampleDataCopy.proposal}
        </p>
      )}
      {declining ? (
        <form
          className="grid gap-2.5"
          onSubmit={(event) => {
            event.preventDefault();
            decide.mutate({
              id: proposal.id,
              decision: "decline",
              reason: reason.trim(),
            });
          }}
        >
          <Textarea
            aria-label="Why (optional, the agent sees it)"
            placeholder="Why not? (optional, the agent sees it)"
            rows={2}
            maxLength={agentProposalLimits.reasonMax}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
          <div className="flex gap-2.5">
            <Button type="submit" variant="danger" disabled={decide.isPending}>
              Decline
            </Button>
            <Button
              variant="ghost"
              disabled={decide.isPending}
              onClick={() => setDeclining(false)}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            disabled={decide.isPending || sample}
            onClick={() =>
              decide.mutate({ id: proposal.id, decision: "approve" })
            }
          >
            <Check aria-hidden />
            Approve and run
          </Button>
          <Button
            variant="secondary"
            disabled={decide.isPending || sample}
            onClick={() => setDeclining(true)}
          >
            Decline
          </Button>
          <span className="text-(--fr-text-muted)">
            Runs as you · expires {when(proposal.expiresAt)}
          </span>
        </div>
      )}
      <Feedback error={decide.error?.message} />
    </li>
  );
}

const pageEditStatus: Record<
  PageEdit["status"],
  { label: string; variant: "warning" | "success" | "neutral" }
> = {
  pending: { label: "Waiting", variant: "warning" },
  accepted: { label: "Accepted", variant: "success" },
  partial: { label: "Partly accepted", variant: "success" },
  declined: { label: "Declined", variant: "neutral" },
  replaced: { label: "Replaced", variant: "neutral" },
};
const plural = (value: number, one: string) =>
  `${value} ${one}${value === 1 ? "" : "s"}`;

/** An agent's page edit waiting for review, which happens in the editor. */
function PendingPageEdit({ edit }: { edit: PageEdit }) {
  const waiting = edit.fields.filter((field) => field.status === "pending");
  const sections = new Set(waiting.map((field) => field.sectionId)).size;
  return (
    <li className="grid gap-3 rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <span className="font-[550] text-foreground">
          Edits to “{edit.page.title}”
        </span>
        <code className="font-mono text-[11px] text-(--fr-text-muted)">
          propose_page_edit
        </code>
        <span className="text-(--fr-text-muted)">
          {edit.user?.email ?? "An agent"} · {when(edit.createdAt)}
        </span>
      </div>
      <p className="text-foreground leading-[1.6]">{edit.note}</p>
      <div className="flex flex-wrap items-center gap-2.5">
        <Button asChild>
          <Link to="/admin/pages/$pageId/edit" params={{ pageId: edit.pageId }}>
            <Sparkles aria-hidden />
            Review in the editor
          </Link>
        </Button>
        <span className="text-(--fr-text-muted)">
          {plural(waiting.length, "change")} in {plural(sections, "section")}
          {edit.page.path ? ` of ${edit.page.path}` : ""}
          {edit.stale ? " · the page changed since" : ""}
        </span>
      </div>
    </li>
  );
}

function DecidedProposal({ proposal }: { proposal: AgentProposal }) {
  return (
    <li className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-border border-t py-2">
      <Badge variant={proposalStatus[proposal.status].variant}>
        {proposalStatus[proposal.status].label}
      </Badge>
      <span className="text-foreground">{proposal.toolTitle}</span>
      <span className="text-(--fr-text-muted)">
        {proposal.user?.email ?? "Signed out"}
        {proposal.decidedBy &&
          ` · ${proposal.status === "declined" ? "declined" : "approved"} by ${proposal.decidedBy.name}`}{" "}
        · {when(proposal.decidedAt ?? proposal.createdAt)}
      </span>
      {(proposal.error || proposal.reason) && (
        <span className="basis-full text-muted-foreground">
          {proposal.error?.message ?? proposal.reason}
        </span>
      )}
    </li>
  );
}

function DecidedPageEdit({ edit }: { edit: PageEdit }) {
  const status = pageEditStatus[edit.status];
  return (
    <li className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-border border-t py-2">
      <Badge variant={status.variant}>{status.label}</Badge>
      <span className="text-foreground">Edits to “{edit.page.title}”</span>
      <span className="text-(--fr-text-muted)">
        {edit.user?.email ?? "An agent"}
        {edit.decidedBy && ` · decided by ${edit.decidedBy.name}`} ·{" "}
        {when(edit.decidedAt ?? edit.updatedAt)}
      </span>
    </li>
  );
}

function Proposals() {
  const proposals = useQuery(agentProposalsOptions);
  // Page edits are reviewed in the editor; they're listed here beside the
  // calls waiting for approval.
  const pageEdits = useQuery(pageEditsOptions());
  if (proposals.isError)
    return (
      <QueryError error={proposals.error} retry={() => proposals.refetch()} />
    );
  if (!proposals.data) return null;
  const pending = proposals.data.proposals.filter(
    (proposal) => proposal.status === "pending",
  );
  const edits = pageEdits.data?.edits ?? [];
  const pendingEdits = edits.filter((edit) => edit.status === "pending");
  // Calls and page edits together, the latest first.
  const decided = [
    ...proposals.data.proposals
      .filter((proposal) => proposal.status !== "pending")
      .map((proposal) => ({
        id: proposal.id,
        at: proposal.decidedAt ?? proposal.createdAt,
        row: <DecidedProposal key={proposal.id} proposal={proposal} />,
      })),
    ...edits
      .filter((edit) => edit.status !== "pending")
      .map((edit) => ({
        id: edit.id,
        at: edit.decidedAt ?? edit.updatedAt,
        row: <DecidedPageEdit key={edit.id} edit={edit} />,
      })),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 8);
  const waiting = proposals.data.pending + (pageEdits.data?.pending ?? 0);
  return (
    <section aria-label="Proposals" className="grid gap-3">
      <div
        data-tour="agent-proposals"
        className="flex flex-wrap items-center gap-x-2.5 gap-y-1"
      >
        <h2 className="font-[550] text-foreground">Proposals</h2>
        {waiting > 0 && <Badge variant="warning">{waiting} waiting</Badge>}
        <span className="text-(--fr-text-muted)">
          Calls to tools set to Approval wait here for{" "}
          {agentProposalLimits.days} days; page edits wait in the editor
        </span>
      </div>
      {pending.length === 0 &&
      pendingEdits.length === 0 &&
      decided.length === 0 ? (
        <p className="text-muted-foreground">
          Nothing to approve. Set a tool that writes to{" "}
          <span className="text-foreground">Approval</span> and agents' calls to
          it wait here until you decide. Copy edits from{" "}
          <code className="font-mono text-[11px]">propose_page_edit</code> are
          listed here too, to review in the editor.
        </p>
      ) : (
        <>
          {pending.length + pendingEdits.length > 0 ? (
            <ul className="grid gap-2.5">
              {pendingEdits.map((edit) => (
                <PendingPageEdit key={edit.id} edit={edit} />
              ))}
              {pending.map((proposal) => (
                <PendingProposal key={proposal.id} proposal={proposal} />
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">Nothing waiting for you.</p>
          )}
          {decided.length > 0 && (
            <ul aria-label="Decided" className="grid">
              {decided.map((item) => item.row)}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

function useUpdateTool() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      name,
      change,
    }: {
      name: string;
      change: {
        enabled?: boolean;
        mode?: AgentToolMode;
        description?: string | null;
      };
    }) =>
      post(
        `/api/admin/agent-tools/${encodeURIComponent(name)}`,
        adminAgentToolSchema,
        change,
        "PATCH",
      ),
    // Refreshes the admin list and the tools this page registers.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: agentToolsKey }),
  });
}

/** An input skeleton from the tool's JSON Schema, to edit in the runner. */
export function exampleInput(schema: Record<string, unknown>) {
  const properties = (schema.properties ?? {}) as Record<
    string,
    { type?: string; enum?: unknown[] }
  >;
  return Object.fromEntries(
    Object.entries(properties).map(([key, property]) => [
      key,
      property.enum?.[0] ??
        (property.type === "boolean"
          ? false
          : property.type === "number" || property.type === "integer"
            ? 0
            : ""),
    ]),
  );
}

function Runner({ tool }: { tool: AdminAgentTool }) {
  const queryClient = useQueryClient();
  const [input, setInput] = useState(() =>
    JSON.stringify(exampleInput(tool.inputSchema), null, 2),
  );
  const [parseError, setParseError] = useState<string | null>(null);
  const run = useMutation({
    mutationFn: (value: Record<string, unknown>) =>
      callAgentTool(tool.name, value, undefined, "admin"),
    onSettled: () => queryClient.invalidateQueries({ queryKey: agentToolsKey }),
  });
  const result: AgentToolCallResult | undefined = run.data;
  return (
    <form
      className="grid gap-2.5 px-2.5"
      onSubmit={(event) => {
        event.preventDefault();
        let value: unknown;
        try {
          value = JSON.parse(input || "{}");
        } catch {
          setParseError("The input isn't valid JSON");
          return;
        }
        if (
          typeof value !== "object" ||
          value === null ||
          Array.isArray(value)
        ) {
          setParseError("The input must be a JSON object");
          return;
        }
        setParseError(null);
        run.mutate(value as Record<string, unknown>);
      }}
    >
      <Textarea
        aria-label="Input"
        rows={Math.min(8, input.split("\n").length + 1)}
        className="font-mono text-[11px]"
        value={input}
        onChange={(event) => setInput(event.target.value)}
        spellCheck={false}
      />
      {!tool.enabled && (
        <p className="text-muted-foreground">Enable the tool to try it.</p>
      )}
      <Button type="submit" disabled={!tool.enabled || run.isPending}>
        <Play />
        Run as you
      </Button>
      <Feedback error={parseError} />
      {result && (
        <section className="grid gap-1.5" aria-label="Result">
          {result.ok ? (
            <Badge variant="tint" className="justify-self-start">
              OK
            </Badge>
          ) : (
            <Badge variant="destructive" className="justify-self-start">
              {result.error.code}
            </Badge>
          )}
          <pre className="max-h-80 overflow-auto rounded-sm bg-(--fr-input) p-2 font-mono text-[11px] text-foreground leading-[1.5]">
            {result.ok
              ? JSON.stringify(result.result, null, 2)
              : result.error.message}
          </pre>
        </section>
      )}
    </form>
  );
}

function ToolInspector({
  tool,
  onClose,
}: {
  tool: AdminAgentTool;
  onClose: () => void;
}) {
  const update = useUpdateTool();
  const [description, setDescription] = useState(tool.description);
  const changed = description.trim() !== tool.description;
  return (
    <Inspector title={tool.title} onClose={onClose}>
      <PanelSection title="Tool">
        <Fact label="Name">
          <code className="font-mono text-[11px]">{tool.name}</code>
        </Fact>
        <Fact label="Who">
          <AudienceBadge audience={tool.audience} />
        </Fact>
        <Fact label="Kind">{tool.writes ? "Writes" : "Read-only"}</Fact>
        <Fact label="Calls">
          {count(tool.calls)}
          {tool.errors > 0 && (
            <span className="ml-1.5 text-destructive">
              {count(tool.errors)} failed
            </span>
          )}
        </Fact>
        <Fact label="Last call">{when(tool.lastCalledAt)}</Fact>
        <div className="flex min-h-10 items-center justify-between gap-2.5 pr-2.5 pl-2.5">
          <span className="text-label">{tool.writes ? "Mode" : "Enabled"}</span>
          <ModeControl tool={tool} update={update} className="w-auto" />
        </div>
        {tool.writes && (
          <p className="px-2.5 pb-1 text-muted-foreground">
            {modeCopy[tool.mode].help}
          </p>
        )}
      </PanelSection>
      <PanelSection title="Description">
        <form
          className="grid gap-2.5 px-2.5"
          onSubmit={(event) => {
            event.preventDefault();
            update.mutate({
              name: tool.name,
              change: { description: description.trim() || null },
            });
          }}
        >
          <Textarea
            aria-label="Description agents see"
            rows={4}
            maxLength={agentToolLimits.descriptionMax}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
          <div className="flex gap-2.5">
            <Button type="submit" disabled={!changed || update.isPending}>
              Save
            </Button>
            {tool.descriptionOverride !== null && (
              <Button
                variant="secondary"
                disabled={update.isPending}
                onClick={() => {
                  setDescription(tool.defaultDescription);
                  update.mutate({
                    name: tool.name,
                    change: { description: null },
                  });
                }}
              >
                Reset
              </Button>
            )}
          </div>
          <Feedback error={update.error?.message} />
        </form>
      </PanelSection>
      <PanelSection title="Try it">
        <Runner key={tool.name} tool={tool} />
      </PanelSection>
    </Inspector>
  );
}

const toolCol = createDataTableColumnHelper<AdminAgentTool>();

export default function AdminAgentsPage() {
  const search = useSearch({ from: "/admin/agents" });
  const navigate = useNavigate({ from: "/admin/agents" });
  const list = useQuery(adminAgentToolsOptions);
  const update = useUpdateTool();
  const term = search.q?.toLowerCase() ?? "";
  const tools =
    list.data?.tools.filter(
      (tool) =>
        !term ||
        tool.name.includes(term) ||
        tool.title.toLowerCase().includes(term) ||
        tool.description.toLowerCase().includes(term),
    ) ?? [];
  const selected = list.data?.tools.find(
    (tool) => tool.name === search.selected,
  );
  const select = (name: string | undefined) =>
    void navigate({ search: (prev) => ({ ...prev, selected: name }) });
  const days = list.data?.days ?? 30;
  const toolColumns = useMemo(
    () => [
      toolCol.accessor("name", {
        header: "Tool",
        cell: ({ row }) => {
          const tool = row.original;
          return (
            <span className="flex items-center gap-2">
              <code className="font-mono text-[11px] text-foreground">
                {tool.name}
              </code>
              {tool.writes && <Badge variant="warning">Writes</Badge>}
            </span>
          );
        },
      }),
      toolCol.accessor("audience", {
        header: "Who",
        cell: (info) => <AudienceBadge audience={info.getValue()} />,
      }),
      toolCol.accessor("description", {
        header: "Description",
        cell: (info) => (
          <span className="block max-w-[360px] truncate text-muted-foreground">
            {info.getValue()}
          </span>
        ),
      }),
      toolCol.accessor("calls", {
        header: () => <span className="block text-right">Calls ({days}d)</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      toolCol.accessor("errors", {
        header: () => <span className="block text-right">Errors</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {info.getValue() ? count(info.getValue()) : "—"}
          </span>
        ),
      }),
      toolCol.display({
        id: "mode",
        header: () => <span className="block text-right">Mode</span>,
        cell: ({ row }) => (
          <div className="text-right">
            <ModeControl
              tool={row.original}
              update={update}
              className="ml-auto w-auto"
            />
          </div>
        ),
      }),
    ],
    [days, update],
  );
  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <ListToolbar
          title="Agents"
          total={list.data?.tools.length}
          search={search.q}
          searchLabel="Search tools"
          onSearch={(q) =>
            void navigate({
              search: (prev) => ({ ...prev, q: q || undefined }),
            })
          }
          titleOnPhones={false}
        >
          <AgentsTabs />
        </ListToolbar>
        <div className="min-h-0 flex-1 overflow-auto">
          {list.isError ? (
            <div className="p-5">
              <QueryError error={list.error} retry={() => list.refetch()} />
            </div>
          ) : !list.data ? (
            <div className="p-5">
              <Loading />
            </div>
          ) : (
            <>
              <div className="grid gap-6 p-5">
                <Proposals />
                <Metrics />
                <Connection
                  mcpPath={list.data.mcpPath}
                  mcpUrl={list.data.mcpUrl}
                />
              </div>
              <section aria-label="Tools" className="border-border border-t">
                <div className="flex items-center gap-2.5 px-5 py-2.5">
                  <h2 className="font-[550] text-foreground">Tools</h2>
                  <span className="text-(--fr-text-muted)">
                    Tools that write start off; Approval makes agents ask first.
                    Changes apply on the next listing.
                  </span>
                </div>
                <div className="px-5 pb-4">
                  <DataTable
                    data={tools}
                    columns={toolColumns}
                    getRowId={(tool) => tool.name}
                    pageSize={10}
                    ariaLabel="Tools"
                    onRowClick={(tool) => select(tool.name)}
                    isRowSelected={(tool) => search.selected === tool.name}
                    emptyState="No tools match."
                  />
                </div>
                <div className="px-5 pb-3">
                  <Feedback error={update.error?.message} />
                </div>
              </section>
              <RecentCalls />
            </>
          )}
        </div>
      </div>
      {selected && (
        <ToolInspector
          key={selected.name}
          tool={selected}
          onClose={() => select(undefined)}
        />
      )}
    </div>
  );
}
