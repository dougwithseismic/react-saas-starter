/*
 * "Test with an agent" in the editor's Style panel, on a section (PRD 57).
 * The server calls no model: a connected agent reads the page with
 * get_page_text and drafts a split test of this section with
 * propose_section_test. While the panel is open it watches for that draft;
 * when it lands, the canvas loads the page's new draft and selects the test,
 * whose panel offers "Review and start".
 */
import { useEditor } from "@craftjs/core";
import {
  type Page,
  pagePath,
  type SerializedTree,
  sectionFields,
  sectionTestLimits,
  splitTestFor,
} from "@repo/contracts";
import { Input, PanelSection } from "@repo/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { pageOptions } from "../admin/queries";
import {
  AgentPrompt,
  AgentToolMode,
  ConnectClaudeCode,
  useAgentTool,
} from "../agent-tools/agent-handoff";
import { noteDraft } from "../editor/autosave";
import { experimentsOptions } from "./queries";

const proposeTool = "propose_section_test";

/** "lead with the price" → " Lead with the price." */
function asSentence(instruction: string) {
  const text = instruction.trim();
  if (!text) return "";
  const capital = text.charAt(0).toUpperCase() + text.slice(1);
  return ` ${/[.!?]$/.test(capital) ? capital : `${capital}.`}`;
}

export function TestWithAgent({
  page,
  sectionId,
  sectionName,
}: {
  page: Page;
  sectionId: string;
  sectionName: string;
}) {
  const instructionId = useId();
  const queryClient = useQueryClient();
  const { actions, query } = useEditor();
  const [instruction, setInstruction] = useState("");
  const { mode, endpoint } = useAgentTool(proposeTool);
  // Read once: the panel remounts for each section.
  const hasText = useMemo(
    () =>
      sectionFields(JSON.parse(query.serialize()) as SerializedTree, sectionId)
        .length > 0,
    [query, sectionId],
  );

  // This page's experiments, refetched only while the panel is open. Drafts
  // that were there when it opened aren't the agent's new one.
  const experiments = useQuery({
    ...experimentsOptions,
    refetchInterval: 5_000,
  });
  const known = useRef<Set<string> | null>(null);
  const drafts =
    experiments.data?.experiments.filter(
      (item) =>
        item.pageId === page.id &&
        item.kind === "block" &&
        item.status === "draft",
    ) ?? [];
  if (experiments.data && !known.current)
    known.current = new Set(drafts.map((item) => item.id));
  const fresh = drafts.find((item) => !known.current?.has(item.id));
  const checkedAt = experiments.dataUpdatedAt;

  // Each check looks again until the page's draft has the test.
  useEffect(() => {
    if (!fresh || !checkedAt) return;
    let cancelled = false;
    void queryClient
      .fetchQuery({ ...pageOptions(page.id), staleTime: 0 })
      .then((latest) => {
        if (cancelled) return;
        const tree = latest.content as SerializedTree;
        const splitId = splitTestFor(tree, fresh.id, sectionId);
        if (!splitId) {
          // Another section's test; with no split test yet, the page is
          // still being saved, so look again on the next check.
          if (splitTestFor(tree, fresh.id)) known.current?.add(fresh.id);
          return;
        }
        // The page's draft now holds the test; show it in place, and save
        // on top of that draft from now on.
        noteDraft(latest);
        actions.deserialize(JSON.stringify(tree));
        actions.selectNode(splitId);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [fresh, checkedAt, queryClient, page.id, sectionId, actions]);

  if (!hasText) return null;
  const prompt = `Use get_page_text, then propose_section_test, to write 3 variants of the ${sectionName} section (id ${sectionId}) on ${pagePath(page.slug)}.${asSentence(instruction)}`;
  return (
    <PanelSection title="Test with an agent">
      <div className="grid gap-2.5 px-2.5">
        <p className="text-(--fr-text-muted) leading-[1.6]">
          A connected agent, such as Claude Code, can rewrite this section's
          text and draft a split test for you to review and start.
        </p>
        <label htmlFor={instructionId} className="sr-only">
          What to try
        </label>
        <Input
          id={instructionId}
          value={instruction}
          maxLength={sectionTestLimits.instruction}
          onChange={(event) => setInstruction(event.target.value)}
          placeholder='What to try, e.g. "lead with the price"'
        />
        <AgentToolMode name={proposeTool} mode={mode} does="draft the test" />
        <AgentPrompt prompt={prompt} />
        <ConnectClaudeCode endpoint={endpoint} />
        <p className="text-(--fr-text-muted) leading-[1.6]">
          When the draft arrives, the section turns into the test here.
        </p>
      </div>
    </PanelSection>
  );
}
