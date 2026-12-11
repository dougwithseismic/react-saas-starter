/*
 * Emails built like pages (PRD 146, part A): a design is the site editor's
 * node tree of email-safe blocks. Writing turns into one, one way; a saved
 * tree is checked, and read leniently; the server draws it in the brand's
 * frame through React Email, as tables with inline styles, 600 px wide,
 * columns that stack on a phone, dark mode, and the same slots, tracked
 * links, open pixel and unsubscribe as every newsletter email; its text
 * part follows the same order; the pre-send checks read it.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  defaultEmailDesign,
  type EmailCardData,
  type EmailFrame,
  type EmailPost,
  type EmailTree,
  emailBlockProps,
  emailCardKey,
  emailSlots,
  emailTreeBeforePaywall,
  emailTreeBuilder,
  emailTreeCards,
  emailTreeFooter,
  emailTreeFromMarkdown,
  emailTreeHasContent,
  emailTreeHasPaywallBreak,
  emailTreeMarkdown,
  emailTreeMarkdownParts,
  emailTreePlain,
  emailTreeProblems,
  emailTreeRoot,
  emailTreeSchema,
  emailTreeView,
  fillEmail,
  flowProblem,
  flowStepSchema,
  postIssues,
  presendIssues,
  starterEmailTree,
  templateForFlowEmail,
  withEmailFooter,
} from "@repo/contracts";
import { renderNewsletterEmail } from "@repo/emails";
import { renderFlowEmail } from "../../src/modules/automations/flow-mail.js";

const origin = "https://example.com";
const frame: EmailFrame = {
  siteName: "Fieldnotes",
  origin,
  webUrl: null,
  upgradeUrl: `${origin}/pricing`,
  postalAddress: "1 Harbour Row, Leith, EH6 6LX",
  design: {
    ...defaultEmailDesign,
    footer: {
      ...defaultEmailDesign.footer,
      socials: [
        { network: "linkedin", url: "https://linkedin.com/company/fieldnotes" },
      ],
    },
  },
};

const cards: Record<string, EmailCardData> = {
  [emailCardKey({ kind: "product", ref: "field-notebook" })]: {
    title: "Field notebook",
    detail: "£12.00",
    image: { src: "/media/notebook.jpg", alt: "A notebook" },
    path: "/products/field-notebook",
    action: "View the product",
  },
};

/** A design with every block: an accent band, columns of three, and the rest. */
function everyBlock(): EmailTree {
  const { tree, add, footer } = emailTreeBuilder();
  const band = add("EmailSection", emailTreeRoot, {
    ground: "accent",
    padding: "large",
  });
  add("EmailHeading", band, {
    text: "Spring is here",
    level: "h1",
    align: "center",
  });
  add("EmailText", band, {
    text: "Read the **notes** on [pricing](/pricing).",
    style: "large",
  });
  add("EmailButton", band, {
    label: "See the plans",
    href: "/pricing",
    align: "center",
  });
  const body = add("EmailSection", emailTreeRoot);
  add("EmailImage", body, {
    src: "/media/hero.png",
    alt: "The new editor",
    href: "https://example.com/editor",
  });
  const row = add("EmailColumns", body);
  for (const word of ["One", "Two", "Three"])
    add("EmailText", add("EmailColumn", row), { text: `${word} column` });
  add("EmailDivider", body);
  add("EmailSpacer", body, { size: "large" });
  add("EmailCard", body, {
    kind: "product",
    ref: "field-notebook",
    label: "Field notebook",
  });
  add("EmailText", body, { text: "A quote to finish", style: "quote" });
  const end = add("EmailSection", emailTreeRoot, {
    ground: "background",
    padding: "small",
  });
  add("EmailSocial", end);
  footer({ text: "Sent by the Fieldnotes team." });
  return tree;
}

