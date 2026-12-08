/*
 * One on-brand design for every email (PRD 145, part A): the design's
 * contrast rules, the frame every account email is drawn in, and the
 * newsletter's render on React Email against the one before it, link for
 * link and slot for slot.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  contrastRatio,
  defaultEmailDesign,
  defaultSiteStyles,
  type EmailDesign,
  type EmailFrame,
  type EmailPost,
  emailDesignFromSite,
  emailDesignProblems,
  emailDesignSchema,
  emailKinds,
  emailPalette,
  fillEmail,
  resolveEmailDesign,
  textContrast,
  withoutPixel,
} from "@repo/contracts";
import { renderEmail, renderNewsletterEmail, sampleData } from "@repo/emails";
import {
  auditBlocks,
  sampleAudit,
} from "../../src/modules/automations/audit-message.js";
import { renderFlowEmail } from "../../src/modules/automations/flow-mail.js";
import { renderNewsletterEmailV1 } from "../fixtures/newsletter-email-v1.js";

const origin = "https://example.com";

const branded: EmailDesign = {
  ...defaultEmailDesign,
  logo: { src: "/media/logo.png", width: 140 },
  colors: {
    accent: "#0b6e4f",
    background: "#f3efe6",
    card: "#fffdf8",
    text: "#1f1a14",
  },
  fonts: {
    heading: { family: "Fraunces", fallback: "serif", src: "" },
    body: { family: "", fallback: "sans", src: "" },
  },
  button: "pill",
  footer: {
    postalAddress: "1 Harbour Row, Leith, EH6 6LX",
    socials: [
      {
        network: "linkedin",
        url: "https://www.linkedin.com/company/fieldnotes",
      },
      { network: "bluesky", url: "https://bsky.app/profile/fieldnotes" },
    ],
  },
};
const brand = { name: "Fieldnotes", origin, design: branded };

test("the template's design and one drawn from the site's styles pass contrast", () => {
  assert.deepEqual(emailDesignProblems(defaultEmailDesign), []);
  const fromSite = emailDesignFromSite(defaultSiteStyles, {
    logo: "/media/icon.png",
    postalAddress: "1 Street",
  });
  assert.deepEqual(emailDesignProblems(fromSite), []);
  assert.equal(fromSite.logo.src, "/media/icon.png");
  assert.equal(fromSite.footer.postalAddress, "1 Street");
  assert.deepEqual(emailDesignProblems(branded), []);
  // Dark mode's own colours read, as do the quiet ones worked out.
  const palette = emailPalette(branded);
  assert.ok(
    contrastRatio(palette.dark.text, palette.dark.card) >= textContrast,
  );
  assert.ok(
    contrastRatio(palette.dark.footer, palette.dark.background) >= textContrast,
  );
  assert.ok(contrastRatio(palette.muted, palette.card) >= textContrast);
  assert.ok(contrastRatio(palette.footer, palette.background) >= textContrast);
  assert.ok(contrastRatio(palette.label, palette.accent) >= textContrast);
});

test("a colour that fails contrast is refused with the reason", () => {
  const pale = emailDesignProblems({
    ...branded,
    colors: { ...branded.colors, text: "#bbbbbb" },
  });
  assert.deepEqual(
    pale.map((problem) => problem.field),
    ["text", "background"],
  );
  assert.match(
    pale[0]?.message ?? "",
    /Text on the card is 1\.\d+:1; it needs 4\.5:1/,
  );
  // A mid grey reads neither white nor the text colour on it.
  const grey = emailDesignProblems({
    ...branded,
    colors: { ...branded.colors, accent: "#777777", text: "#555555" },
  });
  assert.deepEqual(
    grey.map((problem) => problem.field),
    ["accent"],
  );
  assert.match(grey[0]?.message ?? "", /button's words/);
});

test("a stored design that no longer parses falls back to the site's", () => {
  const fromSite = emailDesignFromSite(defaultSiteStyles);
  assert.deepEqual(resolveEmailDesign({ colors: "nope" }, fromSite), fromSite);
  assert.deepEqual(resolveEmailDesign(null, fromSite), fromSite);
  assert.deepEqual(resolveEmailDesign(branded, fromSite), branded);
});

test("a font file that could end the email's stylesheet is refused", () => {
  const font = (src: string) =>
    emailDesignSchema.safeParse({
      ...branded,
      fonts: { ...branded.fonts, body: { ...branded.fonts.body, src } },
    }).success;
  assert.equal(font("/media/fonts/inter.woff2"), true);
  assert.equal(font("https://fonts.example.com/inter.woff2?v=2"), true);
  for (const src of [
    "https://x.test/a.woff2');}</style><script>alert(1)</script>",
    "https://x.test/a.woff2)",
    '/media/a"b.woff2',
    "/media/a\\b.woff2",
    "http://x.test/a.woff2",
  ])
    assert.equal(font(src), false, src);
  // One on the site's styles is left out, not carried into the email.
  const styles = structuredClone(defaultSiteStyles);
  const body = styles.fonts.find((each) => each.id === styles.roles.body);
  if (body?.faces[0]) body.faces[0].src = "/media/a.woff2')}</style>";
  assert.equal(emailDesignFromSite(styles).fonts.body.src, "");
  assert.ok(emailDesignSchema.safeParse(emailDesignFromSite(styles)).success);
});

test("every account email is drawn in the brand", async () => {
  for (const kind of emailKinds) {
    const email = await renderEmail(kind, sampleData(kind, origin), brand);
    const at = `${kind}:`;
    assert.ok(
      email.html.includes(`src="${origin}/media/logo.png"`),
      `${at} no logo`,
    );
    assert.match(email.html, /alt="Fieldnotes"/, `${at} the logo's alt`);
    assert.ok(email.html.includes('width="140"'), `${at} the logo's width`);
    assert.ok(email.html.includes("Georgia"), `${at} the heading's stack`);
    assert.ok(email.html.includes("#f3efe6"), `${at} the background`);
    assert.ok(email.html.includes("1 Harbour Row"), `${at} the address`);
    assert.ok(
      email.html.includes("https://bsky.app/profile/fieldnotes"),
      `${at} socials`,
    );
    assert.ok(email.text.includes("1 Harbour Row"), `${at} the text's address`);
    // Dark mode: the client is told it may, and given the colours.
    assert.ok(email.html.includes('name="color-scheme" content="light dark"'));
    assert.ok(
      email.html.includes("@media (prefers-color-scheme:dark)"),
      `${at} dark`,
    );
    assert.ok(email.html.includes("[data-ogsc]"), `${at} Outlook's dark`);
  }
});

test("a sign-in link's button takes the accent and the shape", async () => {
  const email = await renderEmail(
    "magicLink",
    sampleData("magicLink", origin),
    brand,
  );
  assert.match(email.html, /background-color:#0b6e4f/);
  assert.match(email.html, /border-radius:999px/);
  const square = await renderEmail(
    "magicLink",
    sampleData("magicLink", origin),
    {
      ...brand,
      design: { ...branded, button: "square" },
    },
  );
  assert.match(square.html, /border-radius:0px/);
});

test("without a logo the site's name heads the email, and no image stands in", async () => {
  const email = await renderEmail(
    "magicLink",
    sampleData("magicLink", origin),
    {
      ...brand,
      design: { ...branded, logo: { src: "", width: 140 } },
    },
  );
  assert.ok(!email.html.includes("/media/logo.png"));
  assert.match(email.html, />Fieldnotes<\/p>/);
  // Every image an email has says what it is, for images off.
  for (const tag of email.html.match(/<img\b[^>]*>/g) ?? [])
    assert.match(tag, /\balt="[^"]+"/);
});

test("a report's figures and an audit's pages are drawn in the frame", async () => {
  const email = await renderEmail(
    "notice",
    {
      name: "Grace",
      subject: "Site audit for Fieldnotes",
      body: "Two things to fix.",
      blocks: auditBlocks(sampleAudit()),
      url: `${origin}/admin/automations`,
    },
    brand,
  );
  assert.ok(email.html.includes("Pricing"));
  assert.ok(email.html.includes("Pages to refresh"));
  assert.ok(email.html.includes("/media/logo.png"));
  assert.match(email.text, /pages to refresh/i);
});

/* The newsletter, against the render before React Email --------------- */

