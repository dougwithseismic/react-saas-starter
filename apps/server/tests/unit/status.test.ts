import assert from "node:assert/strict";
import test from "node:test";
import {
  overallStatus,
  type PageContent,
  type StatusComponent,
  statusSchema,
} from "@repo/contracts";
import {
  footerLinkKey,
  type PatchAction,
  pageFingerprint,
  planSitePatch,
  type StoredPage,
  type TemplatePageRow,
  templateRows,
  withNewLinks,
} from "../../src/modules/pages/template-patch.js";
import { statusFeed } from "../../src/modules/status/rss.js";
import { nextState } from "../../src/modules/status/service.js";

const at = new Date("2026-12-03T10:00:00Z");
const later = (minutes: number) => new Date(at.getTime() + minutes * 60_000);

test("a component is degraded after two failures in a row, and up again after one pass", () => {
  const first = nextState(undefined, { ok: true }, at);
  assert.deepEqual(first, {
    state: "up",
    failures: 0,
    since: at,
    detail: null,
  });
  // One failure is a blip: still up.
  const blip = nextState(first, { ok: false, detail: "HTTP 502" }, later(1));
  assert.equal(blip.state, "up");
  assert.equal(blip.failures, 1);
  assert.equal(blip.since, at);
  assert.equal(blip.detail, "HTTP 502");
  // The second in a row: degraded, since now.
  const down = nextState(blip, { ok: false, detail: "HTTP 502" }, later(2));
  assert.equal(down.state, "degraded");
  assert.equal(down.failures, 2);
  assert.deepEqual(down.since, later(2));
  // Still failing: still degraded, since the same minute.
  const still = nextState(down, { ok: false }, later(3));
  assert.equal(still.state, "degraded");
  assert.deepEqual(still.since, later(2));
  // One pass brings it back and forgets why it failed.
  const back = nextState(still, { ok: true }, later(4));
  assert.deepEqual(back, {
    state: "up",
    failures: 0,
    since: later(4),
    detail: null,
  });
  // A pass between failures starts the count again.
  const again = nextState(
    nextState(back, { ok: false }, later(5)),
    { ok: true },
    later(6),
  );
  assert.equal(
    nextState(again, { ok: false }, later(7)).state,
    "up",
    "one failure after a pass",
  );
});

test("a feature with no settings is off, not failing", () => {
  const off = nextState(undefined, { ok: false, off: true }, at);
  assert.deepEqual(off, { state: "off", failures: 0, since: at, detail: null });
  assert.equal(nextState(off, { ok: true }, later(1)).state, "up");
});

const component = (
  id: StatusComponent["id"],
  state: StatusComponent["state"],
): StatusComponent => ({
  id,
  name: id,
  description: "",
  state,
  since: null,
  uptime: null,
  days: [],
});
const incident = (impact: "minor" | "major") => ({
  id: "i",
  title: "t",
  impact,
  status: "investigating" as const,
  components: [],
  createdAt: at.toISOString(),
  updatedAt: at.toISOString(),
  resolvedAt: null,
  updates: [],
});

test("the overall line says all is well only when it is", () => {
  const up = [component("api", "up"), component("database", "up")];
  assert.deepEqual(overallStatus(up, []), {
    state: "operational",
    text: "All systems operational",
  });
  assert.deepEqual(
    overallStatus([component("api", "degraded"), up[1] as never], []),
    { state: "degraded", text: "One system is degraded" },
  );
  assert.equal(
    overallStatus(
      [component("api", "degraded"), component("web", "degraded")],
      [],
    ).text,
    "Some systems are degraded",
  );
  assert.deepEqual(overallStatus(up, [incident("minor")]), {
    state: "degraded",
    text: "We're looking into an issue",
  });
  assert.deepEqual(overallStatus(up, [incident("major")]), {
    state: "outage",
    text: "Major outage",
  });
});

test("the public shape has no room for who wrote a note or why a check failed", () => {
  const parsed = statusSchema.parse({
    overall: { state: "operational", text: "All systems operational" },
    components: [
      { ...component("api", "up"), detail: "ECONNREFUSED 10.0.0.4:5432" },
    ],
    incidents: {
      open: [{ ...incident("minor"), createdBy: "user_1" }],
      recent: [],
    },
    checkedAt: null,
  });
  const text = JSON.stringify(parsed);
  assert.doesNotMatch(text, /ECONNREFUSED|10\.0\.0\.4|user_1|createdBy/);
});

