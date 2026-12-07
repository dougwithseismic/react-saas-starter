/*
 * Admin → Automations → For people (PRD 123, part A): the automations that
 * email, tag or give access to each person who sets one off, with a status,
 * the trigger in words and how many are in each; and the starters, made as
 * drafts to read before turning on. Viewers read it all without the
 * buttons; the server refuses their changes anyway.
 */
import {
  type FlowInput,
  type FlowList,
  type FlowStarterSummary,
  type FlowSummary,
  flowSchema,
} from "@repo/contracts";
import {
  Badge,
  Button,
  EmptyState,
  SettingsCard,
  SettingsPage,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Bot, Plus, Sparkles, Workflow } from "lucide-react";
import { Loading, QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import { relativeTime } from "../account/shared";
import { AutomationsTabs } from "../admin/automations-tabs";
import { useReadOnly } from "../admin/export-link";
import { flowListOptions, flowsApi, flowsKey } from "./queries";
import {
  CantFireNote,
  countsText,
  EmailNotice,
  plural,
  StatusBadge,
  triggerText,
} from "./shared";

const blank: FlowInput = {
  name: "New automation",
  description: "",
  trigger: { type: "signed_up" },
  conditions: [],
  steps: [],
  repeat: false,
};

/** Makes an automation (blank, or from a starter) and opens it. */
function useCreate() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: (body: FlowInput | { starter: string }) =>
      post(flowsApi, flowSchema, body),
    onSuccess: (flow) => {
      void queryClient.invalidateQueries({ queryKey: flowsKey });
      void navigate({
        to: "/admin/automations/people/$flowId",
        params: { flowId: flow.id },
      });
    },
    onError: (error) => toast.error(error.message),
  });
}

function FlowRow({ flow, list }: { flow: FlowSummary; list: FlowList }) {
  return (
    <li
      aria-label={flow.name}
      className="grid gap-1 border-(--fr-card-border) border-b px-3 py-3 last:border-b-0"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Link
          to="/admin/automations/people/$flowId"
          params={{ flowId: flow.id }}
          className="min-w-0 break-words font-[550] text-foreground hover:underline focus-visible:underline"
        >
          {flow.name}
        </Link>
        <StatusBadge status={flow.status} />
        {/* On, with a trigger nothing can set off: it isn't doing anything. */}
        {flow.status === "on" && flow.cantFire && (
          <Badge variant="warning">Can't start anyone yet</Badge>
        )}
        {flow.updatedBy?.agent && (
          <Badge variant="tint">
            <Bot aria-hidden className="mr-1 size-3" />
            Drafted by an agent
          </Badge>
        )}
      </div>
      <p className="text-foreground">
        {triggerText(flow.trigger, list.options)}
      </p>
      {flow.cantFire && <CantFireNote reason={flow.cantFire} />}
      <p className="text-(--fr-text-muted) leading-[1.5]">
        {plural(flow.steps, "step")} · {plural(flow.emails, "email")} ·{" "}
        {countsText(flow.counts)}
      </p>
      <p className="text-(--fr-text-muted) text-[11px]">
        Changed {relativeTime(flow.updatedAt)}
        {flow.updatedBy ? ` by ${flow.updatedBy.name}` : ""}
      </p>
    </li>
  );
}

function StarterRow({
  starter,
  readOnly,
  creating,
  busy,
  onUse,
}: {
  starter: FlowStarterSummary;
  readOnly: boolean;
  creating: boolean;
  /** Something's being made: one at a time. */
  busy: boolean;
  onUse: () => void;
}) {
  return (
    <li
      aria-label={starter.name}
      className="flex flex-wrap items-start gap-x-3 gap-y-2 border-(--fr-card-border) border-b px-3 py-3 last:border-b-0 sm:flex-nowrap"
    >
      <div className="grid min-w-0 flex-1 basis-60 gap-0.5">
        <span className="font-[550] text-foreground">{starter.name}</span>
        <span className="text-(--fr-text-muted) leading-[1.5]">
          {starter.description}
        </span>
        {/* Said before it's used: its draft would start nobody yet. */}
        {starter.cantFire && <CantFireNote reason={starter.cantFire} />}
      </div>
      {starter.usedBy ? (
        <Link
          to="/admin/automations/people/$flowId"
          params={{ flowId: starter.usedBy }}
          className="shrink-0 text-foreground underline underline-offset-2"
        >
          Open the one you made
        </Link>
      ) : (
        !readOnly && (
          <Button
            size="sm"
            variant="secondary"
            className="shrink-0"
            loading={creating}
            disabled={busy}
            onClick={onUse}
          >
            Use this
          </Button>
        )
      )}
    </li>
  );
}

export default function AutomationFlowsPage() {
  const list = useQuery(flowListOptions);
  const readOnly = useReadOnly();
  const create = useCreate();
  const creating = (body: FlowInput | { starter: string }) =>
    create.isPending &&
    JSON.stringify(create.variables) === JSON.stringify(body);
  const newButton = !readOnly && (
    <Button
      size="sm"
      loading={creating(blank)}
      disabled={create.isPending}
      onClick={() => create.mutate(blank)}
    >
      <Plus /> New automation
    </Button>
  );
  return (
    <div className="flex-1 overflow-y-auto">
      <AutomationsTabs current="people" />
      <SettingsPage
        className="pt-5"
        title="Automations"
        description="Emails, tags and access for each person at the right moment: when they sign up, buy, start or cancel a plan, finish a course or go quiet. Each starts as a draft and does nothing until you turn it on."
      >
        {list.isPending ? (
          <Loading />
        ) : list.isError ? (
          <QueryError error={list.error} retry={() => list.refetch()} />
        ) : (
          <>
            <EmailNotice email={list.data.email} />
            {list.data.flows.length === 0 ? (
              <EmptyState
                icon={<Workflow />}
                title="No automations yet"
                description="Start from one of the starters below, or from a blank one. Each is a draft until you turn it on."
                action={newButton || undefined}
              />
            ) : (
              <section aria-labelledby="flows-title" className="grid gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2
                    id="flows-title"
                    className="font-[550] text-[13px] text-foreground"
                  >
                    Your automations
                  </h2>
                  {newButton}
                </div>
                <div className="rounded-xl border border-(--fr-card-border) bg-card shadow-card">
                  <ul aria-label="Automations" className="grid">
                    {list.data.flows.map((flow) => (
                      <FlowRow key={flow.id} flow={flow} list={list.data} />
                    ))}
                  </ul>
                </div>
              </section>
            )}
            {list.data.starters.length > 0 && (
              <SettingsCard
                title={
                  <span className="inline-flex items-center gap-1.5">
                    <Sparkles
                      aria-hidden
                      className="size-3.5 text-(--fr-text-muted)"
                    />
                    Starters
                  </span>
                }
                description="Ready-made automations. Using one makes a draft to read and change before you turn it on."
                className="gap-0 p-0"
              >
                <ul aria-label="Starters" className="grid">
                  {list.data.starters.map((starter) => (
                    <StarterRow
                      key={starter.id}
                      starter={starter}
                      readOnly={readOnly}
                      creating={creating({ starter: starter.id })}
                      busy={create.isPending}
                      onUse={() => create.mutate({ starter: starter.id })}
                    />
                  ))}
                </ul>
              </SettingsCard>
            )}
          </>
        )}
      </SettingsPage>
    </div>
  );
}
