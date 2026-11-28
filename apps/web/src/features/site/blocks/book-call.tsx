/*
 * "Book a call": a deep teal card whose button opens a Cal.com calendar in
 * the page. The booking link is the block's `href` setting. The notes field
 * of the booking is filled with the page the visitor booked from and, on a
 * tool page, the tool's result (BookingContext). With no link set, the button
 * is the contact fallback instead; a mailto: fallback carries the same notes.
 */

import { Link, useRouter, useRouterState } from "@tanstack/react-router";
import { Check, X } from "lucide-react";
import { createContext, useContext, useState } from "react";
import { analytics } from "../../../lib/analytics";
import { EText, useBlockProp, useEditing } from "../kit/editable";
import type { Field } from "../kit/fields";
import { ButtonArrow } from "../kit/glyph";
import { defineBlock, Kicker } from "../kit/ui";
import { cx, Section, WRAP } from "./pages/shared";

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

function BookCallView({ fallback }: BookCallProps) {
  const editing = useEditing();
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

  const buttonClass =
    "site-btn t-btn @max-[810px]/page:w-full @max-[810px]/page:justify-center";
  return (
    <Section className="bg-white">
      <div
        className={cx(
          WRAP,
          "pb-[132px] @max-[1280px]/page:pb-24 @max-[810px]/page:pb-16",
        )}
      >
        <div
          style={{ background: "var(--deep)", color: "#fff" }}
          className="rounded-[4px] p-12 @max-[1280px]/page:p-9 @max-[810px]/page:px-[22px] @max-[810px]/page:py-7"
        >
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-10 @max-[810px]/page:grid-cols-1 @max-[810px]/page:gap-7">
            <div className="flex max-w-[720px] flex-col gap-5">
              <Kicker path="kicker" tone="light" />
              <EText path="title" as="h2" multiline className="t-h2" />
              <EText
                path="text"
                as="p"
                multiline
                className="t-lg"
                style={{ color: "#ffffffb3" }}
              />
            </div>
            <div className="flex flex-col items-end gap-3 @max-[810px]/page:items-stretch">
              {calendar || editing ? (
                <button
                  type="button"
                  className={buttonClass}
                  data-variant="light"
                  aria-expanded={open !== null}
                  onClick={() => {
                    if (editing || !calendar) return;
                    if (open) return setOpen(null);
                    opened();
                    setOpen(calUrl(calendar, notes()));
                  }}
                >
                  <EText path="button" placeholder="Pick a time" />
                  <ButtonArrow />
                </button>
              ) : fallbackTo.startsWith("/") ? (
                // A page on this site: no reload, and none at all on that page.
                fallbackTo !== pathname && (
                  <Link
                    to={fallbackTo}
                    className={buttonClass}
                    data-variant="light"
                    onClick={opened}
                  >
                    <EText path="fallback.label" placeholder="Write to us" />
                    <ButtonArrow />
                  </Link>
                )
              ) : (
                <a
                  className={buttonClass}
                  data-variant="light"
                  href={fallbackTo}
                  onClick={(event) => {
                    opened();
                    event.currentTarget.href = fallbackHref(
                      fallbackTo,
                      notes(),
                    );
                  }}
                >
                  <EText path="fallback.label" placeholder="Write to us" />
                  <ButtonArrow />
                </a>
              )}
              <EText
                path="note"
                as="p"
                multiline
                className="t-sm max-w-[300px] text-right @max-[810px]/page:max-w-none @max-[810px]/page:text-left"
                style={{ color: "#ffffff80" }}
              />
              {booking.notes && (
                <p
                  className="t-sm flex max-w-[300px] items-start gap-2 text-right @max-[810px]/page:max-w-none @max-[810px]/page:text-left"
                  style={{ color: "#ffffffb3" }}
                >
                  <Check aria-hidden size={14} className="mt-[3px] shrink-0" />
                  Your result comes with the request, so the call starts from
                  your numbers.
                </p>
              )}
            </div>
          </div>
          {open && calendar && (
            <div className="mt-10 @max-[810px]/page:mt-7">
              <div className="flex items-center justify-between gap-4 pb-3">
                <a
                  href={open}
                  target="_blank"
                  rel="noreferrer"
                  className="t-sm underline underline-offset-2"
                  style={{ color: "#ffffffb3" }}
                >
                  Open the calendar in a new tab
                </a>
                <button
                  type="button"
                  aria-label="Close the calendar"
                  className="grid size-9 place-items-center rounded-full"
                  style={{
                    color: "#fff",
                    boxShadow: "inset 0 0 0 1px #ffffff33",
                  }}
                  onClick={() => setOpen(null)}
                >
                  <X aria-hidden size={16} />
                </button>
              </div>
              <iframe
                title="Book a call"
                src={open}
                className="block h-[720px] w-full rounded-[2px] border-0 bg-white @max-[810px]/page:h-[640px]"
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
