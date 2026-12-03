/*
 * StatusBoard (PRD 72): what /status shows, from the server's checks
 * through /api/status. The overall line in a pastel card (mint when all is
 * well, lemon when something's degraded, pink in an outage), open incidents
 * with their updates, each component's state with 90 days of uptime bars
 * (all 90 on a phone too, thinner), recent incidents, and the incidents'
 * RSS feed.
 * The states and incidents aren't editable here: they're the checks' and
 * the admins'. The labels around them are. Times are UTC, so the server's
 * render and the browser's agree.
 */
import {
  type Incident,
  incidentAnchor,
  incidentStatusLabels,
  type StatusComponent,
  type StatusDay,
  statusComponentInfo,
  statusFeedPath,
  uptimeText,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { Rss } from "lucide-react";
import { statusOptions } from "../../../status/queries";
import { EText, Reveal, useEditing } from "../../kit/editable";
import { defineBlock } from "../../kit/ui";
import { cx, PAD_Y, Section, WRAP } from "./shared";
import "./status.css";

export type StatusBoardProps = {
  uptimeLabel?: string;
  startLabel?: string;
  todayLabel?: string;
  openTitle?: string;
  recentTitle?: string;
  none?: string;
  feedLabel?: string;
  error?: string;
};

const overallTone = {
  operational: "var(--mint)",
  degraded: "var(--lemon)",
  outage: "var(--pink)",
} as const;

const utc = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});
const at = (iso: string) => `${utc.format(new Date(iso))} UTC`;
const utcDay = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
/** "3 Dec 2026: 99.95%", or "no checks" before they began. */
const dayLabel = (day: StatusDay) =>
  `${utcDay.format(new Date(`${day.date}T00:00:00Z`))}: ${day.uptime === null ? "no checks" : uptimeText(day.uptime)}`;

function bar(day: StatusDay) {
  if (day.uptime === null) return "none";
  if (day.uptime >= 0.999) return "up";
  if (day.uptime >= 0.95) return "partial";
  return "down";
}