const frame: EmailFrame = {
  siteName: "Fieldnotes",
  origin,
  webUrl: `${origin}/newsletter/spring-pricing`,
  upgradeUrl: `${origin}/pricing`,
  postalAddress: "1 Harbour Row, Leith, EH6 6LX",
};
const post: EmailPost = {
  title: "Spring pricing notes",
  subtitle: "What changed and why",
  cover: { src: "/media/cover.jpg", alt: "A price list" },
  body: [
    "We raised the **Team** plan by a pound. See [the pricing page](/pricing) or [the changelog](https://example.com/changelog).",
    "",
    "## Why",
    "",
    "- Costs went up",
    "- The [support desk](https://example.com/support) grew",
    "",
    "> Prices hold for a year.",
    "",
    "![A chart](/media/chart.png)",
    "",
    "Write to [us](mailto:hello@example.com).",
  ].join("\n"),
  paidBody: "Members-only: churn held at 2%. [The numbers](/numbers).",
  access: { rule: { paid: true }, paywall: null },
  preheader: "",
  authors: ["Grace", "Ada"],
  episode: { duration: 1830, paid: false },
  poll: {
    question: "Which plan are you on?",
    answers: [
      { id: "a1", label: "Free & easy" },
      { id: "a2", label: "Team" },
    ],
    multiple: false,
    closesAt: null,
    results: "voters",
  },
};

