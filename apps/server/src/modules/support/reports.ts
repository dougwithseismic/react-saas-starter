/*
 * Support's Reports (PRD 143, part B1): how the team is doing over the last
 * 7, 30 or 90 days, for Admin → Support → Reports and its CSV. The CSV is
 * written from the same figures, so the two can't disagree.
 *
 * One read of the range's conversations and messages (customers' messages,
 * the team's replies and "resolved" events; never notes or other events)
 * and its ratings, each by its own `created_at` index (the messages twice:
 * those of the range's conversations, and those sent in it):
 * - A day is on the office hours' clock, UTC with none.
 * - A conversation counts once its customer has written: a hello from
 *   Admin → Live (PRD 141, part B) nobody answered isn't one.
 * - First response runs from the customer's first message to the team's
 *   first reply after it. The agent's (PRD 142) counts: it's what the
 *   customer saw. A hello isn't a reply, here or in the replies counted. A
 *   conversation with no reply yet is "not answered yet", unless it's been
 *   resolved, and stays out of the times.
 * - Time to resolve runs from the customer's first message to the first
 *   "resolved" after it.
 * - Both count office-hours minutes (`supportOpenMinutes`), as median and
 *   90th percentile, nearest-rank.
 * - The sample conversation stays out of everything.
 */
import {
  isSampleConversation,
  type SupportHours,
  type SupportReport,
  type SupportReportDays,
  type SupportReportPerson,
  type SupportReportRatings,
  type SupportReportTimes,
  supportOpenMinutes,
} from "@repo/contracts";
import {
  and,
  type Database,
  eq,
  gte,
  inArray,
  or,
  schema,
  sql,
} from "@repo/db";
import { csvLines } from "../../lib/csv.js";
import type { Privacy } from "../../lib/demo-privacy.js";

const {
  supportConversations: conversations,
  supportMessages: messages,
  supportRatings: ratings,
  supportAgentSettings: agentSettings,
  user,
} = schema;

const dayMs = 86_400_000;

// One formatter per zone: building them is the slow part.
const dateFormats = new Map<string, Intl.DateTimeFormat>();
/** The day `at` falls on in `zone`, YYYY-MM-DD. */
function dateIn(at: Date, zone: string) {
  let format = dateFormats.get(zone);
  if (!format) {
    const options = {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    } as const;
    try {
      format = new Intl.DateTimeFormat("en-CA", { ...options, timeZone: zone });
    } catch {
      format = new Intl.DateTimeFormat("en-CA", {
        ...options,
        timeZone: "UTC",
      });
    }
    dateFormats.set(zone, format);
  }
  return format.format(at);
}

/** The `days` dates up to today in `zone`, oldest first. */
function datesTo(now: Date, days: number, zone: string) {
  // Counted on the calendar, so a day the clocks change is still one day.
  const today = Date.parse(`${dateIn(now, zone)}T00:00:00Z`);
  return Array.from({ length: days }, (_, index) =>
    new Date(today - (days - 1 - index) * dayMs).toISOString().slice(0, 10),
  );
}

/** The value at percentile `p` of sorted `values`, nearest-rank. */
export function nearestRank(sorted: number[], p: number) {
  if (!sorted.length) return null;
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)] ?? null;
}

function spread(values: number[]): SupportReportTimes {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    count: sorted.length,
    median: nearestRank(sorted, 50),
    p90: nearestRank(sorted, 90),
  };
}

function tally(scores: string[]): SupportReportRatings {
  const count = (score: string) =>
    scores.filter((each) => each === score).length;
  const good = count("good");
  return {
    good,
    okay: count("okay"),
    bad: count("bad"),
    goodShare: scores.length ? good / scores.length : null,
  };
}

type Message = {
  id: string;
  conversationId: string;
  kind: string;
  event: string | null;
  authorId: string | null;
  agentName: string | null;
  hello: boolean;
  createdAt: Date;
};

/** A team message that answers: anything but a hello from Live. */
const answers = (message: Message) => message.kind === "team" && !message.hello;

const messageFields = {
  id: messages.id,
  conversationId: messages.conversationId,
  kind: messages.kind,
  event: messages.event,
  authorId: messages.authorId,
  agentName: messages.agentName,
  hello: messages.hello,
  createdAt: messages.createdAt,
};
/** The messages Reports read: customers', the team's and "resolved". */
const counted = or(
  inArray(messages.kind, ["customer", "team"]),
  and(eq(messages.kind, "event"), eq(messages.event, "resolved")),
);

/** Who a team reply is from: the agent, or the teammate who wrote it. */
const agentKey = "agent";
const replierOf = (message: Message) =>
  message.agentName ? agentKey : message.authorId;

/**
 * The figures for the last `days` days up to `now`. `hours` are the team's
 * office hours (null: every minute counts).
 */
