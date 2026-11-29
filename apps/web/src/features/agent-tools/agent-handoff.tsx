/*
 * Handing work to a connected agent (PRD 54, 57, 58, 59). The server calls no
 * model: an agent such as Claude Code connects over MCP with a personal
 * access token and calls the tools. These pieces show whether the tool that
 * saves the work is on, a prompt to paste, and the connect command.
 */
import { Badge } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Bot, ChevronRight } from "lucide-react";
import { CopyBlock, claudeCommand } from "../account/tokens";
import { adminAgentToolsOptions } from "./queries";

const modeLabel = {
  on: { text: "On", variant: "tint" },
  approval: { text: "Needs approval", variant: "neutral" },
  off: { text: "Off", variant: "label" },
} as const;

/** "lead with the price" → " Lead with the price.", to end a prompt. */
export function asSentence(instruction: string) {
  const text = instruction.trim();
  if (!text) return "";
  const capital = text.charAt(0).toUpperCase() + text.slice(1);
  return ` ${/[.!?]$/.test(capital) ? capital : `${capital}.`}`;
}

/** A tool's mode and the MCP endpoint, from Admin → Agents' list. */
export function useAgentTool(name: string) {
  const tools = useQuery(adminAgentToolsOptions);
  return {
    mode: tools.data?.tools.find((tool) => tool.name === name)?.mode,
    endpoint: tools.data
      ? (tools.data.mcpUrl ?? `${window.location.origin}${tools.data.mcpPath}`)
      : null,
  };
}

/** The tool's name and mode, with how to turn it on when it's off. */
export function AgentToolMode({
  name,
  mode,
  does,
}: {
  name: string;
  mode: keyof typeof modeLabel | undefined;
  /** What turning it on lets an agent do: "save the draft". */
  does: string;
}) {
  return (
    <>
      <div className="flex min-h-6 items-center justify-between gap-2">
        <span className="font-mono text-[11px] text-muted-foreground">
          {name}
        </span>
        {mode && (
          <Link
            to="/admin/agents"
            aria-label={`${name}: ${modeLabel[mode].text}. Change it in Agents`}
          >
            <Badge variant={modeLabel[mode].variant}>
              {modeLabel[mode].text}
            </Badge>
          </Link>
        )}
      </div>
      {mode === "off" && (
        <p className="text-(--fr-text-muted) leading-[1.6]">
          Turn it on in{" "}
          <Link to="/admin/agents" className="text-tint hover:underline">
            Admin → Agents
          </Link>{" "}
          so an agent can {does}.
        </p>
      )}
    </>
  );
}

/**
 * "Drafted by an agent" (PRD 59): on an answer or page an agent wrote, until
 * a person edits or publishes it. `short` for table rows.
 */
export function DraftedByAgent({
  short = false,
  className,
}: {
  short?: boolean;
  className?: string;
}) {
  return (
    <Badge
      variant="component"
      className={className}
      title="Drafted by an agent. It stays marked until a person edits or publishes it."
    >
      <Bot className="mr-1 size-3" aria-hidden />
      {short ? "Agent" : "Drafted by an agent"}
    </Badge>
  );
}

/** The prompt to paste into the agent. */
export function AgentPrompt({ prompt }: { prompt: string }) {
  return (
    <div className="grid gap-1.5">
      <span className="text-label">Ask your agent</span>
      <CopyBlock value={prompt} label="Copy the prompt" prose compact />
    </div>
  );
}

/** The `claude mcp add` command, folded away until it's needed. */
export function ConnectClaudeCode({ endpoint }: { endpoint: string | null }) {
  if (!endpoint) return null;
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-center gap-1 text-(--fr-text-muted) hover:text-foreground">
        <ChevronRight className="size-3 transition-transform group-open:rotate-90" />
        Connect Claude Code
      </summary>
      <div className="grid gap-1.5 pt-2">
        <CopyBlock
          value={claudeCommand(endpoint, "<your token>")}
          label="Copy the Claude Code command"
          multiline
          compact
        />
        <p className="text-(--fr-text-muted) leading-[1.6]">
          Replace {"<your token>"} with one from{" "}
          <Link
            to="/account"
            search={{ tab: "tokens" }}
            className="text-tint hover:underline"
          >
            Account → Tokens
          </Link>
          .
        </p>
      </div>
    </details>
  );
}
