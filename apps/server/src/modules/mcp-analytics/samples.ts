/*
 * Sample agent activity (PRD 113, part A2): made-up MCP calls, so the
 * read-only demo's Agents → Analytics has a board to read, and a new site
 * sees what it will show before an agent calls. The callers are the demo
 * organisation's sample people (Priya, Marcus and Lena at
 * northwind.example, never a real account) and three signed-out visitors,
 * through Claude Code, Cursor, VS Code and ChatGPT (known harnesses only,
 * so no caller-supplied name), with the errors, slow calls, sessions and
 * listings real use has.
 *
 * - Each UTC day's calls are the same whenever they're made (a generator
 *   seeded by the day) and carry `sample_mcp_v1_` ids, the generator's
 *   version and then the day and place, so writing a day again adds only
 *   the calls not there yet, and a changed generator writes new ids rather
 *   than mixing into the old ones. The `sample_mcp_` prefix alone is what
 *   makes a call a sample, wherever one is told apart. Their sessions are
 *   `c:sample_…` and `d:sample_…`, so the read-only demo reads them whole
 *   (PRD 114).
 * - Installed, they fill the 30 whole days the call log keeps, up to now.
 *   Their `job_runs` row (`mcp-sample-activity`) says they're installed and
 *   how far they reach. While it's there, the hourly upkeep
 *   (modules/agent-tools/prune.ts) adds the calls made since and deletes the
 *   day that has left the 30, so the board stays a month deep, starts on a
 *   whole day, and today fills in as the day goes.
 * - They're never rolled up (rollups.ts leaves them out), and the report
 *   reads them from the call log on rolled-up days too, so removing them
 *   leaves every rollup as true as it was. They count wherever calls count,
 *   as sample orders do in the store's numbers, get_mcp_usage included, and
 *   never reach PostHog: they're written here, never through record().
 * - Most sessions say what the person was doing (part B's intent), as an
 *   agent filling the `context` argument would, worded a couple of ways so
 *   the Intents view groups them; and now and then an agent asks for what
 *   it didn't find (part B's request_capability), sometimes rating the
 *   server, with `sample_mcp_v1_req_` ids. Both are drawn from generators of
 *   their own, so the calls are the same as before part B: calls written
 *   then have no intent, and the board fills in as the upkeep adds days.
 * - Removing them deletes the row and every sample call in one transaction,
 *   and notes the removal even when there was nothing to remove. An upkeep
 *   holds the row locked while it adds, so a removal waits for it or the
 *   upkeep finds the row gone.
 *
 * The demo script adds and removes them with the rest of the sample data
 * (demo/sample-data.ts). The site patch adds them once where the template
 * is: not while they're there, and never after they were removed (a second
 * row, `mcp-sample-activity-removed`, says so). An admin removes them in
 * Agents → Analytics. Each add and removal is in the audit log.
 */
import { randomUUID } from "node:crypto";
import {
  detectHarness,
  mcpAnalyticsLimits,
  sampleDataPrefix,
} from "@repo/contracts";
import {
  and,
  type Database,
  eq,
  gte,
  inArray,
  lt,
  not,
  schema,
  sql,
  type Transaction,
} from "@repo/db";
import { type Random, seeded } from "../experiments/stats.js";
import { userCallerKey } from "./client.js";
import { conversationKey, derivedKey } from "./sessions.js";

const {
  agentToolCalls: calls,
  agentCapabilityRequests: requests,
  auditLog,
  jobRuns,
} = schema;
const hour = 3_600_000;
const day = 24 * hour;