export async function supportReport(
  db: Database,
  {
    days,
    hours,
    privacy,
    now = new Date(),
  }: {
    days: SupportReportDays;
    hours: SupportHours | null;
    privacy: Privacy;
    now?: Date;
  },
): Promise<SupportReport> {
  const zone = hours?.timezone ?? "UTC";
  const dates = datesTo(now, days, zone);
  const inRange = new Set(dates);
  const dayOf = (at: Date) => dateIn(at, zone);
  // A day either side of the range, then each row's own day decides.
  const since = new Date(now.getTime() - (days + 1) * dayMs);

  const [started, ofStarted, sentSince, rated, agent] = await Promise.all([
    db
      .select({
        id: conversations.id,
        createdAt: conversations.createdAt,
        assigneeId: conversations.assigneeId,
        status: conversations.status,
      })
      .from(conversations)
      .where(gte(conversations.createdAt, since)),
    // The range's conversations' messages, whenever they were sent...
    db
      .select(messageFields)
      .from(messages)
      .innerJoin(conversations, eq(conversations.id, messages.conversationId))
      .where(and(gte(conversations.createdAt, since), counted)),
    // ...and every message sent in it, whichever conversation it's in.
    db
      .select(messageFields)
      .from(messages)
      .where(and(gte(messages.createdAt, since), counted)),
    db
      .select({
        conversationId: ratings.conversationId,
        score: ratings.score,
        assigneeId: ratings.assigneeId,
        createdAt: ratings.createdAt,
        // Whether the agent replied there: a rating nobody had goes to it.
        agentAnswered: sql<boolean>`exists (select 1 from ${messages} where ${messages.conversationId} = ${ratings.conversationId} and ${messages.kind} = 'team' and ${messages.agentName} is not null)`,
      })
      .from(ratings)
      .where(gte(ratings.createdAt, since)),
    db
      .select({ name: agentSettings.name })
      .from(agentSettings)
      .limit(1)
      .then(([row]) => row),
  ]);

  // Both reads, once each, in time order.
  const read = [
    ...new Map(
      [...ofStarted, ...sentSince].map((message) => [message.id, message]),
    ).values(),
  ].sort(
    (a, b) =>
      a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id),
  );
  const real = read.filter(
    (each) => !isSampleConversation(each.conversationId),
  );
  const byConversation = new Map<string, Message[]>();
  for (const message of real) {
    const list = byConversation.get(message.conversationId) ?? [];
    list.push(message);
    byConversation.set(message.conversationId, list);
  }
  // The range's conversations: those whose customer wrote (a hello nobody
  // answered isn't one).
  const window = started.filter(
    (row) =>
      !isSampleConversation(row.id) &&
      inRange.has(dayOf(row.createdAt)) &&
      (byConversation.get(row.id) ?? []).some(
        (each) => each.kind === "customer",
      ),
  );

  // Each conversation of the range: its first response and resolve.
  const firstResponses: number[] = [];
  const resolves: number[] = [];
  const firstBy = new Map<string, number[]>();
  const agentConversations = new Set<string>();
  let notAnswered = 0;
  for (const conversation of window) {
    const list = byConversation.get(conversation.id) ?? [];
    if (list.some((each) => each.kind === "team" && each.agentName))
      agentConversations.add(conversation.id);
    const asked = list.find((each) => each.kind === "customer");
    if (!asked) continue;
    const reply = list.find(
      (each) => answers(each) && each.createdAt > asked.createdAt,
    );
    // One the team closed without a word (spam, say) isn't waiting.
    if (!reply) {
      if (conversation.status !== "resolved") notAnswered++;
    } else {
      const minutes = supportOpenMinutes(
        hours,
        asked.createdAt,
        reply.createdAt,
      );
      firstResponses.push(minutes);
      const who = replierOf(reply);
      if (who) firstBy.set(who, [...(firstBy.get(who) ?? []), minutes]);
    }
    const resolved = list.find(
      (each) => each.event === "resolved" && each.createdAt >= asked.createdAt,
    );
    if (resolved)
      resolves.push(
        supportOpenMinutes(hours, asked.createdAt, resolved.createdAt),
      );
  }

  // Each day: started, the team's replies and the conversations resolved.
  const startedOn = new Map<string, number>();
  for (const conversation of window) {
    const date = dayOf(conversation.createdAt);
    startedOn.set(date, (startedOn.get(date) ?? 0) + 1);
  }
  const repliesOn = new Map<string, number>();
  const resolvedOn = new Map<string, Set<string>>();
  const repliesBy = new Map<string, number>();
  for (const message of real) {
    const date = dayOf(message.createdAt);
    if (!inRange.has(date)) continue;
    if (answers(message)) {
      repliesOn.set(date, (repliesOn.get(date) ?? 0) + 1);
      const who = replierOf(message);
      if (who) repliesBy.set(who, (repliesBy.get(who) ?? 0) + 1);
    } else if (message.event === "resolved") {
      const set = resolvedOn.get(date) ?? new Set<string>();
      set.add(message.conversationId);
      resolvedOn.set(date, set);
    }
  }

  const givenInRange = rated.filter(
    (rating) =>
      !isSampleConversation(rating.conversationId) &&
      inRange.has(dayOf(rating.createdAt)),
  );
  // Every admin, and anyone else who had, answered or was rated.
  const ids = new Set<string>([
    ...window.flatMap((each) => (each.assigneeId ? [each.assigneeId] : [])),
    ...[...repliesBy.keys()].filter((id) => id !== agentKey),
    ...givenInRange.flatMap((each) =>
      each.assigneeId ? [each.assigneeId] : [],
    ),
  ]);
  const team = await db
    .select({ id: user.id, name: user.name, role: user.role })
    .from(user)
    .where(
      ids.size
        ? or(eq(user.role, "admin"), inArray(user.id, [...ids]))
        : eq(user.role, "admin"),
    );
  const people: SupportReportPerson[] = team
    .map((person) => {
      const first = [...(firstBy.get(person.id) ?? [])].sort((a, b) => a - b);
      return {
        id: person.id,
        name: privacy.name(person.name, person.id),
        agent: false,
        conversations: window.filter((each) => each.assigneeId === person.id)
          .length,
        replies: repliesBy.get(person.id) ?? 0,
        firstResponseMedian: nearestRank(first, 50),
        ratings: tally(
          givenInRange
            .filter((rating) => rating.assigneeId === person.id)
            .map((rating) => rating.score),
        ),
      };
    })
    .sort(
      (a, b) =>
        b.replies - a.replies ||
        b.conversations - a.conversations ||
        a.name.localeCompare(b.name),
    );
  const agentRatings = givenInRange
    // Ratings nobody had the conversation for go to the agent where it
    // replied there.
    .filter((rating) => !rating.assigneeId && rating.agentAnswered)
    .map((rating) => rating.score);
  const agentReplies = repliesBy.get(agentKey) ?? 0;
  if (agentReplies || agentConversations.size || agentRatings.length)
    people.push({
      id: null,
      name: agent?.name || "Assistant",
      agent: true,
      conversations: agentConversations.size,
      replies: agentReplies,
      firstResponseMedian: nearestRank(
        [...(firstBy.get(agentKey) ?? [])].sort((a, b) => a - b),
        50,
      ),
      ratings: tally(agentRatings),
    });

  return {
    days,
    from: dates[0] ?? dayOf(now),
    to: dates.at(-1) ?? dayOf(now),
    timezone: zone,
    officeHours: Boolean(hours),
    conversations: window.length,
    notAnswered,
    firstResponse: spread(firstResponses),
    resolve: spread(resolves),
    ratings: tally(givenInRange.map((rating) => rating.score)),
    byDay: dates.map((date) => ({
      date,
      started: startedOn.get(date) ?? 0,
      replies: repliesOn.get(date) ?? 0,
      resolved: resolvedOn.get(date)?.size ?? 0,
    })),
    people,
  };
}

