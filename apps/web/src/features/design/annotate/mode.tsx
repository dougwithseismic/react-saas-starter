/*
 * Annotate mode (PRD 111) as every view that pins notes has it: whether the
 * admin can pin here, the note being written, the keys, the box it's typed
 * in, and saving it. The view says how a pin is made and where a saved
 * note opens.
 *
 * `A` turns annotate mode on and off (not while typing); Escape drops the
 * note being written, then leaves annotate mode.
 */
import { type Annotation, isReadOnly } from "@repo/contracts";
import { Button, cn, toast } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useMediaQuery } from "../../../lib/media-query";
import { sessionOptions } from "../../auth/queries";
import { Composer } from "../../editor/comments/composer";
import { commentPeopleOptions } from "../../editor/comments/queries";
import { typingIn } from "../compare/state";
import type { PinDraft } from "./layer";
import { useAnnotationActions } from "./queries";

export function useAnnotateMode({
  pinning = true,
  annotating,
  onAnnotating,
  target,
  onSaved,
}: {
  /** Whether pins can be made in this view at all. */
  pinning?: boolean;
  annotating: boolean;
  onAnnotating: (on: boolean) => void;
  /** The component (or route) a draft's note goes on. */
  target: (draft: PinDraft) => string;
  onSaved: (note: Annotation) => void;
}) {
  const session = useQuery(sessionOptions);
  const user = session.data?.user;
  const me = useMemo(() => (user ? { id: user.id } : null), [user]);
  const canWrite = Boolean(user) && !isReadOnly(user?.role);
  const canPin = canWrite && pinning;
  const active = annotating && canPin;
  const actions = useAnnotationActions();
  const [draft, setDraft] = useState<PinDraft | null>(null);
  if (!active && draft) setDraft(null);

  const now = useRef({ active, draft, onAnnotating, canPin });
  now.current = { active, draft, onAnnotating, canPin };
  const onKey = useCallback((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey) return;
    if (event.altKey || typingIn(event.target)) return;
    const state = now.current;
    if ((event.key === "a" || event.key === "A") && state.canPin) {
      event.preventDefault();
      setDraft(null);
      state.onAnnotating(!state.active);
    } else if (event.key === "Escape" && (state.draft || state.active)) {
      event.preventDefault();
      if (state.draft) setDraft(null);
      else state.onAnnotating(false);
    }
  }, []);
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onKey]);

  const save = (body: string) => {
    if (!draft) return false;
    const { spot } = draft;
    return actions.create
      .mutateAsync({
        component: target(draft),
        variant: spot.variant,
        pin: {
          state: draft.state,
          width: spot.width,
          theme: spot.theme,
          element: draft.element,
          x: draft.x,
          y: draft.y,
          frameX: draft.frameX,
          frameY: draft.frameY,
          view: spot.view,
        },
        body,
      })
      .then((note) => {
        setDraft(null);
        onSaved(note);
      })
      .catch((error: Error) => {
        toast.error(`The note didn't save: ${error.message}`);
        throw error;
      });
  };

  const box =
    draft &&
    typeof document !== "undefined" &&
    createPortal(
      <DraftBox
        draft={draft}
        me={me}
        onSubmit={save}
        onCancel={() => setDraft(null)}
      />,
      document.body,
    );

  return { me, canWrite, canPin, active, actions, draft, setDraft, onKey, box };
}

/**
 * Where a new note is typed: beside its pin, or on a phone, across the
 * bottom of the screen, within a thumb's reach.
 */
function DraftBox({
  draft,
  me,
  onSubmit,
  onCancel,
}: {
  draft: PinDraft;
  me: { id: string } | null;
  onSubmit: (body: string) => unknown;
  onCancel: () => void;
}) {
  const phone = useMediaQuery("(max-width: 639px)");
  // Who a note can mention, read once there's a note to write.
  const people = useQuery(commentPeopleOptions).data?.people ?? [];
  const width = 300;
  const style = phone
    ? undefined
    : {
        left: Math.max(
          8,
          Math.min(draft.at.x + 16, window.innerWidth - width - 8),
        ),
        top: Math.max(8, Math.min(draft.at.y - 12, window.innerHeight - 200)),
        width,
      };
  return (
    <section
      role="dialog"
      aria-label={`New note on ${draft.element.name}`}
      data-note-draft
      className={cn(
        "fixed z-50 grid gap-2 bg-panel p-2.5 shadow-popover",
        phone
          ? "inset-x-0 bottom-0 rounded-t-2xl pb-[max(10px,env(safe-area-inset-bottom))]"
          : "rounded-xl ring-1 ring-(--fr-card-border)",
      )}
      style={style}
    >
      <div className="flex min-w-0 items-center gap-2">
        <span className="truncate font-[550]">
          On {draft.element.name}
          <span className="text-(--fr-text-muted)">
            {" "}
            ·{" "}
            {draft.spot.view === "map"
              ? "on the Map"
              : `${draft.state ? `${draft.state} · ` : ""}${draft.spot.width} px`}
          </span>
        </span>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Cancel the note"
          className="ml-auto"
          onClick={onCancel}
        >
          <X />
        </Button>
      </div>
      <Composer
        label="Note"
        placeholder="What should change?"
        people={people}
        me={me}
        autoFocus
        submitLabel="Pin note"
        onSubmit={onSubmit}
        onCancel={onCancel}
      />
    </section>
  );
}
