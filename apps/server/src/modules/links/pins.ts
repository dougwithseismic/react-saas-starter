/*
 * Pins (PRD 149): a destination that's a page of the site can open one
 * variant of a test on that page. A pin is the test's id and the variant's
 * key, kept beside the destination it belongs to (the link, a device's
 * destination, a rotation arm, a scheduled swap). A new pin is checked
 * against its destination's page; a pin kept from before goes when its
 * destination's page changes. A pin whose test ended or whose variant is
 * gone opens the page as published, and Admin → Links says so.
 */
import {
  type LinkPageTest,
  type LinkPin,
  type LinkPinProblem,
  type LinkRotation,
  type LinkTargetPins,
  type LinkTargets,
  type LinkVariantResults,
  linkDevices,
  linkPageSlug,
  rotationArms,
  samePage,
} from "@repo/contracts";
import { type Database, sql } from "@repo/db";
import { HTTPException } from "hono/http-exception";

const unprocessable = (message: string) => new HTTPException(422, { message });

/** A test as pins need it: where it is, its state and its variants. */
export type PinTest = LinkPageTest & {
  /** The page it's on, by slug; null for a product page's test. */
  pageSlug: string | null;
};

type TestRow = {
  id: string;
  name: string;
  status: LinkPageTest["status"];
  page_slug: string;
  product_id: string | null;
  variants: { key: string; name: string }[] | null;
};

const testOf = (row: TestRow): PinTest => ({
  id: row.id,
  name: row.name,
  status: row.status,
  // A product page's test shows one product only: not a page's.
  pageSlug: row.product_id ? null : row.page_slug,
  variants: row.variants ?? [],
});

/** `= any(values)`, as one parameter; an empty list matches nothing. */
const anyText = (values: string[]) => sql`= any(${sql.param(values)}::text[])`;

const testsSql = (where: ReturnType<typeof sql>) => sql`
  select e.id, e.name, e.status, p.slug as page_slug, e.product_id,
    (select json_agg(json_build_object('key', v.key, 'name', v.name)
        order by v.position)
      from experiment_variants v where v.experiment_id = e.id) as variants
  from experiments e join pages p on p.id = e.page_id
  where ${where}
  order by e.created_at`;

/** These tests, by id; a deleted one is missing. */
export async function testsById(db: Database, ids: Iterable<string>) {
  const list = [...new Set(ids)];
  if (list.length === 0) return new Map<string, PinTest>();
  const result = await db.execute<TestRow>(
    testsSql(sql`e.id ${anyText(list)}`),
  );
  return new Map(result.rows.map((row) => [row.id, testOf(row)]));
}

/** Each page's tests a pin can name (any but completed), by page slug. */
export async function testsOnPages(db: Database, slugs: Iterable<string>) {
  const list = [...new Set(slugs)];
  const byPage = new Map<string, LinkPageTest[]>();
  if (list.length === 0) return byPage;
  const result = await db.execute<TestRow>(
    testsSql(
      sql`p.slug ${anyText(list)} and e.product_id is null and e.status <> 'completed'`,
    ),
  );
  for (const row of result.rows) {
    const { pageSlug, ...test } = testOf(row);
    byPage.set(row.page_slug, [...(byPage.get(row.page_slug) ?? []), test]);
  }
  return byPage;
}

const samePin = (a: LinkPin | null, b: LinkPin | null | undefined) =>
  Boolean(
    a &&
      b &&
      a.experimentId === b.experimentId &&
      a.variantKey === b.variantKey,
  );

/** Why a pin no longer opens its variant, or null while it does. */
export function pinProblemOf(
  pin: LinkPin,
  tests: Map<string, PinTest>,
): LinkPinProblem | null {
  const test = tests.get(pin.experimentId);
  if (!test?.variants.some((each) => each.key === pin.variantKey))
    return "gone";
  return test.status === "completed" ? "ended" : null;
}