test("the feed has an item per update, linked to its incident, escaped", () => {
  const feed = statusFeed(
    [
      {
        id: "u2",
        incidentId: "inc1",
        status: "resolved",
        message: "Fixed <script> & done",
        createdAt: later(30),
        title: "Emails & sign-in",
      },
      {
        id: "u1",
        incidentId: "inc1",
        status: "investigating",
        message: "Looking",
        createdAt: at,
        title: "Emails & sign-in",
      },
    ],
    { origin: "https://example.com", siteName: "Acme" },
  );
  assert.match(feed, /^<\?xml/);
  assert.match(feed, /<title>Acme status<\/title>/);
  assert.match(feed, /<link>https:\/\/example.com\/status<\/link>/);
  assert.match(
    feed,
    /<atom:link href="https:\/\/example.com\/status\/rss.xml" rel="self"/,
  );
  assert.equal(feed.match(/<item>/g)?.length, 2);
  assert.match(feed, /<title>Resolved: Emails &amp; sign-in<\/title>/);
  assert.match(feed, /<title>Investigating: Emails &amp; sign-in<\/title>/);
  assert.match(
    feed,
    /<link>https:\/\/example.com\/status#incident-inc1<\/link>/,
  );
  assert.match(feed, /#update-u2<\/guid>/);
  assert.match(feed, /Fixed &lt;script&gt; &amp; done/);
  assert.doesNotMatch(feed, /<script>/);
  assert.match(feed, /<lastBuildDate>Thu, 03 Dec 2026 10:30:00 GMT/);
  // With nothing posted, still a valid channel.
  const empty = statusFeed([], {
    origin: "https://example.com",
    siteName: "A",
  });
  assert.doesNotMatch(empty, /<item>|lastBuildDate/);
  assert.match(empty, /<\/channel>/);
});

// The footer patch (PRD 72): the site's footer gains the link to /status.

type Node = {
  type: { resolvedName: string };
  props: Record<string, unknown>;
  nodes: string[];
};
type Column = { title: string; links: { label: string; href: string }[] };

const rows = templateRows();
const footer = rows.find((page) => page.slug === "site-footer");
if (!footer) throw new Error("No site-footer template page");
const footerOf = (content: unknown) =>
  Object.values(content as Record<string, Node>).find(
    (node) => node.type.resolvedName === "SiteFooter",
  ) as Node;
const columnsOf = (content: unknown) =>
  footerOf(content).props.columns as Column[];
const hrefs = (content: unknown, title: string) =>
  columnsOf(content)
    .find((column) => column.title === title)
    ?.links.map((link) => link.href);

/** The template's footer as a release before PRD 72 wrote it: no /status. */
function withoutStatus(page: TemplatePageRow): TemplatePageRow {
  const content = structuredClone(page.content);
  for (const column of columnsOf(content))
    column.links = column.links.filter((link) => link.href !== "/status");
  return { ...page, content };
}

const storedFrom = (
  page: TemplatePageRow,
  change: Partial<StoredPage> = {},
): StoredPage => {
  const snapshot = {
    title: page.title,
    description: page.description,
    content: page.content,
  };
  return {
    id: "id-site-footer",
    slug: page.slug,
    ...structuredClone(snapshot),
    published: structuredClone(snapshot),
    busy: [],
    ...change,
  };
};
/** A person's edit, published: the stored copy and its published one. */
function edited(page: TemplatePageRow, edit: (content: unknown) => void) {
  const stored = storedFrom(page);
  edit(stored.content);
  stored.published = {
    title: stored.title,
    description: stored.description,
    content: structuredClone(stored.content),
  };
  return stored;
}
/** What the footer patch adds to a stored footer. */
const linksFor = (stored: StoredPage, offered?: string[]) =>
  withNewLinks(stored.content as PageContent, footer.content, offered);
const planFor = (stored: StoredPage, known: string[] = []) =>
  planSitePatch({
    template: rows,
    stored: [stored],
    known: { "site-footer": known },
    installed: true,
  }).find((action) => action.slug === "site-footer") as PatchAction;

test("the template's footer links to /status after the changelog", () => {
  const resources = hrefs(footer.content, "Resources") ?? [];
  assert.equal(
    resources[resources.indexOf("/changelog") + 1],
    "/status",
    resources.join(" "),
  );
});

test("a footer as an older release left it is made the template's", () => {
  const old = withoutStatus(footer);
  const action = planFor(storedFrom(old), [pageFingerprint(old)]);
  assert.equal(action.kind, "replace");
});

test("an edited footer gets the status link in its draft, after the changelog, and keeps the person's edits", () => {
  const old = withoutStatus(footer);
  const stored = edited(old, (content) => {
    const about = columnsOf(content)[0] as Column;
    about.links[0] = { label: "Our story", href: "/about" };
    (footerOf(content).props as Record<string, unknown>).ticker = "ACME";
  });
  const action = planFor(stored, [pageFingerprint(old)]);
  assert.equal(action.kind, "draft");
  const draft = action as Extract<PatchAction, { kind: "draft" }>;
  assert.deepEqual(draft.linked, ["Status (/status)"]);
  assert.ok(draft.keys.includes(footerLinkKey("/status")));
  assert.deepEqual(draft.added, []);
  const resources = hrefs(draft.content, "Resources") ?? [];
  assert.equal(resources[resources.indexOf("/changelog") + 1], "/status");
  assert.equal(resources.filter((href) => href === "/status").length, 1);
  // The person's words stay.
  assert.equal(columnsOf(draft.content)[0]?.links[0]?.label, "Our story");
  assert.equal(footerOf(draft.content).props.ticker, "ACME");
  // The stored footer itself isn't changed.
  assert.ok(!hrefs(stored.content, "Resources")?.includes("/status"));
});

test("offered once: a person who took the status link out isn't offered it again", () => {
  const old = withoutStatus(footer);
  const stored = edited(old, (content) => {
    (footerOf(content).props as Record<string, unknown>).ticker = "ACME";
  });
  stored.offered = [footerLinkKey("/status")];
  const action = planFor(stored, [pageFingerprint(old)]);
  assert.equal(action.kind, "leave");
  assert.match(
    (action as Extract<PatchAction, { kind: "leave" }>).reason,
    /offered to it before/,
  );
  assert.equal(linksFor(stored, stored.offered).linked.length, 0);
});

test("a footer that links to /status anywhere isn't given it twice", () => {
  const old = withoutStatus(footer);
  const stored = edited(old, (content) => {
    columnsOf(content)[0]?.links.push({ label: "Uptime", href: "/status" });
  });
  const next = linksFor(stored);
  assert.deepEqual(next.linked, []);
  assert.equal(planFor(stored, [pageFingerprint(old)]).kind, "leave");
});

test("a footer without a Resources column gets the link in its last column, and a full one gets none", () => {
  const old = withoutStatus(footer);
  const renamed = edited(old, (content) => {
    const columns = columnsOf(content);
    footerOf(content).props.columns = [
      { title: "Company", links: columns[0]?.links ?? [] },
      { title: "More", links: [{ label: "Blog", href: "/blog" }] },
    ];
  });
  const next = linksFor(renamed);
  // The newsletter's archive (PRD 106, part B) is offered as well.
  assert.deepEqual(hrefs(next.content, "More"), [
    "/blog",
    "/newsletter",
    "/status",
  ]);
  assert.ok(!hrefs(next.content, "Company")?.includes("/status"));

  const full = edited(old, (content) => {
    footerOf(content).props.columns = [
      {
        title: "Resources",
        links: Array.from({ length: 16 }, (_, n) => ({
          label: `Link ${n}`,
          href: `/link-${n}`,
        })),
      },
    ];
  });
  assert.deepEqual(linksFor(full).linked, []);
});

test("a title matches its column whatever the case", () => {
  const old = withoutStatus(footer);
  const stored = edited(old, (content) => {
    for (const column of columnsOf(content))
      column.title = column.title.toUpperCase();
  });
  const next = linksFor(stored);
  assert.ok(hrefs(next.content, "RESOURCES")?.includes("/status"));
});
