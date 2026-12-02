/*
 * Handing work to an agent, in the workshop (PRD 108, part C1): a tool's
 * mode, the "drafted by an agent" mark, the prompt and the connect command.
 */
import { workshop } from "@repo/ui/workshop";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import {
  AgentPrompt,
  AgentToolMode,
  ConnectClaudeCode,
  DraftedByAgent,
} from "./agent-handoff";

const panel = (children: ReactNode) => (
  <div className="grid max-w-75 gap-2.5">{children}</div>
);

/** The command unfolded, as it is once someone opens it. */
function Unfolded({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    box.current?.querySelector("details")?.setAttribute("open", "");
  }, []);
  return (
    <div ref={box} className="grid max-w-75 gap-2.5">
      {children}
    </div>
  );
}

const tool = { name: "save_answer_draft", does: "save the draft" };

export default {
  AgentToolMode: workshop(AgentToolMode, {
    frame: panel,
    states: {
      default: { ...tool, mode: "on" },
      approval: { ...tool, mode: "approval" },
      off: { ...tool, mode: "off" },
      loading: { ...tool, mode: undefined },
    },
  }),
  DraftedByAgent: workshop(DraftedByAgent, {
    states: { default: {}, short: { short: true } },
  }),
  AgentPrompt: workshop(AgentPrompt, {
    frame: panel,
    states: {
      default: {
        prompt:
          "Write an answer to “How do refunds work?” for the help centre and save it as a draft with save_answer_draft. Lead with the short answer.",
      },
      short: { prompt: "Draft the pricing page's FAQ." },
    },
  }),
  ConnectClaudeCode: workshop(ConnectClaudeCode, {
    frame: (children, state) =>
      state === "open" ? <Unfolded>{children}</Unfolded> : panel(children),
    states: {
      default: { endpoint: "https://example.com/mcp" },
      open: { endpoint: "https://example.com/mcp" },
    },
  }),
};
