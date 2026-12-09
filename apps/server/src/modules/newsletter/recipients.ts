/*
 * Who a send goes to (PRD 100): the audience's confirmed subscribers, less
 * suppressed addresses, narrowed by topic, then split by whether they pass
 * the post's lock. A subscriber passes as the member with their address
 * would: a verified account whose workspaces' plans open it (PRD 94's
 * rules, as `plansOf` reads them, prepaid terms included). Without an
 * account they're free. A saved segment of people (PRD 123, part B)
 * narrows each chunk last; one that's been deleted matches nobody.
 */
import {
  type AccessRule,
  type AccessViewer,
  type EmailCopy,
  higherPlan,
  type PeopleSegmentRules,
  type PlanId,
  passes,
  planOfSubscriptions,
  type Segment,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  eq,
  gt,
  inArray,
  schema,
  sql,
} from "@repo/db";
import { matchPeople, segmentRules } from "../automations/segment-match.js";
import { runningGrants, withGrant } from "../billing/plan-grants.js";

const { subscribers, newsletterSuppressions: suppressions } = schema;

/** The viewer each address is, as a lock sees them. */
export async function viewersByEmail(
  db: Pick<Database, "select">,
  emails: string[],
): Promise<Map<string, AccessViewer>> {
  const viewers = new Map<string, AccessViewer>();
  if (!emails.length) return viewers;
  const users = await db
    .select({ id: schema.user.id, email: schema.user.email })
    .from(schema.user)
    .where(
      and(
        inArray(sql`lower(${schema.user.email})`, emails),
        eq(schema.user.emailVerified, true),
      ),
    );
  if (!users.length) return viewers;
  const rows = await db
    .select({
      userId: schema.member.userId,
      organizationId: schema.member.organizationId,
      plan: schema.subscriptions.plan,
      status: schema.subscriptions.status,
    })
    .from(schema.member)
    .leftJoin(
      schema.subscriptions,
      eq(schema.subscriptions.organizationId, schema.member.organizationId),
    )
    .where(
      inArray(
        schema.member.userId,
        users.map((user) => user.id),
      ),
    );
  const byUser = new Map<
    string,
    Map<string, { plan: string | null; status: string }[]>
  >();
  for (const row of rows) {
    const organizations = byUser.get(row.userId) ?? new Map();
    const list = organizations.get(row.organizationId) ?? [];
    if (row.status) list.push({ plan: row.plan, status: row.status });
    organizations.set(row.organizationId, list);
    byUser.set(row.userId, organizations);
  }
  const grants = await runningGrants(
    db,
    rows.map((row) => row.organizationId),
  );
  for (const user of users) {
    const organizations = byUser.get(user.id);
    const plans: PlanId[] = organizations
      ? [
          ...new Set(
            [...organizations].map(([organizationId, list]) =>
              withGrant(planOfSubscriptions(list), grants.get(organizationId)),
            ),
          ),
        ]
      : ["free"];
    viewers.set(user.email.toLowerCase(), {
      signedIn: true,
      plans,
      staff: false,
    });
  }
  return viewers;
}

export type Recipient = {
  subscriberId: string;
  email: string;
  copy: EmailCopy;
  /** Passes the post's lock (or, without one, has a paid plan). */
  paid: boolean;
};

const signedOut: AccessViewer = { signedIn: false, plans: [], staff: false };

/** Their best plan across their workspaces; free without an account. */
export const bestPlan = (viewers: Map<string, AccessViewer>, email: string) =>
  (viewers.get(email)?.plans ?? []).reduce<PlanId>(higherPlan, "free");

/** The addresses (lowercased) a segment's rules match, plans read as a lock reads them. */
export async function matchByPlan(
  db: Pick<Database, "select" | "execute">,
  rules: PeopleSegmentRules,
  emails: string[],
  now: Date,
) {
  return matchPeople(db, rules, emails, {
    now,
    plans: async (wanted) => {
      const viewers = await viewersByEmail(db, wanted);
      return new Map(wanted.map((email) => [email, bestPlan(viewers, email)]));
    },
  });
}

/**
 * Every recipient of a segment, with the copy each gets: the whole post
 * (`full`) for those who pass its lock, or the copy that stops at the
 * break (`free`). `rule` is the post's lock, or null without a break, when
 * "paid" means any paid plan.
 */
export async function recipientsOf(
  db: Pick<Database, "select" | "execute">,
  segment: Segment,
  rule: AccessRule | null,
  { chunk = 2000, now = new Date() }: { chunk?: number; now?: Date } = {},
): Promise<{ recipients: Recipient[]; excluded: number }> {
  const recipients: Recipient[] = [];
  let excluded = 0;
  const paidRule: AccessRule = rule ?? { paid: true };
  const people = segment.segmentId
    ? await segmentRules(db, segment.segmentId)
    : null;
  let after = "";
  for (;;) {
    const rows = await db
      .select({
        id: subscribers.id,
        email: subscribers.email,
        topicIds: subscribers.topicIds,
        suppressed: suppressions.email,
      })
      .from(subscribers)
      .leftJoin(
        suppressions,
        eq(suppressions.email, sql`lower(${subscribers.email})`),
      )
      .where(
        and(eq(subscribers.status, "confirmed"), gt(subscribers.id, after)),
      )
      .orderBy(asc(subscribers.id))
      .limit(chunk);
    if (!rows.length) break;
    after = rows.at(-1)?.id ?? after;
    const wanted = rows.filter((row) => {
      const chose = row.topicIds;
      const topicOk =
        !segment.topics.length ||
        !chose ||
        chose.length === 0 ||
        segment.topics.some((topic) => chose.includes(topic));
      if (row.suppressed || !topicOk) {
        excluded += 1;
        return false;
      }
      return true;
    });
    const viewers = await viewersByEmail(
      db,
      wanted.map((row) => row.email.toLowerCase()),
    );
    const members = people
      ? await matchPeople(
          db,
          people,
          wanted.map((row) => row.email),
          {
            now,
            plans: async (emails) =>
              new Map(emails.map((email) => [email, bestPlan(viewers, email)])),
          },
        )
      : null;
    for (const row of wanted) {
      const email = row.email.toLowerCase();
      if (members && !members.has(email)) {
        excluded += 1;
        continue;
      }
      const viewer = viewers.get(email) ?? signedOut;
      const paid = passes(paidRule, viewer);
      if (
        (segment.audience === "paid" && !paid) ||
        (segment.audience === "free" && paid)
      ) {
        excluded += 1;
        continue;
      }
      recipients.push({
        subscriberId: row.id,
        email,
        copy: !rule || paid ? "full" : "free",
        paid,
      });
    }
    if (rows.length < chunk) break;
  }
  return { recipients, excluded };
}