/** The job_runs row that says sample activity is installed, and how far. */
export const sampleActivityJob = "mcp-sample-activity";
/** The row that says it was removed, so the site patch never adds it again. */
export const sampleActivityRemoved = `${sampleActivityJob}-removed`;
// Every sample call's id starts sample_mcp_ (underscores escaped for LIKE),
// then the generator's version: a change to what it makes is a new version,
// so its calls are new rows, never mixed into the old ones' ids.
const idPattern = `${sampleDataPrefix}mcp_`.replaceAll("_", "\\_");
const generatorVersion = "v1";
// And every session's key c:sample_… or d:sample_…, which the read-only
// demo reads whole (privacy.ts), as it reads sample ids.
const sampleSession = (key: string) =>
  `${key.slice(0, 2)}${sampleDataPrefix}${key.slice(2)}`;

type Person = { id: string; name: string; email: string };
// The demo organisation's made-up teammates (demo/sample-affiliate.ts), at
// the same ids and addresses, whether or not that sample is there.
const person = (key: string, name: string): Person => ({
  id: `${sampleDataPrefix}user_${key}`,
  name,
  email: `${key}@northwind.example`,
});
const priya = person("priya", "Priya Shah");
const marcus = person("marcus", "Marcus Reed");
const lena = person("lena", "Lena Fischer");
// Signed-out callers, keyed as a visitor's hashed address would be.
const visitors = ["n:sample_visitor_a", "n:sample_visitor_b"];
const partner = "n:sample_visitor_c";

/** Who each sample caller is: a sample person, or null for a visitor. */
const callers = new Map<string, Person | null>([
  ...[priya, marcus, lena].map(
    (who) => [userCallerKey(who.id), who] as [string, Person],
  ),
  ...[...visitors, partner].map((key) => [key, null] as [string, null]),
]);

/** The sample person behind a call's caller key, or null. */
export function sampleCallerOf(callerKey: string | null) {
  return (callerKey && callers.get(callerKey)) || null;
}

/**
 * Sample calls: the id alone says so, whatever became of the caller key.
 * The pattern is written out, not bound, so the planner matches it to the
 * partial index on these calls (agent_tool_calls_sample_idx) in any plan,
 * and reports and the removal read only them.
 */
export const sampleCalls = sql`${calls.id} like ${sql.raw(`'${idPattern}%'`)}`;
/** Sample capability requests (part B), by the same prefix. */
export const sampleRequests = sql`${requests.id} like ${sql.raw(`'${idPattern}%'`)}`;
/** Every call but the samples: together they're every call, once. */
export const realCalls = not(sampleCalls);

/**
 * The listings a sample session stands for, as its client would make them:
 * Claude Code lists the tools; the others say hello first.
 */
export const sampleListingsPerSession = (harness: string) =>
  harness === "Claude Code" ? 1 : 2;

type Client = {
  name: string;
  userAgent?: string;
  version: string;
  protocol: string;
  /** Who calls through it signed in. Visitors use it too. */
  person: Person | null;
  /** It names its conversations, so each session is its own (else derived). */
  conversations: boolean;
};
const clients: (readonly [Client, number])[] = [
  [
    {
      name: "claude-code",
      version: "2.1.4",
      protocol: "2026-07-28",
      person: priya,
      conversations: true,
    },
    5,
  ],
  [
    {
      name: "cursor-vscode",
      version: "2.3.1",
      protocol: "2025-06-18",
      person: marcus,
      conversations: false,
    },
    3,
  ],
  [
    {
      name: "Visual Studio Code",
      version: "1.107.0",
      protocol: "2025-06-18",
      person: lena,
      conversations: false,
    },
    1.5,
  ],
  // Visitors asking ChatGPT about the site, through the public tools.
  [
    {
      name: "openai-mcp",
      userAgent: "openai-mcp/1.0.0 (ChatGPT; +https://openai.com/bot)",
      version: "1.0.0",
      protocol: "2025-06-18",
      person: null,
      conversations: true,
    },
    0.8,
  ],
];
const harnesses = new Map(
  clients.map(([client]) => [
    client,
    detectHarness({ clientName: client.name, userAgent: client.userAgent }),
  ]),
);

