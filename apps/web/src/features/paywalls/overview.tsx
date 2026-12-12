/*
 * Admin → Paywalls (PRD 94, part B): what's locked and what it earns, in
 * one place. Every lock the site has (pages and folders with their rules,
 * Locked sections on pages, locked answers) with its lead-ins (free reads,
 * early access); the free reads a month, set here, with this month's real
 * use; and what paywalls earned in the last 30 days from their own events
 * (shows, clicks, subscriptions and new monthly revenue), by paywall and by
 * page. Nothing is estimated: an empty table says nothing happened yet.
 */
import {
  isReadOnly,
  meterLimits,
  meterResetWords,
  type PaywallOverview,
  pagePath,
  siteTimeLabel,
} from "@repo/contracts";
import {
  Badge,
  Button,
  createDataTableColumnHelper,
  DataTable,
  Input,
  toast,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useEffect, useId, useMemo, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { ListToolbar, Tile } from "../admin/list";
import { sessionOptions } from "../auth/queries";
import { count } from "../experiments/queries";
import { accessWords } from "./access";
import { leadInWords } from "./lead-ins";
import { paywallOverviewOptions, useSetMeter } from "./queries";
import { mrrText } from "./results";

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="border-border border-t">
      <div className="flex flex-wrap items-baseline gap-2.5 px-5 py-2.5">
        <h2 className="font-[550] text-foreground">{title}</h2>
        {hint && <span className="text-(--fr-text-muted)">{hint}</span>}
      </div>
      {children}
    </section>
  );
}

/** "Free reads count · Open to everyone from …", or nothing. */
function LeadIns({
  access,
  zone,
}: {
  access: { meter?: boolean; opensAt?: string | null } | null;
  zone: string;
}) {
  const words = leadInWords(access, zone);
  if (!words.length) return <span className="text-(--fr-text-muted)">—</span>;
  return <span>{words.join(" · ")}</span>;
}

/** The free reads a month: how many, and this month's real use. */
function FreeReads({ data }: { data: PaywallOverview }) {
  const id = useId();
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const save = useSetMeter();
  const { meter } = data;
  const [value, setValue] = useState(String(meter.reads));
  useEffect(() => setValue(String(meter.reads)), [meter.reads]);
  const reads = Number(value);
  const valid =
    value.trim() !== "" &&
    Number.isInteger(reads) &&
    reads >= meterLimits.reads.min &&
    reads <= meterLimits.reads.max;
  return (
    <Section
      title="Free reads"
      hint={`Counted per account, or per browser for visitors not signed in. Months start on the 1st in ${meter.timeZone}.`}
    >
      <div data-find="meter.reads" className="grid gap-4 px-5 pb-5">
        <form
          className="flex flex-wrap items-end gap-2.5"
          onSubmit={(event) => {
            event.preventDefault();
            if (!valid) return;
            save.mutate(
              { reads },
              {
                onSuccess: (saved) =>
                  toast.success(
                    saved.reads === 0
                      ? "Free reads are off"
                      : `Visitors get ${saved.reads} free ${saved.reads === 1 ? "read" : "reads"} a month`,
                  ),
                onError: (error) => toast.error(error.message),
              },
            );
          }}
        >
          <label htmlFor={id} className="grid gap-1">
            <span className="text-label">Free reads a month</span>
            <Input
              id={id}
              type="number"
              inputMode="numeric"
              min={meterLimits.reads.min}
              max={meterLimits.reads.max}
              value={value}
              disabled={readOnly}
              className="w-28 tabular-nums"
              onChange={(event) => setValue(event.target.value)}
            />
          </label>
          <Button
            type="submit"
            size="sm"
            disabled={readOnly || !valid || reads === meter.reads}
            loading={save.isPending}
          >
            Save
          </Button>
          <span className="pb-1.5 text-(--fr-text-muted)">
            {valid
              ? reads === 0
                ? "0 turns free reads off: locked pages open only by their rule."
                : `On the ${count(meter.locks)} ${meter.locks === 1 ? "lock" : "locks"} that allow them.`
              : `Choose ${meterLimits.reads.min} to ${meterLimits.reads.max}.`}
          </span>
        </form>
        <div className="grid grid-cols-3 gap-2.5 max-md:grid-cols-1">
          <Tile
            label="Locks with free reads"
            value={count(meter.locks)}
            hint="Published pages, folders and answers"
          />
          <Tile
            label="Free reads this month"
            value={count(meter.used)}
            hint={`Since 1 ${monthName(meter.month)}`}
          />
          <Tile
            label="Readers"
            value={count(meter.readers)}
            hint={`Resets on ${meterResetWords(meter.resets, meter.timeZone)}`}
          />
        </div>
        {meter.locks === 0 && meter.reads > 0 && (
          <p className="text-(--fr-text-muted)">
            No lock allows free reads yet. Turn them on in a page's Access
            settings, or an answer's.
          </p>
        )}
      </div>
    </Section>
  );
}