function Bars({ component }: { component: StatusComponent }) {
  return (
    <ol
      className="status-bars"
      aria-label={`${component.name}: uptime by day, oldest first`}
    >
      {component.days.map((day) => {
        const label = dayLabel(day);
        return (
          <li
            key={day.date}
            className="status-bar"
            data-state={bar(day)}
            title={label}
          >
            <span className="sr-only">{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

function ComponentRow({ component }: { component: StatusComponent }) {
  const degraded = component.state === "degraded";
  return (
    <li className="status-component">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="grid min-w-0 gap-1">
          <h3 className="t-h6" style={{ color: "var(--neutral)" }}>
            {component.name}
          </h3>
          <p className="t-sm">{component.description}</p>
        </div>
        <div className="flex items-center gap-3">
          {component.uptime !== null && (
            <span className="t-sm whitespace-nowrap">
              {uptimeText(component.uptime)} <EText path="uptimeLabel" />
            </span>
          )}
          <span
            className="status-tag t-tag"
            data-state={component.state}
            title={component.since ? `Since ${at(component.since)}` : undefined}
          >
            <span aria-hidden="true" className="status-dot" />
            {degraded ? "Degraded" : "Operational"}
          </span>
        </div>
      </div>
      <Bars component={component} />
      <div className="status-scale t-sm" aria-hidden="true">
        <EText path="startLabel" />
        <EText path="todayLabel" />
      </div>
    </li>
  );
}

function IncidentCard({ incident }: { incident: Incident }) {
  const open = incident.status !== "resolved";
  return (
    <article
      id={incidentAnchor(incident.id)}
      className="status-incident"
      data-impact={open ? incident.impact : "resolved"}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="t-tag rounded-[4px] bg-(--neutral) px-2 py-1 text-(--off-white)">
          {incidentStatusLabels[incident.status]}
        </span>
        {open && incident.impact === "major" && (
          <span className="t-tag">Major outage</span>
        )}
        {incident.components.length > 0 && (
          <span className="t-sm">
            {incident.components
              .map((id) => statusComponentInfo[id].name)
              .join(", ")}
          </span>
        )}
      </div>
      <h3 className="t-h5" style={{ color: "var(--neutral)" }}>
        {incident.title}
      </h3>
      <ol className="grid gap-4" aria-label="Updates, newest first">
        {incident.updates.map((update) => (
          <li key={update.id} className="grid gap-1">
            <p className="t-sm">
              <strong
                className="font-semibold"
                style={{ color: "var(--neutral)" }}
              >
                {incidentStatusLabels[update.status]}
              </strong>{" "}
              · <time dateTime={update.createdAt}>{at(update.createdAt)}</time>
            </p>
            <p className="t-body whitespace-pre-line">{update.message}</p>
          </li>
        ))}
      </ol>
    </article>
  );
}

function StatusBoardView(_: StatusBoardProps) {
  const editing = useEditing();
  const { data, isPending, isError } = useQuery(statusOptions);
  return (
    <Section className={cx("bg-white", PAD_Y)}>
      <div className={WRAP}>
        <div className="status-board" style={{ color: "var(--dark-text)" }}>
          {isPending ? (
            <div className="min-h-[40vh]" aria-busy="true" />
          ) : isError ? (
            <EText
              path="error"
              as="p"
              className="t-lg mx-auto max-w-[680px] text-center"
            />
          ) : (
            <>
              <Reveal
                className="status-overall"
                style={{ background: overallTone[data.overall.state] }}
              >
                <span
                  aria-hidden="true"
                  className="status-dot status-dot-lg"
                  data-state={
                    data.overall.state === "operational" ? "up" : "degraded"
                  }
                />
                <div className="grid gap-1">
                  <h2 className="t-h4" style={{ color: "var(--neutral)" }}>
                    {data.overall.text}
                  </h2>
                  <p className="t-sm">
                    {data.checkedAt
                      ? `Last checked ${at(data.checkedAt)}. Checked every minute.`
                      : "The first checks run within a minute."}
                  </p>
                </div>
              </Reveal>
              {data.incidents.open.length > 0 && (
                <section className="grid gap-5" aria-labelledby="status-open">
                  <EText
                    path="openTitle"
                    as="h2"
                    className="t-h5"
                    attributes={{ id: "status-open" }}
                  />
                  {data.incidents.open.map((incident) => (
                    <IncidentCard key={incident.id} incident={incident} />
                  ))}
                </section>
              )}
              <ul className="status-components" aria-label="Components">
                {data.components.map((component) => (
                  <ComponentRow key={component.id} component={component} />
                ))}
              </ul>
              {/* With an incident open and none resolved, the heading would
                stand alone: leave it out, except in the editor. */}
              {(data.incidents.recent.length > 0 ||
                data.incidents.open.length === 0 ||
                editing) && (
                <section className="grid gap-5" aria-labelledby="status-recent">
                  <EText
                    path="recentTitle"
                    as="h2"
                    className="t-h5"
                    attributes={{ id: "status-recent" }}
                  />
                  {data.incidents.recent.map((incident) => (
                    <IncidentCard key={incident.id} incident={incident} />
                  ))}
                  {data.incidents.recent.length + data.incidents.open.length ===
                    0 && <EText path="none" as="p" className="t-body" />}
                </section>
              )}
              <a
                href={statusFeedPath}
                className="status-feed t-sm"
                // The feed is a file: the editor's canvas stays put.
                onClick={(event) => editing && event.preventDefault()}
              >
                <Rss aria-hidden="true" className="size-4" />
                <EText path="feedLabel" insideLink />
              </a>
            </>
          )}
        </div>
      </div>
    </Section>
  );
}

export const StatusBoard = defineBlock(StatusBoardView, {
  label: "Status",
  fields: [
    { type: "text", key: "uptimeLabel", label: "After the uptime" },
    { type: "text", key: "startLabel", label: "Under the first bar" },
    { type: "text", key: "todayLabel", label: "Under the last bar" },
    { type: "text", key: "openTitle", label: "Open incidents' heading" },
    { type: "text", key: "recentTitle", label: "Recent incidents' heading" },
    { type: "text", key: "none", label: "When there are no incidents" },
    { type: "text", key: "feedLabel", label: "The feed's link" },
    { type: "text", key: "error", label: "When it can't load" },
  ],
});
