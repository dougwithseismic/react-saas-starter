/*
 * Annotate (PRD 111) in a view that draws a component: the workshop's
 * component view, a reusable component's variants, or compare. The view
 * says which component and variant it draws and keeps annotate mode and
 * the open note in its address; this gives it the layer for each frame,
 * the notes panel, and the box a new note is typed in (annotate mode is
 * mode.tsx's).
 */
import type { Annotation } from "@repo/contracts";
import { Button } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { commentPeopleOptions } from "../../editor/comments/queries";
import { type FrameSpot, NoteLayer } from "./layer";
import { useAnnotateMode } from "./mode";
import { NotesPanel } from "./panel";
import { annotationsOptions } from "./queries";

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
  pinning = true,
  annotating,
  noteId,
  onAnnotating,
  onNote,
  onRestore,
}: {
  /**
   * The workshop's id for the component (`ui:Button`, `component:<id>`), or
   * an app route's (`route:/admin/users`).
   */
  component: string;
  name: string;
  /** Whether pins can be made here (an app route's screen, in development). */
  pinning?: boolean;
  annotating: boolean;
  noteId: string | undefined;
  onAnnotating: (on: boolean) => void;
  /** Opens a note (or none) where the view already is. */
  onNote: (id: string | undefined) => void;
  /** Opens a note as it was pinned: its width, state, theme and variant. */
  onRestore: (note: Annotation) => void;
}) {
  const mode = useAnnotateMode({
    pinning,
    annotating,
    onAnnotating,
    target: () => component,
    onSaved: (note) => open(note),
  });
  const { me, canWrite, canPin, active, actions, draft } = mode;
  const list = useQuery(annotationsOptions(component));
  const people = useQuery({ ...commentPeopleOptions, enabled: canWrite });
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

  // A link to a note (`?note=`) opens it as it was pinned, once.
  const restored = useRef<string | null>(null);
  const restore = useCallback(
    (note: Annotation) => {
      restored.current = note.id;
      // One pinned on the Map has no frame here to go back to.
      if (note.pin.view === "map") onNote(note.id);
      else onRestore(note);
    },
    [onRestore, onNote],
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
        onPin={mode.setDraft}
        onOpen={open}
        onKey={mode.onKey}
        register={seen.register}
      />
    );

  const panel = (
    <NotesPanel
      component={component}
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
      onAnnotate={canPin ? onAnnotating : undefined}
      onOpen={restore}
    />
  );

  const button: ReactNode = canPin ? (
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
    box: mode.box,
    button,
    open: list.data?.counts.open ?? 0,
  };
}
