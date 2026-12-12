/*
 * Admin → Live (PRD 141, part A): one row per visitor on the site now, from
 * first-party analytics, asked again every 10 seconds. Visitors the opt-in
 * cookie banner hasn't had a yes from are counted above the table, never
 * listed. The read-only demo gets initials for names, as everywhere else.
 * Part B: each row can Say hi into the visitor's chat bubble
 * (live-say-hi.tsx), and links to the chat it starts.
 */
import {
  type AdminLive,
  countryName,
  isReadOnly,
  isSampleData,
  type LiveDevice,
  type LiveVisitor,
  liveDevices,
  liveLimits,
  plans,
} from "@repo/contracts";
import {
  ChartLegend,
  createDataTableColumnHelper,
  DataTable,
  ShareBar,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Monitor, Smartphone, Tablet } from "lucide-react";
import { useMemo } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { SampleDataBadge } from "../../components/sample-data";
import { sessionOptions } from "../auth/queries";
import { ListToolbar } from "./list";
import {
  LiveDot,
  MinuteChart,
  RankList,
  rank,
  unlistedPages,
} from "./live-charts";
import { SayHi } from "./live-say-hi";
import { liveOptions } from "./queries";

const devices: Record<LiveDevice, { label: string; icon: typeof Monitor }> = {
  desktop: { label: "Desktop", icon: Monitor },
  tablet: { label: "Tablet", icon: Tablet },
  phone: { label: "Phone", icon: Smartphone },
};

/** "4 min" on the site, from a visit's first event to its latest. */
export function timeOnSite(startedAt: string, lastSeenAt: string) {
  const minutes = Math.floor(
    (Date.parse(lastSeenAt) - Date.parse(startedAt)) / 60_000,
  );
  if (!(minutes >= 1)) return "Under a minute";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
}

/** A campaign, else the referring site, else Direct. */
export const cameFrom = (row: LiveVisitor) =>
  row.campaign ?? row.referrer ?? "Direct";

const planName = (plan: string | null) =>
  plan
    ? ((plans as Record<string, { name: string }>)[plan]?.name ?? plan)
    : null;

/** What the table tells apart, said in one line. */
export function liveSummary(data: AdminLive) {
  const minutes = liveLimits.nowMinutes;
  const people = (count: number) =>
    count === 1 ? "1 visitor" : `${count.toLocaleString()} visitors`;
  const parts = [
    `${people(data.visitors)} with a page open in the last ${minutes} minutes.`,
  ];
  const tabs = data.unlistedTabs;
  if (tabs > 0)
    parts.push(
      `Besides them, ${tabs.toLocaleString()} ${tabs === 1 ? "page is" : "pages are"} open in tabs whose visitor hasn't answered the cookie banner: counted per tab, never listed.`,
    );
  if (data.visitors > data.rows.length)
    parts.push(
      `Showing the ${data.rows.length.toLocaleString()} seen most recently.`,
    );
  return parts.join(" ");
}

function Device({ device }: { device: LiveDevice | null }) {
  if (!device) return <span className="text-muted-foreground">—</span>;
  const { label, icon: Icon } = devices[device];
  return (
    <span className="inline-flex items-center gap-1.5">
      <Icon aria-hidden className="size-3.5 text-muted-foreground" />
      {label}
    </span>
  );
}

function Who({ user }: { user: LiveVisitor["user"] }) {
  if (!user) return <span className="text-muted-foreground">Visitor</span>;
  const plan = planName(user.plan);
  return (
    <span className="grid min-w-0 gap-0.5">
      <span className="flex min-w-0 items-center gap-1.5">
        <Link
          to="/admin/users"
          search={{ selected: user.id }}
          className="truncate"
        >
          {user.name}
        </Link>
        {isSampleData(user.id) && <SampleDataBadge />}
      </span>
      {(plan || user.organisation) && (
        <span className="truncate text-muted-foreground">
          {plan}
          {plan && user.organisation && " · "}
          {user.organisation && (
            <Link
              to="/admin/organisations"
              search={{ selected: user.organisation.id }}
              className="text-muted-foreground"
            >
              {user.organisation.name}
            </Link>
          )}
        </span>
      )}
    </span>
  );
}

