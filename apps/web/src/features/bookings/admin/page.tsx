/*
 * Admin → Bookings (PRD 153, part A): the bookings still to come (or past
 * and cancelled ones), the booking types people choose from, and the
 * hours and time off their times come from. The tab and the list's upcoming
 * or past are in the URL. The host can cancel a booking here (a paid one
 * is refunded in full). The read-only demo sees it all, with real bookers'
 * names as initials and their emails masked (the server does that), and
 * changes nothing. Part B2: packages of sessions and their buyers, and a
 * booking paid with one says so.
 */
import {
  type AdminBooking,
  type BookingStatus,
  bookingClock,
  bookingDayWords,
  bookingPageSlugs,
  bookingZoneWords,
  formatPrice,
  isReadOnly,
} from "@repo/contracts";
import {
  Badge,
  Button,
  ConfirmAction,
  Segmented,
  SegmentedItem,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { CalendarClock, Paintbrush } from "lucide-react";
import { Loading, QueryError } from "../../../components/query-state";
import { EmptyRow, ListToolbar } from "../../admin/list";
import { pagesOptions } from "../../admin/queries";
import { sessionOptions } from "../../auth/queries";
import {
  adminBookingPackagesKey,
  adminBookingsListKey,
  adminBookingsOptions,
  adminBookingTypesKey,
  hostCancelBooking,
} from "../queries";
import { BookingHours } from "./hours";
import { BookingPackages } from "./packages";
import { BookingTypes } from "./types";

const statusLabels: Record<BookingStatus, string> = {
  held: "Paying",
  confirmed: "Confirmed",
  cancelled: "Cancelled",
  expired: "Not paid",
};
/** Why it's cancelled, as the host reads it. */
const cancelLabels: Record<string, string> = {
  booker: "By the booker",
  host: "By you",
  refunded: "Its payment was refunded",
  taken: "Taken while they paid",
};
const statusVariants = {
  held: "warning",
  confirmed: "success",
  cancelled: "neutral",
  expired: "neutral",
} as const;

function CancelButton({ booking }: { booking: AdminBooking }) {
  const client = useQueryClient();
  const cancel = useMutation({
    mutationFn: () => hostCancelBooking(booking.id, ""),
    onSuccess: () => {
      toast.success(
        booking.price > 0
          ? "Cancelled and refunded. The booker has been emailed."
          : booking.creditId
            ? "Cancelled, and the session went back to their package. The booker has been emailed."
            : "Cancelled. The booker has been emailed.",
      );
      void client.invalidateQueries({ queryKey: adminBookingsListKey });
      void client.invalidateQueries({ queryKey: adminBookingTypesKey });
      void client.invalidateQueries({ queryKey: adminBookingPackagesKey });
    },
    onError: (failure) => toast.error(`Not cancelled: ${failure.message}`),
  });
  return (
    <ConfirmAction
      size="sm"
      title="Cancel this booking?"
      description={
        booking.price > 0
          ? "The booker gets their money back in full and an email saying you cancelled. The time opens to others."
          : booking.creditId
            ? "The session goes back to their package (unless its order was refunded), and they get an email saying you cancelled. The time opens to others."
            : "The booker gets an email saying you cancelled. The time opens to others."
      }
      confirmLabel="Cancel the booking"
      disabled={cancel.isPending}
      onConfirm={() => cancel.mutate()}
    >
      Cancel
    </ConfirmAction>
  );
}

function BookingsList({
  when,
  readOnly,
}: {
  when: "upcoming" | "past";
  readOnly: boolean;
}) {
  const navigate = useNavigate({ from: "/admin/bookings" });
  const query = useQuery(adminBookingsOptions(when));
  const data = query.data;
  return (
    <>
      <div className="flex items-center gap-2.5 overflow-x-auto px-5 pt-4 pb-1">
        <Segmented
          type="single"
          aria-label="Show"
          className="w-auto min-w-max"
          value={when}
          onValueChange={(value) =>
            value &&
            void navigate({
              search: (prev) => ({
                ...prev,
                when: value === "past" ? "past" : undefined,
              }),
            })
          }
        >
          <SegmentedItem value="upcoming" className="px-2.5">
            Upcoming
          </SegmentedItem>
          <SegmentedItem value="past" className="px-2.5">
            Past and cancelled
          </SegmentedItem>
        </Segmented>
        {data && (
          <span className="text-(--fr-text-muted) text-[11px]">
            Times in {bookingZoneWords(data.hostTimeZone)} time
          </span>
        )}
      </div>
      {query.isError ? (
        <div className="p-5">
          <QueryError error={query.error} retry={() => query.refetch()} />
        </div>
      ) : !data ? (
        <div className="p-5">
          <Loading />
        </div>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>When</TableHead>
              <TableHead>Booker</TableHead>
              <TableHead className="max-md:hidden">Status</TableHead>
              <TableHead className="text-right max-sm:hidden">Price</TableHead>
              <TableHead className="w-0">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.bookings.length === 0 ? (
              <EmptyRow columns={5}>
                {when === "upcoming"
                  ? "No bookings to come. They show here as people book."
                  : "No past or cancelled bookings yet."}
              </EmptyRow>
            ) : (
              data.bookings.map((row) => {
                const live =
                  (row.status === "confirmed" || row.status === "held") &&
                  new Date(row.startsAt).getTime() > Date.now();
                return (
                  <TableRow key={row.id}>
                    <TableCell className="max-w-0 w-[38%]">
                      <span className="grid min-w-0 gap-0.5">
                        <span className="truncate text-foreground tabular-nums">
                          {bookingDayWords(row.startsAt, data.hostTimeZone)},{" "}
                          {bookingClock(row.startsAt, data.hostTimeZone)} to{" "}
                          {bookingClock(row.endsAt, data.hostTimeZone)}
                        </span>
                        <span className="truncate text-(--fr-text-muted) text-[11px]">
                          {row.title}
                          {row.orderNumber !== null &&
                            ` · Order #${row.orderNumber}`}
                          {row.packageTitle && ` · ${row.packageTitle}`}
                        </span>
                      </span>
                    </TableCell>
                    <TableCell className="max-w-0">
                      <span className="grid min-w-0 gap-0.5">
                        <span className="truncate text-foreground">
                          {row.name}
                        </span>
                        <span className="truncate text-(--fr-text-muted) text-[11px]">
                          {row.email}
                        </span>
                        {row.note && (
                          <span
                            className="truncate text-(--fr-text-muted) text-[11px]"
                            title={row.note}
                          >
                            “{row.note}”
                          </span>
                        )}
                      </span>
                    </TableCell>
                    <TableCell className="max-md:hidden">
                      <span className="grid justify-items-start gap-0.5">
                        <Badge variant={statusVariants[row.status]}>
                          {statusLabels[row.status]}
                        </Badge>
                        {row.status === "cancelled" && row.cancelReason && (
                          <span className="text-(--fr-text-muted) text-[11px]">
                            {cancelLabels[row.cancelReason] ?? row.cancelReason}
                            {row.creditBack && ", session given back"}
                          </span>
                        )}
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums max-sm:hidden">
                      {row.price > 0
                        ? formatPrice(row.price, data.currency)
                        : row.creditId
                          ? "Package"
                          : "Free"}
                    </TableCell>
                    <TableCell className="text-right">
                      {live && !readOnly && row.status === "confirmed" && (
                        <CancelButton booking={row} />
                      )}
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      )}
    </>
  );
}

export default function AdminBookingsPage() {
  const search = useSearch({ from: "/admin/bookings" });
  const navigate = useNavigate({ from: "/admin/bookings" });
  const session = useQuery(sessionOptions);
  const pages = useQuery(pagesOptions);
  const designPage = pages.data?.pages.find(
    (page) => page.slug === bookingPageSlugs.type,
  );
  const readOnly = isReadOnly(session.data?.user.role);
  const tab = search.tab ?? "bookings";
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar title="Bookings">
        <Segmented
          type="single"
          aria-label="Bookings"
          className="w-auto min-w-max"
          value={tab}
          onValueChange={(value) =>
            value &&
            void navigate({
              search: {
                tab:
                  value === "types" || value === "packages" || value === "hours"
                    ? value
                    : undefined,
              },
            })
          }
        >
          <SegmentedItem value="bookings" className="px-2.5">
            <CalendarClock aria-hidden="true" />
            Bookings
          </SegmentedItem>
          <SegmentedItem value="types" className="px-2.5">
            Types
          </SegmentedItem>
          <SegmentedItem value="packages" className="px-2.5">
            Packages
          </SegmentedItem>
          <SegmentedItem value="hours" className="px-2.5">
            Hours
          </SegmentedItem>
        </Segmented>
        {designPage && (
          <Button asChild variant="secondary" className="shrink-0">
            <Link
              to="/admin/pages/$pageId/edit"
              params={{ pageId: designPage.id }}
            >
              <Paintbrush />
              <span className="max-md:sr-only">Design page</span>
            </Link>
          </Button>
        )}
      </ListToolbar>
      {/* The read-only demo has the admin shell's banner over every page,
          so no notice of its own here. */}
      <div className="min-h-0 flex-1 overflow-auto">
        {tab === "types" ? (
          <BookingTypes readOnly={readOnly} />
        ) : tab === "packages" ? (
          <BookingPackages readOnly={readOnly} packageId={search.package} />
        ) : tab === "hours" ? (
          <BookingHours readOnly={readOnly} />
        ) : (
          <BookingsList
            when={search.when === "past" ? "past" : "upcoming"}
            readOnly={readOnly}
          />
        )}
      </div>
    </div>
  );
}