const post = (design: EmailTree): EmailPost => ({
  title: "Spring campaign",
  subtitle: "",
  cover: null,
  body: "",
  paidBody: "",
  access: null,
  preheader: "What's new this spring",
  authors: [],
  campaign: true,
  subject: "Spring is here",
  cards,
  design,
});

test("writing turns into a design one way, block for block", () => {
  const tree = emailTreeFromMarkdown(
    [
      "# Hello there",
      "Some **bold** words and a [link](/pricing).\nOn one line.",
      "- one\n- two\n  - nested",
      "> A quote",
      "![The editor](/media/a.png)",
      "---",
      "::button[See the plans](/pricing)",
      ":::columns\n![Left](/media/b.png)\n+++\nBeside it.\n:::",
      '::card[Notebook]{product="field-notebook"}',
      "```\nconst a = 1;\n```",
    ].join("\n\n"),
  );
  assert.ok(emailTreeSchema.safeParse(tree).success);
  const [section] = emailTreeView(tree);
  assert.ok(section);
  assert.deepEqual(
    section.blocks.map((block) => block.name),
    [
      "EmailHeading",
      "EmailText",
      "EmailText",
      "EmailText",
      "EmailImage",
      "EmailDivider",
      "EmailButton",
      "EmailColumns",
      "EmailCard",
      "EmailText",
    ],
  );
  const [heading, words, list, quote, image, , button, columns, card, code] =
    section.blocks;
  assert.deepEqual(heading?.name === "EmailHeading" && heading.props, {
    text: "Hello there",
    level: "h1",
    align: "left",
  });
  // A soft break reads as a space; the marks stay inline Markdown.
  assert.equal(
    words?.name === "EmailText" && words.props.text,
    "Some **bold** words and a [link](/pricing). On one line.",
  );
  assert.equal(
    list?.name === "EmailText" && list.props.text,
    "• one\n• two\n  • nested",
  );
  assert.equal(quote?.name === "EmailText" && quote.props.style, "quote");
  assert.equal(image?.name === "EmailImage" && image.props.alt, "The editor");
  assert.deepEqual(
    button?.name === "EmailButton" && [button.props.label, button.props.href],
    ["See the plans", "/pricing"],
  );
  assert.equal(columns?.name === "EmailColumns" && columns.columns.length, 2);
  assert.equal(card?.name === "EmailCard" && card.props.ref, "field-notebook");
  assert.equal(code?.name === "EmailText" && code.props.text, "const a = 1;");
  assert.deepEqual(emailTreeCards(tree), [
    { kind: "product", ref: "field-notebook", label: "Notebook" },
  ]);
  // Nothing written starts the starter design.
  assert.deepEqual(emailTreeFromMarkdown("  "), starterEmailTree());
  assert.equal(emailTreeHasContent(starterEmailTree()), false);
});

