import assert from "node:assert/strict";
import test from "node:test";
import {
  type AccessViewer,
  answerLock,
  asksForEmail,
  defaultMeterSettings,
  effectiveAccess,
  everyoneViewer,
  lockContent,
  lockedPageNode,
  meterMonth,
  meterResets,
  meterResetWords,
  meterSettingsSchema,
  meterWords,
  nextLockLift,
  opensAtWords,
  type PageLock,
  passes,
  paywallEmailInputSchema,
  readAnswerAccess,
  readMeterSettings,
  withMeterNote,
} from "@repo/contracts";
import { addressBlock } from "../../src/lib/client-ip.js";
import { isBot } from "../../src/modules/experiments/visitor.js";
import {
  byEarnings,
  oneDeletedRow,
} from "../../src/modules/paywalls/service.js";
import { asksEmail } from "../../src/modules/paywalls/site.js";

/*
 * Free reads, "Free with your email" and early access (PRD 94, part B):
 * the month a read counts in and when it starts again, the words a reader
 * sees, the note on a page opened with a free read, who the email rule
 * passes, and locks lifting at their date on the server's clock.
 */

type Tree = Record<
  string,
  { props: Record<string, unknown>; nodes: string[]; parent?: string }
>;
const node = (id: string, parent = "ROOT", nodes: string[] = []) => ({
  [id]: {
    type: { resolvedName: "Text" },
    props: { text: id },
    nodes,
    parent,
  },
});
const page = (...ids: string[]) =>
  ({
    ROOT: {
      type: { resolvedName: "Page" },
      isCanvas: true,
      props: {},
      nodes: ids,
    },
    ...Object.assign({}, ...ids.map((id) => node(id))),
  }) as Tree;
const signedIn = (plans: AccessViewer["plans"]): AccessViewer => ({
  signedIn: true,
  plans,
  staff: false,
});

test("free reads count by the month in the site's time zone", () => {
  // 23:30 UTC on 30 November is already December in Berlin.
  const late = new Date("2026-11-30T23:30:00Z");
  assert.equal(meterMonth(late, "UTC"), "2026-11");
  assert.equal(meterMonth(late, "Europe/Berlin"), "2026-12");
  assert.equal(meterMonth(late, "America/Los_Angeles"), "2026-11");
  // Midnight on the 1st of next month, there.
  assert.equal(meterResets(late, "UTC"), "2026-12-01T00:00:00.000Z");
  assert.equal(meterResets(late, "Europe/Berlin"), "2026-12-31T23:00:00.000Z");
  assert.equal(
    meterResets(late, "America/Los_Angeles"),
    "2026-12-01T08:00:00.000Z",
  );
  // December rolls into January of the next year.
  assert.equal(
    meterResets(new Date("2026-12-15T12:00:00Z"), "UTC"),
    "2027-01-01T00:00:00.000Z",
  );
  // A zone this server doesn't know reads as UTC, never throws.
  assert.equal(meterMonth(late, "Mars/Olympus"), "2026-11");
  assert.equal(meterMonth(late, ""), "2026-11");
});

test("the meter's words are the real counts, with nothing invented", () => {
  assert.equal(
    meterWords({ limit: 3, left: 2 }),
    "2 of 3 free reads left this month.",
  );
  assert.equal(
    meterWords({ limit: 1, left: 1 }),
    "1 of 1 free read left this month.",
  );
  assert.equal(
    meterWords({ limit: 3, left: 0 }),
    "You've used your 3 free reads this month.",
  );
  assert.equal(
    meterWords({ limit: 1, left: 0 }),
    "You've used your free read this month.",
  );
  assert.equal(
    meterResetWords("2026-12-31T23:00:00.000Z", "Europe/Berlin"),
    "1 January",
  );
  assert.equal(meterResetWords("2027-01-01T00:00:00.000Z"), "1 January");
});