const liveCol = createDataTableColumnHelper<LiveVisitor>();

/** The big number, who's in it, their devices and the last half hour. */
function Now({ data }: { data: AdminLive }) {
  const devicesSeen = liveDevices
    .map((device, index) => ({
      id: device,
      name: devices[device].label,
      index,
      value: data.rows.filter((row) => row.device === device).length,
    }))
    .filter((device) => device.value > 0);
  const known = devicesSeen.reduce((sum, device) => sum + device.value, 0);
  return (
    <section
      aria-label="On the site now"
      className="grid grid-cols-[minmax(0,240px)_minmax(0,1fr)] items-end gap-x-10 gap-y-6 border-border border-b px-5 pt-5 pb-4 max-md:grid-cols-1"
    >
      <div className="grid content-end gap-1.5">
        <span className="flex items-center gap-2 text-muted-foreground">
          <LiveDot />
          On the site now
        </span>
        <span
          data-now
          className="font-[550] text-[56px] text-foreground tabular-nums leading-none tracking-[-0.03em]"
        >
          {data.visitors.toLocaleString()}
        </span>
        <span className="text-(--fr-text-muted)">
          {data.unlistedTabs > 0
            ? `+ ${unlistedPages(data.unlistedTabs)}`
            : `In the last ${liveLimits.nowMinutes} minutes`}
        </span>
        {known > 0 && (
          <div className="grid gap-1.5 pt-3">
            <ShareBar
              aria-label="Devices of the visitors"
              segments={devicesSeen}
            />
            <ChartLegend
              items={devicesSeen.map((device) => ({
                ...device,
                name: `${device.name} ${Math.round((device.value / known) * 100)}%`,
              }))}
            />
          </div>
        )}
      </div>
      <MinuteChart minutes={data.trend.minutes} />
    </section>
  );
}

/** Where those listed are: pages, sources and countries, most first. */
function Breakdowns({ data }: { data: AdminLive }) {
  const of = data.rows.length;
  return (
    <div className="grid grid-cols-3 gap-px border-border border-b bg-border max-lg:grid-cols-1">
      <div className="bg-background">
        <RankList
          title="Pages"
          items={rank(data.rows, (row) => row.path)}
          of={of}
          mono
          empty="No pages yet."
        />
      </div>
      <div className="bg-background">
        <RankList
          title="Came from"
          items={rank(data.rows, cameFrom)}
          of={of}
          empty="Nobody yet."
        />
      </div>
      <div className="bg-background">
        <RankList
          title="Countries"
          items={rank(
            data.rows,
            (row) => row.country,
            (code) => countryName(code),
          )}
          of={of}
          empty={
            of
              ? "Not known: name the country header in Site settings."
              : "Nobody yet."
          }
        />
      </div>
    </div>
  );
}

