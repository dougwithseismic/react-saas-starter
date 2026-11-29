/*
 * Answers written with an agent (PRD 59): a copyable prompt that starts a
 * connected agent on refreshing a stale answer, and one that drafts a new
 * answer. The agent saves through draft_answer, which never publishes; its
 * work lands in Admin → Answers as a draft (or, on a live answer, a revision)
 * marked "Drafted by an agent".
 */
import { answerPath, snippetWords } from "@repo/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  Input,
} from "@repo/ui";
import { Bot } from "lucide-react";
import { useId, useState } from "react";
import {
  AgentPrompt,
  AgentToolMode,
  asSentence,
  ConnectClaudeCode,
  useAgentTool,
} from "../../agent-tools/agent-handoff";

export const draftTool = "draft_answer";

const rules = `Lead with a ${snippetWords.min}–${snippetWords.max} word short answer, check every fact against sources you list, and link only to this site's pages or those sources. Don't publish: save it with ${draftTool} for review.`;

/** Why an answer needs a refresh: "it hasn't been edited for 203 days". */
export function staleReason(answer: {
  staleDays: number | null;
  falling: boolean;
}) {
  const parts: string[] = [];
  if (answer.staleDays !== null)
    parts.push(`it hasn't been edited for ${answer.staleDays} days`);
  if (answer.falling) parts.push("its new visitors have halved");
  return parts.join(" and ");
}

export function refreshPrompt(answer: {
  id: string;
  slug: string;
  question: string;
  staleDays: number | null;
  falling: boolean;
}) {
  const reason = staleReason(answer);
  return `Refresh the answer "${answer.question}" at ${answerPath(answer.slug)} (id ${answer.id})${reason ? `: ${reason}` : ""}. Read it with get_answer, research what has changed since, and rewrite what's out of date. ${rules} Send its id and the updatedAt you read.`;
}

export function draftPrompt(instruction: string) {
  const topic = instruction.trim()
    ? `Research and write an answer to this question:${asSentence(instruction)}`
    : "Find a question buyers ask that the library doesn't answer yet (check the gaps), then research and write the answer.";
  return `Use list_answers to see what the answers library already covers. ${topic} ${rules}`;
}

/** The refresh handoff for a stale answer, in the inspector or the editor. */
export function RefreshWithAgent({
  answer,
}: {
  answer: {
    id: string;
    slug: string;
    question: string;
    status: "draft" | "published";
    staleDays: number | null;
    falling: boolean;
  };
}) {
  const { mode, endpoint } = useAgentTool(draftTool);
  return (
    <div className="grid gap-2.5" data-testid="refresh-with-agent">
      <p className="text-(--fr-text-muted) leading-[1.6]">
        Due a refresh: {staleReason(answer)}. A connected agent, such as Claude
        Code, can check it against current sources and draft a new version.{" "}
        {answer.status === "published"
          ? "The live answer stays as it is until you publish the revision."
          : "It stays a draft until you publish it."}
      </p>
      <AgentToolMode
        name={draftTool}
        mode={mode}
        does="save the refreshed draft"
      />
      <AgentPrompt prompt={refreshPrompt(answer)} />
      <ConnectClaudeCode endpoint={endpoint} />
    </div>
  );
}

/** "Draft with an agent": the general handoff, beside New answer. */
export function DraftWithAgentDialog() {
  const [instruction, setInstruction] = useState("");
  const inputId = useId();
  const { mode, endpoint } = useAgentTool(draftTool);
  return (
    <Dialog onOpenChange={(open) => !open && setInstruction("")}>
      <DialogTrigger asChild>
        <Button variant="secondary" className="shrink-0">
          <Bot />
          <span className="max-sm:sr-only">Draft with an agent</span>
        </Button>
      </DialogTrigger>
      <DialogContent>
        <div className="grid gap-4">
          <div className="grid gap-1">
            <DialogTitle>Draft an answer with an agent</DialogTitle>
            <DialogDescription>
              A connected agent, such as Claude Code, researches the question
              and saves a draft here for you to review. Nothing is published
              until you publish it.
            </DialogDescription>
          </div>
          <div className="grid gap-1.5">
            <label htmlFor={inputId} className="text-label">
              Question (optional)
            </label>
            <Input
              id={inputId}
              value={instruction}
              maxLength={200}
              onChange={(event) => setInstruction(event.target.value)}
              placeholder="How much does a SaaS starter save?"
            />
          </div>
          <AgentToolMode name={draftTool} mode={mode} does="save the draft" />
          <AgentPrompt prompt={draftPrompt(instruction)} />
          <ConnectClaudeCode endpoint={endpoint} />
          <p className="text-(--fr-text-muted) leading-[1.6]">
            For a long guide or post, ask it to use draft_article instead: it
            makes an unpublished page in Admin → Pages.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