test("the meter's settings: 0 to 30 a month, 3 by default, 0 is off", () => {
  assert.deepEqual(defaultMeterSettings, { reads: 3 });
  assert.deepEqual(readMeterSettings(null), { reads: 3 });
  assert.deepEqual(readMeterSettings({ reads: 0 }), { reads: 0 });
  assert.deepEqual(readMeterSettings({ reads: 99 }), { reads: 3 });
  assert.equal(meterSettingsSchema.safeParse({ reads: 31 }).success, false);
  assert.equal(meterSettingsSchema.safeParse({ reads: -1 }).success, false);
  assert.equal(meterSettingsSchema.safeParse({ reads: 1.5 }).success, false);
  assert.equal(
    meterSettingsSchema.safeParse({ reads: 3, extra: true }).success,
    false,
  );
});

test("a page opened on a free read gets its note at the lock's cut, once", () => {
  const tree = page("intro", "body", "more");
  const lock = { rule: { paid: true }, paywall: "pw-1", visible: 1 } as const;
  const noted = withMeterNote(tree, lock) as Tree;
  assert.deepEqual(noted.ROOT?.nodes, [
    "intro",
    lockedPageNode,
    "body",
    "more",
  ]);
  assert.deepEqual(noted[lockedPageNode]?.props, {
    rule: { paid: true },
    paywall: "pw-1",
    otherwise: "paywall",
    metered: true,
  });
  // Everything a member reads is still there.
  assert.ok(noted.body && noted.more);
  // Again, it moves rather than doubles.
  const twice = withMeterNote(noted, { ...lock, visible: 2 }) as Tree;
  assert.deepEqual(twice.ROOT?.nodes, [
    "intro",
    "body",
    lockedPageNode,
    "more",
  ]);
  // Past the end, it closes the page; without a rule, nothing changes.
  assert.deepEqual(
    (withMeterNote(tree, { ...lock, visible: 9 }) as Tree).ROOT?.nodes,
    ["intro", "body", "more", lockedPageNode],
  );
  assert.equal(withMeterNote(tree, { ...lock, rule: null }), tree);
});

test("the email rule passes a subscriber, a paying member and staff only", () => {
  const rule = { email: true } as const;
  assert.equal(passes(rule, everyoneViewer), false);
  assert.equal(passes(rule, { ...everyoneViewer, subscriber: true }), true);
  assert.equal(passes(rule, signedIn(["free"])), false);
  assert.equal(passes(rule, { ...signedIn(["free"]), subscriber: true }), true);
  assert.equal(passes(rule, signedIn(["pro"])), true);
  assert.equal(passes(rule, { signedIn: true, plans: [], staff: true }), true);
  // Being a subscriber opens no plan's lock.
  assert.equal(
    passes({ paid: true }, { ...signedIn(["free"]), subscriber: true }),
    false,
  );
  assert.equal(
    passes({ signedIn: true }, { ...everyoneViewer, subscriber: true }),
    false,
  );
});

