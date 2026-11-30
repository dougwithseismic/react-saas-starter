/*
 * A form's fields in a sheet over the page editor (PRD 88, part A): the
 * form's Form screen canvas (`useFormFields`), saving as it goes, with its
 * own undo. Its keys are its own (a workspace), not the page editor's.
 *
 * Done (or its close button, or Escape) sends what's left to save, and the
 * Form block on the canvas shows the new draft. When something can't save (a problem to fix, a failed
 * save, someone else's newer version) it stays open and says so, and
 * closes without those changes only when asked to. Reload, after someone
 * else's change, fetches the form again and carries on from theirs.
 */
import type { FormDetail } from "@repo/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Tooltip,
} from "@repo/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { isTyping } from "../../editor/autosave";
import { formOptions, formsQueryKey } from "../api";
import { useFormFields } from "./form-fields";
import { FormStatusBadge } from "./list";
import { SaveState } from "./save-state";

/** What the sheet asks of the editor inside it. */
type Handle = {
  /** Sends what's waiting to save; then says what didn't, if anything. */
  settle: () => Promise<string | null>;
};

/** Why closing now would lose changes, or null when it wouldn't. */
function unsavedReason(
  saved: boolean,
  state: ReturnType<typeof useFormFields>["state"],
  error: string | null,
  problems: number,
) {
  if (problems)
    return problems === 1
      ? "A problem stops your latest changes saving."
      : `${problems} problems stop your latest changes saving.`;
  if (state === "conflict")
    return "Someone else changed this form, so your latest changes didn't save.";
  if (!saved) return `Your latest changes didn't save. ${error ?? ""}`.trim();
  return null;
}

function FieldsEditor({
  form,
  handle,
  asking,
  onDone,
  onKeep,
  onDiscard,
  onReload,
}: {
  form: FormDetail;
  handle: { current: Handle };
  /** Why closing would lose changes, while it asks. */
  asking: string | null;
  onDone: () => void;
  onKeep: () => void;
  onDiscard: () => void;
  onReload: () => void;
}) {
  const fields = useFormFields(form);
  handle.current = {
    settle: async () => {
      const saved = await fields.flush().catch(() => false);
      return unsavedReason(saved, fields.state, fields.error, fields.problems);
    },
  };
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (asking) keep.current?.focus();
  }, [asking]);
  return (
    <>
      <div className="flex h-12 shrink-0 items-center gap-1.5 border-border border-b pr-12 pl-4">
        <DialogTitle className="truncate">{form.name}</DialogTitle>
        <FormStatusBadge status={form.status} />
        <DialogDescription className="sr-only">
          Its fields, saved as you go. Publish the form for visitors to see
          changes.
        </DialogDescription>
        <span className="flex-1" />
        <span className="max-md:hidden">
          <SaveState
            state={fields.state}
            error={fields.error}
            problems={fields.problems}
            onProblem={fields.showProblem}
            onReload={onReload}
          />
        </span>
        <Tooltip content="Its settings, connections and answers">
          <Button asChild variant="ghost" size="icon">
            <a
              href={`/admin/forms/${encodeURIComponent(form.id)}`}
              target="_blank"
              rel="noreferrer"
              aria-label={`Open ${form.name} in Forms`}
            >
              <ExternalLink />
            </a>
          </Button>
        </Tooltip>
        <Button size="sm" className="ml-1.5" onClick={onDone}>
          Done
        </Button>
      </div>
      {asking && (
        <div
          role="alert"
          className="flex shrink-0 flex-wrap items-center gap-2 border-border border-b bg-(--fr-input) px-4 py-2"
        >
          <TriangleAlert
            aria-hidden="true"
            className="size-3.5 shrink-0 text-warning"
          />
          <p className="min-w-0 flex-1 text-foreground">
            {asking} Close anyway and lose them?
          </p>
          <Button ref={keep} size="sm" variant="secondary" onClick={onKeep}>
            Keep editing
          </Button>
          <Button size="sm" variant="danger" onClick={onDiscard}>
            Close without them
          </Button>
        </div>
      )}
      {fields.canvas}
    </>
  );
}

export default function FieldsSheet({
  formId,
  onClose,
}: {
  formId: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const form = useQuery(formOptions(formId));
  const handle = useRef<Handle>({ settle: () => Promise.resolve(null) });
  const content = useRef<HTMLDivElement>(null);
  const [closing, setClosing] = useState(false);
  // Why closing would lose changes, while it asks.
  const [asking, setAsking] = useState<string | null>(null);
  // A new start after Reload: the editor reads the form afresh.
  const [generation, setGeneration] = useState(0);
  const finish = () => {
    void queryClient.invalidateQueries({
      queryKey: formOptions(formId).queryKey,
    });
    void queryClient.invalidateQueries({
      queryKey: formsQueryKey,
      exact: true,
    });
    onClose();
  };
  const close = async () => {
    if (closing) return;
    setClosing(true);
    const reason = form.data ? await handle.current.settle() : null;
    setClosing(false);
    if (reason) setAsking(reason);
    else finish();
  };
  const reload = async () => {
    // Only the form: the page being edited behind stays as it is.
    await form.refetch();
    setAsking(null);
    setGeneration((count) => count + 1);
  };
  return (
    <Dialog open onOpenChange={(open) => !open && void close()}>
      <DialogContent
        ref={content}
        data-workspace=""
        className="inset-3 flex max-h-none w-auto translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden p-0"
        // A stray click outside keeps the work open. Escape leaves a field
        // being typed in, then closes a panel over the canvas and lets go of
        // the selection (the canvas does those), then closes.
        onPointerDownOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => {
          if (isTyping(event.target)) {
            event.preventDefault();
            content.current?.focus();
          } else if (
            content.current?.querySelector(
              '[data-drawer], [data-overlay="selected"]',
            )
          )
            event.preventDefault();
          // Closing: the Escape is spent, not passed to the editor behind.
          else event.stopPropagation();
        }}
      >
        {form.data ? (
          <FieldsEditor
            key={generation}
            form={form.data}
            handle={handle}
            asking={asking}
            onDone={() => void close()}
            onKeep={() => setAsking(null)}
            onDiscard={finish}
            onReload={() => void reload()}
          />
        ) : form.isError ? (
          <div className="p-5">
            <DialogTitle className="sr-only">The form's fields</DialogTitle>
            <QueryError error={form.error} retry={() => form.refetch()} />
          </div>
        ) : (
          <>
            <DialogTitle className="sr-only">The form's fields</DialogTitle>
            <Loading />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
