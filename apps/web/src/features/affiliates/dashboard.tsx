/*
 * The approved affiliate's dashboard: the last 30 days in numbers and
 * trends, balances, a link builder with campaign tags, how each tag did,
 * and which emails they get. Everything comes from the dashboard endpoint.
 */
import {
  type AffiliateDashboard,
  type MoneySeries,
  type NotificationSettings,
  parseCampaignTag,
  type TagStats,
} from "@repo/contracts";
import {
  Button,
  ChanceMeter,
  Panel,
  Sparkline,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui";
import { type ReactNode, useEffect, useId, useState } from "react";
import { formatDate, formatMoney } from "./copy";
import { CopyButton, type LinkHandlers, LinksPanel } from "./links";

const count = (value: number) => value.toLocaleString("en-GB");
export const percentOf = (share: number | null) =>
  share === null ? "—" : `${Math.round(share * 1000) / 10}%`;
export const shortDay = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });

export function Tile({
  label,
  value,
  hint,
  children,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="grid min-w-0 content-start gap-1 rounded-(--fr-radius) bg-(--fr-input) px-3 pt-2.5 pb-3">
      <span className="text-(--fr-text-muted)">{label}</span>
      <span className="truncate font-[550] text-[18px] text-foreground tabular-nums leading-6">
        {value}
      </span>
      {hint && <span className="text-(--fr-text-muted)">{hint}</span>}
      {children && <div className="pt-2">{children}</div>}
    </div>
  );
}

// Totals in each currency, largest first; 0 when there are none, since
// there's no currency to show it in.
export const moneyTotal = (series: { currency: string; total: number }[]) =>
  series.length === 0
    ? "0"
    : series.map((item) => formatMoney(item.total, item.currency)).join(" · ");

// A tile per daily series. Money in several currencies charts the largest.
export function TrendTiles({
  days,
  counts,
  money,
}: {
  days: string[];
  counts: { label: string; series: { total: number; values: number[] } }[];
  money: { label: string; series: MoneySeries[] }[];
}) {
  const labels = days.map(shortDay);
  const window = `last ${days.length} days`;
  return (
    <div className="grid grid-cols-4 gap-2.5 max-xl:grid-cols-2 max-sm:grid-cols-1">
      {counts.map(({ label, series }) => (
        <Tile key={label} label={label} value={count(series.total)}>
          <Sparkline
            label={`${label} each day, ${window}`}
            values={series.values}
            labels={labels}
          />
        </Tile>
      ))}
      {money.map(({ label, series }) => {
        const main = series[0];
        return (
          <Tile key={label} label={label} value={moneyTotal(series)}>
            <Sparkline
              label={`${label} each day, ${window}`}
              values={main?.values ?? days.map(() => 0)}
              labels={labels}
              format={(value) =>
                main ? formatMoney(value, main.currency) : String(value)
              }
            />
          </Tile>
        );
      })}
    </div>
  );
}

function Conversion({ label, share }: { label: string; share: number | null }) {
  return (
    <div className="grid gap-1.5">
      <div className="flex justify-between gap-2">
        <span>{label}</span>
        <b className="tabular-nums">{percentOf(share)}</b>
      </div>
      <ChanceMeter value={share ?? 0} neutral label={label} />
    </div>
  );
}

// The link for a landing page and tag. A bad tag is left off.
export function buildLink(
  origin: string,
  path: string,
  code: string,
  tag: string,
) {
  const url = new URL(path, origin);
  url.searchParams.set("ref", code);
  const parsed = parseCampaignTag(tag);
  if (parsed) url.searchParams.set("via", parsed);
  return url.toString();
}

function LinkBuilder({
  link,
  shortLink,
  code,
  pages,
}: {
  link: string;
  shortLink: string | null;
  code: string;
  pages: AffiliateDashboard["pages"];
}) {
  const id = useId();
  const origin = new URL(link).origin;
  const options = pages.length ? pages : [{ path: "/", title: "Home" }];
  const [path, setPath] = useState(options[0]?.path ?? "/");
  const [tag, setTag] = useState("");
  const [copied, setCopied] = useState(false);
  const badTag = tag.trim() !== "" && parseCampaignTag(tag) === null;
  const built = buildLink(origin, path, code, tag);
  return (
    <Panel title="Your link">
      {shortLink && (
        <>
          <label>
            Your main link
            <input
              value={shortLink}
              readOnly
              onFocus={(event) => event.target.select()}
            />
          </label>
          <div className="actions">
            <CopyButton text={shortLink} />
          </div>
          <p className="helper">
            Or build a link to any page, with a tag to tell your places apart:
          </p>
        </>
      )}
      <label>
        Landing page
        <select
          value={path}
          onChange={(event) => {
            setPath(event.target.value);
            setCopied(false);
          }}
        >
          {options.map((page) => (
            <option key={page.path} value={page.path}>
              {page.title} ({page.path})
            </option>
          ))}
        </select>
      </label>
      <label>
        Campaign tag (optional)
        <input
          value={tag}
          maxLength={32}
          placeholder="newsletter"
          aria-invalid={badTag || undefined}
          aria-describedby={`${id}-tag`}
          onChange={(event) => {
            setTag(event.target.value);
            setCopied(false);
          }}
        />
      </label>
      <p
        id={`${id}-tag`}
        className={badTag ? "field-error" : "helper"}
        role={badTag ? "alert" : undefined}
      >
        {badTag
          ? "Use up to 32 lowercase letters, numbers and dashes."
          : "Tag each place you share the link to see which one works."}
      </p>
      <label>
        Link to share
        <input
          value={built}
          readOnly
          onFocus={(event) => event.target.select()}
        />
      </label>
      <div className="actions">
        <Button
          variant="secondary"
          disabled={badTag}
          onClick={() => {
            void navigator.clipboard
              ?.writeText(built)
              .then(() => setCopied(true))
              .catch(() => setCopied(false));
          }}
        >
          {copied ? "Copied" : "Copy this link"}
        </Button>
      </div>
    </Panel>
  );
}

