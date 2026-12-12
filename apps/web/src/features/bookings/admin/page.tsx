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
  createDataTableColumnHelper,
  DataTable,
  EmptyState,
  Segmented,
  SegmentedItem,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { CalendarClock, Paintbrush } from "lucide-react";
import { useMemo } from "react";
import { QueryError } from "../../../components/query-state";
import { ListToolbar } from "../../admin/list";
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

const bookingCol = createDataTableColumnHelper<AdminBooking>();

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
  const hostTimeZone = data?.hostTimeZone ?? "UTC";
  const currency = data?.currency ?? "gbp";

  const columns = useMemo(
    () => [
      bookingCol.accessor("startsAt", {
        header: "When",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <span className="grid min-w-0 max-w-80 gap-0.5">
              <span className="truncate font-[550] text-foreground tabular-nums">
                {bookingDayWords(item.startsAt, hostTimeZone)},{" "}
                {bookingClock(item.startsAt, hostTimeZone)} to{" "}
                {bookingClock(item.endsAt, hostTimeZone)}
              </span>
              <span className="truncate text-(--fr-text-muted) text-[11px]">
                {item.title}
                {item.orderNumber !== null && ` · Order #${item.orderNumber}`}
                {item.packageTitle && ` · ${item.packageTitle}`}
              </span>
            </span>
          );
        },
      }),
      bookingCol.accessor("name", {
        header: "Booker",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <span className="grid min-w-0 max-w-64 gap-0.5">
              <span className="truncate text-foreground">{item.name}</span>
              <span className="truncate text-(--fr-text-muted) text-[11px]">
                {item.email}
              </span>
              {item.note && (
                <span
                  className="truncate text-(--fr-text-muted) text-[11px]"
                  title={item.note}
                >
                  “{item.note}”
                </span>
              )}
            </span>
          );
        },
      }),
      bookingCol.accessor("status", {
        header: "Status",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <span className="grid justify-items-start gap-0.5">
              <Badge variant={statusVariants[item.status]}>
                {statusLabels[item.status]}
              </Badge>
              {item.status === "cancelled" && item.cancelReason && (
                <span className="text-(--fr-text-muted) text-[11px]">
                  {cancelLabels[item.cancelReason] ?? item.cancelReason}
                  {item.creditBack && ", session given back"}
                </span>
              )}
            </span>
          );
        },
      }),
      bookingCol.accessor("price", {
        header: "Price",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <span className="block whitespace-nowrap text-right tabular-nums">
              {item.price > 0
                ? formatPrice(item.price, currency)
                : item.creditId
                  ? "Package"
                  : "Free"}
            </span>
          );
        },
      }),
      bookingCol.display({
        id: "actions",
        enableSorting: false,
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => {
          const item = row.original;
          const live =
            (item.status === "confirmed" || item.status === "held") &&
            new Date(item.startsAt).getTime() > Date.now();
          return (
            <div className="flex justify-end">
              {live && !readOnly && item.status === "confirmed" && (
                <CancelButton booking={item} />
              )}
            </div>
          );
        },
      }),
    ],
    [hostTimeZone, currency, readOnly],
  );

  return (
    <div className="p-5 max-sm:p-3">
      {query.isError ? (
        <QueryError error={query.error} retry={() => query.refetch()} />
      ) : (
        <DataTable
          data={data?.bookings ?? []}
          columns={columns}
          getRowId={(row) => row.id}
          ariaLabel="Bookings"
          pageSize={10}
          hideFooterWhenSinglePage
          loading={query.isPending}
          searchPlaceholder="Search bookings…"
          searchLabel="Search bookings"
          globalFilterFn={(row, q) =>
            row.name.toLowerCase().includes(q) ||
            row.email.toLowerCase().includes(q) ||
            row.title.toLowerCase().includes(q) ||
            (row.note ?? "").toLowerCase().includes(q)
          }
          toolbar={
            <div className="flex flex-wrap items-center gap-2.5">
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
          }
          emptyState={
            <EmptyState
              icon={<CalendarClock className="size-5" />}
              title={
                when === "upcoming"
                  ? "No bookings to come."
                  : "No past or cancelled bookings yet."
              }
              description={
                when === "upcoming"
                  ? "They show here as people book."
                  : undefined
              }
            />
          }
        />
      )}
    </div>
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
