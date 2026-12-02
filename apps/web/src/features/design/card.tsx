/*
 * A design record's card (PRD 107, part A): its name, kind and how often
 * it's used, with the file and line it's declared at on hover. A record is
 * one card however often it's drawn, keyed by its id (`ui:Button`). A click
 * opens its component view at /admin/design/c/<id> (PRD 108), or draws an
 * app route in Pages. Zoomed in, a UI kit component or site block draws
 * live on its card through the workshop.
 */
import {
  type DesignKind,
  type DesignRecord,
  designKindLabels,
} from "@repo/contracts";
import { Badge, cn } from "@repo/ui";
import { Link } from "@tanstack/react-router";
import {
  type CSSProperties,
  createContext,
  memo,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { LiveFrame, useAppTheme } from "./live-frame";
import { type WorkshopEntry, workshopEntry } from "./workshop";

const kindBadge = {
  route: "neutral",
  block: "tint",
  ui: "component",
} as const satisfies Record<DesignKind, string>;

/** Whether the canvas is zoomed in far enough for cards to draw live. */
export const LiveCards = createContext(false);

const thumbnailHeight = 96;

/**
 * Where a card draws its component live (PRD 108, part A): zoomed in past
 * a threshold, once it's on screen, a few at a time. The space is kept
 * either way, so zooming doesn't move the cards around.
 */
function LiveRender({ entry, title }: { entry: WorkshopEntry; title: string }) {
  const live = useContext(LiveCards);
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(([item]) =>
      setRoom(item?.contentRect.width ?? 0),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    // Inert: nothing in the thumbnail's frame takes focus or a click.
    <div
      ref={box}
      inert
      data-live-render=""
      className="pointer-events-none flex h-24 items-center justify-center overflow-hidden rounded-md bg-canvas"
    >
      {live && room > 0 && (
        <Thumbnail entry={entry} title={title} room={room} />
      )}
    </div>
  );
}

/** The component's default state, at a width it suits, scaled to the card. */
function Thumbnail({
  entry,
  title,
  room,
}: {
  entry: WorkshopEntry;
  title: string;
  room: number;
}) {
  const appTheme = useAppTheme();
  const block = entry.kind === "block";
  // A UI kit component at a phone's width in the app's theme, a site block
  // at a desktop's in the site's light colours, as its view opens.
  const width = block ? 1280 : 390;
  const theme = block ? "light" : appTheme;
  // A dialog or a menu fits whole: it's drawn in the middle of its frame.
  const scale = Math.min(
    room / width,
    entry.minHeight ? thumbnailHeight / entry.minHeight : 1,
  );
  return (
    <LiveFrame
      id={entry.id}
      state="default"
      width={width}
      scale={scale}
      theme={theme}
      minHeight={entry.minHeight}
      maxHeight={Math.max(entry.minHeight ?? 0, thumbnailHeight / scale)}
      title={title}
      interactive={false}
      keepLoaded={false}
    />
  );
}

// The whole card opens it.
const opener =
  "absolute inset-0 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-tint";

export const DesignCard = memo(function DesignCard({
  record,
  name,
  uses,
  hidden,
  className,
  style,
}: {
  record: DesignRecord;
  /** The name to show instead of the record's: a renamed layer. */
  name?: string | null;
  /** How often it's used, as the card says it. */
  uses?: string;
  /** Left out by the search: hidden, not removed, so searching stays fast. */
  hidden?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  const title = name || record.name;
  const entry = useMemo(() => workshopEntry(record.id), [record.id]);
  return (
    <li
      aria-label={title}
      data-card=""
      data-record={record.id}
      title={`${record.file}:${record.line}`}
      hidden={hidden}
      style={style}
      className={cn(
        "relative grid w-50 gap-1.5 rounded-lg border border-(--fr-card-border) bg-card p-2.5 shadow-card",
        className,
      )}
    >
      {record.kind === "route" ? (
        <Link
          to="/admin/design"
          search={{ view: "pages", page: record.id }}
          aria-label={`Draw ${title} in Pages`}
          className={opener}
        />
      ) : (
        <Link
          to="/admin/design/c/$id"
          params={{ id: record.id }}
          aria-label={`Open ${title}`}
          className={opener}
        />
      )}
      {entry && <LiveRender entry={entry} title={`${title}, live`} />}
      <span className="grid min-w-0 gap-0.5">
        <span className="truncate font-[550] text-foreground">{title}</span>
        <span className="truncate font-mono text-(--fr-text-muted) text-[11px]">
          {title === record.code ? record.group : record.code}
        </span>
      </span>
      <span className="flex min-w-0 items-center justify-between gap-1.5">
        <Badge variant={kindBadge[record.kind]}>
          {designKindLabels[record.kind]}
        </Badge>
        {uses && (
          <span className="truncate text-[11px] text-muted-foreground">
            {uses}
          </span>
        )}
      </span>
    </li>
  );
});

/** A block on a page the manifest doesn't list: removed, or from a newer build. */
export function MissingCard({
  block,
  style,
}: {
  block: string;
  style?: CSSProperties;
}) {
  return (
    <li
      aria-label={block}
      data-card=""
      data-record={`block:${block}`}
      style={style}
      className="grid w-50 gap-1.5 rounded-lg border border-(--fr-card-border) border-dashed bg-card p-2.5 text-muted-foreground"
    >
      <span className="truncate font-[550]">{block}</span>
      <span className="text-[11px]">Not in this build's manifest</span>
    </li>
  );
}