const slots = (value: string) => (value.match(/%%[A-Z_0-9]+%%/g) ?? []).sort();

const cases: [string, EmailPost, "free" | "full", EmailFrame][] = [
  ["the full copy", post, "full", frame],
  ["the free copy, up to the break", post, "free", frame],
  ["with referrals", post, "full", { ...frame, referrals: true }],
  [
    "email only",
    { ...post, episode: null },
    "full",
    { ...frame, webUrl: null },
  ],
  [
    "an automation's email, with its pixel",
    { ...post, access: null, paidBody: "", poll: null, episode: null },
    "full",
    { ...frame, webUrl: null, lifecycle: { reason: "Because", pixel: true } },
  ],
  [
    "an automation's email, without one",
    { ...post, access: null, paidBody: "", poll: null, episode: null },
    "full",
    { ...frame, webUrl: null, lifecycle: { reason: "Because" } },
  ],
];

for (const [name, item, copy, itsFrame] of cases)
  test(`a newsletter email keeps its links, slots and words on React Email: ${name}`, async () => {
    const before = renderNewsletterEmailV1(item, copy, itsFrame);
    const after = await renderNewsletterEmail(item, copy, {
      ...itsFrame,
      design: branded,
    });
    // The same tracked links, in the same order, so a send's link rows match.
    assert.deepEqual(after.links, before.links);
    assert.deepEqual(after.images, before.images);
    assert.equal(after.words, before.words);
    assert.equal(after.text, before.text);
    // Every per-recipient slot the old one had, as many times; the footer's
    // address and socials are the brand's additions.
    assert.deepEqual(slots(after.html), slots(before.html));
    // Filled, nothing is left for a reader to see.
    const filled = fillEmail(after, {
      link: (index) => `${origin}/l/d1.${index}.sig`,
      vote: (index) => `${origin}/email/poll?token=d1.${index}.sig`,
      unsubscribe: `${origin}/email/unsubscribe?token=t`,
      preferences: `${origin}/email/preferences?token=t`,
      referrals: `${origin}/email/referrals?token=t`,
      pixel: `${origin}/l/o/d1.sig.gif`,
    });
    assert.ok(!filled.html.includes("%%"));
    assert.ok(!filled.text.includes("%%"));
  });

test("the free copy's paid words never reach it on React Email", async () => {
  const free = await renderNewsletterEmail(post, "free", {
    ...frame,
    design: branded,
  });
  assert.ok(!free.html.includes("churn held"));
  assert.ok(!free.text.includes("churn held"));
  assert.ok(free.html.includes("/media/logo.png"));
});

test("a test's blank pixel is taken out, and only it", () => {
  assert.equal(
    withoutPixel(
      '<p>Hi</p><img src="" width="1" height="1" alt=""><img src="/a.png" alt="A">',
    ),
    '<p>Hi</p><img src="/a.png" alt="A">',
  );
});

test("an automation's email is drawn in the design it's given", async () => {
  const email = await renderFlowEmail({
    step: {
      subject: "Hello {{first_name}}",
      preheader: "",
      body: "Welcome aboard.",
    },
    name: "Grace Hopper",
    to: "grace@example.com",
    from: "Fieldnotes <news@example.com>",
    siteName: "Fieldnotes",
    origin,
    postalAddress: "1 Harbour Row",
    links: {
      page: `${origin}/email/automations?token=t`,
      oneClick: `${origin}/api/automations/unsubscribe/one-click?token=t`,
      open: `${origin}/api/automations/open/o.gif`,
    },
    design: branded,
  });
  assert.equal(email.subject, "Hello Grace");
  assert.ok(email.html.includes("/media/logo.png"));
  assert.ok(email.html.includes(`${origin}/api/automations/open/o.gif`));
  assert.ok(email.html.includes(`${origin}/email/automations?token=t`));
  assert.equal(
    email.headers["List-Unsubscribe-Post"],
    "List-Unsubscribe=One-Click",
  );
  assert.ok(!email.html.includes("%%"));
});