type Tool = {
  name: string;
  // Typical time, how often it fails and how, and the argument names sent.
  ms: number;
  fails: number;
  failure: [type: string, code: string, message: string];
  args: (random: Random) => string[];
};
const none = () => [];
const internal: Tool["failure"] = [
  "internal_error",
  "INTERNAL_ERROR",
  "Something went wrong",
];
const adminTools: (readonly [Tool, number])[] = [
  [
    {
      name: "get_experiments_dashboard",
      ms: 90,
      fails: 0.01,
      failure: internal,
      args: none,
    },
    6,
  ],
  [
    {
      name: "get_experiment_results",
      ms: 140,
      fails: 0.05,
      failure: ["not_found", "NOT_FOUND", "No experiment has that id"],
      args: () => ["experimentId"],
    },
    5,
  ],
  [
    {
      name: "get_page_text",
      ms: 70,
      fails: 0.02,
      failure: ["not_found", "NOT_FOUND", "No page has that address"],
      args: (random) => (random() < 0.7 ? ["path"] : ["pageId"]),
    },
    4,
  ],
  [
    {
      name: "propose_page_edit",
      ms: 260,
      fails: 0.08,
      failure: ["invalid_input", "INVALID_INPUT", "edits: Expected an array"],
      args: () => ["pageId", "baseUpdatedAt", "edits"],
    },
    2,
  ],
  [
    {
      name: "list_form_submissions",
      ms: 120,
      fails: 0.02,
      failure: ["invalid_input", "INVALID_INPUT", "formId: Required"],
      args: (random) => (random() < 0.5 ? ["formId"] : ["formId", "status"]),
    },
    2,
  ],
  [
    {
      name: "get_mcp_usage",
      ms: 180,
      fails: 0.01,
      failure: internal,
      args: (random) => (random() < 0.6 ? ["range"] : ["range", "harness"]),
    },
    1,
  ],
  [
    {
      name: "get_site_audit",
      ms: 380,
      fails: 0.03,
      failure: ["timeout", "TOOL_ERROR", "The tool ran past its time limit"],
      args: none,
    },
    1,
  ],
];
const publicTool = (name: string, ms: number): Tool => ({
  name,
  ms,
  fails: 0,
  failure: internal,
  args: none,
});
const publicTools: (readonly [Tool, number])[] = [
  [publicTool("list_site_pages", 30), 3],
  [publicTool("get_pricing", 25), 2],
  [publicTool("get_affiliate_terms", 35), 1],
];
// A tool Cursor's agent guesses at, which this server doesn't have.
const missing: Tool = {
  name: "create_page",
  ms: 3,
  fails: 1,
  failure: ["unknown_tool", "NOT_FOUND", "No such tool"],
  args: () => ["title", "path"],
};
const timeLimitMs = 10_000;

// What the people agents help are doing (part B), each said two ways, as
// different agents would put it.
const teamIntents: (readonly [string, number])[] = [
  [
    "Checking which pricing experiment is winning so the team can pick a variant before Friday's launch",
    3,
  ],
  ["Seeing which pricing test variant is winning before Friday's launch", 2],
  ["Updating the pricing page copy to match the new annual plan discount", 2],
  ["Changing the pricing page text for the annual plan discount", 1],
  ["Summarising this week's contact form submissions for the sales meeting", 2],
  ["Summarising contact form submissions for the weekly sales meeting", 1],
  [
    "Auditing the site for broken links and slow pages before the redesign goes live",
    1,
  ],
  ["Finding which agent tools fail most often and why", 1],
];
const visitorIntents: (readonly [string, number])[] = [
  [
    "Comparing this product's pricing plans for a five-person marketing team",
    3,
  ],
  ["Comparing pricing plans for a small marketing team", 2],
  ["Finding out what the affiliate program pays and how to join", 2],
];
// How many sessions say what they're doing.
const intentShare = 0.7;

