/*
 * Previewing the Booking type page (PRD 156, part D): which booking type
 * the page editor draws it with, in a bar over the canvas, as the store's
 * pages are (store-preview.tsx). The open types are listed, hidden ones
 * too for an admin, with a made-up one to design with. Nothing is saved: the choice is the
 * address's `?type=`, so a link opens the page with the same one.
 */
import {
  type BookingPagePreview,
  bookingFieldValue,
  bookingPageSlugs,
  bookTypePath,
  type Page,
  type SiteBooking,
} from "@repo/contracts";
import { Tooltip } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { CalendarClock, Pencil, RotateCw } from "lucide-react";
import { sampleBooking } from "../bookings/blocks/sample";
import { bookingPagePreviewOptions } from "../bookings/queries";
import { linkClass, PreviewingBar, sampleChoice } from "./previewing-bar";
import { patchEditorSearch } from "./search";

function usePreview(on: boolean) {
  const chosen = useSearch({
    strict: false,
    select: (search: { type?: string }) => search.type,
  });
  const made = chosen === sampleChoice;
  // The list, to choose from, with the made-up one too.
  const preview = useQuery({
    ...bookingPagePreviewOptions(made ? undefined : chosen),
    enabled: on,
  });
  // The chosen one, else the made-up one (when chosen, or with none to
  // show: no types yet, the demo viewer).
  const shown = (!made && preview.data?.shown) || null;
  return { preview, shown };
}

/**
 * What the editor's canvas gets as the Booking type page's type: the one
 * chosen, else the made-up one; nothing on any other page.
 */
export function useBookingPreview(page: Page): SiteBooking | undefined {
  const on = page.slug === bookingPageSlugs.type;
  const { shown } = usePreview(on);
  return on ? (shown ?? sampleBooking) : undefined;
}

type Item = BookingPagePreview["items"][number];

/**
 * The bar over the Booking type page's canvas: which type fills its fields
 * in, to change it, and links to its page and to edit it.
 */
export function BookingPreviewBar() {
  const navigate = useNavigate();
  const { preview, shown } = usePreview(true);
  const items = preview.data?.items ?? [];
  const booking = shown ?? sampleBooking;
  // The types didn't load: the canvas keeps the sample, and the bar says
  // so, with a way to try again.
  const failed = preview.isError && !shown;
  const facts = [
    bookingFieldValue(booking, "length"),
    bookingFieldValue(booking, "price"),
  ].join(" · ");
  const choice = (item: Item) => ({
    value: item.slug,
    title: item.title,
    detail: item.status === "hidden" ? "Hidden" : "",
  });
  return (
    <PreviewingBar
      source="booking"
      value={shown ? booking.type.slug : sampleChoice}
      label={shown ? booking.type.title : "Sample booking type"}
      detail={
        shown
          ? `${facts}${shown.preview ? " · Hidden" : ""}`
          : failed
            ? "Couldn't load your booking types"
            : `${facts} · made up, to design with`
      }
      icon={<CalendarClock aria-hidden className="size-4" />}
      tooltip="The booking type this page is filled in with: blue words on the canvas come from it. Nothing is saved."
      noun="booking types"
      groups={[
        {
          choices: [
            {
              value: sampleChoice,
              title: "Sample booking type",
              detail: "Made up, to design with",
            },
          ],
        },
        {
          heading: "Open to book",
          choices: items.filter((item) => item.status === "active").map(choice),
        },
        {
          heading: "Hidden",
          choices: items.filter((item) => item.status !== "active").map(choice),
        },
      ]}
      footer={
        failed
          ? "Couldn't load your booking types. Try again from the bar."
          : preview.isSuccess && items.length === 0
            ? "No booking types yet: add one in Admin → Bookings → Types."
            : undefined
      }
      onChoose={(next) => patchEditorSearch(navigate, { type: next })}
      open={
        shown && !shown.preview
          ? {
              href: bookTypePath(shown.type.slug),
              label: "Open this type's page",
            }
          : undefined
      }
      edit={
        failed ? (
          <Tooltip content="Try loading your booking types again" side="bottom">
            <button
              type="button"
              aria-label="Try loading your booking types again"
              className={linkClass}
              onClick={() => preview.refetch()}
            >
              <RotateCw aria-hidden className="size-3.5" />
            </button>
          </Tooltip>
        ) : shown ? (
          <Tooltip content="Edit the booking types" side="bottom">
            <Link
              to="/admin/bookings"
              search={{ tab: "types" }}
              target="_blank"
              aria-label="Edit the booking types"
              className={linkClass}
            >
              <Pencil aria-hidden className="size-3.5" />
            </Link>
          </Tooltip>
        ) : undefined
      }
    />
  );
}
