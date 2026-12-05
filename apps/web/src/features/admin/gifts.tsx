/*
 * Admin → Gifts (PRD 121): gift memberships sold, with how many were
 * redeemed, are still waiting, and were refunded; each gift's buyer,
 * recipient and where its term went.
 */
import { type AdminGift, giftTitle } from "@repo/contracts";
import {
  Badge,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { QueryError } from "../../components/query-state";
import { formatDate, formatMoney } from "../billing/copy";
import { adminGiftsOptions } from "../gifts/queries";
import { EmptyRow, ListToolbar, Pager } from "./list";

function GiftState({ gift }: { gift: AdminGift }) {
  if (gift.status === "refunded")
    return <Badge variant="neutral">Refunded</Badge>;
  if (gift.redeemedAt) return <Badge variant="tint">Redeemed</Badge>;
  return (
    <Badge variant="warning">
      {gift.sentAt || new Date(gift.sendAt) <= new Date()
        ? "Waiting"
        : `Sends ${formatDate(gift.sendAt)}`}
    </Badge>
  );
}

export default function AdminGiftsPage() {
  const search = useSearch({ from: "/admin/gifts" });
  const navigate = useNavigate({ from: "/admin/gifts" });
  const list = useQuery(
    adminGiftsOptions({ q: search.q, page: search.page ?? 1 }),
  );
  const counts = list.data?.counts;
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <ListToolbar
        title="Gifts"
        total={list.data?.total}
        search={search.q}
        searchLabel="Search by email or plan"
        onSearch={(q) =>
          void navigate({
            search: (prev) => ({ ...prev, q: q || undefined, page: undefined }),
          })
        }
      />
      {counts && (
        <dl
          className="grid grid-cols-2 gap-px border-b bg-border sm:grid-cols-4"
          aria-label="Gifts in all"
        >
          {(
            [
              ["Sold", counts.sold],
              ["Redeemed", counts.redeemed],
              ["Not redeemed", counts.unredeemed],
              ["Refunded", counts.refunded],
            ] as const
          ).map(([label, value]) => (
            <div key={label} className="bg-background px-5 py-3">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="text-lg font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="min-h-0 flex-1 overflow-auto">
        {list.isError ? (
          <div className="p-5">
            <QueryError error={list.error} retry={() => list.refetch()} />
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>To</TableHead>
                <TableHead>Gift</TableHead>
                <TableHead>State</TableHead>
                <TableHead className="max-md:hidden">Paid</TableHead>
                <TableHead className="max-md:hidden">From</TableHead>
                <TableHead className="max-lg:hidden">Workspace</TableHead>
                <TableHead className="max-lg:hidden">Ends</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.data?.gifts.length === 0 && (
                <EmptyRow columns={7}>
                  {search.q
                    ? "No gifts match."
                    : "No gifts sold yet. Gifts are bought from /gift once Stripe is set up."}
                </EmptyRow>
              )}
              {list.data?.gifts.map((gift) => (
                <TableRow key={gift.id}>
                  <TableCell>{gift.recipientEmail}</TableCell>
                  <TableCell>{giftTitle(gift.plan, gift.months)}</TableCell>
                  <TableCell>
                    <GiftState gift={gift} />
                  </TableCell>
                  <TableCell className="max-md:hidden tabular-nums">
                    {gift.amount !== null && gift.currency
                      ? formatMoney(gift.amount, gift.currency)
                      : "—"}
                    {gift.paidAt && (
                      <span className="block text-xs text-muted-foreground">
                        {formatDate(gift.paidAt)}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="max-md:hidden">
                    {gift.buyerEmail ?? "—"}
                  </TableCell>
                  <TableCell className="max-lg:hidden">
                    {gift.workspace?.name ?? "—"}
                  </TableCell>
                  <TableCell className="max-lg:hidden">
                    {gift.endsAt ? formatDate(gift.endsAt) : "—"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
      {list.data && (
        <Pager
          page={list.data.page}
          pageSize={list.data.pageSize}
          total={list.data.total}
          onPage={(page) =>
            void navigate({ search: (prev) => ({ ...prev, page }) })
          }
        />
      )}
    </div>
  );
}