/** What a pin opens, said for a refusal: a pin that can't be kept. */
function pinRefusal(
  destination: string | null,
  pin: LinkPin,
  test: PinTest | undefined,
) {
  const slug = destination ? linkPageSlug(destination) : null;
  if (slug === null)
    return "Only a page of this site can open a variant of its test.";
  if (!test) return "That test doesn't exist.";
  if (test.pageSlug !== slug) return "That test isn't on this page.";
  if (test.status === "completed")
    return "That test has ended, so the page opens as published. Pick “Whatever the test shows”.";
  if (!test.variants.some((each) => each.key === pin.variantKey))
    return `That test has no variant ${pin.variantKey.toUpperCase()}.`;
  return null;
}

/** One destination's pin as asked for, and what it had before, if anything. */
export type PinSlot = {
  destination: string | null;
  pin: LinkPin | null;
  stored?: { destination: string; pin: LinkPin | null } | null;
};

/**
 * The pins to keep, slot by slot. A pin the slot already had stays while
 * its destination opens the same page, even if its test has ended since
 * (Admin → Links flags that), and goes once the page changes. A new pin
 * is checked against its destination: refused unless that page has the
 * test, not completed, with that variant.
 */
export async function settlePins(
  db: Database,
  slots: PinSlot[],
): Promise<(LinkPin | null)[]> {
  // The slot's stored destination, when it asks for the pin it had.
  const kept = (slot: PinSlot) =>
    slot.stored && samePin(slot.pin, slot.stored.pin) ? slot.stored : null;
  const tests = await testsById(
    db,
    slots.flatMap((slot) =>
      slot.pin && !kept(slot) ? [slot.pin.experimentId] : [],
    ),
  );
  return slots.map((slot) => {
    if (!slot.pin) return null;
    const stored = kept(slot);
    if (stored)
      return slot.destination && samePage(slot.destination, stored.destination)
        ? slot.pin
        : null;
    const refusal = pinRefusal(
      slot.destination,
      slot.pin,
      tests.get(slot.pin.experimentId),
    );
    if (refusal) throw unprocessable(refusal);
    return slot.pin;
  });
}

/** Device pins as slots, against the devices' destinations old and new. */
export function devicePinSlots(
  targets: LinkTargets,
  pins: LinkTargetPins,
  stored: { targets: LinkTargets; pins: LinkTargetPins } | null,
): PinSlot[] {
  return linkDevices.map((device) => {
    const before = stored?.targets[device];
    return {
      destination: targets[device] ?? null,
      // A device without a destination has nothing to pin.
      pin: targets[device] ? (pins[device] ?? null) : null,
      stored: before
        ? { destination: before, pin: stored?.pins[device] ?? null }
        : null,
    };
  });
}

/** Device pins back from settled slots, by device. */
export function devicePinsOf(settled: (LinkPin | null)[]): LinkTargetPins {
  const pins: LinkTargetPins = {};
  linkDevices.forEach((device, index) => {
    const pin = settled[index];
    if (pin) pins[device] = pin;
  });
  return pins;
}

/** A rotation's own arms (not the link's "a") as slots, matched by key. */
export function armPinSlots(
  rotation: Pick<LinkRotation, "arms">,
  stored: Pick<LinkRotation, "arms"> | null,
): PinSlot[] {
  return rotation.arms.map((arm) => {
    const before = stored?.arms.find((each) => each.key === arm.key);
    return {
      destination: arm.destination,
      pin: arm.pin ?? null,
      stored: before
        ? { destination: before.destination, pin: before.pin ?? null }
        : null,
    };
  });
}

/** Every pin a visit can reach on a link now: its own, devices', arms'. */
export function livePins(link: {
  destination: string;
  pin: LinkPin | null;
  targets: LinkTargets;
  targetPins: LinkTargetPins;
  rotation: LinkRotation;
}): LinkPin[] {
  const pins: (LinkPin | null)[] = [link.pin];
  for (const device of linkDevices)
    if (link.targets[device]) pins.push(link.targetPins[device] ?? null);
  if (link.rotation.on)
    for (const arm of rotationArms(link.rotation, link.destination).slice(1))
      pins.push(arm.pin);
  return pins.filter((pin): pin is LinkPin => pin !== null);
}