test("a saved design is checked, and read leniently", () => {
  const tree = everyBlock();
  assert.ok(emailTreeSchema.safeParse(tree).success);
  // No root, a child that isn't there, a prop out of range, too many blocks.
  const { [emailTreeRoot]: _root, ...rootless } = tree;
  assert.equal(emailTreeSchema.safeParse(rootless).success, false);
  const broken = structuredClone(tree);
  broken[emailTreeRoot]?.nodes.push("gone");
  assert.equal(emailTreeSchema.safeParse(broken).success, false);
  const wide = structuredClone(tree);
  const section = wide[emailTreeRoot]?.nodes[0] as string;
  (wide[section] as { props: Record<string, unknown> }).props.ground =
    "#ff0000";
  assert.equal(emailTreeSchema.safeParse(wide).success, false);
  const { tree: big, add } = emailTreeBuilder();
  const many = add("EmailSection", emailTreeRoot);
  for (let i = 0; i < 300; i++) add("EmailDivider", many);
  assert.equal(emailTreeSchema.safeParse(big).success, false);
  // One footer, fixed to the root: a second, or one elsewhere, is refused.
  const twice = structuredClone(tree);
  twice.extra = { ...(tree.footer as EmailTree[string]) };
  twice[section]?.nodes.push("extra");
  assert.equal(emailTreeSchema.safeParse(twice).success, false);
  const pinned = structuredClone(tree);
  (pinned[section] as { linkedNodes: Record<string, string> }).linkedNodes = {
    footer: "footer",
  };
  assert.equal(emailTreeSchema.safeParse(pinned).success, false);
  assert.equal(emailTreeFooter(tree).text, "Sent by the Fieldnotes team.");
  assert.equal(emailTreeFooter(rootless as EmailTree).id, null);
  assert.ok(
    emailTreeFooter(withEmailFooter(rootless as EmailTree)).id === null,
  );
  const { tree: bare } = emailTreeBuilder();
  assert.equal(emailTreeFooter(withEmailFooter(bare)).id, "footer");

  // A free colour reads as the brand's card; a missing prop as its default.
  assert.deepEqual(emailBlockProps("EmailSection", { ground: "#ff0000" }), {
    ground: "card",
    padding: "medium",
  });
  assert.equal(emailBlockProps("EmailButton", null).width, "auto");

  // Hidden layers, blocks where they can't go and loops are left out.
  const odd = structuredClone(tree);
  const [first] = emailTreeView(odd);
  const hidden = first?.blocks[0]?.id as string;
  (odd[hidden] as { hidden: boolean }).hidden = true;
  odd[emailTreeRoot]?.nodes.push(hidden);
  const loose = add("EmailHeading", emailTreeRoot, { text: "Loose" });
  odd[loose] = big[loose] as EmailTree[string];
  odd[emailTreeRoot]?.nodes.push(loose);
  const view = emailTreeView(odd);
  assert.equal(view.length, 3);
  assert.ok(!view[0]?.blocks.some((block) => block.id === hidden));
  assert.ok(!emailTreePlain(odd).includes("Loose"));
});

test("a design's checks: empty, a button or link that goes nowhere, a missing picture", () => {
  assert.deepEqual(
    emailTreeProblems(starterEmailTree()).map((each) => each.level),
    ["error"],
  );
  assert.deepEqual(emailTreeProblems(everyBlock()), []);
  const { tree, add } = emailTreeBuilder();
  const section = add("EmailSection", emailTreeRoot);
  add("EmailText", section, {
    text: "Words, and [a bad link](javascript:alert(1)).",
  });
  add("EmailButton", section, { label: "Buy" });
  add("EmailButton", section, { label: "Pay", href: "ftp://example.com" });
  add("EmailImage", section, { alt: "Nothing yet" });
  const problems = emailTreeProblems(tree);
  assert.deepEqual(
    problems.map((each) => [each.kind, each.level]),
    [
      ["links", "error"],
      ["links", "error"],
      ["links", "error"],
      ["content", "warning"],
    ],
  );
  assert.match(problems[1]?.message ?? "", /The button "Buy" has no link/);

  // A row draws three columns at most: a fourth is a problem, not dropped
  // quietly. A hidden one isn't drawn, so it doesn't count.
  const wide = emailTreeBuilder();
  const row = wide.add("EmailColumns", wide.add("EmailSection", emailTreeRoot));
  const columns = [1, 2, 3, 4].map(() => wide.add("EmailColumn", row));
  for (const column of columns)
    wide.add("EmailText", column, { text: "A column's words." });
  wide.footer();
  const tooWide = emailTreeProblems(wide.tree);
  assert.deepEqual(
    tooWide.map((each) => [each.kind, each.level, each.nodeId]),
    [["content", "error", row]],
  );
  assert.match(tooWide[0]?.message ?? "", /4 columns.*up to 3/);
  const last = wide.tree[columns[3] as string];
  if (last) last.hidden = true;
  assert.deepEqual(emailTreeProblems(wide.tree), []);

  // The pre-send check reads the design, not the empty body.
  const rendered = { html: "<p></p>", images: [], words: 40 };
  const issues = presendIssues({
    post: { body: "", paidBody: "", cover: null, design: tree },
    subject: "Spring",
    rendered,
    postalAddress: "1 Harbour Row",
  });
  assert.ok(!issues.some((issue) => issue.message === "The post is empty."));
  assert.equal(issues.filter((issue) => issue.level === "error").length, 3);
  assert.match(
    presendIssues({
      post: {
        body: "Hello",
        paidBody: "",
        cover: null,
        design: starterEmailTree(),
      },
      subject: "Spring",
      rendered,
      postalAddress: "1 Harbour Row",
    })[0]?.message ?? "",
    /The design is empty/,
  );
  // A campaign with a design needs it to say something, not a body.
  const campaign = { segmentId: "s1" };
  const base = {
    title: "Spring",
    body: "",
    paidBody: "",
    access: null,
    campaign,
  };
  assert.equal(postIssues({ ...base, design: everyBlock() }), null);
  assert.match(
    postIssues({ ...base, design: starterEmailTree() }) ?? "",
    /design is empty/,
  );
  assert.match(
    postIssues({ ...base, design: tree }) ?? "",
    /A link goes to javascript/,
  );
  assert.match(postIssues(base) ?? "", /Write the email/);

  // An automation's email: its design checked as the body is.
  const step = flowStepSchema.parse({
    id: "e1",
    type: "email",
    subject: "Welcome",
    preheader: "",
    body: "",
    design: tree,
  });
  assert.match(
    flowProblem({ steps: [step] }) ?? "",
    /email: A link goes to javascript/,
  );
  // A template keeps its design when an automation email starts from it.
  assert.deepEqual(
    templateForFlowEmail({
      subject: "S",
      preheader: "",
      body: "",
      design: tree,
    }),
    { subject: "S", preheader: "", body: "", design: tree },
  );
});

