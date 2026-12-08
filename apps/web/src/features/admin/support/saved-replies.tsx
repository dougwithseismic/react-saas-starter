/*
 * Admin → Support → Settings → Saved replies (PRD 143): titled words the
 * whole team reuses. Typing `/` in the reply box lists them by title, and
 * `{first_name}` becomes the customer's first name when one goes in. The
 * read-only demo sees them and can't change them.
 */
import {
  type SupportSavedReply,
  supportFirstNameToken,
  supportLimits,
  supportTeamLimits,
} from "@repo/contracts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Input,
  SettingsCard,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useId, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { problemOf } from "../../../lib/api";
import {
  createSavedReply,
  deleteSavedReply,
  savedRepliesKey,
  savedRepliesOptions,
  updateSavedReply,
} from "./team-queries";

/** The reply being written: a new one, or one being changed. */
type Editing = { reply: SupportSavedReply | null };

function ReplyDialog({
  editing,
  onClose,
}: {
  editing: Editing;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const id = useId();
  const [title, setTitle] = useState(editing.reply?.title ?? "");
  const [body, setBody] = useState(editing.reply?.body ?? "");
  const save = useMutation({
    mutationFn: () => {
      const input = { title: title.trim(), body: body.trim() };
      return editing.reply
        ? updateSavedReply(editing.reply.id, input)
        : createSavedReply(input);
    },
    onSuccess: () => {
      toast.success(editing.reply ? "Saved reply changed" : "Reply saved");
      void client.invalidateQueries({ queryKey: savedRepliesKey });
      onClose();
    },
    onError: (failure) => toast.error(problemOf(failure)),
  });
  const ready = title.trim() !== "" && body.trim() !== "";
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle>
          {editing.reply ? "Change a saved reply" : "Save a reply"}
        </DialogTitle>
        <DialogDescription>
          {supportFirstNameToken} becomes the customer's first name, or “there”
          when it isn't known.
        </DialogDescription>
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (ready && !save.isPending) save.mutate();
          }}
        >
          <Field
            label="Title"
            htmlFor={`${id}-title`}
            hint="What you type after /"
          >
            <Input
              id={`${id}-title`}
              value={title}
              maxLength={supportTeamLimits.savedTitle}
              required
              autoFocus
              onChange={(event) => setTitle(event.target.value)}
            />
          </Field>
          <Field label="Words" htmlFor={`${id}-body`}>
            <Textarea
              id={`${id}-body`}
              value={body}
              rows={6}
              maxLength={supportLimits.body}
              required
              onChange={(event) => setBody(event.target.value)}
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!ready} loading={save.isPending}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function SavedReplies({ readOnly }: { readOnly: boolean }) {
  const client = useQueryClient();
  const replies = useQuery(savedRepliesOptions);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [deleting, setDeleting] = useState<SupportSavedReply | null>(null);
  const drop = useMutation({
    mutationFn: (reply: SupportSavedReply) => deleteSavedReply(reply.id),
    onSuccess: (_result, reply) => {
      toast.success(`“${reply.title}” deleted`);
      void client.invalidateQueries({ queryKey: savedRepliesKey });
    },
    onError: (failure) => toast.error(problemOf(failure)),
  });
  const full = (replies.data?.length ?? 0) >= supportTeamLimits.savedReplies;
  return (
    <SettingsCard
      title="Saved replies"
      description="Words the whole team reuses. Type / in the reply box and a few letters of a title to put one in."
      find="support.savedReplies"
    >
      {replies.isError ? (
        <QueryError error={replies.error} retry={() => replies.refetch()} />
      ) : replies.isPending ? (
        <Loading />
      ) : (
        <>
          {replies.data.length === 0 ? (
            <p className="text-muted-foreground">
              No saved replies yet. Save the answers you give most often.
            </p>
          ) : (
            <ul className="grid divide-y divide-border">
              {replies.data.map((reply) => (
                <li
                  key={reply.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 py-2 first:pt-0 last:pb-0"
                >
                  <div className="grid min-w-0 gap-0.5">
                    <span className="truncate font-[550] text-foreground">
                      /{reply.title}
                    </span>
                    <span className="line-clamp-2 whitespace-pre-line text-muted-foreground">
                      {reply.body}
                    </span>
                  </div>
                  {!readOnly && (
                    <div className="flex gap-1">
                      <Button
                        variant="ghost"
                        onClick={() => setEditing({ reply })}
                        aria-label={`Change “${reply.title}”`}
                      >
                        Change
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() => setDeleting(reply)}
                        aria-label={`Delete “${reply.title}”`}
                      >
                        Delete
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          {!readOnly && (
            <div>
              <Button
                variant="secondary"
                disabled={full}
                onClick={() => setEditing({ reply: null })}
              >
                <Plus />
                Save a reply
              </Button>
              {full && (
                <p className="mt-1.5 text-[12px] text-muted-foreground">
                  That's {supportTeamLimits.savedReplies}, the most there can
                  be. Delete one to save another.
                </p>
              )}
            </div>
          )}
        </>
      )}
      {editing && (
        <ReplyDialog editing={editing} onClose={() => setEditing(null)} />
      )}
      <AlertDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
      >
        <AlertDialogContent>
          <AlertDialogTitle>Delete “{deleting?.title}”?</AlertDialogTitle>
          <AlertDialogDescription>
            It goes for the whole team. Replies already sent with it stay as
            they are.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2.5">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleting && drop.mutate(deleting)}
            >
              Delete
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsCard>
  );
}
