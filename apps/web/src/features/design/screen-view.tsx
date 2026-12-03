/*
 * An app route's screen (PRD 111, part B): `/admin/design/c/route:/admin/users`
 * draws the route as the signed-in admin sees it, at a phone's, a tablet's
 * or a desktop's width, in a frame on the app's own origin (scaled to fit,
 * scrolling inside), with its notes beside it. In development an admin
 * pins notes on it as on a component (Annotate, or `A`); a pin snaps to
 * the part under the click and finds it again by its path from the page's
 * main content. Anywhere, the notes list, reply and resolve. A route that
 * acts when it's opened (a checkout, sign-in, onboarding) or the design
 * workspace itself isn't drawn: its notes still are.
 */
import { appRoutePath } from "@repo/contracts";
import { Badge, Button, cn, Segmented, SegmentedItem } from "@repo/ui";
import { workshopWidths } from "@repo/ui/workshop";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ArrowLeft, MessageSquare, Network } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { useNotes } from "./annotate/use-notes";
import { useWide } from "./inspector";
import { previewable } from "./layout";
import { useAppTheme } from "./live-frame";
import { screenFrameName, type WorkshopSearch } from "./search";

/** Pins are made only in a development build (PRD 111). */
const pinsHere = import.meta.env.DEV;
const defaultWidth = 1280;

export function ScreenView({ id }: { id: string }) {
  const path = appRoutePath(id);
  const search = useSearch({ from: "/admin/design/c/$id" });
  const navigate = useNavigate({ from: "/admin/design/c/$id" });
  // In place: a view transition would hold the first click after it.
  const set = (patch: Partial<WorkshopSearch>, replace = false) =>
    void navigate({
      search: (prev) => ({ ...prev, ...patch }),
      replace,
      viewTransition: false,
    });
  const theme = useAppTheme();
  const wide = useWide();
  const width = typeof search.width === "number" ? search.width : defaultWidth;
  // Not one that acts when it's opened, or the design workspace.
  const drawn = previewable(path);

  // The stage's size: the frame fits its width and fills its height.
  const stage = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = stage.current;
    if (!element) return;
    const observer = new ResizeObserver(([item]) =>
      setRoom({
        width: item?.contentRect.width ?? 0,
        height: item?.contentRect.height ?? 0,
      }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const scale = room.width > 0 ? Math.min(1, room.width / width) : 1;
  const height = Math.max(480, Math.round(room.height / scale));

  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);

  const notes = useNotes({
    component: id,
    name: path,
    pinning: pinsHere && drawn,
    annotating: Boolean(search.annotate),
    noteId: search.note,
    onAnnotating: (on) =>
      set(
        {
          annotate: on || undefined,
          ...(on && !wide ? { panel: undefined } : {}),
        },
        true,
      ),
    onNote: (note) => set({ note, panel: note ? "notes" : search.panel }, true),
    onRestore: (note) =>
      set({ note: note.id, panel: "notes", width: note.pin.width }),
  });
  const notesOpen = search.panel === "notes";
  const overlay = notes.layer({
    key: String(width),
    width,
    theme,
    variant: null,
    view: "page",
    scrollsInside: true,
  });

  const panel = (
    <aside
      aria-label="Notes"
      className={cn(
        "min-h-0 overflow-auto bg-panel px-3 pt-3",
        wide
          ? "col-start-2 row-start-2 w-80 border-border border-l"
          : "col-span-2 row-start-2",
      )}
    >
      {notes.panel}
    </aside>
  );

  return (
    <div className="grid min-h-0 min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] grid-rows-[auto_minmax(0,1fr)]">
      <div className="col-span-2 flex shrink-0 flex-wrap items-center gap-2.5 border-border border-b px-2.5 py-2.5 sm:min-h-12.75 sm:py-1.5">
        <Button asChild variant="ghost" size="icon" aria-label="Back to Design">
          <Link to="/admin/design" search={{ view: "pages" }}>
            <ArrowLeft />
          </Link>
        </Button>
        <div className="flex min-w-0 flex-[1_1_9rem] items-center gap-2">
          <h1 className="truncate font-[550] font-mono text-[13px] text-foreground">
            {path}
          </h1>
          <Badge variant="neutral">App route</Badge>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          {drawn && (
            <Segmented
              type="single"
              aria-label="Width"
              value={String(width)}
              className="w-auto"
              onValueChange={(value) =>
                value && set({ width: Number(value) }, true)
              }
            >
              {workshopWidths.map((value) => (
                <SegmentedItem
                  key={value}
                  value={String(value)}
                  className="px-2 tabular-nums"
                >
                  {value}
                </SegmentedItem>
              ))}
            </Segmented>
          )}
          <Button asChild variant="ghost" size="sm">
            <Link to="/admin/design" search={{ view: "pages", page: id }}>
              <Network />
              Its map
            </Link>
          </Button>
          {notes.button}
          {!wide && (
            <Button
              size="sm"
              variant={notesOpen ? "tinted" : "secondary"}
              aria-pressed={notesOpen}
              onClick={() =>
                set({ panel: notesOpen ? undefined : "notes" }, true)
              }
            >
              <MessageSquare />
              Notes
              <span className="tabular-nums">{notes.open}</span>
            </Button>
          )}
        </div>
      </div>
      <div
        ref={stage}
        className={cn(
          "col-start-1 row-start-2 min-h-0 overflow-hidden bg-canvas",
          !wide && notesOpen && "hidden",
        )}
      >
        {!drawn ? (
          <p className="mx-auto max-w-120 px-5 pt-10 text-muted-foreground text-sm">
            This route acts when it's opened, or sends you elsewhere, so it
            isn't drawn here. Its map shows everything it renders.
          </p>
        ) : (
          <div
            className="relative origin-top-left overflow-hidden"
            style={{ width: width * scale, height: height * scale }}
          >
            <iframe
              ref={frame}
              // The root route draws a window by this name without the
              // app's overlays, and leaves it untracked.
              name={screenFrameName}
              src={path}
              title={`${path} at ${width} px`}
              onLoad={() => setReady(true)}
              className="block origin-top-left border-0 bg-background"
              style={{ width, height, transform: `scale(${scale})` }}
            />
            {overlay(frame.current, ready, scale)}
          </div>
        )}
      </div>
      {(wide || notesOpen) && panel}
      {notes.box}
    </div>
  );
}
