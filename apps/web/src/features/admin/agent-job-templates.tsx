/*
 * Admin → Agents → Jobs, part B (PRD 152): ready-made jobs an admin adds as
 * a schedule in one click, and the Claude Code routine that checks in every
 * hour and works through the waiting jobs. The server picks a ready-made
 * job's words and checks the admin; the routine's words come from
 * contracts, so the public guide shows the same ones.
 */
import {
  type AgentJobSchedule,
  type AgentJobTemplateId,
  agentJobCronLine,
  agentJobLimits,
  agentJobRoutine,
  agentJobRoutineFile,
  agentJobScheduleSchema,
  agentJobScheduleText,
  agentJobTemplates,
  readOnlyMessage,
} from "@repo/contracts";
import { Badge, Button, Feedback } from "@repo/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Check, ChevronRight, Plus } from "lucide-react";
import { type ReactNode, useState } from "react";
import { post } from "../../lib/api";
import { CopyBlock, claudeCommand, serverName } from "../account/tokens";
import { AgentToolMode, useAgentTool } from "../agent-tools/agent-handoff";
import { agentJobsKey } from "../agent-tools/queries";

/** Folded text under a summary line, as the connect command folds. */
function Fold({ summary, children }: { summary: string; children: ReactNode }) {
  return (
    <details className="group">
      <summary className="flex w-fit cursor-pointer list-none items-center gap-1 text-(--fr-text-muted) hover:text-foreground">
        <ChevronRight className="size-3 transition-transform group-open:rotate-90" />
        {summary}
      </summary>
      <div className="pt-2">{children}</div>
    </details>
  );
}

/**
 * The ready-made jobs, each added as a schedule with one click. One whose
 * name a schedule has is added; the server refuses a second. Gone once
 * every one is added.
 */
export function ReadyMadeJobs({
  schedules,
  readOnly,
}: {
  schedules: AgentJobSchedule[];
  readOnly: boolean;
}) {
  const queryClient = useQueryClient();
  const add = useMutation({
    mutationFn: (template: AgentJobTemplateId) =>
      post(
        "/api/admin/agent-jobs/schedules/from-template",
        agentJobScheduleSchema,
        { template },
      ),
    // On a refusal too: after a 409 another admin's add shows as Added.
    onSettled: () =>
      void queryClient.invalidateQueries({ queryKey: agentJobsKey }),
  });
  const names = new Set(schedules.map((schedule) => schedule.name));
  const full = schedules.length >= agentJobLimits.schedules;
  const toAdd = agentJobTemplates.filter(
    (template) => !names.has(template.name),
  ).length;
  // Open for a site with no schedules yet; folded once it has some, so
  // the run log stays near the top. Adding one leaves it as it is.
  const [open, setOpen] = useState(() => schedules.length === 0);
  if (toAdd === 0) return null;
  return (
    <section aria-label="Ready-made jobs" className="@container pt-1">
      <details
        open={open}
        onToggle={(event) => setOpen(event.currentTarget.open)}
        className="group/ready"
      >
        <summary className="flex w-fit cursor-pointer list-none items-center gap-1.5">
          <ChevronRight
            aria-hidden
            className="size-3.5 text-(--fr-text-muted) transition-transform group-open/ready:rotate-90"
          />
          <h3 className="font-[550] text-foreground">Ready-made jobs</h3>
          <span className="text-(--fr-text-muted)">· {toAdd} to add</span>
        </summary>
        <div className="grid gap-2.5 pt-2">
          <p className="text-(--fr-text-muted)">
            Add one as a schedule in one click. Then change its day, hour or
            words like any other.
          </p>
          <ul className="grid gap-2 @xl:grid-cols-2 @7xl:grid-cols-4">
            {agentJobTemplates.map((template) => {
              const added = names.has(template.name);
              const adding = add.isPending && add.variables === template.id;
              return (
                <li
                  key={template.id}
                  aria-label={template.name}
                  className="grid content-start gap-2 rounded-md border border-border bg-panel p-3.5"
                >
                  <div className="flex items-start gap-3">
                    <div className="grid min-w-0 flex-1 gap-0.5">
                      <span className="font-[550] text-foreground">
                        {template.name}
                      </span>
                      <span className="text-(--fr-text-muted)">
                        {agentJobScheduleText(template)}
                      </span>
                    </div>
                    {added ? (
                      <Badge variant="success">
                        <Check className="mr-1 size-3" aria-hidden />
                        Added
                      </Badge>
                    ) : (
                      <Button
                        size="sm"
                        variant="secondary"
                        aria-label={`Add ${template.name}`}
                        aria-busy={adding || undefined}
                        disabled={readOnly || full || add.isPending}
                        title={
                          readOnly
                            ? readOnlyMessage
                            : full
                              ? `${agentJobLimits.schedules} schedules at most`
                              : undefined
                        }
                        onClick={() => add.mutate(template.id)}
                      >
                        <Plus />
                        {adding ? "Adding…" : "Add"}
                      </Button>
                    )}
                  </div>
                  <p className="text-foreground leading-[1.5]">
                    {template.description}
                  </p>
                  <p className="text-(--fr-text-muted) leading-[1.5]">
                    {template.setup ??
                      "It only reads, so there's nothing to turn on."}
                  </p>
                  <Fold summary="What your agent is told">
                    <p className="whitespace-pre-wrap text-foreground leading-[1.5]">
                      {template.instructions}
                    </p>
                  </Fold>
                </li>
              );
            })}
          </ul>
          <Feedback error={add.error?.message} />
        </div>
      </details>
    </section>
  );
}

