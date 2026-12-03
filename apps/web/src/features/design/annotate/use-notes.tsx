/*
 * Annotate (PRD 111) in a view that draws a component: the workshop's
 * component view, a reusable component's variants, or compare. The view
 * says which component and variant it draws and keeps annotate mode and
 * the open note in its address; this gives it the layer for each frame,
 * the notes panel, and the box a new note is typed in.
 *
 * `A` turns annotate mode on and off (not while typing), Escape drops the
 * note being written, then leaves annotate mode.
 */
import { type Annotation, isReadOnly } from "@repo/contracts";
import { Button, cn, toast } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { sessionOptions } from "../../auth/queries";
import { Composer } from "../../editor/comments/composer";
import { commentPeopleOptions } from "../../editor/comments/queries";
import { typingIn } from "../compare/state";
import { useMediaQuery } from "../page-map";
import { type FrameSpot, NoteLayer, type PinDraft } from "./layer";
import { NotesPanel } from "./panel";
import { annotationsOptions, useAnnotationActions } from "./queries";

const noNotes: Annotation[] = [];

/**
 * Which notes have a pin on screen. A note can have a pin in each frame
 * that draws its state, so it's on screen while any of them is.
 */
function useSeenPins() {
  const [visible, setVisible] = useState<ReadonlySet<string>>(new Set());
  const pins = useRef(new Map<Element, { id: string; on: boolean }>());
  const observer = useRef<IntersectionObserver | null>(null);
  const update = useCallback(() => {
    const ids = new Set<string>();
    for (const pin of pins.current.values()) if (pin.on) ids.add(pin.id);
    setVisible((now) =>
      now.size === ids.size && [...ids].every((id) => now.has(id)) ? now : ids,
    );
  }, []);
  const watcher = useCallback(() => {
    if (!observer.current && typeof IntersectionObserver !== "undefined")
      observer.current = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          const pin = pins.current.get(entry.target);
          if (pin) pin.on = entry.isIntersecting;
        }
        update();
      });
    return observer.current;
  }, [update]);
  useEffect(() => () => observer.current?.disconnect(), []);
  const register = useCallback(
    (id: string) => (element: HTMLElement | null) => {
      if (!element) return () => {};
      pins.current.set(element, { id, on: false });
      watcher()?.observe(element);
      return () => {
        observer.current?.unobserve(element);
        pins.current.delete(element);
        update();
      };
    },
    [watcher, update],
  );
  return { visible, register };
}

export function useNotes({
  component,
  name,
  annotating,
  noteId,
  onAnnotating,
  onNote,
  onRestore,
}: {
  /** The workshop's id for the component: `ui:Button`, `component:<id>`. */
  component: string;
  name: string;
  annotating: boolean;
  noteId: string | undefined;
  onAnnotating: (on: boolean) => void;
  /** Opens a note (or none) where the view already is. */
  onNote: (id: string | undefined) => void;
  /** Opens a note as it was pinned: its width, state, theme and variant. */
  onRestore: (note: Annotation) => void;
}) {
  const session = useQuery(sessionOptions);
  const user = session.data?.user;
  const me = useMemo(() => (user ? { id: user.id } : null), [user]);
  const canWrite = Boolean(user) && !isReadOnly(user?.role);
  const list = useQuery(annotationsOptions(component));
  const people = useQuery({ ...commentPeopleOptions, enabled: canWrite });
  const actions = useAnnotationActions();
  const [draft, setDraft] = useState<PinDraft | null>(null);
  const seen = useSeenPins();
  const notes = list.data?.annotations ?? noNotes;
  // Numbered in the order they were pinned, so a number stays put.
  const numbers = useMemo(
    () =>
      new Map(
        [...notes]
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
          .map((note, index) => [note.id, index + 1]),
      ),
    [notes],
  );
  const active = annotating && canWrite;

  const now = useRef({ active, draft, onAnnotating, canWrite });
  now.current = { active, draft, onAnnotating, canWrite };
  const onKey = useCallback((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey) return;
    if (event.altKey || typingIn(event.target)) return;
    const state = now.current;
    if ((event.key === "a" || event.key === "A") && state.canWrite) {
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
  if (!active && draft) setDraft(null);

  // A link to a note (`?note=`) opens it as it was pinned, once.
  const restored = useRef<string | null>(null);
  const restore = useCallback(
    (note: Annotation) => {
      restored.current = note.id;
      onRestore(note);
    },
    [onRestore],
  );
  const opened = notes.find((note) => note.id === noteId);
  useEffect(() => {
    if (opened && restored.current !== opened.id) restore(opened);
  }, [opened, restore]);
  // An opened note is read.
  const read = actions.read.mutate;
  useEffect(() => {
    if (opened?.unread) read([{ id: opened.id, seen: opened.lastActivityAt }]);
  }, [opened?.id, opened?.unread, opened?.lastActivityAt, read]);

  const open = useCallback(
    (note: Annotation) => {
      restored.current = note.id;
      onNote(note.id);
    },
    [onNote],
  );

  const layer =
    (spot: FrameSpot) =>
    (frame: HTMLIFrameElement | null, ready: boolean, scale: number) => (
      <NoteLayer
        frame={frame}
        ready={ready}
        scale={scale}
        spot={spot}
        notes={notes}
        numbers={numbers}
        openId={noteId}
        annotating={active}
        name={name}
        draft={draft?.spot.key === spot.key ? draft : null}
        onPin={setDraft}
        onOpen={open}
        onKey={onKey}
        register={seen.register}
      />
    );

  const save = (body: string) => {
    if (!draft) return false;
    const { spot } = draft;
    return actions.create
      .mutateAsync({
        component,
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
        open(note);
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
        people={people.data?.people ?? []}
        me={me}
        onSubmit={save}
        onCancel={() => setDraft(null)}
      />,
      document.body,
    );

  const panel = (
    <NotesPanel
      notes={notes}
      counts={list.data?.counts ?? { open: 0, resolved: 0 }}
      numbers={numbers}
      visible={seen.visible}
      openId={noteId}
      me={me}
      canWrite={canWrite}
      people={people.data?.people ?? []}
      actions={actions}
      pending={list.isPending}
      annotating={active}
      onAnnotate={onAnnotating}
      onOpen={restore}
    />
  );

  const button: ReactNode = canWrite ? (
    <Button
      size="sm"
      variant={active ? "tinted" : "secondary"}
      aria-pressed={active}
      aria-keyshortcuts="A"
      title="Annotate (A)"
      onClick={() => onAnnotating(!active)}
    >
      Annotate
    </Button>
  ) : null;

  return {
    layer,
    panel,
    box,
    button,
    open: list.data?.counts.open ?? 0,
  };
}

/**
 * Where a new note is typed: beside its pin, or on a phone, across the
 * bottom of the screen, within a thumb's reach.
 */
function DraftBox({
  draft,
  people,
  me,
  onSubmit,
  onCancel,
}: {
  draft: PinDraft;
  people: { id: string; name: string; image: string | null }[];
  me: { id: string } | null;
  onSubmit: (body: string) => unknown;
  onCancel: () => void;
}) {
  const phone = useMediaQuery("(max-width: 639px)");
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
            · {draft.state ? `${draft.state} · ` : ""}
            {draft.spot.width} px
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