test("early access: members first, everyone from the date, on the server's clock", () => {
  const opensAt = "2026-12-15T09:00:00.000Z";
  const before = new Date("2026-12-15T08:59:59Z");
  const after = new Date("2026-12-15T09:00:00Z");
  const lock: PageLock = {
    rule: { paid: true },
    paywall: null,
    visible: 1,
    opensAt,
  };
  const tree = page("intro", "body");

  const sealed = lockContent(tree, everyoneViewer, lock, before);
  assert.deepEqual((sealed.content as Tree).ROOT?.nodes, [
    "intro",
    lockedPageNode,
  ]);
  assert.equal((sealed.content as Tree).body, undefined);
  assert.equal(
    (sealed.content as Tree)[lockedPageNode]?.props.opensAt,
    opensAt,
  );
  assert.equal(sealed.sealed[0]?.opensAt, opensAt);
  // A member reads it before the date.
  assert.equal(
    lockContent(tree, signedIn(["pro"]), lock, before).content,
    tree,
  );
  // From the date, everyone does, with nothing to publish.
  assert.equal(lockContent(tree, everyoneViewer, lock, after).content, tree);

  // The same for a Locked block.
  const block = {
    ...page("intro"),
    gate: {
      type: { resolvedName: "Locked" },
      isCanvas: true,
      props: { rule: { signedIn: true }, otherwise: "paywall", opensAt },
      nodes: ["secret"],
      parent: "ROOT",
    },
    ...node("secret", "gate"),
  } as Tree;
  (block.ROOT as { nodes: string[] }).nodes.push("gate");
  const blockBefore = lockContent(block, everyoneViewer, null, before);
  assert.equal((blockBefore.content as Tree).secret, undefined);
  assert.equal(blockBefore.sealed[0]?.opensAt, opensAt);
  assert.equal(lockContent(block, everyoneViewer, null, after).content, block);
  assert.equal(nextLockLift([block], before), opensAt);
  assert.equal(nextLockLift([block], after), null);
  assert.equal(nextLockLift([tree, null], before), null);

  // A page's own early access, and a folder's, stop applying at the date.
  const own = { access: lock, over: [] };
  assert.equal(effectiveAccess(own, new Map(), before)?.from.scope, "page");
  assert.equal(effectiveAccess(own, new Map(), after), null);
  const folders = new Map([["club", lock]]);
  const inFolder = { access: null, over: ["club"] };
  assert.equal(
    effectiveAccess(inFolder, folders, before)?.from.scope,
    "folder",
  );
  assert.equal(effectiveAccess(inFolder, folders, after), null);

  // An answer's, too.
  assert.ok(answerLock({ rule: { paid: true }, opensAt }, before));
  assert.equal(answerLock({ rule: { paid: true }, opensAt }, after), null);
  assert.equal(answerLock(null), null);
  // An answer's setting this build can't read still locks.
  assert.ok(readAnswerAccess({ rule: { nonsense: 1 } })?.rule);

  assert.equal(
    opensAtWords(opensAt, "Europe/London"),
    "Open to everyone from 09:00 GMT on 15 December 2026.",
  );
});

test("a locked page that allows free reads says so when it's sealed", () => {
  const tree = page("intro", "body");
  const metered: PageLock = {
    rule: { paid: true },
    paywall: null,
    visible: 1,
    meter: true,
  };
  const sealed = lockContent(tree, everyoneViewer, metered);
  assert.equal((sealed.content as Tree)[lockedPageNode]?.props.meter, true);
  assert.equal(sealed.sealed[0]?.meter, true);
  // A course's lesson never takes a free read.
  const lesson = lockContent(tree, everyoneViewer, {
    ...metered,
    course: "course-1",
  });
  assert.equal(
    (lesson.content as Tree)[lockedPageNode]?.props.meter,
    undefined,
  );
  assert.equal(lesson.sealed[0]?.meter, undefined);
});

test("bots and crawlers, and a request with no user agent, never use a read", () => {
  assert.equal(isBot(undefined), true);
  assert.equal(isBot(""), true);
  assert.equal(isBot("Googlebot/2.1 (+http://www.google.com/bot.html)"), true);
  assert.equal(
    isBot(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
    ),
    false,
  );
});

test("Free with your email reads a page of the site and a real address", () => {
  const base = { consent: "Yes, email me", path: "/guides/one" };
  const parsed = paywallEmailInputSchema.parse({
    ...base,
    email: "  Reader@Example.COM ",
  });
  assert.equal(parsed.email, "reader@example.com");
  // Signed in, no address is sent: the account's is used.
  assert.equal(paywallEmailInputSchema.safeParse(base).success, true);
  for (const path of ["//evil.example", "https://evil.example", "guides"])
    assert.equal(
      paywallEmailInputSchema.safeParse({ ...base, path }).success,
      false,
      path,
    );
  assert.equal(
    paywallEmailInputSchema.safeParse({ ...base, consent: " " }).success,
    false,
  );
  assert.equal(
    paywallEmailInputSchema.safeParse({ ...base, email: "nope" }).success,
    false,
  );
});