const monthName = (month: string) =>
  new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" }).format(
    new Date(`${month}-01T12:00:00Z`),
  );

type LockRow = {
  id: string;
  sortLabel: string;
  who: string;
  leadIns: ReactNode;
  renderLocked: ReactNode;
};

const lockCol = createDataTableColumnHelper<LockRow>();
const lockColumns = [
  lockCol.accessor("sortLabel", {
    header: "Locked",
    cell: ({ row }) => (
      <span className="whitespace-normal text-foreground wrap-anywhere">
        {row.original.renderLocked}
      </span>
    ),
  }),
  lockCol.accessor("who", {
    header: "Who can see it",
    cell: (info) => (
      <span className="whitespace-normal">{info.getValue()}</span>
    ),
  }),
  lockCol.display({
    id: "leadIns",
    header: "Lead-ins",
    cell: ({ row }) => row.original.leadIns,
  }),
];

function Locks({ data }: { data: PaywallOverview }) {
  const zone = data.meter.timeZone;
  const rows = useMemo<LockRow[]>(() => {
    const pages = data.pages.filter((page) => page.access?.rule);
    return [
      ...data.folders.map((folder) => ({
        id: `folder-${folder.folder}`,
        sortLabel: `${pagePath(folder.folder)}/`,
        who: accessWords(folder.access),
        leadIns: <LeadIns access={folder.access} zone={zone} />,
        renderLocked: (
          <>
            {pagePath(folder.folder)}/ <Badge variant="neutral">Folder</Badge>
          </>
        ),
      })),
      ...pages.map((page) => ({
        id: `page-${page.id}`,
        sortLabel: page.title || pagePath(page.slug),
        who: accessWords(page.access),
        leadIns: <LeadIns access={page.access} zone={zone} />,
        renderLocked: (
          <>
            <Link
              to="/admin/pages/$pageId/edit"
              params={{ pageId: page.id }}
              className="underline-offset-2 hover:underline"
            >
              {page.title || pagePath(page.slug)}
            </Link>
            {page.from === "folder" && (
              <span className="text-(--fr-text-muted)">
                {" "}
                from {pagePath(page.folder ?? "")}/
              </span>
            )}
            {page.status === "draft" && (
              <span className="text-(--fr-text-muted)"> · draft</span>
            )}
          </>
        ),
      })),
      ...data.sections.map((page) => ({
        id: `sections-${page.pageId}`,
        sortLabel: page.title || pagePath(page.slug),
        who:
          [...new Set(page.blocks.map((block) => block.rule))].join("; ") +
          (page.blocks.some((block) => block.hides)
            ? " (hidden from others)"
            : ""),
        leadIns: (
          <LeadIns
            access={{
              opensAt:
                page.blocks
                  .map((block) => block.opensAt)
                  .filter((at): at is string => !!at)
                  .sort()[0] ?? null,
            }}
            zone={zone}
          />
        ),
        renderLocked: (
          <>
            <Link
              to="/admin/pages/$pageId/edit"
              params={{ pageId: page.pageId }}
              className="underline-offset-2 hover:underline"
            >
              {page.title || pagePath(page.slug)}
            </Link>{" "}
            <Badge variant="neutral">
              {page.blocks.length === 1
                ? "1 section"
                : `${page.blocks.length} sections`}
            </Badge>
          </>
        ),
      })),
      ...data.answers.map((answer) => ({
        id: `answer-${answer.id}`,
        sortLabel: answer.question,
        who: accessWords(answer.access),
        leadIns: <LeadIns access={answer} zone={zone} />,
        renderLocked: (
          <>
            <Link
              to="/admin/answers/$answerId/edit"
              params={{ answerId: answer.id }}
              className="underline-offset-2 hover:underline"
            >
              {answer.question}
            </Link>{" "}
            <Badge variant="neutral">Answer</Badge>
            {answer.status === "draft" && (
              <span className="text-(--fr-text-muted)"> · draft</span>
            )}
          </>
        ),
      })),
    ];
  }, [data.answers, data.folders, data.pages, data.sections, zone]);
  const empty = rows.length === 0;
  return (
    <Section
      title="What's locked"
      hint={
        empty
          ? undefined
          : "Change a page's lock in its settings, an answer's in its editor."
      }
    >
      <div className="px-5 pb-4">
        <DataTable
          data={rows}
          columns={lockColumns}
          getRowId={(row) => row.id}
          dense
          pageSize={10}
          hideFooterWhenSinglePage
          ariaLabel="What's locked"
          emptyState="Nothing is locked yet. Make a page members-only in its settings, add a Locked block, or lock an answer."
        />
      </div>
    </Section>
  );
}

