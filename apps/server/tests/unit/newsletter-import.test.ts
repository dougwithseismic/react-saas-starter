import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import test from "node:test";
import {
  NewsletterImportError,
  type NewsletterImportFile,
  newsletterImportInputSchema,
  parseNewsletterPosts,
  parseNewsletterSubscribers,
} from "@repo/contracts";

/*
 * Reading newsletter exports (PRD 100, part C1): Substack's zip, beehiiv's
 * posts CSV, Ghost's JSON and Kit's feed as posts, split at each platform's
 * paywall and locked to the right readers; and each platform's subscriber
 * list as who is still subscribed, who left, who bounced, and who never
 * confirmed (they don't come over).
 */

const root = new URL("../fixtures/newsletter-import/", import.meta.url);

/** A platform's fixture folder as the browser sends it: names with folders. */
function exportOf(platform: string, only?: RegExp): NewsletterImportFile[] {
  const base = new URL(`${platform}/`, root);
  const files: NewsletterImportFile[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(new URL(dir, base))) {
      const name = `${dir}${entry}`;
      if (statSync(new URL(name, base)).isDirectory()) walk(`${name}/`);
      else if (!only || only.test(name))
        files.push({ name, text: readFileSync(new URL(name, base), "utf8") });
    }
  };
  walk("");
  return files;
}

