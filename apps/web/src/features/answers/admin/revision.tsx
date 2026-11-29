/*
 * An agent's revision of a live answer (PRD 59). draft_answer never changes
 * what visitors read, so a redraft of a published answer waits beside it.
 * This strip, under the editor's top bar, previews it in place and lets a
 * person publish it or throw it away.
 */
import { type AdminAnswer, adminAnswerSchema } from "@repo/contracts";
import { Button, Feedback, Tooltip } from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { Bot } from "lucide-react";
import { post, remove } from "../../../lib/api";
import { relativeTime } from "../../account/shared";

export function AgentRevisionBar({
  answer,
  dirty,
  previewing,
  setPreviewing,
  done,
}: {
  answer: AdminAnswer;
  /** The person has unsaved edits, which publishing the revision would drop. */
  dirty: boolean;
  previewing: boolean;
  setPreviewing: (previewing: boolean) => void;
  /** The answer after the revision was published or discarded. */
  done: (result: AdminAnswer) => void;
}) {
  const path = `/api/admin/answers/${encodeURIComponent(answer.id)}/revision`;
  const publish = useMutation({
    mutationFn: () => post(`${path}/publish`, adminAnswerSchema),
    onSuccess: done,
  });
  const discard = useMutation({
    mutationFn: () => remove(path, adminAnswerSchema),
    onSuccess: done,
  });
  const revision = answer.revision;
  if (!revision) return null;
  // The live answer was edited after the agent read it: publishing would
  // overwrite those edits, so the server refuses it.
  const outdated = revision.baseUpdatedAt !== answer.updatedAt;
  const busy = publish.isPending || discard.isPending;
  const blocked = outdated
    ? "The live answer changed after the agent read it"
    : dirty
      ? "Update or undo your own edits first"
      : null;
  return (
    <section
      aria-label="Agent's revision"
      data-testid="agent-revision"
      className="grid gap-2 border-border border-b bg-panel px-2.5 py-2"
    >
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
        <span className="flex size-5 shrink-0 items-center justify-center rounded-sm bg-(--fr-component)/10 text-(--fr-component)">
          <Bot className="size-3" aria-hidden />
        </span>
        <p className="min-w-0 flex-1 text-(--fr-text-muted) leading-[1.5]">
          <span className="font-[550] text-foreground">
            An agent drafted a revision
          </span>{" "}
          {relativeTime(revision.draftedAt)}.{" "}
          {outdated
            ? "The live answer was edited after the agent read it, so it can't be published over those edits. Ask the agent to redraft it, or discard it."
            : "Visitors see the live answer until you publish it."}
        </p>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            aria-pressed={previewing}
            onClick={() => setPreviewing(!previewing)}
          >
            {previewing ? "Show live answer" : "Preview revision"}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => discard.mutate()}
          >
            {discard.isPending ? "Discarding…" : "Discard"}
          </Button>
          <Tooltip content={blocked ?? "Visitors see the revision at once"}>
            <span>
              <Button
                size="sm"
                disabled={busy || blocked !== null}
                onClick={() => publish.mutate()}
              >
                {publish.isPending ? "Publishing…" : "Publish revision"}
              </Button>
            </span>
          </Tooltip>
        </div>
      </div>
      {revision.note && (
        <p className="pl-7.5 text-(--fr-text-muted) leading-[1.5]">
          “{revision.note}”
        </p>
      )}
      {(publish.error || discard.error) && (
        <div className="pl-7.5">
          <Feedback error={publish.error?.message ?? discard.error?.message} />
        </div>
      )}
    </section>
  );
}
