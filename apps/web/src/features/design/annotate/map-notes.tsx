/*
 * Notes on the Map (PRD 111, part B): a note pinned on a node's card, for a
 * component or an app route seen among the rest of the product. Its pin
 * sits where it was put on the card and follows the card when it's moved;
 * a click opens it in the component's (or the route's) view, where it's
 * answered, resolved or sent to the agent. Annotate (or `A`) pins one on a
 * card: a component the workshop draws, or an app screen a preview draws,
 * not a site page's (a page's comments are the page editor's). Every admin
 * sees the open pins; a read-only one can't add any.
 */
import {
  type Annotation,
  annotationTargetSchema,
  commentPreview,
  isAppRouteTarget,
} from "@repo/contracts";
import { Button } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { MessageSquare } from "lucide-react";
import { type MouseEvent, memo, type ReactNode, useMemo } from "react";
import { entryFor } from "../entry";
import type { Box } from "../map-layout";
import { PinButton, pinTone } from "./layer";
import { useAnnotateMode } from "./mode";
import { mapNotesOptions } from "./queries";

type MapNode = { id: string; name: string; screen: string | null };

/**
 * Whether a node's card takes a note: an app screen a preview may draw, or
 * a component the workshop draws, so its note opens where it's answered.
 */
const pinnable = (node: MapNode) =>
  isAppRouteTarget(node.id)
    ? node.screen !== null
    : annotationTargetSchema.safeParse(node.id).success &&
      entryFor(node.id) !== null;

const noNotes: Annotation[] = [];

export function useMapNotes({
  nodes,
  annotating,
  noteId,
  theme,
  onAnnotating,
  onSaved,
}: {
  nodes: ReadonlyMap<string, MapNode>;
  annotating: boolean;
  /** The note a link opened (`?note=`), drawn larger. */
  noteId: string | undefined;
  theme: "light" | "dark";
  onAnnotating: (on: boolean) => void;
  onSaved: (note: Annotation) => void;
}) {
  const navigate = useNavigate();
  const mode = useAnnotateMode({
    annotating,
    onAnnotating,
    target: (draft) => draft.spot.key,
    onSaved,
  });
  const { active, draft, setDraft } = mode;
  const list = useQuery(mapNotesOptions);

  // Open ones only, by the node they're on.
  const notes = list.data?.annotations ?? noNotes;
  const byNode = useMemo(() => {
    const out = new Map<string, Annotation[]>();
    for (const note of notes) {
      if (note.resolvedAt) continue;
      const on = out.get(note.component);
      if (on) on.push(note);
      else out.set(note.component, [note]);
    }
    return out;
  }, [notes]);
  // The cards that take a note, worked out once per graph.
  const spots = useMemo(
    () => (active ? [...nodes.values()].filter(pinnable) : []),
    [active, nodes],
  );

  const pin = (
    event: MouseEvent<HTMLElement>,
    id: string,
    name: string,
    box: Box,
  ) => {
    const rect = event.currentTarget.getBoundingClientRect();
    // From the keyboard (Enter), the card's middle.
    const keyed = event.detail === 0 || !rect.width || !rect.height;
    const x = keyed ? 0.5 : (event.clientX - rect.left) / rect.width;
    const y = keyed ? 0.5 : (event.clientY - rect.top) / rect.height;
    const fx = Math.min(1, Math.max(0, x));
    const fy = Math.min(1, Math.max(0, y));
    setDraft({
      spot: {
        key: id,
        width: Math.max(240, Math.round(box.w)),
        theme,
        variant: null,
        view: "map",
      },
      state: null,
      element: { name, path: "" },
      x: fx,
      y: fy,
      frameX: Math.round(fx * box.w),
      frameY: Math.round(fy * box.h),
      left: box.x + fx * box.w,
      top: box.y + fy * box.h,
      at: keyed
        ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
        : { x: event.clientX, y: event.clientY },
    });
  };

  /** The pins, and in annotate mode what takes a click, over the cards. */
  const layer = (boxes: ReadonlyMap<string, Box>) => {
    const out: ReactNode[] = [];
    for (const node of spots) {
      const box = boxes.get(node.id);
      if (!box) continue;
      out.push(
        <button
          key={`spot:${node.id}`}
          type="button"
          data-map-pin-spot={node.id}
          aria-label={`Pin a note on ${node.name}`}
          className="absolute cursor-crosshair rounded-(--fr-radius-card) outline-2 outline-tint/50 outline-dashed transition-colors hover:bg-tint/5 focus-visible:outline-solid"
          style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
          onClick={(event) => pin(event, node.id, node.name, box)}
        />,
      );
    }
    for (const [id, on] of byNode) {
      const box = boxes.get(id);
      if (!box) continue;
      for (const note of on)
        out.push(
          <MapPin
            key={note.id}
            note={note}
            left={box.x + note.pin.x * box.w}
            top={box.y + note.pin.y * box.h}
            open={note.id === noteId}
            navigate={navigate}
          />,
        );
    }
    if (draft)
      out.push(
        <span
          key="draft"
          aria-hidden="true"
          className="pointer-events-none absolute grid size-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-tint text-white shadow-popover ring-2 ring-white"
          style={{ left: draft.left, top: draft.top }}
        >
          <MessageSquare className="size-4" />
        </span>,
      );
    return out;
  };

  const button: ReactNode = mode.canPin ? (
    <Button
      variant={active ? "tinted" : "ghost"}
      className="shrink-0"
      aria-pressed={active}
      aria-keyshortcuts="A"
      title="Pin notes on components and screens (A)"
      onClick={() => onAnnotating(!active)}
    >
      <MessageSquare />
      <span className="max-md:sr-only">Annotate</span>
    </Button>
  ) : null;

  return { layer, box: mode.box, button, active };
}

/**
 * A note's pin on a card: its colour says where it is with the agent. A
 * click opens it in its component's (or screen's) view. Drawn again only
 * when it moves, not on every frame of another card's drag.
 */
const MapPin = memo(function MapPin({
  note,
  left,
  top,
  open,
  navigate,
}: {
  note: Annotation;
  left: number;
  top: number;
  open: boolean;
  navigate: ReturnType<typeof useNavigate>;
}) {
  const words = commentPreview(note, 80);
  return (
    <PinButton
      id={note.id}
      label={`Note by ${note.comments[0]?.author?.name ?? "someone"}: ${words}`}
      title={words}
      left={left}
      top={top}
      open={open}
      tone={pinTone[note.status]}
      unread={note.unread}
      big
      onClick={() =>
        void navigate({
          to: "/admin/design/c/$id",
          params: { id: note.component },
          search: { panel: "notes", note: note.id },
        })
      }
    >
      <MessageSquare className="size-4" />
    </PinButton>
  );
});
