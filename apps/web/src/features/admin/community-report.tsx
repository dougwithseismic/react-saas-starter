/*
 * Admin → Analytics → Community (PRD 102, part A2): weekly active members,
 * posts and replies over the last 12 weeks, how many new members took part
 * in their first week, and whether paying organisations whose members take
 * part in the community stay and pay more than quiet ones. Every number
 * comes from the server; nothing is estimated.
 */
import { type CommunityAnalytics, formatPrice } from "@repo/contracts";
import { TrendChart, type TrendSeries } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Loading, QueryError } from "../../components/query-state";
import { communityAnalyticsOptions } from "../community/queries";
import { count, percent, shortDay } from "../experiments/queries";
import { Tile } from "./list";

const share = (part: number, whole: number) =>
  whole ? percent(part / whole, 1) : "—";

function Weeks({ data }: { data: CommunityAnalytics }) {
  const lines: [keyof CommunityAnalytics["weeks"][number], string][] = [
    ["active", "Active members"],
    ["posts", "Posts"],
    ["replies", "Replies"],
  ];
  const series: TrendSeries[] = lines.map(([key, name], index) => ({
    id: key,
    name,
    index,
    points: data.weeks.map((week) => ({
      x: shortDay(week.week),
      y: Number(week[key]),
    })),
  }));
  return (
    <TrendChart
      label="Active members, posts and replies each week, last 12 weeks"
      series={series}
      format={count}
      height={200}
      partial
    />
  );
}

function Retention({ data }: { data: CommunityAnalytics }) {
  const { retention } = data;
  const { active, quiet } = retention;
  // What one side's customers did, once there are any.
  const outcome = (side: "active" | "quiet") => {
    const { subscribers, churned } = retention[side];
    if (!subscribers) return "";
    const paid = retention.revenue
      .map((sum) => formatPrice(sum[side], sum.currency))
      .join(" + ");
    return ` ${share(churned, subscribers)} cancelled${paid ? `; paid ${paid}` : ""}.`;
  };
  return (
    <div className="grid grid-cols-2 gap-2.5 max-sm:grid-cols-1">
      <Tile
        label="Took part in the community"
        value={count(active.subscribers)}
        hint={`Paying customers whose members posted, replied or reacted.${outcome("active")}`}
      />
      <Tile
        label="Stayed quiet"
        value={count(quiet.subscribers)}
        hint={`Paying customers whose members didn't.${outcome("quiet")}`}
      />
    </div>
  );
}

export function CommunityView() {
  const report = useQuery(communityAnalyticsOptions);
  if (report.isError)
    return (
      <div className="p-5">
        <QueryError error={report.error} retry={() => report.refetch()} />
      </div>
    );
  const data = report.data;
  if (!data)
    return (
      <div className="p-5">
        <Loading />
      </div>
    );
  const thisWeek = data.weeks.at(-1);
  return (
    <div className="grid gap-6 p-5">
      <div className="grid grid-cols-4 gap-2.5 max-xl:grid-cols-2 max-sm:grid-cols-1">
        <Tile
          label="Active this week"
          value={count(thisWeek?.active ?? 0)}
          hint="Posted, replied or reacted since Monday"
        />
        <Tile
          label="Posts this week"
          value={count(thisWeek?.posts ?? 0)}
          hint="Not counting hidden or removed ones"
        />
        <Tile
          label="Replies this week"
          value={count(thisWeek?.replies ?? 0)}
          hint="Not counting hidden or removed ones"
        />
        <Tile
          label="Active in their first week"
          value={share(data.firstWeek.active, data.firstWeek.joined)}
          hint={`${count(data.firstWeek.active)} of ${count(data.firstWeek.joined)} members who joined one to eight weeks ago`}
        />
      </div>
      <section aria-label="Each week" className="grid gap-2.5">
        <h2 className="font-[550] text-foreground">Each week</h2>
        <Weeks data={data} />
      </section>
      <section aria-label="Community and staying" className="grid gap-2.5">
        <h2 className="font-[550] text-foreground">
          Community and staying, last {data.retention.days} days
        </h2>
        <Retention data={data} />
        <p className="text-(--fr-text-muted)">
          A paying customer is an organisation with a subscription. Cancelled
          counts those whose subscription ended in the window; paid counts their
          paid invoices then. It shows whether taking part goes with staying,
          not that it causes it.
        </p>
      </section>
    </div>
  );
}