type Request = {
  // Its group, as storing them would make it: requests worded alike.
  group: string;
  goal: string;
  wanted: string;
  suggested: string[];
  team: boolean;
};
// What agents asked for (part B), and the tools they were pointed to.
const asked: (readonly [Request, number])[] = [
  [
    {
      group: "page",
      goal: "Adding a landing page for the spring sale",
      wanted: "A tool to create a new page from a title and path",
      suggested: ["propose_page_edit", "get_page_text", "list_site_pages"],
      team: true,
    },
    3,
  ],
  [
    {
      group: "page",
      goal: "Making a new page for the webinar sign-up",
      wanted: "Create a new page with a title and a path",
      suggested: ["propose_page_edit", "get_page_text", "list_site_pages"],
      team: true,
    },
    2,
  ],
  [
    {
      group: "schedule",
      goal: "Publishing the launch announcement at 9am on Monday",
      wanted: "A tool to schedule a page to publish at a set time",
      suggested: ["propose_page_edit", "get_page_text"],
      team: true,
    },
    2,
  ],
  [
    {
      group: "traffic",
      goal: "Reporting last month's signups by traffic source",
      wanted: "Read access to traffic and conversion numbers by source",
      suggested: ["get_experiments_dashboard", "get_site_audit"],
      team: true,
    },
    2,
  ],
  [
    {
      group: "trial",
      goal: "Signing up after comparing the plans",
      wanted: "A way to start a free trial from the chat",
      suggested: ["get_pricing"],
      team: false,
    },
    2,
  ],
];
const notes: (readonly [readonly [number, string], number])[] = [
  [
    [
      4,
      "The experiment tools are clear and quick; page editing needs a way to create pages.",
    ],
    2,
  ],
  [[5, "Pricing and terms answered everything I was asked."], 1],
  [[3, "Proposals work, but I couldn't schedule anything."], 1],
];

function pick<T>(random: Random, items: readonly (readonly [T, number])[]) {
  const total = items.reduce((sum, [, weight]) => sum + weight, 0);
  let at = random() * total;
  for (const [item, weight] of items) {
    at -= weight;
    if (at < 0) return item;
  }
  return (items.at(-1) as readonly [T, number])[0];
}

export type SampleCall = typeof calls.$inferInsert & {
  createdAt: Date;
  callerKey: string;
  harness: string;
};

/**
 * One UTC day's sample calls (the day as its start in ms), the same
 * whenever they're made: busier on weekdays, on a slow four-week swell,
 * mostly in Europe's afternoon and America's morning.
 */