test("new readers are counted by an IPv4 address, or an IPv6 address's /64", () => {
  assert.equal(addressBlock("203.0.113.7"), "203.0.113.7");
  assert.equal(addressBlock("::ffff:203.0.113.7"), "::ffff:203.0.113.7");
  assert.equal(
    addressBlock("2001:db8:85a3:8d3:1319:8a2e:370:7348"),
    "2001:db8:85a3:8d3::/64",
  );
  assert.equal(addressBlock("2001:db8:85a3:8d3::1"), "2001:db8:85a3:8d3::/64");
  assert.equal(addressBlock("2001:0DB8:0:0001::abcd"), "2001:db8:0:1::/64");
  assert.equal(addressBlock("2001:db8::1"), "2001:db8:0:0::/64");
  assert.equal(addressBlock("::1"), "0:0:0:0::/64");
  assert.equal(addressBlock("unknown"), "unknown");
});

test("a lock that asks for an email is known by its rule, or a Locked block's", () => {
  assert.equal(asksEmail({ email: true }), true);
  assert.equal(asksEmail({ paid: true }), false);
  assert.equal(asksEmail(null), false);
  const locked = (rule: unknown) => ({
    gate: { type: { resolvedName: "Locked" }, props: { rule }, nodes: [] },
  });
  assert.equal(asksForEmail({ rule: { email: true } }, []), true);
  assert.equal(asksForEmail({ rule: { paid: true } }, []), false);
  assert.equal(asksForEmail(null, [locked({ email: true })]), true);
  assert.equal(
    asksForEmail(null, [undefined, locked({ signedIn: true })]),
    false,
  );
});

test("paywalls since deleted earn as one row", () => {
  const row = (id: string, deleted: boolean, shows: number, usd: number) => ({
    id,
    title: deleted ? "A deleted paywall" : id,
    deleted,
    shows,
    clicks: 1,
    conversions: 0,
    mrr: usd ? [{ currency: "usd", amount: usd }] : [],
    // A store sale's takings merge the same way.
    sales: usd ? [{ currency: "eur", amount: usd * 2 }] : [],
    joined: 1,
  });
  const one = [row("a", false, 5, 0), row("x", true, 7, 0)];
  assert.deepEqual(oneDeletedRow(one), one);
  const merged = oneDeletedRow([
    row("x", true, 7, 500),
    row("a", false, 9, 0),
    row("y", true, 1, 250),
  ]);
  assert.deepEqual(
    merged.map((each) => [each.id, each.shows]),
    [
      ["a", 9],
      ["deleted", 8],
    ],
  );
  assert.deepEqual(merged[1], {
    id: "deleted",
    title: "Paywalls since deleted",
    deleted: true,
    shows: 8,
    clicks: 2,
    conversions: 0,
    mrr: [{ currency: "usd", amount: 750 }],
    sales: [{ currency: "eur", amount: 1500 }],
    joined: 2,
  });
});

test("the earnings rows sort the same whether or not any were merged", () => {
  const row = (
    id: string,
    deleted: boolean,
    shows: number,
    conversions: number,
    joined: number,
  ) => ({
    id,
    title: id,
    deleted,
    shows,
    clicks: 0,
    conversions,
    mrr: [],
    sales: [],
    joined,
  });
  // Rows with no events (addresses given only) come after, in the order
  // of the addresses given; nothing depends on a second deleted paywall.
  const rows = [
    row("given-1", false, 0, 0, 1),
    row("a", false, 9, 1, 0),
    row("given-4", false, 0, 0, 4),
    row("x", true, 20, 0, 0),
  ];
  const order = (list: typeof rows) =>
    oneDeletedRow(list)
      .sort(byEarnings)
      .map((each) => each.id);
  assert.deepEqual(order(rows), ["a", "x", "given-4", "given-1"]);
  assert.deepEqual(order([...rows, row("y", true, 1, 0, 0)]), [
    "a",
    "deleted",
    "given-4",
    "given-1",
  ]);
});