test("the server draws every block in the brand's frame, email-safe", async () => {
  const email = await renderNewsletterEmail(post(everyBlock()), "full", frame);
  const { html, text } = email;
  // Tables and inline styles, never flex or grid; the card is 600 px.
  assert.doesNotMatch(html, /display:\s*(flex|grid)/);
  assert.match(html, /max-width:600px/);
  // The accent band: the brand's accent ground, its words in the label colour.
  assert.match(html, /class="eb-accent\b/);
  assert.match(html, /Spring is here<\/h1>/);
  assert.match(html, /<strong>notes<\/strong>/);
  // Three columns that stack on a phone.
  assert.equal(html.match(/class="eb-col"/g)?.length, 3);
  assert.match(html, /width="33%"/);
  assert.match(
    html,
    /@media \(max-width:600px\)\{\.eb-col\{display:block!important;width:100%!important/,
  );
  // Dark mode as every email, plus the accent's own rules.
  assert.match(html, /@media \(prefers-color-scheme:dark\)\{[^}]*\.eb-bg\{/);
  assert.match(html, /\.eb-accent \.eb-button\{background-color:/);
  assert.match(html, /\[data-ogsb\] \.eb-accent\{/);
  // An image in a padded section is 520 px; it links through a slot.
  assert.match(html, /src="https:\/\/example.com\/media\/hero.png"/);
  assert.match(html, /width="520"/);
  assert.match(html, /<hr/);
  assert.match(html, /height="48"/);
  assert.match(html, /Field notebook/);
  assert.match(html, /LinkedIn/);
  assert.match(html, /Sent by the Fieldnotes team/);
  // Links are slots, numbered in reading order, the same in the text part.
  assert.deepEqual(email.links, [
    `${origin}/pricing`,
    `${origin}/editor`,
    `${origin}/products/field-notebook`,
    "https://linkedin.com/company/fieldnotes",
  ]);
  assert.match(html, new RegExp(`href="${emailSlots.link(0)}"`));
  assert.match(html, new RegExp(`href="${emailSlots.link(3)}"`));
  assert.ok(html.includes(emailSlots.unsubscribe));
  assert.ok(html.includes(emailSlots.pixel));
  assert.deepEqual(
    email.images.map((image) => image.src),
    [`${origin}/media/hero.png`, `${origin}/media/notebook.jpg`],
  );
  // The text part: headings in capitals, links as slots, the quote marked.
  assert.match(text, /^SPRING IS HERE/);
  assert.match(text, /Read the notes on pricing \(%%LINK_0%%\)\./);
  assert.match(text, /See the plans: %%LINK_0%%/);
  assert.match(text, /One column\n\nTwo column\n\nThree column/);
  assert.match(text, /> A quote to finish/);
  assert.match(text, /View the product: %%LINK_2%%/);
  assert.match(text, /LinkedIn: %%LINK_3%%/);
  assert.match(text, /Unsubscribe: %%UNSUBSCRIBE%%/);
  assert.equal(email.words, emailTreePlain(everyBlock()).split(/\s+/).length);

  // Filled as a send fills it: tracked links, the unsubscribe, the pixel.
  const filled = fillEmail(email, {
    link: (index) => `${origin}/l/abc/${index}`,
    unsubscribe: `${origin}/u/abc`,
    preferences: `${origin}/p/abc`,
    vote: () => origin,
    pixel: `${origin}/o/abc.gif`,
  });
  assert.doesNotMatch(filled.html, /%%[A-Z_0-9]+%%/);
  assert.match(filled.html, /href="https:\/\/example.com\/l\/abc\/0"/);
  assert.match(filled.html, /https:\/\/example.com\/u\/abc/);
  assert.match(filled.html, /src="https:\/\/example.com\/o\/abc.gif"/);

  // An edge-to-edge section: the picture is the card's width.
  const { tree, add } = emailTreeBuilder();
  const flush = add("EmailSection", emailTreeRoot, { padding: "none" });
  add("EmailImage", flush, {
    src: "https://cdn.example.com/a.png",
    alt: "Wide",
  });
  const two = add("EmailColumns", flush);
  add("EmailText", add("EmailColumn", two), { text: "Left" });
  add("EmailText", add("EmailColumn", two), { text: "Right" });
  const wide = await renderNewsletterEmail(post(tree), "full", frame);
  assert.match(wide.html, /width="600"/);
  assert.match(wide.html, /width="50%"/);
  // A written email keeps its words inset in the card, untouched by any of this.
  const written = await renderNewsletterEmail(
    { ...post(tree), design: null, body: "Hello" },
    "full",
    frame,
  );
  assert.doesNotMatch(written.html, /eb-accent/);
  assert.match(written.html, /padding:36px 40px 20px/);
});

test("an automation's designed email fills the first name and carries one-click unsubscribe", async () => {
  const { tree, add } = emailTreeBuilder();
  const section = add("EmailSection", emailTreeRoot);
  add("EmailHeading", section, { text: "Welcome, {{first_name}}" });
  add("EmailText", section, {
    text: "Hi {{first_name}}, here's **where** to start.",
  });
  add("EmailButton", section, { label: "Open your account", href: "/account" });
  const message = await renderFlowEmail({
    step: {
      subject: "Hi {{first_name}}",
      preheader: "",
      body: "",
      design: tree,
    },
    name: "Ada Lovelace",
    to: "ada@example.com",
    from: "Fieldnotes <news@example.com>",
    siteName: "Fieldnotes",
    origin,
    postalAddress: "1 Harbour Row",
    links: {
      page: `${origin}/email/automations?token=t`,
      oneClick: `${origin}/api/automations/unsubscribe/one-click?token=t`,
      open: `${origin}/api/automations/open/t.gif`,
    },
    design: defaultEmailDesign,
    cards: {},
  });
  assert.equal(message.subject, "Hi Ada");
  assert.match(message.html, /Welcome, Ada<\/h2>/);
  assert.match(message.html, /Hi Ada, here/);
  assert.match(
    message.text,
    /Open your account: https:\/\/example.com\/account/,
  );
  assert.equal(
    message.headers["List-Unsubscribe"],
    `<${origin}/api/automations/unsubscribe/one-click?token=t>`,
  );
  assert.match(
    message.html,
    /src="https:\/\/example.com\/api\/automations\/open\/t.gif"/,
  );
  assert.doesNotMatch(message.html, /\{\{first_name\}\}/);
});

test("an automation email converted from words still fills the first name", async () => {
  const tree = emailTreeFromMarkdown(
    "# Welcome, {{first_name}}\n\nHi {{first_name}}, thanks for joining.\n\n- {{ first_name }}'s list",
  );
  // The slot stays whole: an escaped underscore would never be filled.
  assert.doesNotMatch(JSON.stringify(tree), /first\\\\_name/);
  const message = await renderFlowEmail({
    step: {
      subject: "Hi {{first_name}}",
      preheader: "",
      body: "",
      design: tree,
    },
    name: "Ana Lima",
    to: "ana@example.com",
    from: "Fieldnotes <news@example.com>",
    siteName: "Fieldnotes",
    origin,
    postalAddress: "1 Harbour Row",
    links: null,
    design: defaultEmailDesign,
    cards: {},
  });
  assert.match(message.text, /Hi Ana, thanks for joining\./);
  assert.match(message.html, /Hi Ana, thanks for joining\./);
  assert.match(message.text, /Welcome, Ana/i);
  assert.match(message.text, /Ana's list/);
  assert.doesNotMatch(message.text, /first_name|first\\_name/);
  // Other words keep their escapes, so they read back as written.
  const marks = emailTreeFromMarkdown(
    "A literal \\*star\\* and {{first_name}}",
  );
  const [text] = emailTreeView(marks)[0]?.blocks ?? [];
  assert.equal(
    text?.name === "EmailText" && text.props.text,
    "A literal \\*star\\* and {{first_name}}",
  );
});

test("a design written back as Markdown keeps every block's words and kind", () => {
  const { tree, add, footer } = emailTreeBuilder();
  const section = add("EmailSection", emailTreeRoot);
  add("EmailHeading", section, { text: "Spring *is* here", level: "h1" });
  add("EmailText", section, {
    text: "Hi {{first_name}}, read the **notes** on [the plans](/pricing).",
  });
  add("EmailText", section, { text: "Wise words\nsaid twice", style: "quote" });
  add("EmailImage", section, {
    src: "/media/a.png",
    alt: "A [bracketed] view",
    href: "https://example.com/view",
  });
  add("EmailImage", section, { src: "", alt: "No picture yet" });
  add("EmailButton", section, { label: "See the plans", href: "/pricing" });
  add("EmailButton", section, { label: "Nowhere yet", href: "" });
  add("EmailDivider", section);
  add("EmailSpacer", section);
  add("EmailCard", section, {
    kind: "post",
    ref: "spring-notes",
    label: "Spring notes",
  });
  const row = add("EmailColumns", section);
  add("EmailText", add("EmailColumn", row), { text: "Left words" });
  add("EmailText", add("EmailColumn", row), { text: "Right words" });
  const three = add("EmailColumns", section);
  for (const side of ["One", "Two", "Three"])
    add("EmailText", add("EmailColumn", three), { text: side });
  footer({ text: "The footer is the email's own." });

  const markdown = emailTreeMarkdown(tree);
  assert.equal(
    markdown,
    [
      "# Spring \\*is\\* here",
      "Hi {{first_name}}, read the **notes** on [the plans](/pricing).",
      "> Wise words\\\n> said twice",
      "[![A bracketed view](/media/a.png)](https://example.com/view)",
      "::button[See the plans](/pricing)",
      "Nowhere yet",
      "---",
      '::card[Spring notes]{post="spring-notes"}',
      ":::columns\nLeft words\n+++\nRight words\n:::",
      "One\n\nTwo\n\nThree",
    ].join("\n\n"),
  );
  // Read back, the words are the same.
  const back = emailTreeFromMarkdown(markdown);
  assert.ok(emailTreeSchema.safeParse(back).success);
  for (const words of [
    "Spring *is* here",
    "Hi {{first_name}}",
    "Wise words",
    "said twice",
    "See the plans",
    "Nowhere yet",
    "Spring notes",
    "Left words",
    "Right words",
    "Three",
  ])
    assert.ok(emailTreePlain(back).includes(words), words);
  // Whole blocks, up to a length.
  assert.equal(emailTreeMarkdown(tree, 30), "# Spring \\*is\\* here");
  assert.equal(emailTreeMarkdown(null), "");
});

test("long writing converts whole, into sections a design can hold", () => {
  // 130 paragraphs: more than one section's 60 blocks.
  const many = Array.from({ length: 130 }, (_, at) => `Paragraph ${at + 1}.`);
  const tree = emailTreeFromMarkdown(many.join("\n\n"));
  assert.ok(emailTreeSchema.safeParse(tree).success);
  const sections = emailTreeView(tree);
  assert.equal(sections.length, 3);
  assert.ok(sections.every((section) => section.blocks.length <= 60));
  const plain = emailTreePlain(tree);
  for (const words of many) assert.ok(plain.includes(words), words);

  // 400 paragraphs: more blocks than a design holds, so neighbours share.
  const more = Array.from({ length: 400 }, (_, at) => `Line ${at + 1}.`);
  const joined = emailTreeFromMarkdown(more.join("\n\n"));
  assert.ok(emailTreeSchema.safeParse(joined).success);
  const joinedPlain = emailTreePlain(joined);
  for (const words of more) assert.ok(joinedPlain.includes(words), words);

  // A paragraph over 5000 characters is split, not cut.
  const sentence = "Every word of this sentence matters to someone. ";
  const long = sentence.repeat(250).trim();
  const split = emailTreeFromMarkdown(
    `${long} [The end](https://example.com/the-end) is here.`,
  );
  assert.ok(emailTreeSchema.safeParse(split).success);
  const texts = (emailTreeView(split)[0]?.blocks ?? []).flatMap((block) =>
    block.name === "EmailText" ? [block.props.text] : [],
  );
  assert.ok(texts.length > 2);
  assert.ok(texts.every((text) => text.length <= 5000));
  assert.equal(
    texts.join(" ").replace(/\s+/g, " "),
    `${long} [The end](https://example.com/the-end) is here.`,
  );

  // A picture inside a paragraph stays a picture, and a linked one keeps
  // its link; struck-through words keep their words.
  const inline = emailTreeFromMarkdown(
    "Before ![A chart](/media/chart.png) after, and ~~not this~~ but this.\n\n[![Logo](/media/logo.png)](https://example.com)",
  );
  const blocks = emailTreeView(inline)[0]?.blocks ?? [];
  assert.deepEqual(
    blocks.map((block) => block.name),
    ["EmailText", "EmailImage", "EmailText", "EmailImage"],
  );
  const [before, chart, after, logo] = blocks;
  assert.equal(before?.name === "EmailText" && before.props.text, "Before");
  assert.deepEqual(
    chart?.name === "EmailImage" && [chart.props.src, chart.props.alt],
    ["/media/chart.png", "A chart"],
  );
  assert.equal(
    after?.name === "EmailText" && after.props.text,
    "after, and not this but this.",
  );
  assert.deepEqual(
    logo?.name === "EmailImage" && [logo.props.src, logo.props.href],
    ["/media/logo.png", "https://example.com"],
  );
});

/*
 * Ids that every object already has (`constructor`, `__proto__`, ...): a
 * tree that names one is refused, never crashes the check, and a tree
 * saved before the check is read as missing that block, so one bad email
 * can't take down the lists and the scheduler that read every email.
 */
const objectIds = [
  "constructor",
  "__proto__",
  "toString",
  "hasOwnProperty",
  "valueOf",
];

const treeNaming = (id: string) =>
  JSON.parse(
    `{"ROOT":{"type":{"resolvedName":"EmailRoot"},"nodes":["s"]},"s":{"type":{"resolvedName":"EmailSection"},"nodes":["h","${id}"],"parent":"ROOT"},"h":{"type":{"resolvedName":"EmailHeading"},"props":{"text":"Hello"},"parent":"s"}}`,
  ) as EmailTree;

for (const id of objectIds) {
  test(`a design naming a block "${id}" is refused and read safely`, async () => {
    const tree = treeNaming(id);
    assert.equal(emailTreeSchema.safeParse(tree).success, false);
    // The footer slot pointing at one is refused, not thrown.
    const footer = JSON.parse(
      `{"ROOT":{"type":{"resolvedName":"EmailRoot"},"nodes":[],"linkedNodes":{"footer":"${id}"}}}`,
    );
    assert.equal(emailTreeSchema.safeParse(footer).success, false);
    // As a key, too.
    const keyed = JSON.parse(
      `{"ROOT":{"type":{"resolvedName":"EmailRoot"},"nodes":["${id}"]},"${id}":{"type":{"resolvedName":"EmailSection"},"parent":"ROOT"}}`,
    );
    assert.equal(emailTreeSchema.safeParse(keyed).success, false);

    // Saved before the check: the readers skip the block that isn't there.
    const view = emailTreeView(tree);
    assert.deepEqual(
      view[0]?.blocks.map((block) => block.id),
      ["h"],
    );
    assert.equal(emailTreeFooter(footer as EmailTree).id, null);
    assert.ok(Array.isArray(emailTreeProblems(tree)));
    // The send check says so, rather than throwing.
    assert.match(
      postIssues({
        title: "Spring",
        body: "",
        paidBody: "",
        access: null,
        campaign: { segmentId: "s1" },
        design: tree,
      }) ?? "",
      /design can't be read/,
    );
    assert.doesNotThrow(() =>
      flowProblem({
        steps: [
          {
            id: "e1",
            type: "email",
            subject: "Hi",
            preheader: "",
            body: "",
            design: tree,
          },
        ],
      }),
    );
    const email = await renderNewsletterEmail(post(tree), "full", frame);
    assert.match(email.html, /Hello/);
  });
}

test("EmailPaywallBreak splits Markdown, seals server-side before the break, and seals free emails", async () => {
  const tree = emailTreeFromMarkdown(
    "Free intro paragraph.",
    "Secret paid insight.",
  );
  assert.ok(emailTreeSchema.safeParse(tree).success);
  assert.equal(emailTreeHasPaywallBreak(tree), true);

  const parts = emailTreeMarkdownParts(tree);
  assert.equal(parts.hasBreak, true);
  assert.match(parts.body, /Free intro paragraph\./);
  assert.ok(!parts.body.includes("Secret paid insight."));
  assert.match(parts.paidBody, /Secret paid insight\./);

  const sealed = emailTreeBeforePaywall(tree);
  assert.equal(emailTreeHasPaywallBreak(sealed), false);
  assert.match(emailTreePlain(sealed), /Free intro paragraph\./);
  assert.ok(!emailTreePlain(sealed).includes("Secret paid insight."));

  const access = { rule: { signedIn: true as const }, paywall: null };
  const freeCopy = await renderNewsletterEmail(
    { ...post(tree), access },
    "free",
    frame,
  );
  assert.match(freeCopy.html, /Free intro paragraph\./);
  assert.ok(!freeCopy.html.includes("Secret paid insight."));
  assert.match(freeCopy.text, /Free intro paragraph\./);
  assert.ok(!freeCopy.text.includes("Secret paid insight."));

  const fullCopy = await renderNewsletterEmail(
    { ...post(tree), access },
    "full",
    frame,
  );
  assert.match(fullCopy.html, /Free intro paragraph\./);
  assert.match(fullCopy.html, /Secret paid insight\./);
});
