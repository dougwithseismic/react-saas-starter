/*
 * A booking type's page in pieces (PRD 156, part D), for Insert → Booking:
 *
 * - Times: the open times and the form to book one, as /book/<slug> has
 *   always drawn them (the same component, booking path, rate limit and
 *   holds), with the type's length, price and description beside them
 *   unless the page's own layers show those. `{booking.book}` jumps to it.
 * - Host: the host's photo (or initials) and name, linked to their profile
 *   where it's public.
 *
 * Each shows the page's type: the Booking type page's, or the one the
 * editor previews there; anywhere else the editor shows the sample with a
 * note, and the site nothing. In the editor the times are made up and the
 * form books nothing.
 */
import type { UserComponent } from "@craftjs/core";
import {
  type bookingPieceBlockNames,
  bookingTimesAnchor,
  type BookingHost as Host,
  hiddenNote,
  type SiteBooking,
} from "@repo/contracts";
import { type ReactNode, useMemo } from "react";
import { EventNote, HostList } from "../../events/blocks/shared";
import { SiteLink, useEditing } from "../../site/kit/editable";
import { usePageData } from "../../site/kit/page-data";
import { PiecePlaced } from "../../site/kit/piece-placed";
import { defineBlock } from "../../site/kit/ui";
import { TypeTimes } from "../book-page";
import { sampleBooking, sampleTimes } from "./sample";

/** The type a booking block shows, and what the editor says about it. */
function usePieceBooking(): { booking: SiteBooking | null; note: ReactNode } {
  const editing = useEditing();
  const own = usePageData()?.booking ?? null;
  if (own)
    return {
      booking: own,
      note:
        editing && own.preview ? (
          <EventNote warn>
            {own.type.title} is hidden: visitors can't open its page or book it.
          </EventNote>
        ) : null,
    };
  if (!editing) return { booking: null, note: null };
  return {
    booking: sampleBooking,
    note: (
      <EventNote>
        This shows a sample booking type. Put it on the Booking type page to
        show each type there.
      </EventNote>
    ),
  };
}

/* Times ------------------------------------------------------------------- */

export type BookingTimesProps = {
  /** The length, price and description beside the times. */
  about?: boolean;
};

function BookingTimesView({ about = true }: BookingTimesProps) {
  const editing = useEditing();
  const { booking, note } = usePieceBooking();
  // Made-up times in the editor, and wherever the sample type is drawn (a
  // design's preview): never a real booking page's request.
  const made = editing || booking === sampleBooking;
  const sample = useMemo(
    () => (made && booking ? sampleTimes(booking) : undefined),
    [made, booking],
  );
  if (!booking) return null;
  return (
    <PiecePlaced id={bookingTimesAnchor} className="bk-piece" note={note}>
      <TypeTimes slug={booking.type.slug} about={about} sample={sample} />
    </PiecePlaced>
  );
}

export const BookingTimes = defineBlock(BookingTimesView, {
  label: "Times",
  fields: [
    {
      type: "toggle",
      key: "about",
      label: "Length, price and description",
      fallback: true,
    },
  ],
});

/* Host -------------------------------------------------------------------- */

function HostCard({ host }: { host: Host }) {
  const list = (
    <HostList
      hosts={[
        {
          name: host.name,
          line: "",
          photo: host.photo ? { src: host.photo, alt: host.name } : null,
        },
      ]}
    />
  );
  return host.href ? <SiteLink href={host.href}>{list}</SiteLink> : list;
}

function BookingHostView() {
  const editing = useEditing();
  const { booking, note } = usePieceBooking();
  if (!booking) return null;
  const host = booking.host;
  if (!host && !editing) return null;
  const hidden = host ? undefined : hiddenNote(["has no host"], "booking");
  return (
    <PiecePlaced narrow className="bk-piece" note={note} hidden={hidden}>
      {host ? (
        <HostCard host={host} />
      ) : (
        <p className="t-sm bk-muted">
          {hidden} The host is the account with the notify address in Admin →
          Bookings → Hours.
        </p>
      )}
    </PiecePlaced>
  );
}

export const BookingHost = defineBlock(BookingHostView, {
  label: "Host",
  fields: [],
});

export const bookingBlocks: Record<
  (typeof bookingPieceBlockNames)[number],
  UserComponent<never>
> = {
  BookingTimes: BookingTimes as UserComponent<never>,
  BookingHost: BookingHost as UserComponent<never>,
};
