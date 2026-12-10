/*
 * What every event block (PRD 155, part B) shares: which event it shows,
 * and how it sits on the page.
 *
 * Its event is the one picked in its panel, else the page's (the Event
 * page's, or the one the editor previews there), else, in the editor, the
 * sample with a note to pick one. On the site a block with no event, or
 * whose event lacks what it shows, isn't drawn; in the editor it shows
 * faded with the reason, as a layer bound to an empty field does.
 *
 * Dropped on the page itself, a block brings its own white band; in a
 * column it's a box of its own size.
 */
import { useNode } from "@craftjs/core";
import { hiddenNote, type PublicEvent } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { cx, PAD_Y, Section, WRAP } from "../../site/blocks/pages/shared";
import { EText, useEditing, useSite } from "../../site/kit/editable";
import { PageDataProvider, usePageData } from "../../site/kit/page-data";
import { Block } from "../../site/kit/ui";
import { eventCardSlug } from "../prefetch";
import { eventPreviewOptions, publicEventOptions } from "../queries";
import { sampleEvent } from "./sample";
import { EventNote } from "./shared";

/** The event a block shows, and what the editor says about it. */
export type PieceEvent = {
  event: PublicEvent | null;
  /** A draft only admins see. */
  preview: boolean;
  /** The page's own event, not one picked in the panel or the sample. */
  own: boolean;
  /** For whoever designs the page: a sample, a draft, a choice gone. */
  note: ReactNode;
};

/**
 * The event an event block shows: `pick` (an event's address) if set,
 * else the page's, else in the editor the sample. `fresh` keeps the
 * page's own up to date on the site (places left, after registering).
 */
export function usePieceEvent(
  pick: string | undefined,
  { fresh = false }: { fresh?: boolean } = {},
): PieceEvent {
  const editing = useEditing();
  const { events } = useSite();
  const data = usePageData();
  const own = data?.event ?? null;
  const ownPreview = events?.kind === "event" && events.preview;
  // An address as Event card takes it: a bare slug, /events/<slug> or a link.
  const typed = eventCardSlug(pick ?? "");
  // Picking this page's own event draws it as not picking does.
  const slug = typed && typed !== own?.slug ? typed : "";
  // But a pick on an event's page (a design) is that event on every
  // event's page, even when it's the one being previewed.
  const pinned = (title: string) =>
    editing && typed && own ? (
      <EventNote>Always shows {title}, on every event's page.</EventNote>
    ) : null;
  // On the site: the picked event as anyone sees it.
  const published = useQuery({
    ...publicEventOptions(slug),
    enabled: !!slug && !editing,
  });
  // In the editor, drafts too: the preview answers with the asked event,
  // else the soonest, so it's only this one when the address matches.
  const previewed = useQuery({
    ...eventPreviewOptions(slug),
    enabled: !!slug && editing,
  });
  // The page's own, refetched after registering (Event details does too).
  const current = useQuery({
    ...publicEventOptions(own?.slug ?? ""),
    enabled: fresh && !slug && !!own && !ownPreview && !editing,
    initialData: own ?? undefined,
  });

  if (slug && !editing) return answer(published.data ?? null);
  if (slug) {
    const shown = previewed.data?.shown;
    if (shown?.event.slug === slug) {
      const always = pinned(shown.event.title);
      const draft = shown.preview ? (
        <EventNote warn>
          {shown.event.title} is a draft: visitors don't see this until it's
          published.
        </EventNote>
      ) : null;
      return answer(
        shown.event,
        always || draft ? (
          <>
            {always}
            {draft}
          </>
        ) : null,
        { preview: shown.preview },
      );
    }
    // The last answer stays while the next loads: not this one's yet.
    const loading =
      previewed.isPending ||
      (previewed.isFetching && previewed.isPlaceholderData);
    // Listed but not shown: the demo viewer, who designs with the sample,
    // isn't shown a real event.
    const listed = previewed.data?.events.some((each) => each.slug === slug);
    return answer(
      null,
      loading ? (
        <EventNote>Loading the event…</EventNote>
      ) : previewed.isError ? (
        <EventNote warn>
          Couldn't load the event. Try again in a moment.
        </EventNote>
      ) : listed ? (
        <EventNote>Can't show this event here.</EventNote>
      ) : (
        <EventNote warn>
          No event is at /events/{slug} any more. Pick another in the panel.
        </EventNote>
      ),
    );
  }
  if (own) {
    const event = (fresh ? current.data : null) ?? own;
    return answer(event, pinned(event.title), {
      preview: ownPreview,
      own: true,
    });
  }
  if (!editing) return answer(null);
  return answer(
    sampleEvent,
    <EventNote>
      This shows a sample event. Pick one in the panel, or put it on the Event
      page to show each event there.
    </EventNote>,
  );
}