/** The first of a link's live pins that no longer opens its variant, and why. */
export function linkPinProblem(
  pins: LinkPin[],
  tests: Map<string, PinTest>,
): { pin: LinkPin; problem: LinkPinProblem } | null {
  for (const pin of pins) {
    const problem = pinProblemOf(pin, tests);
    if (problem) return { pin, problem };
  }
  return null;
}

/**
 * The pin an agent asks for by variant key, on a destination's page: the
 * named test, or the page's only test that isn't completed.
 */
export async function pinFor(
  db: Database,
  destination: string,
  variant: string,
  experimentId?: string,
): Promise<LinkPin> {
  const slug = linkPageSlug(destination);
  if (slug === null)
    throw unprocessable(
      "Only a page of this site can open a variant of its test.",
    );
  const tests = (await testsOnPages(db, [slug])).get(slug) ?? [];
  const named = experimentId
    ? tests.filter((test) => test.id === experimentId)
    : tests;
  if (named.length === 0)
    throw unprocessable(
      experimentId
        ? "That test isn't on this page, or it has ended."
        : "This page has no test to pick a variant from.",
    );
  if (named.length > 1)
    throw unprocessable(
      `This page has ${named.length} tests: name one as experiment (${named.map((test) => `${test.id}, ${test.name}`).join("; ")}).`,
    );
  const test = named[0] as LinkPageTest;
  if (!test.variants.some((each) => each.key === variant))
    throw unprocessable(
      `That test's variants are ${test.variants.map((each) => `${each.key} (${each.name})`).join(", ")}.`,
    );
  return { experimentId: test.id, variantKey: variant };
}

type SplitRow = {
  experiment_id: string;
  name: string;
  status: LinkPageTest["status"];
  page_slug: string;
  key: string;
  variant_name: string;
  visitors: number;
  conversions: number;
  pinned: number;
};

/**
 * A link's page tests, by variant: every test it brought people into, and
 * any test on its pages now that isn't completed, with the visitors it
 * brought to each variant, how many converted and how many it pinned.
 */
export async function linkVariantResults(
  db: Database,
  linkId: string,
  link: { destinations: string[]; pins: LinkPin[] },
): Promise<LinkVariantResults> {
  const slugs = [
    ...new Set(link.destinations.flatMap((each) => linkPageSlug(each) ?? [])),
  ];
  const result = await db.execute<SplitRow>(sql`
    select e.id as experiment_id, e.name, e.status, p.slug as page_slug,
      v.key, v.name as variant_name,
      count(a.id)::int as visitors,
      count(a.converted_at)::int as conversions,
      (count(a.id) filter (where a.pinned))::int as pinned
    from experiments e
    join pages p on p.id = e.page_id
    join experiment_variants v on v.experiment_id = e.id
    left join experiment_assignments a
      on a.variant_id = v.id and a.link_id = ${linkId}
    where e.id in (
        select experiment_id from experiment_assignments
        where link_id = ${linkId}
      )
      or (p.slug ${anyText(slugs)}
        and e.product_id is null and e.status <> 'completed')
    group by e.id, p.slug, v.id
    order by e.created_at, v.position`);
  const tests = new Map<string, LinkVariantResults["tests"][number]>();
  for (const row of result.rows) {
    const test = tests.get(row.experiment_id) ?? {
      experimentId: row.experiment_id,
      name: row.name,
      status: row.status,
      pageSlug: row.page_slug,
      pinned:
        link.pins.find((pin) => pin.experimentId === row.experiment_id)
          ?.variantKey ?? null,
      variants: [],
    };
    test.variants.push({
      key: row.key,
      name: row.variant_name,
      visitors: Number(row.visitors),
      conversions: Number(row.conversions),
      pinnedVisitors: Number(row.pinned),
    });
    tests.set(row.experiment_id, test);
  }
  return { tests: [...tests.values()] };
}
