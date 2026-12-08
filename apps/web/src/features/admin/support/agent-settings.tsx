/*
 * Admin → Support → Settings → Agent (PRD 142): whether a connected agent
 * answers support (Off, Approval or On), the name customers see on its
 * replies, and the prompt and connect command to start it. The server calls
 * no model: the agent, such as Claude Code, works through the support tools.
 * The mode saves as it's picked; a save that fails puts it back.
 */
import {
  type SupportAgentMode,
  type SupportAgentSettings,
  supportAgentLimits,
  supportAgentModeLabels,
  supportAgentModes,
  supportAgentPrompt,
} from "@repo/contracts";
import {
  Button,
  Input,
  Segmented,
  SegmentedItem,
  SettingsCard,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type FormEvent, useId, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { problemOf } from "../../../lib/api";
import {
  AgentPrompt,
  ConnectClaudeCode,
  useAgentTool,
} from "../../agent-tools/agent-handoff";
import {
  agentKey,
  saveSupportAgent,
  supportAgentOptions,
} from "./agent-queries";
import { refreshSupport } from "./queries";

const modeHelp: Record<SupportAgentMode, string> = {
  off: "The agent can read conversations and search your help, but can't reply or resolve. Drafts waiting for your Send are dropped.",
  approval:
    "The agent's replies wait above the composer until someone on the team sends them.",
  on: "The agent's replies go straight to the customer. They can always ask for a person.",
};

const savedText: Record<SupportAgentMode, string> = {
  off: "The agent no longer answers support",
  approval: "The agent's replies now wait for your Send",
  on: "The agent now answers customers",
};

/** The tool that does the work in this mode. */
const toolFor = (mode: SupportAgentMode) =>
  mode === "on" ? "send_support_reply" : "draft_support_reply";

function Card({
  saved,
  readOnly,
}: {
  saved: SupportAgentSettings;
  readOnly: boolean;
}) {
  const client = useQueryClient();
  const id = useId();
  const [name, setName] = useState(saved.name);
  const tool = useAgentTool(toolFor(saved.mode));
  const save = useMutation({
    mutationFn: ({ next }: { next: SupportAgentSettings; said: string }) =>
      saveSupportAgent(next),
    onMutate: async ({ next }) => {
      await client.cancelQueries({ queryKey: agentKey });
      const before = client.getQueryData<SupportAgentSettings>(agentKey);
      client.setQueryData(agentKey, next);
      return { before };
    },
    onSuccess: (next, { said }) => {
      client.setQueryData(agentKey, next);
      // Off drops the drafts waiting in conversations.
      if (next.mode === "off") refreshSupport(client);
      toast.success(said);
    },
    onError: (failure, _input, context) => {
      if (context?.before) client.setQueryData(agentKey, context.before);
      toast.error(`Not saved: ${problemOf(failure)}`);
    },
  });
  const trimmed = name.trim();
  const onSaveName = (event: FormEvent) => {
    event.preventDefault();
    if (!trimmed || trimmed === saved.name) return;
    save.mutate({
      next: { ...saved, name: trimmed },
      said: `Customers now see replies from ${trimmed}`,
    });
  };
  const locked = readOnly || save.isPending;
  return (
    <SettingsCard
      title="Agent"
      description="Your own agent, such as Claude Code, can answer customers from your docs and answers. Nothing here calls a model: the agent connects with a token and works through the support tools."
      className="gap-4"
    >
      <div data-find="supportAgent.mode" className="grid gap-1.5">
        <span id={`${id}-mode`} className="text-foreground">
          Replies
        </span>
        <Segmented
          type="single"
          aria-labelledby={`${id}-mode`}
          aria-describedby={`${id}-mode-help`}
          value={saved.mode}
          disabled={locked}
          onValueChange={(value) => {
            const mode = value as SupportAgentMode | "";
            if (!mode || mode === saved.mode) return;
            save.mutate({ next: { ...saved, mode }, said: savedText[mode] });
          }}
        >
          {supportAgentModes.map((mode) => (
            <SegmentedItem key={mode} value={mode}>
              {supportAgentModeLabels[mode]}
            </SegmentedItem>
          ))}
        </Segmented>
        <p id={`${id}-mode-help`} className="text-[12px] text-muted-foreground">
          {modeHelp[saved.mode]}
        </p>
        {saved.mode !== "off" && tool.mode && tool.mode !== "on" && (
          <p role="status" className="text-[12px] text-warning">
            <span className="font-mono">{toolFor(saved.mode)}</span> is{" "}
            {tool.mode === "off"
              ? "turned off"
              : "set to wait for approval as well"}{" "}
            in{" "}
            <Link to="/admin/agents" className="text-tint hover:underline">
              Admin → Agents
            </Link>
            .
          </p>
        )}
      </div>
      <form
        data-find="supportAgent.name"
        onSubmit={onSaveName}
        className="grid gap-1.5"
      >
        <label htmlFor={`${id}-name`} className="text-foreground">
          Name
        </label>
        <div className="flex gap-2">
          <Input
            id={`${id}-name`}
            value={name}
            maxLength={supportAgentLimits.name}
            disabled={locked}
            aria-describedby={`${id}-name-help`}
            onChange={(event) => setName(event.target.value)}
            className="min-w-0 flex-1"
          />
          <Button
            type="submit"
            variant="secondary"
            disabled={locked || !trimmed || trimmed === saved.name}
          >
            Save name
          </Button>
        </div>
        <p id={`${id}-name-help`} className="text-[12px] text-muted-foreground">
          Customers see its replies under this name, such as "Ada, the
          assistant".
        </p>
      </form>
      <AgentPrompt prompt={supportAgentPrompt(saved.name)} />
      <ConnectClaudeCode endpoint={tool.endpoint} />
    </SettingsCard>
  );
}

export function AgentSettings({ readOnly }: { readOnly: boolean }) {
  const query = useQuery(supportAgentOptions);
  if (query.isError)
    return <QueryError error={query.error} retry={() => query.refetch()} />;
  if (query.isPending) return <Loading />;
  return <Card saved={query.data} readOnly={readOnly} />;
}
