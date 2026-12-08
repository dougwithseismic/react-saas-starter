/*
 * What the support service (service.ts), the team's tools (team.ts) and
 * the agent (agent.ts) share: event words, names, a teammate as the team
 * sees one, and the fields a change of status sets.
 */
import {
  type SupportEvent,
  type SupportStatus,
  type SupportTeammate,
  supportFirstName,
} from "@repo/contracts";
import { type SQL, schema, sql } from "@repo/db";
import type { Privacy } from "../../lib/demo-privacy.js";

const { supportConversations: conversations } = schema;

export const iso = (value: Date) => value.toISOString();
export const firstName = (name: string) => supportFirstName(name) ?? name;

/** A teammate as the team sees them: the demo's privacy applied. */
export const teammateOf = (
  id: string | null,
  person: { name: string; image: string | null } | null | undefined,
  privacy: Privacy,
): SupportTeammate | null =>
  id && person
    ? {
        id,
        name: privacy.name(person.name, id),
        image: privacy.drop(person.image, id),
      }
    : null;

/** Event messages' words, for the customer and the team alike. */
export function eventText(event: SupportEvent, who: string | null) {
  switch (event) {
    case "assigned":
      return who ? `Assigned to ${who}` : "Assigned";
    case "unassigned":
      return "Unassigned";
    case "resolved":
      return who ? `${who} marked this resolved` : "Marked resolved";
    case "reopened":
      return "Reopened";
    case "handed_over":
      return "Asked for a person";
    case "snoozed":
      return who ? `${who} snoozed this` : "Snoozed";
    case "unsnoozed":
      return "Back from snooze";
  }
}

/**
 * When the customer's wait starts for a conversation back from a snooze:
 * now, if they wrote after the team's last reply; otherwise they aren't
 * waiting.
 */
export const waitingFrom = (now: Date) =>
  sql<Date | null>`case when ${conversations.lastCustomerAt} > coalesce(${conversations.lastTeamAt}, 'epoch'::timestamptz) then ${now}::timestamptz else null end`;

/**
 * A change of status. Everything that moves a conversation (a message,
 * a reply, the agent, an admin, the minute tick) goes through
 * `statusFields`, so the snooze and the customer's wait (PRD 143) move
 * with the status:
 * - `waiting` (the team or the agent replied) and `resolved` end both.
 * - `open` ends a snooze. `wait` says what becomes of the customer's wait:
 *   `start` (they wrote, or asked for a person) keeps one already running
 *   or starts one now; `resume` (back from a snooze) starts one now only
 *   if they wrote after the team's last reply; `keep` leaves it.
 * - `snoozed` ends the wait until the conversation comes back.
 */
export type StatusChange =
  | { status: "waiting" | "resolved" }
  | { status: "open"; wait: "start" | "resume" | "keep" }
  | { status: "snoozed"; until: Date };

export function statusFields(
  change: StatusChange,
  now: Date,
): {
  status: SupportStatus;
  resolvedAt: Date | null;
  snoozedUntil: Date | null;
  awaitingSince?: Date | null | SQL;
} {
  switch (change.status) {
    case "waiting":
    case "resolved":
      return {
        status: change.status,
        resolvedAt: change.status === "resolved" ? now : null,
        snoozedUntil: null,
        awaitingSince: null,
      };
    case "snoozed":
      return {
        status: "snoozed",
        resolvedAt: null,
        snoozedUntil: change.until,
        awaitingSince: null,
      };
    case "open": {
      const open = {
        status: "open" as const,
        resolvedAt: null,
        snoozedUntil: null,
      };
      if (change.wait === "start")
        return {
          ...open,
          awaitingSince: sql`coalesce(${conversations.awaitingSince}, ${now})`,
        };
      if (change.wait === "resume")
        return { ...open, awaitingSince: waitingFrom(now) };
      return open;
    }
  }
}