export function sampleCallsOn(start: number): SampleCall[] {
  const number = Math.floor(start / day);
  const random = seeded(113_000 + number);
  const weekday = new Date(start).getUTCDay();
  const weekend = weekday === 0 || weekday === 6;
  const swell = 10 + 3 * Math.sin((number / 27) * 2 * Math.PI);
  const sessions = Math.round((swell + random() * 5) * (weekend ? 0.45 : 1));
  const stamp = new Date(start).toISOString().slice(0, 10).replaceAll("-", "");
  const rows: SampleCall[] = [];
  // Intents come from a generator of their own, so the calls are as they
  // were before part B.
  const says = seeded(226_000 + number);
  for (let n = 0; n < sessions; n++) {
    const client = pick(random, clients);
    const harness = harnesses.get(client) as string;
    const visitor = !client.person || random() < 0.25;
    const intent =
      says() < intentShare
        ? pick(says, visitor ? visitorIntents : teamIntents)
        : null;
    const callerKey = !client.person
      ? partner
      : visitor
        ? (visitors[n % visitors.length] as string)
        : userCallerKey(client.person.id);
    // Between 01:00 and 22:30, so no session runs into the next day.
    const opens = 14 + (random() + random() + random() - 1.5) * 8;
    let at = start + Math.min(22.5, Math.max(1, opens)) * hour;
    const length = 3 + Math.floor(random() * 8);
    for (let call = 0; call < length; call++) {
      const tool =
        harness === "Cursor" && !visitor && random() < 0.12
          ? missing
          : pick(random, visitor ? publicTools : adminTools);
      const failed = random() < tool.fails;
      const [errorType, errorCode, errorMessage] = tool.failure;
      rows.push({
        id: `${sampleDataPrefix}mcp_${generatorVersion}_${stamp}_${String(rows.length).padStart(4, "0")}`,
        tool: tool.name,
        userId: null,
        audience: visitor ? "public" : "admin",
        source: "mcp",
        ok: !failed,
        durationMs:
          failed && errorType === "timeout"
            ? timeLimitMs
            : Math.max(1, Math.round(tool.ms * (0.5 + random() ** 2 * 3))),
        errorCode: failed ? errorCode : null,
        clientName: client.name,
        clientVersion: client.version,
        harness,
        protocolVersion: client.protocol,
        errorType: failed ? errorType : null,
        errorMessage: failed ? errorMessage : null,
        callerKey,
        sessionKey: client.conversations
          ? sampleSession(
              conversationKey(callerKey, harness, `sample-${stamp}-${n}`),
            )
          : null,
        argKeys: tool.args(random),
        intent,
        intentSource: intent ? "context_parameter" : null,
        createdAt: new Date(at),
      });
      at += (20 + random() * 220) * 1000;
    }
  }
  // The rest share a session as sessions.ts derives one: calls by one
  // caller from one harness less than 30 minutes apart.
  const open = new Map<string, { key: string; last: number }>();
  for (const row of rows
    .filter((row) => !row.sessionKey)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    const id = `${row.callerKey}\n${row.harness}`;
    const time = row.createdAt.getTime();
    const run = open.get(id);
    if (run && time - run.last < mcpAnalyticsLimits.sessionGapMs) {
      run.last = time;
      row.sessionKey = run.key;
    } else {
      const key = sampleSession(derivedKey(row.callerKey, row.harness, time));
      open.set(id, { key, last: time });
      row.sessionKey = key;
    }
  }
  return rows;
}

type SampleRequest = typeof requests.$inferInsert & {
  createdAt: Date;
};

/**
 * One UTC day's sample capability requests (part B): none to two, the same
 * whenever they're made, each in the group of those worded alike.
 */
function sampleRequestsOn(start: number): SampleRequest[] {
  const number = Math.floor(start / day);
  const random = seeded(339_000 + number);
  const weekday = new Date(start).getUTCDay();
  const count = Math.floor(random() * (weekday === 0 || weekday === 6 ? 2 : 3));
  const stamp = new Date(start).toISOString().slice(0, 10).replaceAll("-", "");
  const rows: SampleRequest[] = [];
  for (let n = 0; n < count; n++) {
    const request = pick(random, asked);
    const client = request.team
      ? (pick(random, clients.slice(0, 3)) as Client)
      : (clients[3]?.[0] as Client);
    const harness = harnesses.get(client) as string;
    const callerKey = client.person
      ? userCallerKey(client.person.id)
      : (visitors[n % visitors.length] as string);
    const note = random() < 0.4 ? pick(random, notes) : null;
    rows.push({
      id: `${sampleDataPrefix}mcp_${generatorVersion}_req_${stamp}_${n}`,
      groupKey: `r:${sampleDataPrefix}mcp_${generatorVersion}_req_${request.group}`,
      goal: request.goal,
      wanted: request.wanted,
      rating: note?.[0] ?? null,
      feedback: note?.[1] ?? null,
      suggested: request.suggested,
      userId: null,
      callerKey,
      harness,
      clientVersion: client.version,
      sessionKey: sampleSession(
        conversationKey(callerKey, harness, `sample-req-${stamp}-${n}`),
      ),
      createdAt: new Date(start + (9 + random() * 9) * hour),
    });
  }
  return rows;
}

/** What a day's generator `on` makes from `from` up to `to` (ms). */
function between<Row extends { createdAt: Date }>(
  on: (start: number) => Row[],
  from: number,
  to: number,
) {
  const rows: Row[] = [];
  for (let start = Math.floor(from / day) * day; start < to; start += day)
    for (const row of on(start)) {
      const time = row.createdAt.getTime();
      if (time >= from && time < to) rows.push(row);
    }
  return rows;
}

