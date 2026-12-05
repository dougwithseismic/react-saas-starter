/*
 * Who a segment's rules match (PRD 123, part B), for many addresses at
 * once: a newsletter send's chunk of subscribers, a segment's count, or
 * the one person an automation is checking. Each kind of fact is read once
 * per call, and only when a rule needs it: tags (`automation_tags`), paid
 * store orders not refunded, and confirmed subscriptions. Plans come from
 * the caller, who knows how it reads them (the newsletter by address,
 * automations by the run's account at the engine's clock).
 */
import {
  type PeopleSegmentRules,
  type PersonCondition,
  type PlanId,
  peopleSegmentRulesSchema,
} from "@repo/contracts";
import { and, type Database, eq, inArray, schema, sql } from "@repo/db";

const { automationTags: tags, peopleSegments, subscribers } = schema;
const day = 24 * 60 * 60 * 1000;

type Reader = Pick<Database, "select" | "execute">;
type Purchase = { at: Date; product: string | null };

export type MatchOptions = {
  /** Each address's best plan; only called when a rule is about plans. */
  plans: (emails: string[]) => Promise<Map<string, PlanId>>;
  now: Date;
};

/**
 * Which of these segments exist, each held (`for share`) until the caller's
 * transaction ends, so a delete can't land between the check and the save
 * that names them (a delete locks its segment `for update`).
 */
export async function segmentsFound(
  tx: Pick<Database, "select">,
  ids: string[],
): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await tx
    .select({ id: peopleSegments.id })
    .from(peopleSegments)
    .where(inArray(peopleSegments.id, ids))
    .for("share");
  return new Set(rows.map((row) => row.id));
}

/** Rules nobody passes (any of none). */
const nobody: PeopleSegmentRules = { match: "any", conditions: [] };

/** Rules as stored; ones that no longer read match nobody. */
export function readSegmentRules(stored: unknown): PeopleSegmentRules {
  const parsed = peopleSegmentRulesSchema.safeParse(stored);
  return parsed.success ? parsed.data : nobody;
}

/**
 * A saved segment's rules. A segment that's gone, or whose rules no longer
 * read, matches nobody rather than everyone.
 */
export async function segmentRules(
  db: Pick<Database, "select">,
  segmentId: string,
): Promise<PeopleSegmentRules> {
  const [found] = await db
    .select({ rules: peopleSegments.rules })
    .from(peopleSegments)
    .where(eq(peopleSegments.id, segmentId));
  return found ? readSegmentRules(found.rules) : nobody;
}

/** The addresses (lowercased) the rules match. */
export async function matchPeople(
  db: Reader,
  rules: PeopleSegmentRules,
  given: string[],
  options: MatchOptions,
): Promise<Set<string>> {
  const emails = [...new Set(given.map((email) => email.toLowerCase()))];
  if (!emails.length) return new Set();
  const wants = (...types: PersonCondition["type"][]) =>
    rules.conditions.some((condition) => types.includes(condition.type));

  const tagged = new Map<string, Set<string>>();
  if (wants("has_tag", "lacks_tag")) {
    const named = rules.conditions.flatMap((condition) =>
      condition.type === "has_tag" || condition.type === "lacks_tag"
        ? [condition.tag]
        : [],
    );
    const rows = await db
      .select({ email: tags.email, tag: tags.tag })
      .from(tags)
      .where(and(inArray(tags.email, emails), inArray(tags.tag, named)));
    for (const row of rows)
      tagged.set(row.email, (tagged.get(row.email) ?? new Set()).add(row.tag));
  }

  const subscribed = new Set<string>();
  if (wants("subscribed")) {
    const rows = await db
      .select({ email: subscribers.email })
      .from(subscribers)
      .where(
        and(
          inArray(subscribers.email, emails),
          eq(subscribers.status, "confirmed"),
        ),
      );
    for (const row of rows) subscribed.add(row.email.toLowerCase());
  }

  const bought = new Map<string, Purchase[]>();
  if (wants("bought", "not_bought")) {
    const rows = await db.execute<{
      email: string;
      paid_at: string;
      slug: string | null;
    }>(sql`
      select lower(o.email) as email, o.paid_at, p.slug
      from store_orders o
      left join store_order_items i on i.order_id = o.id
      left join store_products p on p.id = i.product_id
      where o.paid_at is not null
        and o.refunded_at is null
        and lower(o.email) in (${sql.join(
          emails.map((email) => sql`${email}`),
          sql`, `,
        )})
    `);
    for (const row of rows.rows) {
      const list = bought.get(row.email) ?? [];
      list.push({ at: new Date(row.paid_at), product: row.slug });
      bought.set(row.email, list);
    }
  }

  const plans = wants("plan")
    ? await options.plans(emails)
    : new Map<string, PlanId>();

  const holds = (condition: PersonCondition, email: string) => {
    switch (condition.type) {
      case "plan":
        return condition.plans.includes(plans.get(email) ?? "free");
      case "has_tag":
        return tagged.get(email)?.has(condition.tag) ?? false;
      case "lacks_tag":
        return !tagged.get(email)?.has(condition.tag);
      case "subscribed":
        return subscribed.has(email);
      case "bought":
      case "not_bought": {
        const since = condition.days
          ? options.now.getTime() - condition.days * day
          : null;
        const any = (bought.get(email) ?? []).some(
          (purchase) =>
            (condition.product === null ||
              purchase.product === condition.product) &&
            (since === null || purchase.at.getTime() >= since),
        );
        return condition.type === "bought" ? any : !any;
      }
    }
  };

  const matched = new Set<string>();
  for (const email of emails) {
    const each = (condition: PersonCondition) => holds(condition, email);
    if (
      rules.match === "all"
        ? rules.conditions.every(each)
        : rules.conditions.some(each)
    )
      matched.add(email);
  }
  return matched;
}