/** An answer for `usePieceEvent`: not a draft, not the page's own. */
const answer = (
  event: PublicEvent | null,
  note: ReactNode = null,
  more: Partial<Pick<PieceEvent, "preview" | "own">> = {},
): PieceEvent => ({ event, note, preview: false, own: false, ...more });

/**
 * A block's own heading (its `heading` prop), typed on the canvas: none on
 * the site when it's cleared.
 */
export function usePieceHeading(
  text: string | undefined,
  placeholder: string,
): ReactNode | null {
  const editing = useEditing();
  if (!editing && !text?.trim()) return null;
  return <EText path="heading" placeholder={placeholder} />;
}

/**
 * An event block on the page: its own band at the top level, else a box
 * in its column. `note` goes first, for whoever designs the page; `hidden`
 * fades the rest with the reason (the editor only: the site draws
 * nothing). `narrow` keeps a box (registration, the calendar) to a
 * sensible width when it has a band to itself.
 */
function Placed({
  note,
  hidden,
  narrow,
  children,
}: {
  note?: ReactNode;
  hidden?: string;
  narrow?: boolean;
  children?: ReactNode;
}) {
  // A field, not a bare boolean: useNode spreads what this returns.
  const { top } = useNode((node) => ({ top: node.data.parent === "ROOT" }));
  const inner = (
    <div
      className="ev-piece"
      data-top={top ? "" : undefined}
      data-narrow={narrow ? "" : undefined}
    >
      {note}
      {hidden ? (
        <div data-field-hidden title={hidden}>
          {children}
        </div>
      ) : (
        children
      )}
    </div>
  );
  if (!top)
    return (
      <Block as="div" className="ev-piece-box">
        {inner}
      </Block>
    );
  return (
    <Section className="bg-white">
      <div className={cx(WRAP, PAD_Y)}>{inner}</div>
    </Section>
  );
}

/**
 * An event block: its event's piece, drawn by `children`, or nothing on
 * the site when there's no event or `hides` gives a reason. The editor
 * shows it faded, and `children` gets the reason ("Hidden on the site:
 * this event has no hosts.") to show where there's nothing to draw.
 */
export function Piece({
  found,
  hides,
  narrow,
  children,
}: {
  found: PieceEvent;
  /** Why this event hides the block ("has no hosts"), or null. */
  hides?: (event: PublicEvent) => string | null;
  narrow?: boolean;
  children: (event: PublicEvent, hidden?: string) => ReactNode;
}) {
  const editing = useEditing();
  const { event, note } = found;
  if (!event)
    return editing && note ? <Placed narrow={narrow} note={note} /> : null;
  const reason = hides?.(event) ?? null;
  if (reason && !editing) return null;
  const hidden = reason ? hiddenNote([reason]) : undefined;
  return (
    <Placed narrow={narrow} note={note} hidden={hidden}>
      {/* The block's own words ("Save your place at {event.title}") fill
          in from its event, which may be one picked, not the page's. */}
      <PageDataProvider
        events={{ kind: "event", event, preview: found.preview }}
      >
        {children(event, hidden)}
      </PageDataProvider>
    </Placed>
  );
}