export function TagTable({ tags }: { tags: TagStats[] }) {
  if (tags.length === 0)
    return <p>No visits yet. Share a link to see how each tag does.</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead scope="col">Tag</TableHead>
          <TableHead scope="col">Visits</TableHead>
          <TableHead scope="col">Sign-ups</TableHead>
          <TableHead scope="col">Paying</TableHead>
          <TableHead scope="col">Earned</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {tags.map((row) => (
          <TableRow key={row.tag ?? ""}>
            <TableCell>{row.tag ?? "No tag"}</TableCell>
            <TableCell className="tabular-nums">{count(row.visits)}</TableCell>
            <TableCell className="tabular-nums">{count(row.signups)}</TableCell>
            <TableCell className="tabular-nums">
              {count(row.customers)}
            </TableCell>
            <TableCell className="tabular-nums">
              {row.earnings.length
                ? row.earnings
                    .map((money) => formatMoney(money.amount, money.currency))
                    .join(" · ")
                : "—"}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

const noticeLabels: Record<keyof NotificationSettings, string> = {
  decisions: "When my application is decided",
  commissions: "When I earn a commission",
  payouts: "When I'm paid",
};

function Notifications({
  settings,
  busy,
  onChange,
}: {
  settings: NotificationSettings;
  busy: boolean;
  onChange: (next: NotificationSettings) => void;
}) {
  // The boxes answer the click at once; the saved settings win when they
  // arrive, or put a box back when a save fails.
  const [shown, setShown] = useState(settings);
  useEffect(() => setShown(settings), [settings]);
  return (
    <Panel title="Emails">
      <fieldset className="grid gap-2" disabled={busy}>
        <legend className="sr-only">Emails to send me</legend>
        {(Object.keys(noticeLabels) as (keyof NotificationSettings)[]).map(
          (key) => (
            <label key={key} className="flex items-center gap-2">
              <input
                type="checkbox"
                className="size-4 flex-none"
                checked={shown[key]}
                onChange={(event) => {
                  const next = { ...shown, [key]: event.target.checked };
                  setShown(next);
                  onChange(next);
                }}
              />
              {noticeLabels[key]}
            </label>
          ),
        )}
      </fieldset>
    </Panel>
  );
}

export function GrowthDashboard({
  dashboard,
  link,
  shortLink = null,
  code,
  busy = false,
  links,
  onNotifications,
}: {
  dashboard: AffiliateDashboard;
  link: string | null;
  shortLink?: string | null;
  code: string | null;
  busy?: boolean;
  // Handlers for the short links panel; left out while links can't be made.
  links?: LinkHandlers;
  onNotifications: (next: NotificationSettings) => void;
}) {
  const { rate } = dashboard;
  return (
    <>
      <section className="wide">
        <Panel title={`Last ${dashboard.days.length} days`}>
          <TrendTiles
            days={dashboard.days}
            counts={[
              { label: "Visits", series: dashboard.visits },
              { label: "Sign-ups", series: dashboard.signups },
              { label: "Paying customers", series: dashboard.customers },
            ]}
            money={[{ label: "Earnings", series: dashboard.earnings }]}
          />
          <div className="grid grid-cols-2 gap-4 pt-4 max-sm:grid-cols-1">
            <Conversion
              label="Visit to sign-up"
              share={dashboard.conversion.visitToSignup}
            />
            <Conversion
              label="Sign-up to paid"
              share={dashboard.conversion.signupToPaid}
            />
          </div>
        </Panel>
      </section>
      <Panel title="Balance">
        {dashboard.balances.length === 0 ? (
          <p>No commission yet.</p>
        ) : (
          dashboard.balances.map((money) => (
            <div className="stat-grid" key={money.currency}>
              <Tile
                label="Pending"
                value={formatMoney(money.pending, money.currency)}
              />
              <Tile
                label="Approved"
                value={formatMoney(money.approved, money.currency)}
              />
              <Tile
                label="Paid"
                value={formatMoney(money.paid, money.currency)}
              />
            </div>
          ))
        )}
        <p>
          Next payout: <b>{formatDate(dashboard.nextPayoutAt)}</b>. Approved
          commission is paid then.
        </p>
        <p className="helper">
          Your rate: {rate.commissionPercent}%{" "}
          {rate.commissionMonths === null
            ? "for as long as each customer pays"
            : `for ${rate.commissionMonths} months per customer`}
          {rate.source === "affiliate"
            ? ", agreed for you."
            : rate.source === "group"
              ? `, the ${dashboard.group.name} rate.`
              : "."}
        </p>
      </Panel>
      {link && code && (
        <LinkBuilder
          link={link}
          shortLink={shortLink}
          code={code}
          pages={dashboard.pages}
        />
      )}
      {link && links && (
        <LinksPanel
          links={dashboard.links}
          maxLinks={dashboard.maxLinks}
          pages={dashboard.pages}
          origin={new URL(link).origin}
          busy={busy}
          {...links}
        />
      )}
      <section className="wide">
        <Panel title="Campaign tags">
          <TagTable tags={dashboard.tags} />
        </Panel>
      </section>
      <Notifications
        settings={dashboard.notifications}
        busy={busy}
        onChange={onNotifications}
      />
    </>
  );
}
