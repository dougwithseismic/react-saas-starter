/*
 * Agents → Analytics → Intents and Missing (PRD 113, part B). Intents: what
 * agents said the people they helped were doing (each tool's `context`
 * argument), worded alike counted together, with the tools they used and a
 * few sessions to open. Missing: what agents asked for with
 * request_capability and names they called that no tool has, which an admin
 * marks planned, built or won't do; and agents' ratings of the tools. The
 * server groups, counts, masks for the demo login and audits the marks.
 */
import {
  capabilityTool,
  isReadOnly,
  listedToolName,
  type McpCapabilityStatus,
  type McpCapabilityUpdate,
  type McpMissingGroup,
  type McpMissingList,
  type McpUsageQuery,
  mcpCapabilityMarkSchema,
  mcpCapabilityStatuses,
  mcpCapabilityStatusLabels,
} from "@repo/contracts";
import {
  Badge,
  Button,
  Feedback,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui";
import {
  type UseQueryResult,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import {
  adminAgentToolsOptions,
  mcpAnalyticsSettingsOptions,
  mcpIntentsOptions,
  mcpMissingKey,
  mcpMissingOptions,
} from "../agent-tools/queries";
import { sessionOptions } from "../auth/queries";
import { count, plural } from "../experiments/queries";
import { when } from "./agents-shared";
import type { AgentAnalyticsSearch } from "./search";

export type Navigate = (
  change: (prev: AgentAnalyticsSearch) => AgentAnalyticsSearch,
) => void;

/** A view's frame: its error, its loading, and dimmed while a range loads. */
function View<T>({
  label,
  query,
  children,
}: {
  label: string;
  query: UseQueryResult<T>;
  children: (data: T) => ReactNode;
}) {
  if (query.isError)
    return (
      <div className="p-5">
        <QueryError error={query.error} retry={() => query.refetch()} />
      </div>
    );
  if (!query.data)
    return (
      <div className="p-5">
        <Loading />
      </div>
    );
  return (
    <section
      aria-label={label}
      aria-busy={query.isPlaceholderData}
      className={query.isPlaceholderData ? "opacity-60" : undefined}
    >
      {children(query.data)}
    </section>
  );
}

/** A tool's name that opens its drawer on Tools. */
function ToolLink({
  tool,
  navigate,
  children,
}: {
  tool: string;
  navigate: Navigate;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      className="inline-flex h-6 items-center gap-1 rounded-sm bg-button px-1.5 text-muted-foreground hover:text-foreground"
      onClick={() =>
        navigate((prev) => ({
          ...prev,
          view: "tools",
          tool,
          session: undefined,
        }))
      }
    >
      <code className="font-mono text-[11px]">{tool}</code>
      {children}
    </button>
  );
}

// ------------------------------------------------------------------ Intents

export function Intents({
  query,
  navigate,
}: {
  query: McpUsageQuery;
  navigate: Navigate;
}) {
  const intents = useQuery(mcpIntentsOptions(query));
  const settings = useQuery(mcpAnalyticsSettingsOptions).data;
  return (
    <View label="Intents" query={intents}>
      {(data) => (
        <>
          <div className="grid gap-1 px-5 py-2.5 text-(--fr-text-muted) leading-[1.6]">
            <p>
              {count(data.withIntent)} of {plural(data.calls, "call")} said what
              the person was doing
              {query.range === "90d" ? ` (last ${data.days} days)` : ""}. Each
              tool offers agents an optional context argument for it; worded
              alike, they're counted together
              {data.read < data.withIntent
                ? `, from the newest ${count(data.read)}`
                : ""}
              .
            </p>
            {settings?.contextParameter === false && (
              <p>
                The context argument is off (Settings, under Overview), so
                agents aren't asked and nothing new shows here.
              </p>
            )}
          </div>
          {data.clusters.length === 0 ? (
            <p className="border-border border-t px-5 py-4 text-muted-foreground leading-[1.6]">
              No call in this range said what it was for. Agents fill the
              context argument when they choose to; nothing is guessed when they
              don't.
            </p>
          ) : (
            <ol className="grid border-border border-t">
              {data.clusters.map((cluster, index) => (
                <li
                  // Labels can repeat once the demo hides them.
                  // biome-ignore lint/suspicious/noArrayIndexKey: the list is the server's order
                  key={index}
                  className="grid gap-2 border-border border-b px-5 py-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="min-w-0 text-foreground leading-[1.5] break-words">
                      {cluster.label}
                    </p>
                    <span className="shrink-0 text-(--fr-text-muted) tabular-nums">
                      {plural(cluster.sessions, "session")} ·{" "}
                      {plural(cluster.calls, "call")}
                    </span>
                  </div>
                  {cluster.wordings.length > 0 && (
                    <p className="text-(--fr-text-muted) leading-[1.5] break-words">
                      Also put as{" "}
                      {cluster.wordings.map((wording, at) => (
                        <span key={wording}>
                          {at > 0 && "; "}“{wording}”
                        </span>
                      ))}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {cluster.tools.map((tool) => (
                      <ToolLink
                        key={tool.tool}
                        tool={tool.tool}
                        navigate={navigate}
                      >
                        <span className="tabular-nums">
                          {count(tool.calls)}
                        </span>
                      </ToolLink>
                    ))}
                    {cluster.sessionKeys.map((key, at) => (
                      <Button
                        key={key}
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          navigate((prev) => ({ ...prev, session: key }))
                        }
                      >
                        {at === 0 ? "Open a session" : `Session ${at + 1}`}
                      </Button>
                    ))}
                    <span className="text-(--fr-text-muted) tabular-nums">
                      {when(cluster.lastAt)}
                    </span>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </View>
  );
}

// ------------------------------------------------------------------ Missing

const statusVariants: Record<
  Exclude<McpCapabilityStatus, "open">,
  "tint" | "success" | "neutral"
> = { planned: "tint", built: "success", wont_do: "neutral" };

const noTool = "__none__";

function Mark({
  group,
  readOnly,
}: {
  group: McpMissingGroup;
  readOnly: boolean;
}) {
  const queryClient = useQueryClient();
  // Built asks which tool it became before it's saved.
  const [building, setBuilding] = useState(false);
  const [builtTool, setBuiltTool] = useState(group.builtTool ?? "");
  const tools = useQuery({
    ...adminAgentToolsOptions,
    enabled: building,
  }).data?.tools;
  const mark = useMutation({
    mutationFn: (change: McpCapabilityUpdate) =>
      post(
        `/api/admin/mcp-analytics/missing/${encodeURIComponent(group.key)}`,
        mcpCapabilityMarkSchema,
        change,
        "PATCH",
      ),
    onSuccess: () => {
      setBuilding(false);
      return queryClient.invalidateQueries({ queryKey: mcpMissingKey });
    },
  });
  const label =
    group.kind === "unknown_tool" ? `the ${group.label} tool` : group.label;
  return (
    <div className="grid gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={building ? "built" : group.status}
          disabled={readOnly || mark.isPending}
          onValueChange={(next) => {
            const status = next as McpCapabilityStatus;
            if (status === "built") return setBuilding(true);
            setBuilding(false);
            mark.mutate({ status });
          }}
        >
          <SelectTrigger
            aria-label={`Mark ${label}`}
            className="w-auto min-w-32"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {mcpCapabilityStatuses.map((status) => (
              <SelectItem key={status} value={status}>
                {mcpCapabilityStatusLabels[status]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {building && (
          <>
            <Select
              value={builtTool || noTool}
              onValueChange={(next) =>
                setBuiltTool(next === noTool ? "" : next)
              }
            >
              <SelectTrigger
                aria-label="The tool it became"
                className="w-auto min-w-40 max-w-56"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={noTool}>No tool named</SelectItem>
                {tools?.map((tool) => (
                  <SelectItem key={tool.name} value={tool.name}>
                    {tool.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="primary"
              disabled={mark.isPending}
              onClick={() =>
                mark.mutate({ status: "built", builtTool: builtTool || null })
              }
            >
              Save
            </Button>
            <Button variant="ghost" onClick={() => setBuilding(false)}>
              Cancel
            </Button>
          </>
        )}
      </div>
      <Feedback error={mark.error?.message} />
    </div>
  );
}

function MissingRow({
  group,
  readOnly,
  navigate,
}: {
  group: McpMissingGroup;
  readOnly: boolean;
  navigate: Navigate;
}) {
  const unknown = group.kind === "unknown_tool";
  return (
    <li className="grid gap-2 border-border border-b px-5 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="grid min-w-0 gap-1">
          <span className="flex flex-wrap items-center gap-1.5">
            <Badge variant={unknown ? "warning" : "outline"}>
              {unknown ? "No such tool" : "Asked for"}
            </Badge>
            {group.status !== "open" && (
              <Badge variant={statusVariants[group.status]}>
                {mcpCapabilityStatusLabels[group.status]}
                {group.builtTool && (
                  <>
                    {" "}
                    as <code className="font-mono">{group.builtTool}</code>
                  </>
                )}
              </Badge>
            )}
          </span>
          {unknown ? (
            <code className="font-mono text-[12px] text-foreground break-all">
              {group.label}
            </code>
          ) : (
            <p className="text-foreground leading-[1.5] break-words">
              {group.label}
            </p>
          )}
        </div>
        <span className="shrink-0 text-right text-(--fr-text-muted) tabular-nums">
          {plural(group.count, unknown ? "call" : "request")}
          <br />
          {plural(group.callers, "caller")}
        </span>
      </div>
      {group.examples.some((example) => example.goal) && (
        <ul className="grid gap-1">
          {group.examples.map(
            (example) =>
              example.goal && (
                <li
                  key={`${example.at}${example.sessionKey}`}
                  className="text-muted-foreground leading-[1.5] break-words"
                >
                  {unknown ? "Doing: " : "Trying to: "}
                  {example.goal}{" "}
                  <span className="text-(--fr-text-muted)">
                    · {example.harness ?? "Unknown"} · {when(example.at)}
                  </span>
                </li>
              ),
          )}
        </ul>
      )}
      {group.suggested.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-(--fr-text-muted)">Pointed to</span>
          {group.suggested.map((tool) => (
            <ToolLink key={tool} tool={tool} navigate={navigate} />
          ))}
        </div>
      )}
      <Mark
        // A new mark from elsewhere starts the control afresh.
        key={`${group.status}${group.builtTool}`}
        group={group}
        readOnly={readOnly}
      />
    </li>
  );
}

function Ratings({ feedback }: { feedback: McpMissingList["feedback"] }) {
  return (
    <section
      aria-label="Ratings"
      className="grid gap-2 border-border border-t px-5 py-4"
    >
      <h2 className="font-[550] text-foreground">Ratings</h2>
      {feedback.ratings === 0 || feedback.average === null ? (
        <p className="text-muted-foreground leading-[1.6]">
          No agent rated the tools in this range. The same tool takes a rating
          from 1 to 5 and a note.
        </p>
      ) : (
        <p className="text-foreground">
          <span className="font-[550] tabular-nums">{feedback.average}</span> of
          5, from {plural(feedback.ratings, "rating")}
        </p>
      )}
      {feedback.notes.length > 0 && (
        <ul className="grid">
          {feedback.notes.map((note) => (
            <li
              key={`${note.at}${note.sessionKey}`}
              className="grid gap-0.5 border-border border-b py-2 last:border-b-0"
            >
              <span className="text-foreground leading-[1.5] break-words">
                {note.note}
              </span>
              <span className="text-(--fr-text-muted) tabular-nums">
                {note.rating ? `${note.rating} of 5 · ` : ""}
                {note.harness ?? "Unknown"} · {when(note.at)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function Missing({
  query,
  navigate,
}: {
  query: McpUsageQuery;
  navigate: Navigate;
}) {
  const missing = useQuery(mcpMissingOptions(query));
  const settings = useQuery(mcpAnalyticsSettingsOptions).data;
  const readOnly = isReadOnly(useQuery(sessionOptions).data?.user.role);
  // The name agents are given: PostHog's when calls go there.
  const name = listedToolName(
    capabilityTool.name,
    Boolean(settings?.posthogConfigured && settings.sendToPostHog),
  );
  return (
    <View label="Missing" query={missing}>
      {(data) => (
        <>
          <p className="px-5 py-2.5 text-(--fr-text-muted) leading-[1.6]">
            What agents asked for with <code className="font-mono">{name}</code>
            , worded alike counted together, and names they called that no tool
            has. Mark each planned, built or won't do; an admin's agent reads
            the marks through get_mcp_usage, and each is audited.
          </p>
          {data.groups.length === 0 ? (
            <p className="border-border border-t px-5 py-4 text-muted-foreground leading-[1.6]">
              Nothing in this range: no agent asked for a tool, and none called
              a name no tool has. Agents are offered{" "}
              <code className="font-mono">{name}</code> from the start, signed
              in or not.
            </p>
          ) : (
            <ol className="grid border-border border-t">
              {data.groups.map((group) => (
                <MissingRow
                  key={group.key}
                  group={group}
                  readOnly={readOnly}
                  navigate={navigate}
                />
              ))}
            </ol>
          )}
          <Ratings feedback={data.feedback} />
        </>
      )}
    </View>
  );
}
