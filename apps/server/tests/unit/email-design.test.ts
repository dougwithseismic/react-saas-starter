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
  type EmailTemplateDraft,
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
  // As the site: yellow pill buttons with ink words, links in its blue.
  assert.equal(fromSite.colors.accent, "#ffe270");
  assert.equal(fromSite.colors.link, "#2f6bff");
  assert.equal(fromSite.button, "pill");
  assert.equal(emailPalette(fromSite).label, "#141b33");
  assert.equal(emailPalette(fromSite).link, "#2f6bff");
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

test("a stored field that no longer parses falls back to the site's, and only it", () => {
  const fromSite = emailDesignFromSite(defaultSiteStyles);
  assert.deepEqual(resolveEmailDesign({ colors: "nope" }, fromSite), fromSite);
  assert.deepEqual(resolveEmailDesign(null, fromSite), fromSite);
  assert.deepEqual(resolveEmailDesign(branded, fromSite), branded);
  // A shape that's gone: the button's the site's, the rest is as saved.
  assert.deepEqual(
    resolveEmailDesign({ ...branded, button: "blob" }, fromSite),
    { ...branded, button: fromSite.button },
  );
  // A broken font and a social that's no longer allowed.
  const mixed = resolveEmailDesign(
    {
      ...branded,
      fonts: { ...branded.fonts, heading: { family: 3 } },
      footer: { ...branded.footer, socials: [{ network: "myspace" }] },
    },
    fromSite,
  );
  assert.deepEqual(mixed, {
    ...branded,
    fonts: { ...branded.fonts, heading: fromSite.fonts.heading },
    footer: { ...branded.footer, socials: fromSite.footer.socials },
  });
  // One colour gone: the others stay while they still read together...
  const accentGone = resolveEmailDesign(
    { ...branded, colors: { ...branded.colors, accent: "teal" } },
    fromSite,
  );
  assert.deepEqual(accentGone.colors, {
    ...branded.colors,
    accent: fromSite.colors.accent,
  });
  assert.deepEqual(accentGone.logo, branded.logo);
  // ...and are all the site's when they don't.
  const unreadable = resolveEmailDesign(
    {
      ...branded,
      colors: { ...branded.colors, text: "nope", card: "#202020" },
    },
    fromSite,
  );
  assert.deepEqual(unreadable.colors, fromSite.colors);
  assert.deepEqual(emailDesignProblems(unreadable), []);
  assert.deepEqual(unreadable.footer, branded.footer);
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
    // The heading's stack where there's a heading; the body's everywhere.
    if (email.html.includes("<h1"))
      assert.ok(email.html.includes("Georgia"), `${at} the heading's stack`);
    assert.ok(
      email.html.includes("Helvetica, Arial"),
      `${at} the body's stack`,
    );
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

test("a button is a pill in Outlook on Windows too, and the frame 600 px there", async () => {
  const email = await renderEmail(
    "magicLink",
    sampleData("magicLink", origin),
    brand,
  );
  const outlook = (
    email.html.match(/<!--\[if mso\]>[\s\S]*?<!\[endif\]-->/g) ?? []
  ).join("");
  assert.match(
    outlook,
    /<v:roundrect [^>]*arcsize="50%"[^>]*fillcolor="#0b6e4f"/,
  );
  assert.match(
    outlook,
    /<table role="presentation" align="center" width="600"/,
  );
  // The others get the link, which Outlook skips.
  assert.match(email.html, /<!--\[if !mso\]><!-->/);
  assert.doesNotMatch(email.html, /data-outlook=/);
});

test("the site's own faces are linked from its origin, not inlined", async () => {
  const email = await renderEmail(
    "resetPassword",
    sampleData("resetPassword", origin),
    { name: "Fieldnotes", origin, design: defaultEmailDesign },
  );
  assert.ok(
    email.html.includes(
      `src:url('${origin}/api/email/fonts/tanker-400.woff2') format('woff2')`,
    ),
  );
  assert.ok(email.html.includes(`${origin}/api/email/fonts/geist-500.woff2`));
  // Tanker has capitals only: headings are set in capitals, so a fallback
  // face reads the same.
  assert.match(email.html, /<h1[^>]*text-transform:uppercase/);
  assert.ok(Buffer.byteLength(email.html) < 40_000);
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

/**
 * The slots a reader's copy has, Outlook's own drawing of a button left
 * out: it repeats the button's link, and fillEmail fills every one.
 */
const slots = (value: string) =>
  (
    value
      .replace(/<!--\[if mso\]>[\s\S]*?<!\[endif\]-->/g, "")
      .match(/%%[A-Z_0-9]+%%/g) ?? []
  ).sort();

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

/* Dark mode: nothing keeps its light colours ------------------------- */

/** The classes the dark-mode rules recolour: their text, their ground. */
function darkClasses(html: string) {
  const block =
    html.match(
      /@media \(prefers-color-scheme:dark\)\{((?:\.[\w-]+\{[^}]*\})*)\}/,
    )?.[1] ?? "";
  const text = new Set<string>();
  const ground = new Set<string>();
  for (const [, name = "", body = ""] of block.matchAll(
    /\.([\w-]+)\{([^}]*)\}/g,
  )) {
    if (/(^|;)color:/.test(body)) text.add(name);
    if (/background-color:/.test(body)) ground.add(name);
  }
  return { text, ground };
}

/** Elements with a colour of their own that dark mode would leave alone. */
function leftLight(html: string) {
  const { text, ground } = darkClasses(html);
  assert.ok(text.size && ground.size, "no dark-mode rules");
  const misses: string[] = [];
  for (const tag of html.match(/<[a-z][^>]*\bstyle="[^"]*"[^>]*>/g) ?? []) {
    const style = tag.match(/\bstyle="([^"]*)"/)?.[1] ?? "";
    const classes = (tag.match(/\bclass="([^"]*)"/)?.[1] ?? "").split(/\s+/);
    const own = (name: string) =>
      [...style.matchAll(new RegExp(`(?:^|;)${name}:([^;]+)`, "g"))].some(
        ([, value]) => !/^\s*(transparent|inherit)\b/.test(value ?? ""),
      );
    if (own("color") && !classes.some((name) => text.has(name)))
      misses.push(tag.slice(0, 160));
    if (own("background-color") && !classes.some((name) => ground.has(name)))
      misses.push(tag.slice(0, 160));
  }
  return misses;
}

const richEdit: EmailTemplateDraft = {
  subject: "Hello {{name}}",
  preview: "",
  content: {
    type: "doc",
    content: [
      {
        type: "heading",
        attrs: { level: 1 },
        content: [{ type: "text", text: "Hi {{name}}" }],
      },
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Read on, with " },
          { type: "text", text: "code", marks: [{ type: "code" }] },
          { type: "text", text: " in it." },
        ],
      },
      {
        type: "bulletList",
        content: [
          {
            type: "listItem",
            content: [
              { type: "paragraph", content: [{ type: "text", text: "One" }] },
            ],
          },
        ],
      },
      {
        type: "orderedList",
        content: [
          {
            type: "listItem",
            content: [
              { type: "paragraph", content: [{ type: "text", text: "First" }] },
            ],
          },
        ],
      },
      { type: "codeBlock", content: [{ type: "text", text: "pnpm i" }] },
      {
        type: "blockquote",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "Quoted" }] },
        ],
      },
      { type: "paragraph", content: [{ type: "text", text: "{{body}}" }] },
      {
        type: "button",
        attrs: { href: "{{url}}" },
        content: [{ type: "text", text: "Open it" }],
      },
      { type: "horizontalRule" },
    ],
  },
};