/** The first day sample activity fills: the 30 the call log keeps. */
const firstDay = (at: number) =>
  Math.floor(at / day) * day - (mcpAnalyticsLimits.rawDays - 1) * day;

/**
 * Sample calls as of `at`: those on the 30 whole days it fills. One the
 * upkeep hasn't deleted yet (in the hour after midnight UTC) isn't read.
 */
export const sampleCallsAt = (at: Date) =>
  and(sampleCalls, gte(calls.createdAt, new Date(firstDay(at.getTime()))));

/**
 * How far sample activity reaches (the upkeep's last top-up), or null when
 * none is installed. A period compared with one before it counts that
 * one's samples only as far back from its end, so like meets like.
 */
export async function sampleActivityReach(db: Database) {
  const [row] = await db
    .select({ at: jobRuns.lastRunAt })
    .from(jobRuns)
    .where(eq(jobRuns.name, sampleActivityJob));
  return row?.at ?? null;
}

/** The sample calls made from `from` up to `to` (ms). */
export function sampleCallsBetween(from: number, to: number) {
  return between(sampleCallsOn, from, to);
}

/**
 * Writes the calls (and part B's requests) made from `from` up to `to` not
 * there yet; returns how many calls it wrote.
 */
async function insertBetween(tx: Transaction, from: number, to: number) {
  const asks = between(sampleRequestsOn, from, to);
  if (asks.length)
    await tx
      .insert(requests)
      .values(asks)
      .onConflictDoNothing({ target: requests.id });
  return insertCalls(tx, sampleCallsBetween(from, to));
}

/** Writes calls not there yet; returns how many it wrote. */
async function insertCalls(tx: Transaction, rows: SampleCall[]) {
  let added = 0;
  for (let at = 0; at < rows.length; at += 500) {
    const result = await tx
      .insert(calls)
      .values(rows.slice(at, at + 500))
      .onConflictDoNothing({ target: calls.id });
    added += result.rowCount ?? 0;
  }
  return added;
}

/** Who added or removed them, for the audit log. */
export type SampleActivityActor = { actorId: string; actorEmail: string };
const scriptActor: SampleActivityActor = {
  actorId: "sample-data",
  actorEmail: "Sample data script",
};
// The entries the script and the site patch write are the sample's own, so
// the read-only demo reads them whole (PRD 114); an admin's removal from
// the board is audited by its route, as any admin's change is.
const auditId = () => `${sampleDataPrefix}audit_mcp_${randomUUID()}`;

/**
 * Writes the sample calls of the last 30 days up to `at` and marks them
 * installed, in one transaction. Again, it adds only calls not there yet.
 * A first install is in the audit log, by `actor`. Returns how many calls
 * it added.
 */
export async function installSampleActivity(
  db: Database | Transaction,
  {
    at = new Date(),
    actor = scriptActor,
  }: { at?: Date; actor?: SampleActivityActor } = {},
) {
  return (db as Database).transaction(async (tx) => {
    const [fresh] = await tx
      .insert(jobRuns)
      .values({ name: sampleActivityJob, lastRunAt: at })
      .onConflictDoNothing({ target: jobRuns.name })
      .returning({ name: jobRuns.name });
    if (!fresh)
      await tx
        .update(jobRuns)
        .set({ lastRunAt: sql`greatest(${jobRuns.lastRunAt}, ${at})` })
        .where(eq(jobRuns.name, sampleActivityJob));
    const time = at.getTime();
    const added = await insertBetween(tx, firstDay(time), time);
    if (fresh)
      await tx.insert(auditLog).values({
        id: auditId(),
        createdAt: at,
        actorId: actor.actorId,
        actorEmail: actor.actorEmail,
        action: "mcp_analytics.samples_added",
        targetType: null,
        details: { calls: added },
      });
    return added;
  });
}