/** Minutes to one decimal place for a spreadsheet; empty for none. */
const minutesCell = (minutes: number | null) =>
  minutes === null ? null : Math.round(minutes * 10) / 10;
const shareCell = (share: number | null) =>
  share === null ? null : Math.round(share * 1000) / 10;

/**
 * The report as CSV: the figures, then a row per day, then a row per
 * person, each with its own header.
 */
export function supportReportCsv(report: SupportReport) {
  const counted = report.officeHours
    ? `Office hours (${report.timezone})`
    : "Every minute (UTC days)";
  return csvLines([
    ["Support report", `${report.from} to ${report.to}`],
    ["Times counted", counted],
    [],
    ["Figure", "Value"],
    ["Conversations", report.conversations],
    ["Not answered yet", report.notAnswered],
    [
      "First response, median (minutes)",
      minutesCell(report.firstResponse.median),
    ],
    [
      "First response, 90th percentile (minutes)",
      minutesCell(report.firstResponse.p90),
    ],
    ["Time to resolve, median (minutes)", minutesCell(report.resolve.median)],
    [
      "Time to resolve, 90th percentile (minutes)",
      minutesCell(report.resolve.p90),
    ],
    ["Rated good", report.ratings.good],
    ["Rated okay", report.ratings.okay],
    ["Rated bad", report.ratings.bad],
    ["Good share (%)", shareCell(report.ratings.goodShare)],
    [],
    ["Date", "Started", "Replies", "Resolved"],
    ...report.byDay.map((day) => [
      day.date,
      day.started,
      day.replies,
      day.resolved,
    ]),
    [],
    [
      "Person",
      "Agent",
      "Conversations",
      "Replies",
      "First response, median (minutes)",
      "Rated good",
      "Rated okay",
      "Rated bad",
    ],
    ...report.people.map((person) => [
      person.name,
      person.agent ? "yes" : "no",
      person.conversations,
      person.replies,
      minutesCell(person.firstResponseMedian),
      person.ratings.good,
      person.ratings.okay,
      person.ratings.bad,
    ]),
  ]);
}