const paywallEarningsCol =
  createDataTableColumnHelper<
    PaywallOverview["earnings"]["paywalls"][number]
  >();
const pageEarningsCol =
  createDataTableColumnHelper<PaywallOverview["earnings"]["pages"][number]>();

function Earnings({ data }: { data: PaywallOverview }) {
  const { earnings } = data;
  const nothing = !earnings.shows && !earnings.clicks && !earnings.conversions;
  // Store sales only once a "Bought a product" paywall has sold (part C).
  const selling = earnings.sales.length > 0;
  const paywallColumns = useMemo(() => {
    const base = [
      paywallEarningsCol.accessor("title", {
        header: "Paywall",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <span className="whitespace-normal text-foreground wrap-anywhere">
              {item.id === "default" || item.deleted ? (
                item.title
              ) : (
                <Link
                  to="/admin/overlays/$overlayId"
                  params={{ overlayId: item.id }}
                  className="underline-offset-2 hover:underline"
                >
                  {item.title}
                </Link>
              )}
            </span>
          );
        },
      }),
      paywallEarningsCol.accessor("shows", {
        header: () => <span className="block text-right">Shows</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      paywallEarningsCol.accessor("clicks", {
        header: () => <span className="block text-right">Clicks</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      paywallEarningsCol.accessor("conversions", {
        header: () => <span className="block text-right">Conversions</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      paywallEarningsCol.accessor("joined", {
        header: () => <span className="block text-right">Emails</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      paywallEarningsCol.accessor((row) => mrrText(row.mrr), {
        id: "mrr",
        header: () => (
          <span className="block text-right">New monthly revenue</span>
        ),
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {info.getValue()}
          </span>
        ),
      }),
    ];
    if (!selling) return base;
    return [
      ...base,
      paywallEarningsCol.accessor((row) => mrrText(row.sales), {
        id: "sales",
        header: () => <span className="block text-right">Store sales</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {info.getValue()}
          </span>
        ),
      }),
    ];
  }, [selling]);
  const pageColumns = useMemo(() => {
    const base = [
      pageEarningsCol.accessor("path", {
        header: "Page",
        cell: (info) => (
          <span className="whitespace-normal font-mono text-[11px] wrap-anywhere">
            {info.getValue()}
          </span>
        ),
      }),
      pageEarningsCol.accessor("conversions", {
        header: () => <span className="block text-right">Conversions</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      pageEarningsCol.accessor((row) => mrrText(row.mrr), {
        id: "mrr",
        header: () => (
          <span className="block text-right">New monthly revenue</span>
        ),
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {info.getValue()}
          </span>
        ),
      }),
    ];
    if (!selling) return base;
    return [
      ...base,
      pageEarningsCol.accessor((row) => mrrText(row.sales), {
        id: "sales",
        header: () => <span className="block text-right">Store sales</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {info.getValue()}
          </span>
        ),
      }),
    ];
  }, [selling]);
  return (
    <Section
      title="What it earns"
      hint="Last 30 days (UTC), from the paywalls' own events, as Analytics counts them."
    >
      <div className="grid gap-4 px-5 pb-5">
        <div
          className={`grid gap-2.5 max-xl:grid-cols-3 max-md:grid-cols-2 max-sm:grid-cols-1 ${selling ? "grid-cols-6" : "grid-cols-5"}`}
        >
          <Tile label="Shows" value={count(earnings.shows)} />
          <Tile
            label="Clicks"
            value={count(earnings.clicks)}
            hint="A plan, Sign in or an email"
          />
          <Tile
            label="Conversions"
            value={count(earnings.conversions)}
            hint="Subscriptions and store sales from a paywall"
          />
          <Tile label="Trials" value={count(earnings.trials)} />
          <Tile
            label="New monthly revenue"
            value={mrrText(earnings.mrr)}
            hint="Yearly plans by the month"
          />
          {selling && (
            <Tile
              label="Store sales"
              value={mrrText(earnings.sales)}
              hint="Products bought through a paywall, after discounts"
            />
          )}
        </div>
        <p className="text-(--fr-text-muted)">
          {data.emails.joined === 0
            ? "No one has given their email on a paywall yet."
            : `${count(data.emails.joined)} ${data.emails.joined === 1 ? "address" : "addresses"} given on paywalls, ${count(data.emails.confirmed)} confirmed since. They're in Admin → Audience.`}
        </p>
      </div>
      <div className="grid gap-4 px-5 pb-5">
        <DataTable
          data={earnings.paywalls}
          columns={paywallColumns}
          getRowId={(row) => row.id}
          dense
          pageSize={10}
          hideFooterWhenSinglePage
          ariaLabel="Earnings by paywall"
          emptyState={
            nothing
              ? "No paywall has shown in the last 30 days."
              : "Nothing to split yet."
          }
        />
        <DataTable
          data={earnings.pages}
          columns={pageColumns}
          getRowId={(row) => row.path}
          dense
          pageSize={10}
          hideFooterWhenSinglePage
          ariaLabel="Earnings by page"
          emptyState="Nothing has been subscribed to or bought from a paywall in the last 30 days."
        />
      </div>
    </Section>
  );
}

export default function PaywallsOverviewPage() {
  const overview = useQuery(paywallOverviewOptions);
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <ListToolbar title="Paywalls">
        <Button size="sm" variant="secondary" asChild>
          <Link to="/admin/overlays" search={{ kind: "paywall" }}>
            Design paywalls
          </Link>
        </Button>
      </ListToolbar>
      <div className="min-h-0 flex-1 overflow-auto">
        {overview.isPending ? (
          <Loading />
        ) : overview.isError ? (
          <div className="p-5">
            <QueryError
              error={overview.error}
              retry={() => overview.refetch()}
            />
          </div>
        ) : (
          <>
            <p className="px-5 py-4 text-muted-foreground leading-[1.5]">
              {overview.data.defaultPaywall
                ? "Locked content shows the site's default paywall unless its lock picks another."
                : "No default paywall yet: locks without their own show the first published one, or a plain members-only message."}{" "}
              A "Free with your email" lock without its own asks for the email
              in a plain message. Early access dates are on the site's clock (
              {overview.data.meter.timeZone}
              ), now {siteTimeLabel(new Date(), overview.data.meter.timeZone)}.
            </p>
            <Locks data={overview.data} />
            <FreeReads data={overview.data} />
            <Earnings data={overview.data} />
          </>
        )}
      </div>
    </div>
  );
}
