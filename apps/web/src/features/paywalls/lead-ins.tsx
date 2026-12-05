/*
 * A lock's lead-ins (PRD 94, part B), for a page, a folder or an answer:
 * free reads (visitors without access may read it with one of the site's
 * free reads a month) and early access (members first, everyone from a
 * date, with no publish or deploy). The date is picked on the site's clock
 * (Site settings → General → Time zone), its zone shown beside it, and
 * kept as an instant; the server opens it at that moment.
 */
import {
  type MeterSettings,
  siteTimeLabel,
  zonedPickerMoment,
  zonedPickerValue,
} from "@repo/contracts";
import { CheckboxField, Input } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useId } from "react";
import { siteStatusOptions } from "../site-status/queries";
import { meterSettingsOptions } from "./queries";

export type LeadInValues = { meter: boolean; opensAt: string | null };

/** The site's time zone, as the admin panel knows it. */
export function useSiteZone() {
  const status = useQuery(siteStatusOptions);
  return status.data?.timeZone ?? "UTC";
}

/** "That's 15:00 on Monday, 30 November where you are", off the site's clock. */
export function yourTime(iso: string, zone: string) {
  const yours = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const sameClock = (other: string) =>
    zonedPickerValue(iso, other) === zonedPickerValue(iso, zone);
  if (!yours || yours === zone || sameClock(yours)) return null;
  return `That's ${siteTimeLabel(iso, yours)} where you are.`;
}

/** The free reads a month: null until it's known. */
export function useFreeReads(): MeterSettings | null {
  const meter = useQuery(meterSettingsOptions);
  return meter.data ?? null;
}

/** Tomorrow at nine, on the site's clock: early access's first date. */
function firstDate(zone: string) {
  const tomorrow = zonedPickerValue(new Date(Date.now() + 86_400_000), zone);
  return zonedPickerMoment(`${tomorrow.slice(0, 10)}T09:00`, zone);
}

/** The words for a lock's lead-ins, for a list or a panel. */
export function leadInWords(
  access: { meter?: boolean; opensAt?: string | null } | null | undefined,
  zone: string,
) {
  const words: string[] = [];
  if (access?.meter) words.push("Free reads count");
  if (access?.opensAt)
    words.push(`Open to everyone from ${siteTimeLabel(access.opensAt, zone)}`);
  return words;
}

export function LeadIns({
  value,
  onChange,
  what,
  freeReads = true,
}: {
  value: LeadInValues;
  onChange: (value: LeadInValues) => void;
  /** "page", "folder's pages" or "answer", in its sentences. */
  what: string;
  /**
   * Whether free reads are offered. Not for a page sold once (Pay to
   * unlock): a read opens the whole page, so it would give it away.
   */
  freeReads?: boolean;
}) {
  const id = useId();
  const zone = useSiteZone();
  const reads = useFreeReads();
  const local = value.opensAt ? yourTime(value.opensAt, zone) : null;
  const past =
    value.opensAt !== null && Date.parse(value.opensAt) <= Date.now();
  return (
    <fieldset className="grid gap-3 rounded-md border border-(--fr-card-border) px-3 py-2.5">
      <legend className="px-1 text-label">Lead-ins</legend>
      {freeReads && (
        <CheckboxField
          label="Free reads"
          checked={value.meter}
          onCheckedChange={(on) => onChange({ ...value, meter: on === true })}
          description={
            reads === null
              ? `Visitors without access can open this ${what} with one of their free reads a month.`
              : reads.reads === 0
                ? "Free reads are off for the site. Set how many visitors get in Admin → Paywalls."
                : `Visitors without access can open this ${what} with one of their ${reads.reads} free ${reads.reads === 1 ? "read" : "reads"} a month. A ${what} read again that month counts once.`
          }
        />
      )}
      <CheckboxField
        label="Early access"
        checked={value.opensAt !== null}
        onCheckedChange={(on) =>
          onChange({ ...value, opensAt: on === true ? firstDate(zone) : null })
        }
        description={`Members first: from the date you pick, the ${what} is open to everyone. Nothing to publish or deploy.`}
      />
      {value.opensAt !== null && (
        <div className="grid gap-1 pl-6.5">
          <label htmlFor={id} className="text-label">
            Open to everyone from
          </label>
          <span className="flex flex-wrap items-center gap-1.5">
            <Input
              id={id}
              type="datetime-local"
              value={zonedPickerValue(value.opensAt, zone)}
              className="max-w-60 tabular-nums"
              onChange={(event) => {
                const moment = event.target.value
                  ? zonedPickerMoment(event.target.value, zone)
                  : null;
                if (moment) onChange({ ...value, opensAt: moment });
              }}
            />
            <Link
              to="/admin/site"
              className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              title="The site's time zone: change it in Site settings → General"
            >
              {zone}
            </Link>
          </span>
          <span className="text-(--fr-text-muted) text-[12px] leading-[1.5]">
            {siteTimeLabel(value.opensAt, zone)}, on the site's clock.
            {local && <span className="block">{local}</span>}
            {past && (
              <span className="block text-(--fr-warning)">
                That's passed: it's open to everyone now.
              </span>
            )}
          </span>
        </div>
      )}
    </fieldset>
  );
}