const richPost: EmailPost = {
  ...post,
  body: [
    post.body,
    "",
    "Run `pnpm i` first.",
    "",
    "```",
    "pnpm dev",
    "```",
    "",
    "1. First",
    "2. Second",
    "",
    "- [x] Done",
    "",
    "| Plan | Price |",
    "| --- | --- |",
    "| Team | £9 |",
    "",
    "---",
    "",
    // Email blocks (part B): a button, a card and two columns.
    "::button[Read the notes](/notes)",
    "",
    ":::columns",
    '::card[Spring pricing notes]{post="spring-pricing"}',
    "+++",
    '::card[Field notebook]{product="field-notebook"}',
    ":::",
    "",
    "<!-- paywall -->",
  ].join("\n"),
  cards: {
    "post:spring-pricing": {
      title: "Spring pricing notes",
      detail: "What changed and why",
      image: { src: "/media/cover.jpg", alt: "A price list" },
      path: "/newsletter/spring-pricing",
      action: "Read the post",
    },
    "product:field-notebook": {
      title: "Field notebook",
      detail: "£12.00",
      image: null,
      path: "/products/field-notebook",
      action: "View the product",
    },
  },
};

test("in dark mode every part of every email is recoloured", async () => {
  const designs = [
    branded,
    { ...branded, logo: { src: "", width: 140 } },
    defaultEmailDesign,
  ];
  for (const design of designs) {
    const at = design.logo.src ? "with a logo" : "with the site's name";
    for (const kind of emailKinds) {
      const data = sampleData(kind, origin);
      const plain = await renderEmail(kind, data, { ...brand, design });
      assert.deepEqual(leftLight(plain.html), [], `${kind} ${at}`);
      const edited = await renderEmail(
        kind,
        data,
        { ...brand, design },
        richEdit,
      );
      assert.deepEqual(leftLight(edited.html), [], `${kind} edited ${at}`);
    }
    const report = await renderEmail(
      "notice",
      {
        name: "Grace",
        subject: "Audit",
        body: "",
        blocks: auditBlocks(sampleAudit()),
        url: origin,
      },
      { ...brand, design },
    );
    assert.deepEqual(leftLight(report.html), [], `a report ${at}`);
    for (const copy of ["full", "free"] as const) {
      const email = await renderNewsletterEmail(richPost, copy, {
        ...frame,
        referrals: true,
        design,
      });
      assert.deepEqual(
        leftLight(email.html),
        [],
        `a post's ${copy} copy ${at}`,
      );
    }
  }
});

test("a long post's email grows about as the old one did, so it's clipped no sooner", async () => {
  const paragraph =
    "We raised the **Team** plan by a pound, with [a link](/pricing) in a paragraph of a usual length.";
  const ofLength = (count: number): EmailPost => ({
    ...post,
    body: Array.from({ length: count }, (_, at) =>
      at % 10 ? paragraph : `## Part ${at}\n\n- one\n- two\n- three`,
    ).join("\n\n"),
    paidBody: "",
    access: null,
    poll: null,
    episode: null,
  });
  const size = (html: string) => Buffer.byteLength(html);
  const old = (count: number) =>
    size(renderNewsletterEmailV1(ofLength(count), "full", frame).html);
  const now = async (count: number) =>
    size(
      (
        await renderNewsletterEmail(ofLength(count), "full", {
          ...frame,
          design: branded,
        })
      ).html,
    );
  // What 100 more paragraphs cost: the card sets the words' font and colour
  // once, and paragraphs, lists and links inherit them.
  const before = old(200) - old(100);
  const after = (await now(200)) - (await now(100));
  assert.ok(after < before * 1.25, `${after} bytes against ${before}`);
  // A long post with the frame stays well under Gmail's 102 KB clip.
  assert.ok((await now(200)) < 80_000);
});
