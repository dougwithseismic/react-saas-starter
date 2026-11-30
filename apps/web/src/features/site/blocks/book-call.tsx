/*
 * "Book a call", in the reference contact page's language: a whitesmoke card
 * on 8px corners, a Tanker heading, the orange button, and the calendar in a
 * white frame with the contact image's grey edge. The button opens a Cal.com
 * calendar in the page; the booking link is the block's `href` setting. The
 * notes field of the booking is filled with the page the visitor booked from
 * and, on a tool page, the tool's result (BookingContext). With no link set,
 * the button is the contact fallback instead; a mailto: fallback carries the
 * same notes.
 */

import { toast } from "@repo/ui";
import { Link, useRouter, useRouterState } from "@tanstack/react-router";
import { Check, X } from "lucide-react";
import { createContext, useContext, useState } from "react";
import { analytics } from "../../../lib/analytics";
import {
  EText,
  RollLabel,
  useBlockProp,
  useEditing,
  useSite,
} from "../kit/editable";
import type { Field } from "../kit/fields";
import { defineBlock, Kicker } from "../kit/ui";
import { Section } from "./pages/shared";
import "./marketing.css";

/** What the page around the block adds to the booking: a tool's result. */
export const BookingContext = createContext<{
  slug?: string;
  /** Read when the visitor books, so the block needn't re-render as it changes. */
  notes?: () => string;
}>({});

type LinkValue = { label?: string; href?: string };
export type BookCallProps = {
  kicker?: string;
  title?: string;
  text?: string;
  /** A Cal.com booking link, such as https://cal.com/your-team/30min. */
  href?: string;
  button?: string;
  fallback?: LinkValue;
  note?: string;
};

/** The booking notes: the result (if any), then where the visitor came from. */
export function bookingNotes(notes: string | undefined, address: string) {
  return [notes, `Booked from ${address}`].filter(Boolean).join("\n\n");
}

/**
 * The booking page with the notes prefilled. The page frames as it is: Cal's
 * /embed variant stays invisible until Cal's own embed script talks to it, so
 * it would need a third-party script on every page.
 */
export function calUrl(link: string, notes: string) {
  const url = new URL(link);
  url.searchParams.set("notes", notes);
  return url.toString();
}

/** A mailto: fallback gets the notes as its body; other links stay as they are. */
export function fallbackHref(href: string, notes: string) {
  if (!/^mailto:/i.test(href)) return href;
  const joiner = href.includes("?") ? "&" : "?";
  return `${href}${joiner}body=${encodeURIComponent(notes)}`;
}

const isCalendar = (href: string | undefined) =>
  !!href && /^https:\/\/[^/]+\/[^?#]+/i.test(href);

/**
 * On a preview link (PRD 81, part B) nothing is booked or written: the
 * calendar and a mailto: would carry the preview's address, token and all.
 */
function heldOnPreview() {
  toast("This is a preview, so bookings can't be made from it.");
}

function BookCallView({ fallback }: BookCallProps) {
  const editing = useEditing();
  const { preview } = useSite();
  const [href] = useBlockProp<string>("href");
  const booking = useContext(BookingContext);
  const router = useRouter();
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const [open, setOpen] = useState<string | null>(null);
  const calendar = isCalendar(href) ? href : undefined;
  const fallbackTo = fallback?.href || "/contact";

  // Built on click: the address needs the window's origin.
  const notes = () =>
    bookingNotes(
      booking.notes?.(),
      `${window.location.origin}${router.state.location.href}`,
    );
  const opened = () =>
    analytics.track(
      "booking_opened",
      booking.slug ? { slug: booking.slug } : {},
    );

  const buttonClass = "site-btn mk-btn mk-book-btn";
  return (
    <Section className="mk-book-section bg-white">
      <div className="site-wrap">
        <div className="mk-book">
          <div className="mk-book-row">
            <div className="mk-book-text">
              <Kicker path="kicker" />
              <EText
                path="title"
                as="h2"
                multiline
                className="t-h3 mk-book-title"
              />
              <EText
                path="text"
                as="p"
                multiline
                className="t-lg mk-book-lead"
              />
            </div>
            <div className="mk-book-actions">
              {calendar || editing ? (
                <button
                  type="button"
                  className={buttonClass}
                  data-variant="accent"
                  aria-expanded={open !== null}
                  onClick={() => {
                    if (editing || !calendar) return;
                    if (preview) return heldOnPreview();
                    if (open) return setOpen(null);
                    opened();
                    setOpen(calUrl(calendar, notes()));
                  }}
                >
                  <RollLabel path="button" placeholder="Pick a time" />
                </button>
              ) : fallbackTo.startsWith("/") ? (
                // A page on this site: no reload, and none at all on that page.
                fallbackTo !== pathname && (
                  <Link
                    to={fallbackTo}
                    className={buttonClass}
                    data-variant="accent"
                    onClick={opened}
                  >
                    <RollLabel
                      path="fallback.label"
                      placeholder="Write to us"
                    />
                  </Link>
                )
              ) : (
                <a
                  className={buttonClass}
                  data-variant="accent"
                  href={fallbackTo}
                  onClick={(event) => {
                    if (preview) {
                      event.preventDefault();
                      return heldOnPreview();
                    }
                    opened();
                    event.currentTarget.href = fallbackHref(
                      fallbackTo,
                      notes(),
                    );
                  }}
                >
                  <RollLabel path="fallback.label" placeholder="Write to us" />
                </a>
              )}
              <EText
                path="note"
                as="p"
                multiline
                className="t-sm mk-book-note"
              />
              {booking.notes && (
                <p className="t-sm mk-book-note mk-book-carry">
                  <Check aria-hidden size={14} className="mt-[3px] shrink-0" />
                  Your result comes with the request, so the call starts from
                  your numbers.
                </p>
              )}
            </div>
          </div>
          {open && calendar && (
            <div className="mk-book-calendar">
              <div className="mk-book-bar">
                <a
                  href={open}
                  target="_blank"
                  rel="noreferrer"
                  className="t-sm mk-book-link"
                >
                  Open the calendar in a new tab
                </a>
                <button
                  type="button"
                  aria-label="Close the calendar"
                  className="mk-book-close"
                  onClick={() => setOpen(null)}
                >
                  <X aria-hidden size={16} />
                </button>
              </div>
              <iframe
                title="Book a call"
                src={open}
                className="mk-book-frame"
                loading="lazy"
              />
            </div>
          )}
        </div>
      </div>
    </Section>
  );
}

const fields: Field[] = [
  { type: "text", key: "kicker", label: "Label" },
  { type: "text", key: "title", label: "Heading", multiline: true },
  { type: "text", key: "text", label: "Text", multiline: true },
  { type: "href", key: "href", label: "Cal.com booking link" },
  { type: "text", key: "button", label: "Button" },
  { type: "link", key: "fallback", label: "Without a link, this instead" },
  {
    type: "text",
    key: "note",
    label: "Note under the button",
    multiline: true,
  },
];

export const BookCall = defineBlock(BookCallView, {
  label: "Book a call",
  fields,
});