function Step({
  n,
  title,
  children,
}: {
  n: number;
  title: string;
  children: ReactNode;
}) {
  return (
    <li className="grid gap-1.5">
      <span className="font-[550] text-foreground">
        {n}. {title}
      </span>
      {children}
    </li>
  );
}

const code =
  "whitespace-nowrap rounded bg-(--fr-input) px-1 font-mono text-[11px]";

/**
 * The routine: connect Claude Code, paste the prompt, run it every hour.
 * Open until an agent has ever claimed a job, then folded.
 */
export function CheckInRoutine({
  claimedBefore,
}: {
  /** Whether any job was ever claimed; undefined while the log loads. */
  claimedBefore: boolean | undefined;
}) {
  const { mode, endpoint } = useAgentTool("claim_agent_job");
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = chosen ?? claimedBefore === false;
  const server = endpoint ? serverName(endpoint) : "my-app";
  return (
    <section
      aria-label="Check in every hour"
      className="border-border border-t"
    >
      <details
        open={open}
        onToggle={(event) => {
          if (event.currentTarget.open !== open)
            setChosen(event.currentTarget.open);
        }}
        className="group/routine"
      >
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-2.5 gap-y-1 px-5 py-2.5">
          <ChevronRight
            aria-hidden
            className="size-3.5 text-(--fr-text-muted) transition-transform group-open/routine:rotate-90"
          />
          <h2 className="font-[550] text-foreground">Check in every hour</h2>
          <span className="min-w-[min(100%,240px)] flex-1 text-(--fr-text-muted)">
            Jobs wait until your agent claims them. Give Claude Code this
            routine and it works through them on its own.
          </span>
        </summary>
        <div className="grid max-w-[760px] gap-4 px-5 pb-5">
          <div className="grid gap-1">
            <AgentToolMode
              name="claim_agent_job"
              mode={mode}
              does="claim jobs"
            />
          </div>
          <ol className="grid gap-4">
            <Step n={1} title="Connect Claude Code">
              {endpoint && (
                <CopyBlock
                  value={claudeCommand(endpoint, "<your token>", "user")}
                  label="Copy the Claude Code command"
                  multiline
                />
              )}
              <p className="text-(--fr-text-muted) leading-[1.6]">
                Replace {"<your token>"} with one from{" "}
                <Link
                  to="/account"
                  search={{ tab: "tokens" }}
                  className="text-tint hover:underline"
                >
                  Account → Tokens
                </Link>
                . <code className={code}>--scope user</code> lets a run on a
                schedule find your site from any folder.
              </p>
            </Step>
            <Step n={2} title="Give it the routine">
              <CopyBlock
                value={agentJobRoutine(server)}
                label="Copy the routine"
                prose
              />
            </Step>
            <Step n={3} title="Run it every hour">
              <p className="text-foreground leading-[1.6]">
                <strong className="font-[550]">
                  While Claude Code is open:
                </strong>{" "}
                type <code className={code}>/loop 1h</code>, a space, then paste
                the routine. It runs while that session stays open.
              </p>
              <p className="text-foreground leading-[1.6]">
                <strong className="font-[550]">
                  On a computer that stays on:
                </strong>{" "}
                save the routine as{" "}
                <code className={code}>{agentJobRoutineFile}</code>, then add
                this line with <code className={code}>crontab -e</code>. It lets
                the run use your site's tools and nothing else.
              </p>
              <CopyBlock
                value={agentJobCronLine(server)}
                label="Copy the cron line"
                multiline
              />
            </Step>
          </ol>
          <p className="text-(--fr-text-muted) leading-[1.6]">
            What your agent does for a job follows each tool's own mode in{" "}
            <Link to="/admin/agents" className="text-tint hover:underline">
              Admin → Agents
            </Link>
            , so a write on approval waits for you there.
          </p>
        </div>
      </details>
    </section>
  );
}
