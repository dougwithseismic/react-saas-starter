/*
 * Agents' page edits in the editor (PRD 58). A connected agent reads the
 * page with get_page_text and suggests new copy with propose_page_edit; the
 * server stores it beside the page and changes nothing. Here the waiting
 * edit shows as a calm diff over the canvas, old text above new, with the
 * changed blocks outlined. Accepting writes the draft through the same
 * concurrency check as autosave; when the page moved since the agent read
 * it, the card says so and asks before accepting what still matches.
 */
import { useEditor } from "@craftjs/core";
import {
  editSide,
  type Page,
  type PageEdit,
  type PageEditField,
  pageEditDecisionSchema,
  pagePath,
  parseFieldKey,
  sectionTestLimits,
  wordDiff,
} from "@repo/contracts";
import { Badge, Button, cn, Feedback, Input, PanelSection } from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  Check,
  ChevronDown,
  GitCompareArrows,
  Sparkles,
  X,
} from "lucide-react";
import { useContext, useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { post } from "../../lib/api";
import { ApiError } from "../../lib/auth-client";
import { relativeTime } from "../account/shared";
import {
  overviewOptions,
  pageEditsKey,
  pageEditsOptions,
} from "../admin/queries";
import {
  AgentPrompt,
  AgentToolMode,
  asSentence,
  ConnectClaudeCode,
  useAgentTool,
} from "../agent-tools/agent-handoff";
import { agentToolsKey } from "../agent-tools/queries";
import { comparePath } from "../design/compare/search";
import { ChangedElsewhere, type useAutosave } from "./autosave";
import { OverlayContext, useOverlayBox } from "./overlay";

const proposeTool = "propose_page_edit";
type Autosave = ReturnType<typeof useAutosave>;
type Decision = {
  action: "accept" | "decline";
  keys?: string[];
  force?: boolean;
};

/** The field still reads as it did when the agent read the page. */
const unchanged = (field: PageEditField) => field.current === field.before;
const plural = (count: number, one: string) =>
  `${count} ${one}${count === 1 ? "" : "s"}`;

/** The pending edit for a page, over the canvas, with its blocks outlined. */
export function PageEditsReview({
  page,
  autosave,
}: {
  page: Page;
  autosave: Autosave;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { actions, query } = useEditor();
  const edits = useQuery({
    ...pageEditsOptions(page.id),
    refetchInterval: 15_000,
    refetchOnWindowFocus: "always",
  });
  const edit = edits.data?.edits.find((item) => item.status === "pending");
  const [open, setOpen] = useState(true);
  const [hovered, setHovered] = useState<string | null>(null);
  // The edit just decided here, for the closing line.
  const [finished, setFinished] = useState<PageEdit | null>(null);

  // A new edit opens the card again.
  const editId = edit?.id;
  useEffect(() => {
    if (editId) {
      setOpen(true);
      setFinished(null);
    }
  }, [editId]);

  const decide = useMutation({
    mutationFn: async ({ action, keys, force }: Decision) => {
      if (!edit) throw new Error("This edit is no longer waiting.");
      // The person's own unsaved edits go first, so the server checks the
      // agent's text against the draft as it really is.
      if (action === "accept")
        await autosave.save().catch((cause: Error) => {
          throw new Error(
            `Nothing was accepted: your own edits aren't saved. ${cause.message}`,
          );
        });
      return post(
        `/api/admin/pages/${encodeURIComponent(page.id)}/edits/${encodeURIComponent(edit.id)}/${action}`,
        pageEditDecisionSchema,
        { ...(keys ? { keys } : {}), ...(force ? { force } : {}) },
      );
    },
    onSuccess: (result) => {
      // The accepted text is the draft now: show it, and save on top of it.
      if (result.page) autosave.adopt(result.page);
      queryClient.setQueryData(pageEditsOptions(page.id).queryKey, (list) =>
        list && result.edit.status === "pending"
          ? { ...list, edits: [result.edit] }
          : list && { ...list, edits: [] },
      );
      if (result.edit.status !== "pending") setFinished(result.edit);
    },
    onError: (error) => {
      // The page or a field moved: fetch the edit again to show what changed.
      if (error instanceof ApiError && error.code === "CONFLICT")
        void edits.refetch();
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: pageEditsKey }),
        queryClient.invalidateQueries({ queryKey: agentToolsKey }),
        queryClient.invalidateQueries({ queryKey: overviewOptions.queryKey }),
      ]),
  });

  if (!edit)
    return finished ? (
      <Finished edit={finished} dismiss={() => setFinished(null)} />
    ) : null;

  const waiting = edit.fields.filter((field) => field.status === "pending");
  const acceptable = waiting.filter(unchanged);
  const nodeIds = [
    ...new Set(
      waiting.flatMap((field) => parseFieldKey(field.key)?.nodeId ?? []),
    ),
  ];
  const show = (key: string) => {
    const nodeId = parseFieldKey(key)?.nodeId;
    if (!nodeId) return;
    const dom = query.node(nodeId).get()?.dom;
    dom?.scrollIntoView({ block: "center", behavior: "smooth" });
    actions.selectNode(nodeId);
  };

  if (!open)
    return (
      <>
        <FieldMarkers nodeIds={nodeIds} active={null} />
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="absolute top-2.5 right-2.5 z-10 flex h-7.5 items-center gap-1.5 rounded-full bg-panel pr-3 pl-2.5 font-[550] text-foreground shadow-toolbar transition-colors hover:bg-button max-sm:top-auto max-sm:bottom-20 max-sm:left-1/2 max-sm:-translate-x-1/2"
        >
          <Sparkles className="size-3 text-success" aria-hidden />
          {plural(waiting.length, "suggested edit")}
        </button>
      </>
    );

  const sections = [...new Set(waiting.map((field) => field.sectionId))].map(
    (id) => waiting.filter((field) => field.sectionId === id),
  );
  const done = edit.fields.filter((field) => field.status !== "pending");
  const busy = decide.isPending;
  const accept = (keys?: string[]) =>
    decide.mutate({ action: "accept", keys, force: edit.stale || undefined });

  return (
    <>
      <FieldMarkers
        nodeIds={nodeIds}
        active={hovered ? (parseFieldKey(hovered)?.nodeId ?? null) : null}
      />
      <section
        aria-label="Suggested edits"
        className="absolute top-2.5 right-2.5 z-10 flex max-h-[calc(100%-5.5rem)] w-90 flex-col overflow-hidden rounded-2xl bg-panel shadow-toolbar max-sm:top-auto max-sm:right-2 max-sm:bottom-18 max-sm:left-2 max-sm:max-h-[58%] max-sm:w-auto"
      >
        <header className="grid gap-1.5 border-border border-b px-3.5 pt-3 pb-3">
          <div className="flex items-center gap-2">
            <span className="flex size-5 items-center justify-center rounded-sm bg-success-dimmed text-success">
              <Sparkles className="size-3" aria-hidden />
            </span>
            <h2 className="font-[550] text-foreground">Suggested edits</h2>
            <Badge variant="success">{waiting.length}</Badge>
            {/* The edit over the draft, live and full width (PRD 110). */}
            <Button
              variant="ghost"
              size="icon-sm"
              className="ml-auto"
              aria-label="Compare with the draft"
              title="Compare with the draft"
              onClick={async () => {
                // Saved first, so the draft compared is the one on screen.
                await autosave.save().catch(() => undefined);
                await navigate({
                  to: comparePath,
                  search: {
                    page: page.id,
                    before: "draft",
                    after: editSide(edit.id),
                  },
                });
              }}
            >
              <GitCompareArrows />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Hide suggested edits"
              onClick={() => setOpen(false)}
            >
              <ChevronDown />
            </Button>
          </div>
          <p className="text-(--fr-text-muted)">
            {edit.user?.name || edit.user?.email || "An agent"} ·{" "}
            {relativeTime(edit.createdAt)}
          </p>
          <p className="text-foreground leading-[1.6]">{edit.note}</p>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3.5 py-1">
          {sections.map((fields) => (
            <div key={fields[0]?.sectionId} className="grid py-2">
              <h3 className="pb-1 font-[550] text-(--fr-text-muted) text-[11px]">
                {fields[0]?.sectionLabel}
              </h3>
              {fields.map((field) => (
                <FieldDiff
                  key={field.key}
                  field={field}
                  busy={busy}
                  onHover={setHovered}
                  onShow={() => show(field.key)}
                  onAccept={() => accept([field.key])}
                  onDecline={() =>
                    decide.mutate({ action: "decline", keys: [field.key] })
                  }
                />
              ))}
            </div>
          ))}
          {done.length > 0 && (
            <ul
              aria-label="Decided"
              className="grid gap-1 border-border border-t py-2.5"
            >
              {done.map((field) => (
                <li
                  key={field.key}
                  className="flex items-center gap-1.5 text-(--fr-text-muted)"
                >
                  {field.status === "accepted" ? (
                    <Check className="size-3 text-success" aria-hidden />
                  ) : (
                    <X className="size-3" aria-hidden />
                  )}
                  <span className="truncate">{field.label}</span>
                  <span className="ml-auto shrink-0">
                    {field.status === "accepted" ? "Accepted" : "Declined"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <footer className="grid gap-2.5 border-border border-t px-3.5 py-3">
          {edit.stale && (
            <div className="rounded-md bg-warning-dimmed px-2.5 py-2">
              <ChangedElsewhere
                wrap
                message={
                  acceptable.length > 0
                    ? "The page changed since the agent read it. Only fields that still read as they did can be accepted."
                    : "The page changed since the agent read it, and none of these fields read as they did. Decline them, or ask the agent again."
                }
              />
            </div>
          )}
          <Feedback error={decide.error?.message} />
          <div className="flex items-center gap-2">
            <Button
              disabled={busy || acceptable.length === 0}
              onClick={() =>
                accept(
                  acceptable.length === waiting.length
                    ? undefined
                    : acceptable.map((field) => field.key),
                )
              }
            >
              <Check aria-hidden />
              {edit.stale
                ? "Accept anyway"
                : acceptable.length === waiting.length
                  ? "Accept all"
                  : `Accept ${acceptable.length}`}
            </Button>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => decide.mutate({ action: "decline" })}
            >
              Decline all
            </Button>
          </div>
        </footer>
      </section>
    </>
  );
}

/** One field: its label, old text over new, and its own accept and decline. */
function FieldDiff({
  field,
  busy,
  onHover,
  onShow,
  onAccept,
  onDecline,
}: {
  field: PageEditField;
  busy: boolean;
  onHover: (key: string | null) => void;
  onShow: () => void;
  onAccept: () => void;
  onDecline: () => void;
}) {
  const moved = !unchanged(field);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: hover only outlines the block on the canvas
    <div
      className="group grid gap-1.5 rounded-lg py-2 pr-1 pl-2 transition-colors hover:bg-button/60 -mx-2"
      onMouseEnter={() => onHover(field.key)}
      onMouseLeave={() => onHover(null)}
    >
      <div className="flex min-h-6 items-center gap-1">
        <button
          type="button"
          onClick={onShow}
          className="min-w-0 truncate text-left font-[550] text-foreground hover:text-tint"
          title="Show it on the canvas"
        >
          {field.label}
        </button>
        <span className="ml-auto flex shrink-0 items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Decline ${field.label}`}
            disabled={busy}
            onClick={onDecline}
          >
            <X />
          </Button>
          <Button
            variant="tinted"
            size="sm"
            aria-label={`Accept ${field.label}`}
            disabled={busy || moved}
            onClick={onAccept}
          >
            <Check aria-hidden />
            Accept
          </Button>
        </span>
      </div>
      <Diff before={field.before} after={field.text} />
      {moved && (
        <p className="rounded-md bg-warning-dimmed px-2 py-1.5 text-foreground leading-[1.5]">
          {field.current === null
            ? "This block is gone from the page since the agent read it."
            : `Changed since the agent read it. It now reads: “${field.current}”`}
        </p>
      )}
    </div>
  );
}

/** Old text with what goes struck through, then new text with what comes in. */
function Diff({ before, after }: { before: string; after: string }) {
  const parts = wordDiff(before, after);
  // A text rewritten from scratch reads better plain than all struck through.
  const rewritten = !parts.some(
    (part) => part.kind === "same" && part.text.trim(),
  );
  if (rewritten && before && after)
    return (
      <div className="grid gap-1 leading-[1.55]">
        <p className="whitespace-pre-wrap break-words border-destructive/25 border-l-2 pl-2 text-(--fr-text-muted) line-through decoration-(--fr-text-muted)/40">
          <span className="sr-only">Before: </span>
          {before}
        </p>
        <p className="whitespace-pre-wrap break-words border-success/50 border-l-2 pl-2 text-foreground">
          <span className="sr-only">After: </span>
          {after}
        </p>
      </div>
    );
  const side = (kind: "added" | "removed") => {
    // Each run is keyed by where it starts in its side's text.
    let offset = 0;
    return parts
      .filter((part) => part.kind === "same" || part.kind === kind)
      .map((part) => {
        const key = offset;
        offset += part.text.length;
        return part.kind === "same" ? (
          <span key={key}>{part.text}</span>
        ) : kind === "removed" ? (
          <del
            key={key}
            className="rounded-[3px] bg-destructive-dimmed px-px text-destructive decoration-destructive/50"
          >
            {part.text}
          </del>
        ) : (
          <ins
            key={key}
            className="rounded-[3px] bg-success-dimmed px-px text-success no-underline"
          >
            {part.text}
          </ins>
        );
      });
  };
  return (
    <div className="grid gap-1 leading-[1.55]">
      <p className="whitespace-pre-wrap break-words border-destructive/25 border-l-2 pl-2 text-(--fr-text-muted)">
        <span className="sr-only">Before: </span>
        {before ? side("removed") : <em>Empty</em>}
      </p>
      <p className="whitespace-pre-wrap break-words border-success/50 border-l-2 pl-2 text-foreground">
        <span className="sr-only">After: </span>
        {after ? (
          side("added")
        ) : (
          <em className="text-(--fr-text-muted)">Empty</em>
        )}
      </p>
    </div>
  );
}

/** The line left after the last decision. */
function Finished({ edit, dismiss }: { edit: PageEdit; dismiss: () => void }) {
  const accepted = edit.fields.filter((field) => field.status === "accepted");
  return (
    <div
      role="status"
      className="absolute top-2.5 right-2.5 z-10 flex w-90 items-start gap-2 rounded-2xl bg-panel px-3.5 py-3 shadow-toolbar max-sm:top-auto max-sm:right-2 max-sm:bottom-18 max-sm:left-2 max-sm:w-auto"
    >
      <span
        className={cn(
          "mt-px flex size-5 shrink-0 items-center justify-center rounded-sm",
          accepted.length
            ? "bg-success-dimmed text-success"
            : "bg-button text-(--fr-text-muted)",
        )}
      >
        {accepted.length ? (
          <Check className="size-3" />
        ) : (
          <X className="size-3" />
        )}
      </span>
      <p className="min-w-0 flex-1 text-foreground leading-[1.5]">
        {accepted.length
          ? `${plural(accepted.length, "change")} went into the draft. Publish when you're ready to put ${accepted.length === 1 ? "it" : "them"} live.`
          : "Declined. The page is as it was."}
      </p>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Dismiss"
        onClick={dismiss}
      >
        <X />
      </Button>
    </div>
  );
}

/** Outlines, on the canvas, the blocks an edit changes. */
function FieldMarkers({
  nodeIds,
  active,
}: {
  nodeIds: string[];
  active: string | null;
}) {
  const overlay = useContext(OverlayContext);
  // The layer mounts after the canvas, so it's read once both are in.
  const [layer, setLayer] = useState<HTMLDivElement | null>(null);
  useEffect(() => setLayer(overlay?.layer.current ?? null), [overlay]);
  if (!layer) return null;
  return createPortal(
    nodeIds.map((id) => (
      <FieldMarker key={id} id={id} active={id === active} />
    )),
    layer,
  );
}

function FieldMarker({ id, active }: { id: string; active: boolean }) {
  const { dom } = useEditor((state) => ({ dom: state.nodes[id]?.dom ?? null }));
  const ref = useOverlayBox(dom);
  if (!dom) return null;
  return (
    <div
      ref={ref}
      data-overlay="suggested"
      className={cn(
        "absolute top-0 left-0 rounded-[3px] border border-success/55 border-dashed transition-[background-color,border-color] duration-(--duration-fast)",
        active && "border-solid border-success bg-success/8",
      )}
    />
  );
}

/**
 * "Edit copy with an agent" in the Style panel, on the page: a prompt for a
 * connected agent, whose suggestions then show over the canvas.
 */
export function EditCopyWithAgent({ page }: { page: Page }) {
  const instructionId = useId();
  const [instruction, setInstruction] = useState("");
  const { mode, endpoint } = useAgentTool(proposeTool);
  const prompt = `Use get_page_text, then propose_page_edit, to edit the copy on ${pagePath(page.slug)}.${asSentence(instruction)}`;
  return (
    <PanelSection title="Edit copy with an agent">
      <div className="grid gap-2.5 px-2.5">
        <p className="text-(--fr-text-muted) leading-[1.6]">
          A connected agent, such as Claude Code, can suggest new text for this
          page. Its edits wait over the canvas as a diff for you to accept or
          decline.
        </p>
        <label htmlFor={instructionId} className="sr-only">
          What to change
        </label>
        <Input
          id={instructionId}
          value={instruction}
          maxLength={sectionTestLimits.instruction}
          onChange={(event) => setInstruction(event.target.value)}
          placeholder='What to change, e.g. "shorter, plainer headings"'
        />
        <AgentToolMode name={proposeTool} mode={mode} does="suggest edits" />
        <AgentPrompt prompt={prompt} />
        <ConnectClaudeCode endpoint={endpoint} />
      </div>
    </PanelSection>
  );
}