export default function AdminLivePage() {
  const live = useQuery(liveOptions);
  const readOnly = isReadOnly(useQuery(sessionOptions).data?.user.role);
  const columns = useMemo(
    () => [
      liveCol.accessor((row) => row.path ?? "", {
        id: "path",
        header: "Page",
        meta: { className: "max-w-80 max-md:max-w-[160px]" },
        cell: ({ row }) => {
          const item = row.original;
          const country = item.country ? countryName(item.country) : null;
          const pages = item.pages === 1 ? "1 page" : `${item.pages} pages`;
          return (
            <span className="grid min-w-0 gap-0.5">
              <span
                className="truncate font-mono text-[12px] text-foreground"
                title={item.path ?? ""}
              >
                {item.path ?? "—"}
              </span>
              <span className="whitespace-normal text-[11px] text-muted-foreground md:hidden">
                {[
                  pages,
                  cameFrom(item),
                  country,
                  item.device && devices[item.device].label,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              <span className="sm:hidden">
                <Who user={item.user} />
              </span>
            </span>
          );
        },
      }),
      liveCol.accessor("pages", {
        header: "Pages",
        meta: { className: "max-md:hidden" },
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {info.getValue()}
          </span>
        ),
      }),
      liveCol.accessor((row) => cameFrom(row), {
        id: "from",
        header: "From",
        meta: { className: "max-md:hidden" },
        cell: (info) => (
          <span className="block max-w-50 truncate">{info.getValue()}</span>
        ),
      }),
      liveCol.accessor((row) => (row.country ? countryName(row.country) : ""), {
        id: "country",
        header: "Country",
        meta: { className: "max-md:hidden" },
        cell: ({ row }) =>
          row.original.country ? (
            countryName(row.original.country)
          ) : (
            <span className="text-muted-foreground">—</span>
          ),
      }),
      liveCol.accessor((row) => (row.device ? devices[row.device].label : ""), {
        id: "device",
        header: "Device",
        meta: { className: "max-md:hidden" },
        cell: ({ row }) => <Device device={row.original.device} />,
      }),
      liveCol.accessor(
        (row) => Date.parse(row.lastSeenAt) - Date.parse(row.startedAt),
        {
          id: "onSite",
          header: "On the site",
          cell: ({ row }) => {
            const item = row.original;
            return (
              <span
                className="whitespace-nowrap tabular-nums"
                title={`Last seen ${new Date(item.lastSeenAt).toLocaleTimeString()}`}
              >
                {timeOnSite(item.startedAt, item.lastSeenAt)}
              </span>
            );
          },
        },
      ),
      liveCol.accessor((row) => row.user?.name ?? "Visitor", {
        id: "who",
        header: "Who",
        meta: { className: "max-sm:hidden" },
        cell: ({ row }) => <Who user={row.original.user} />,
      }),
      liveCol.display({
        id: "chat",
        header: "Chat",
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex justify-end">
            <SayHi row={row.original} readOnly={readOnly} />
          </div>
        ),
      }),
    ],
    [readOnly],
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ListToolbar title="Live" total={live.data?.visitors}>
        <span className="pr-2.5 text-muted-foreground max-sm:hidden">
          Updates every {liveLimits.refreshMs / 1000} seconds
        </span>
      </ListToolbar>
      <div className="min-h-0 flex-1 overflow-auto">
        {live.isPending ? (
          <Loading />
        ) : live.isError ? (
          <div className="p-5">
            <QueryError error={live.error} retry={() => live.refetch()} />
          </div>
        ) : (
          <>
            <Now data={live.data} />
            <Breakdowns data={live.data} />
            <p className="border-border border-b px-5 py-3 text-muted-foreground">
              {liveSummary(live.data)}
            </p>
            <div className="p-5">
              <DataTable
                data={live.data.rows}
                columns={columns}
                getRowId={(row) => row.id}
                dense
                pageSize={10}
                hideFooterWhenSinglePage
                ariaLabel="On the site now"
                searchPlaceholder="Search page, referrer, country or visitor…"
                searchLabel="Search live visitors"
                globalFilterFn={(row, query) =>
                  (row.path ?? "").toLowerCase().includes(query) ||
                  cameFrom(row).toLowerCase().includes(query) ||
                  (row.country
                    ? countryName(row.country).toLowerCase().includes(query)
                    : false) ||
                  (row.device
                    ? devices[row.device].label.toLowerCase().includes(query)
                    : false) ||
                  (row.user?.name.toLowerCase().includes(query) ?? false) ||
                  (row.user?.organisation?.name.toLowerCase().includes(query) ??
                    false)
                }
                emptyState={
                  live.data.unlistedTabs > 0
                    ? "Nobody who said yes to cookies is on the site right now."
                    : "Nobody's on the site right now."
                }
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