test("Substack posts: paywall split, members-only, drafts, skipped rows", () => {
  const read = parseNewsletterPosts("substack", exportOf("substack"));
  assert.equal(read.rows, 6);
  const byKey = new Map(read.posts.map((post) => [post.key, post]));
  assert.deepEqual([...byKey.keys()].sort(), [
    "substack:101RUN",
    "substack:102RUN",
    "substack:103RUN",
    "substack:104RUN",
  ]);

  const paid = byKey.get("substack:101RUN");
  assert.ok(paid);
  assert.equal(paid.slug, "why-we-moved");
  assert.equal(paid.subtitle, "Notes, numbers");
  assert.equal(paid.status, "published");
  assert.equal(paid.publishedAt?.toISOString(), "2025-03-04T14:00:12.345Z");
  assert.deepEqual(paid.access, { rule: { paid: true }, paywall: null });
  assert.match(paid.body, /three reasons/);
  assert.doesNotMatch(paid.body, /Revenue/);
  assert.doesNotMatch(paid.body, /form|input/i, "the subscribe form is gone");
  assert.match(paid.paidBody, /## The numbers/);
  assert.match(paid.paidBody, /Revenue went up/);

  const free = byKey.get("substack:102RUN");
  assert.ok(free);
  assert.equal(free.access, null);
  assert.equal(free.paidBody, "");
  assert.match(free.body, /\*\*everyone\*\*/);
  assert.doesNotMatch(free.body, /Subscribe now/, "the button is gone");
  assert.match(
    free.body,
    /!\[A chart\]\(https:\/\/substackcdn\.com\/image\/fetch\/chart\.png\)/,
  );

  // Only for signed-up readers: all of it behind the email lock.
  const members = byKey.get("substack:103RUN");
  assert.ok(members);
  assert.deepEqual(members.access, { rule: { email: true }, paywall: null });
  assert.equal(members.body, "");
  assert.match(members.paidBody, /Only for subscribers/);

  const draft = byKey.get("substack:104RUN");
  assert.equal(draft?.status, "draft");
  assert.equal(draft?.publishedAt, null);

  const messages = read.problems.map((problem) => problem.message).join("\n");
  assert.match(messages, /No title: skipped/);
  assert.match(messages, /"Episode one" is a podcast, not a post: skipped/);
  assert.equal(read.problems.filter((problem) => problem.skipped).length, 2);
});

test("Substack posts need posts.csv", () => {
  assert.throws(
    () =>
      parseNewsletterPosts("substack", [{ name: "notes.txt", text: "hello" }]),
    (error: unknown) =>
      error instanceof NewsletterImportError &&
      /posts\.csv/.test(error.message),
  );
});

test("beehiiv posts CSV: the content block, premium locks, thumbnails, drafts", () => {
  const read = parseNewsletterPosts("beehiiv", exportOf("beehiiv", /posts/));
  assert.equal(read.posts.length, 3);
  const [week, premium, draft] = read.posts;
  assert.ok(week && premium && draft);
  assert.equal(week.key, "beehiiv:post_RUN-0001");
  assert.equal(week.slug, "week-one");
  assert.equal(week.subtitle, "What we learned");
  assert.equal(week.body, "Hi from week one.", "only the post's own words");
  assert.equal(
    week.cover?.src,
    "https://media.beehiiv.com/cdn-cgi/image/quality=100/uploads/asset/file/1a2b/c.png",
  );
  assert.equal(week.publishedAt?.toISOString(), "2025-07-14T07:00:00.000Z");
  assert.deepEqual(premium.access, { rule: { paid: true }, paywall: null });
  assert.equal(premium.body, "");
  assert.equal(premium.paidBody, "For paid readers.");
  assert.equal(draft.status, "draft");
  assert.equal(draft.access, null, "“both” is free and premium alike");
});

test("Ghost posts: members-only marker, visibility, sent and the site's images", () => {
  const files = exportOf("ghost", /\.json$/);
  const read = parseNewsletterPosts("ghost", files);
  assert.equal(read.posts.length, 5, "the page stays behind");
  const [hello, paid, members, draft, sent] = read.posts;
  assert.ok(hello && paid && members && draft && sent);
  assert.equal(hello.cover, null, "no address, so no cover");
  assert.doesNotMatch(hello.body, /GHOST_URL/);
  assert.match(read.problems[0]?.message ?? "", /add the site's address/);
  assert.equal(paid.body, "Free preview.");
  assert.equal(paid.paidBody, "Paid part.");
  assert.deepEqual(paid.access, { rule: { paid: true }, paywall: null });
  assert.deepEqual(members.access, { rule: { email: true }, paywall: null });
  assert.equal(members.body, "");
  assert.equal(draft.status, "draft");
  assert.equal(sent.status, "draft", "an email-only post stays off the web");
  assert.ok(
    read.problems.some((problem) => /sent by email only/.test(problem.message)),
  );

  const withSite = parseNewsletterPosts(
    "ghost",
    files,
    "https://example.ghost.io/",
  );
  const first = withSite.posts[0];
  assert.equal(
    first?.cover?.src,
    "https://example.ghost.io/content/images/c.jpg",
  );
  assert.match(
    first?.body ?? "",
    /!\[A photo\]\(https:\/\/example\.ghost\.io\/content\/images\/2025\/01\/a\.jpg\)/,
  );
  assert.ok(
    !withSite.problems.some((problem) =>
      /site's address/.test(problem.message),
    ),
  );
});

test("Kit posts from the RSS feed", () => {
  const read = parseNewsletterPosts("kit", exportOf("kit", /\.xml$/));
  assert.equal(read.posts.length, 2);
  const [first, tips] = read.posts;
  assert.equal(
    first?.key,
    "kit:https://example.kit.com/posts/first-broadcastRUN",
  );
  assert.equal(first?.slug, "first-broadcast");
  assert.equal(first?.body, "Hello from [Kit](https://example.com).");
  assert.equal(first?.cover?.src, "https://embed.filekitcdn.com/cover.png");
  assert.equal(first?.publishedAt?.toISOString(), "2025-02-03T09:00:00.000Z");
  assert.equal(tips?.title, "Tips & tricks");
  assert.equal(tips?.body, "Three tips.");
  assert.throws(
    () => parseNewsletterPosts("kit", exportOf("kit", /\.csv$/)),
    /RSS feed/,
  );
});

const standing = (
  platform: Parameters<typeof parseNewsletterSubscribers>[0],
  folder = platform,
  only?: RegExp,
) => {
  const read = parseNewsletterSubscribers(platform, exportOf(folder, only));
  return {
    read,
    people: Object.fromEntries(
      read.subscribers.map((person) => [
        person.email.split("@")[0],
        `${person.status}${person.paid ? " paid" : ""}`,
      ]),
    ),
  };
};

test("Substack subscribers from the zip's email list", () => {
  const { read, people } = standing("substack");
  assert.equal(read.rows, 6);
  assert.deepEqual(people, {
    ana: "subscribed paid",
    ben: "unsubscribed",
    cy: "subscribed",
    lapsed: "subscribed",
  });
  assert.equal(
    read.subscribers[0]?.since?.toISOString(),
    "2024-11-02T09:12:44.120Z",
  );
  assert.deepEqual(
    read.problems.map((problem) => problem.message),
    [
      "Not an email address: skipped",
      "The same address as an earlier row: skipped",
    ],
  );
});

test("Substack's older paid list says who pays in its type column", () => {
  const read = parseNewsletterSubscribers("substack", [
    {
      name: "subscribers.csv",
      text: "email,expiry,email_disabled,prefer_digests,stripe_connected_customer_id,type\nana@example.com,,false,false,cus_1,comp\nben@example.com,,false,false,,free\n",
    },
  ]);
  assert.deepEqual(
    read.subscribers.map((person) => person.paid),
    [true, false],
  );
});

test("beehiiv, Ghost and Kit subscribers keep where they stood", () => {
  assert.deepEqual(standing("beehiiv", "beehiiv", /subscribers/).people, {
    ana: "subscribed paid",
    ben: "unsubscribed",
  });
  assert.deepEqual(standing("ghost", "ghost", /\.csv$/).people, {
    ana: "subscribed paid",
    ben: "unsubscribed",
    cy: "subscribed paid",
    di: "subscribed",
  });
  const kit = standing("kit", "kit", /\.csv$/);
  assert.deepEqual(kit.people, {
    ana: "subscribed",
    ben: "unsubscribed",
    cy: "bounced",
    di: "complained",
  });
  assert.deepEqual(
    kit.read.problems.map((problem) => problem.message),
    ["Never confirmed on Kit: skipped"],
  );
});

test("paying subscribers' Stripe customers come with them, for their subscriptions to move", () => {
  const customers = (
    platform: Parameters<typeof parseNewsletterSubscribers>[0],
    text: string,
  ) =>
    parseNewsletterSubscribers(platform, [{ name: "subscribers.csv", text }]);
  // Substack's subscriber list names the connected account's customer.
  const substack = customers(
    "substack",
    "email,stripe_connected_customer_id,type\nana@example.com,cus_Q1w2E3r4,paid\nben@example.com,,free\n",
  );
  assert.deepEqual(
    substack.subscribers.map((person) => person.stripeCustomerId),
    ["cus_Q1w2E3r4", null],
  );
  assert.deepEqual(
    standing("ghost", "ghost", /\.csv$/).read.subscribers.map(
      (person) => person.stripeCustomerId,
    ),
    ["cus_Q1w2E3r4", null, null, null],
  );
  assert.equal(
    standing("beehiiv", "beehiiv", /subscribers/).read.subscribers[0]
      ?.stripeCustomerId,
    "cus_Q1w2E3r4",
  );
  // Anything else in the column is said, and the person still comes over;
  // a free person's, or a skipped row's, isn't.
  const odd = customers(
    "ghost",
    "email,status,stripe_customer_id,deleted_at\nana@example.com,paid,sub_123456,\nben@example.com,free,junk,\ncy@example.com,paid,junk,2024-01-01\n",
  );
  assert.deepEqual(
    odd.subscribers.map((person) => [person.email, person.stripeCustomerId]),
    [
      ["ana@example.com", null],
      ["ben@example.com", null],
    ],
  );
  assert.deepEqual(odd.problems, [
    {
      line: 2,
      message: `"sub_123456" isn't a Stripe customer id: their subscription can't move`,
      skipped: false,
    },
    { line: 4, message: "Deleted in Ghost: skipped", skipped: true },
  ]);
});

test("an import over the size limit is refused before it's read", () => {
  const big = "x".repeat(24 * 1024 * 1024 + 1);
  const parsed = newsletterImportInputSchema.safeParse({
    platform: "kit",
    kind: "subscribers",
    files: [{ name: "subscribers.csv", text: big }],
  });
  assert.equal(parsed.success, false);
});

test("a post that appears twice in an export comes over once", () => {
  const item =
    "<item><title>It&#8217;s an update</title><link>https://example.kit.com/posts/update</link><guid>https://example.kit.com/posts/update</guid><pubDate>Mon, 03 Feb 2025 09:00:00 GMT</pubDate><description>Hi.</description></item>";
  const read = parseNewsletterPosts("kit", [
    {
      name: "feed.xml",
      text: `<?xml version="1.0"?><rss version="2.0"><channel><title>K</title>${item}${item}</channel></rss>`,
    },
  ]);
  assert.equal(read.posts.length, 1);
  assert.equal(read.posts[0]?.title, "It’s an update", "entities decoded");
  assert.match(read.problems[0]?.message ?? "", /same post as an earlier one/);
});