/**
 * The hourly upkeep's part: while sample activity is installed, adds the
 * calls made since it last reached, up to `at`, and deletes those on the
 * day that has left the 30 (the prune cuts at 30 days to the minute, so
 * the samples would start partway through a day). It holds the row locked
 * until it's done, so a removal waits for it. Returns how many calls it
 * added, or null when none is installed.
 */
export async function topUpSampleActivity(db: Database, at = new Date()) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(jobRuns)
      .where(eq(jobRuns.name, sampleActivityJob))
      .for("update");
    if (!row) return null;
    const time = at.getTime();
    const oldest = new Date(firstDay(time));
    await tx.delete(calls).where(and(sampleCalls, lt(calls.createdAt, oldest)));
    await tx
      .delete(requests)
      .where(and(sampleRequests, lt(requests.createdAt, oldest)));
    const from = Math.max(row.lastRunAt.getTime(), firstDay(time));
    if (from >= time) return 0;
    const added = await insertBetween(tx, from, time);
    await tx
      .update(jobRuns)
      .set({ lastRunAt: at })
      .where(eq(jobRuns.name, sampleActivityJob));
    return added;
  });
}

/**
 * Deletes every sample call and the row that keeps them coming, in one
 * transaction, and notes the removal for the site patch, even with nothing
 * to remove, so a site patch after it never adds them. Recorded by `actor`
 * when there was something to remove (null where the request's audit rule
 * records it). Nothing was rolled up from them. Returns how many calls went.
 */
export async function removeSampleActivity(
  db: Database | Transaction,
  {
    at = new Date(),
    actor = scriptActor,
  }: { at?: Date; actor?: SampleActivityActor | null } = {},
) {
  return (db as Database).transaction(async (tx) => {
    const marker = await tx
      .delete(jobRuns)
      .where(eq(jobRuns.name, sampleActivityJob))
      .returning({ name: jobRuns.name });
    const gone = await tx.delete(calls).where(sampleCalls);
    await tx.delete(requests).where(sampleRequests);
    const removed = gone.rowCount ?? 0;
    await tx
      .insert(jobRuns)
      .values({ name: sampleActivityRemoved, lastRunAt: at })
      .onConflictDoUpdate({ target: jobRuns.name, set: { lastRunAt: at } });
    if (actor && (marker.length || removed))
      await tx.insert(auditLog).values({
        id: auditId(),
        createdAt: at,
        actorId: actor.actorId,
        actorEmail: actor.actorEmail,
        action: "mcp_analytics.samples_removed",
        targetType: null,
        details: { calls: removed },
      });
    return removed;
  });
}

/**
 * The site patch's add: once, where the template is. Not while they're
 * there, nor after they were removed. Says what it did, or would do with
 * `apply` false, in one line.
 */
export async function sitePatchSampleActivity(
  tx: Transaction,
  {
    apply,
    at,
    actor,
  }: { apply: boolean; at: Date; actor: SampleActivityActor },
) {
  // One at a time, so two patches can't both find none.
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext(${sampleActivityJob}))`,
  );
  const rows = await tx
    .select({ name: jobRuns.name })
    .from(jobRuns)
    .where(inArray(jobRuns.name, [sampleActivityJob, sampleActivityRemoved]));
  const had = (name: string) => rows.some((row) => row.name === name);
  const reason = had(sampleActivityJob)
    ? "it's already there"
    : had(sampleActivityRemoved)
      ? "it was removed before"
      : null;
  if (reason)
    return `MCP analytics: no sample agent activity added, because ${reason}.`;
  const time = at.getTime();
  const count = apply
    ? await installSampleActivity(tx, { at, actor })
    : sampleCallsBetween(firstDay(time), time).length;
  return `MCP analytics: ${apply ? "added" : "adds"} ${count.toLocaleString("en")} sample agent calls over the last 30 days, kept up to date every hour. Agents → Analytics can remove them.`;
}
