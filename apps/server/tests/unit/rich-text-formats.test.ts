import assert from "node:assert/strict";
import test from "node:test";
import {
  answerLimits,
  authorInputSchema,
  authorUpdateSchema,
  defaultFormSettings,
  type FormField,
  fillFormAddress,
  formDefinitionSchema,
  formDestinationConfigSchema,
  formLimits,
  inlineMarkdownLinks,
  inlineMarkdownPlain,
  inlineMarkdownTree,
  linkTargets,
  markdownEmailHtml,
  pageContentInputSchema,
  pageContentSchema,
  pageText,
  pageUpdateSchema,
  plainTextMarkdown,
  plainTextOf,
  sameLinks,
  shortMarkdownCap,
  shortMarkdownText,
  shortTextPlain,
  starterPageContent,
  textFields,
  topicInputSchema,
  unsafeContentLink,
  unsafeMarkdownLink,
  unsafeShortText,
} from "@repo/contracts";

// PRD 97 part B: formatting in Text blocks (inline Markdown with
// `format: "markdown"`), in short fields (block Markdown, same flag), and
// the server refusing unsafe links wherever Markdown is saved.

test("inline Markdown is bold, italic, code and links, and nothing that makes a block", () => {
  const text =
    "# Not a heading\n- not a list\n> not a quote\n**Bold**, *italic*, `co*de` and [a link](/pricing)";
  assert.equal(
    inlineMarkdownPlain(text),
    "# Not a heading\n- not a list\n> not a quote\nBold, italic, co*de and a link",
  );
  assert.deepEqual(inlineMarkdownLinks(text), ["/pricing"]);
  // Escapes and references read as the characters.
  assert.equal(inlineMarkdownPlain("2 \\* 3 \\[x\\] &amp; y"), "2 * 3 [x] & y");
  // A blank line stays a blank line.
  assert.equal(inlineMarkdownPlain("One\n\n**Two**"), "One\n\nTwo");
  // Autolinks and HTML are words.
  assert.deepEqual(inlineMarkdownLinks("<https://example.com> <b>hi</b>"), []);
  // Plain text is as typed, asterisks and all.
  assert.equal(plainTextOf("**not bold**", undefined), "**not bold**");
  assert.equal(plainTextOf("**bold**", "markdown"), "bold");
});

test("sameLinks reads a formatted text's links as the page reads them", () => {
  // An escaped bracket isn't a link in inline Markdown.
  assert.ok(sameLinks("[a](/one)", "\\[a\\](/one) [b](/one)", "markdown"));
  assert.ok(!sameLinks("[a](/one)", "\\[a\\](/one)", "markdown"));
  // A title or angle brackets don't change where it goes.
  assert.ok(sameLinks("[a](/one)", '[b](</one> "Title")', "markdown"));
  assert.ok(!sameLinks("[a](/one)", "[a](/two)", "markdown"));
  // Plain text keeps the old reading.
  assert.ok(sameLinks("See [a](/one)", "Look at [b](/one)"));
});

test("text fields say which are formatted, for agents and translators", () => {
  const content = starterPageContent("Hello");
  const root = content.ROOT;
  assert.ok(root);
  const tree = {
    ...content,
    ROOT: { ...root, nodes: [...root.nodes, "rich", "flat"] },
    rich: {
      ...root,
      type: { resolvedName: "Text" },
      displayName: "Text",
      isCanvas: false,
      nodes: [],
      parent: "ROOT",
      props: { text: "Plans **start** at [ten](/pricing)", format: "markdown" },
    },
    flat: {
      ...root,
      type: { resolvedName: "Text" },
      displayName: "Text",
      isCanvas: false,
      nodes: [],
      parent: "ROOT",
      props: { text: "Plans start at ten, **as typed**" },
    },
  };
  const fields = textFields(tree);
  const rich = fields.find((field) => field.nodeId === "rich");
  const flat = fields.find((field) => field.nodeId === "flat");
  assert.equal(rich?.format, "markdown");
  assert.equal(flat?.format, undefined);
  // The format is a setting, never a field to translate.
  assert.ok(!fields.some((field) => field.path.includes("format")));
});

test("the server refuses unsafe links in saved Markdown, however they're written", () => {
  for (const markdown of [
    "[x](javascript:alert(1))",
    "[x](JavaScript:alert(1))",
    "[x](jav&#x61;script:alert(1))",
    "[x](java&#9;script:alert(1))",
    "[x](<java script:alert(1)>)",
    "[x][ref]\n\n[ref]: javascript:alert(1)",
    "<javascript:alert(1)>",
    "![x](data:image/svg+xml;base64,PHN2Zz4=)",
    "[x](vbscript:msgbox)",
    // An address on the next line, in a quote, a list or both.
    "[x](\njavascript:alert(1))",
    "[x]( \n\tjavascript:alert(1))",
    "> [x](\n> javascript:alert(1))",
    "> > [x](\n> > javascript:alert(1))",
    "- [x](\n  javascript:alert(1))",
    "> - [x](\n>   javascript:alert(1))",
    "> ![x](\n> data:image/svg+xml;base64,PHN2Zz4=)",
    // A definition in a quote, its address on its line or the next.
    "> [x][r]\n>\n> [r]: javascript:alert(1)",
    "> [x][r]\n>\n> [r]:\n> javascript:alert(1)",
  ])
    assert.ok(unsafeMarkdownLink(markdown), JSON.stringify(markdown));
  for (const markdown of [
    "[x](/pricing) [y](#faq) [z](https://example.com) [m](mailto:a@b.co) [t](tel:+1)",
    "No links at all: javascript is a language.",
    "`[x](javascript:alert(1))` in code",
    "```\n[x](javascript:alert(1))\n```",
    "![Chart](/media/abc/original.webp)",
    "> [x](\n> /pricing)",
    "> [x][r]\n>\n> [r]: https://a.test",
    "> > quoted javascript: words",
    "> ![x](\n> /media/a.webp)",
  ])
    assert.equal(unsafeMarkdownLink(markdown), null, markdown);
  assert.match(
    unsafeMarkdownLink("[x](javascript:alert(1))") ?? "",
    /can't go to a javascript: address/,
  );
});

test("one check finds an unsafe link in any block of a tree, for every write", () => {
  const unsafe = "> [x](\n> javascript:alert(1))";
  assert.match(
    unsafeContentLink({ a: { props: { markdown: unsafe } } }) ?? "",
    /javascript:/,
  );
  assert.match(
    unsafeContentLink({
      a: { props: { text: "[x](javascript:alert(1))", format: "markdown" } },
    }) ?? "",
    /javascript:/,
  );
  // Plain text is words, and a tree without one is fine.
  assert.equal(
    unsafeContentLink({ a: { props: { text: "[x](javascript:alert(1))" } } }),
    null,
  );
  assert.equal(
    unsafeContentLink({ a: { props: { markdown: "[x](/a)" } } }),
    null,
  );
  // Read as the site shows it too: a plan token that fills in empty
  // ("{plan.free.yearly}") and the Article's trim don't hide an address.
  const empty = "{plan.free.yearly}";
  for (const markdown of [
    `[x]${empty}(javascript:alert(1))`,
    `    [x]: javascript:alert(1)\n\n![x]`,
  ])
    assert.match(
      unsafeContentLink({ a: { props: { markdown } } }) ?? "",
      /javascript:/,
      markdown,
    );
  assert.match(
    unsafeContentLink({
      a: {
        props: { text: `[x]${empty}(javascript:alert(1))`, format: "markdown" },
      },
    }) ?? "",
    /javascript:/,
  );
  // A short field whose format alone changes is checked as it'll read.
  assert.match(unsafeShortText(unsafe, "markdown") ?? "", /javascript:/);
  assert.equal(unsafeShortText(unsafe, undefined), null);
});

test("a rewrite's links are checked in definitions and autolinks too", () => {
  assert.deepEqual(
    linkTargets(
      "See [a][r] and <https://b.test> and https://c.test.\n\n> [r]:\n> /pricing",
    ),
    ["/pricing", "https://b.test", "https://c.test"],
  );
  assert.ok(!sameLinks("[a][r]\n\n[r]: /one", "[a][r]\n\n[r]: /two"));
  assert.ok(!sameLinks("Hi", "Hi <javascript:alert(1)>"));
});

test("a page with an unsafe link in an Article or a formatted Text is refused on save", () => {
  const content = starterPageContent("Hello");
  const root = content.ROOT;
  assert.ok(root);
  const withNode = (props: Record<string, unknown>, name = "Text") => ({
    ...content,
    ROOT: { ...root, nodes: [...root.nodes, "x"] },
    x: {
      ...root,
      type: { resolvedName: name },
      displayName: name,
      isCanvas: false,
      nodes: [],
      parent: "ROOT",
      props,
    },
  });
  const unsafe = "Read [this](javascript:alert(1))";
  const formatted = pageContentSchema.safeParse(
    withNode({ text: unsafe, format: "markdown" }),
  );
  assert.ok(!formatted.success);
  assert.match(formatted.error.issues[0]?.message ?? "", /javascript:/);
  // Plain text shows the brackets as typed: nothing to refuse.
  assert.ok(pageContentSchema.safeParse(withNode({ text: unsafe })).success);
  // An Article's links are checked where a page is saved; a page saved
  // before the check still reads, so it opens to be fixed.
  const article = withNode({ markdown: unsafe }, "Article");
  assert.ok(pageContentSchema.safeParse(article).success);
  const saved = pageContentInputSchema.safeParse(article);
  assert.ok(!saved.success);
  assert.match(saved.error.issues[0]?.message ?? "", /javascript:/);
  assert.ok(
    !pageUpdateSchema.safeParse({ content: article }).success,
    "a save is refused",
  );
  assert.ok(
    !pageContentInputSchema.safeParse(
      withNode({ text: unsafe, format: "markdown" }),
    ).success,
  );
  assert.ok(
    pageContentSchema.safeParse(
      withNode({ text: "Read [this](/pricing)", format: "markdown" }),
    ).success,
  );
});

test("a page's words for search and the llms files are a formatted Text's words", () => {
  const content = starterPageContent("Hello");
  const root = content.ROOT;
  assert.ok(root);
  const text = (props: Record<string, unknown>) => ({
    ...root,
    type: { resolvedName: "Text" },
    displayName: "Text",
    isCanvas: false,
    nodes: [],
    parent: "ROOT",
    props,
  });
  const words = pageText({
    ...content,
    ROOT: { ...root, nodes: [...root.nodes, "a", "b"] },
    a: text({
      text: "Read **the guide** on [pricing](/pricing).",
      format: "markdown",
    }),
    b: text({ text: "Plain **as typed**" }),
  } as never);
  assert.match(words, /^Read the guide on pricing\.$/m);
  assert.match(words, /^Plain \*\*as typed\*\*$/m);
  assert.doesNotMatch(words, /\(\/pricing\)/);
});

test("plain text opens as Markdown that reads as the same words", () => {
  for (const text of [
    "Plain words.",
    "2 * 3 = 6, _not_ emphasis, `not code`, [not] a link, <b>not</b> html",
    "# not a heading\n- not a list\n+ nor this\n> not a quote\n1. not ordered\n2) nor this",
    "Line one\nLine two\n\nA new paragraph",
    "A | pipe ~~and~~ tilde & &amp; entity",
    "=== not a setext underline",
    "Trailing backslash \\",
  ]) {
    const markdown = plainTextMarkdown(text);
    assert.equal(shortMarkdownText(markdown), text, `${text}\n→ ${markdown}`);
  }
  // A line break stays one, and blank lines between paragraphs collapse.
  assert.equal(plainTextMarkdown("a\nb\n\n\n\nc"), "a\\\nb\n\nc");
});

test("a short field's words, for search and descriptions", () => {
  const markdown =
    "Writes about **pricing** at [Acme](https://acme.test).\n\n- One\n- Two\n\n1. First";
  assert.equal(
    shortMarkdownText(markdown),
    "Writes about pricing at Acme.\n\n- One\n- Two\n\n1. First",
  );
  assert.equal(
    shortMarkdownText(markdown, { links: true }),
    "Writes about pricing at Acme (https://acme.test).\n\n- One\n- Two\n\n1. First",
  );
  // A bare address isn't repeated; an unsafe one is dropped.
  assert.equal(
    shortMarkdownText("<https://acme.test> [x](javascript:alert(1))", {
      links: true,
    }),
    "https://acme.test x",
  );
  assert.equal(shortTextPlain("**as typed**", undefined), "**as typed**");
  assert.equal(shortTextPlain("**bold**", "markdown"), "bold");
});

test("the auto-reply's HTML is email-safe, and answers stay words", () => {
  const html = markdownEmailHtml(
    "Hi {{name}},\n\nThanks for **{{message}}**. See [pricing](/pricing), [docs](https://docs.test) or [bad](javascript:alert(1)).\n\n- One\n- Two\n\n![x](/media/a.png) <img src=x onerror=alert(1)>",
    {
      origin: "https://shop.test/",
      fill: (text) =>
        text
          .replace("{{name}}", '<script>alert("x")</script>')
          .replace("{{message}}", "[click](javascript:alert(1))"),
    },
  );
  assert.ok(!html.includes("<script"), html);
  assert.ok(html.includes("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;"));
  // The visitor's Markdown is words, not a link.
  assert.ok(html.includes("<strong>[click](javascript:alert(1))</strong>"));
  assert.ok(html.includes('href="https://shop.test/pricing"'));
  assert.ok(html.includes('href="https://docs.test"'));
  assert.ok(!html.includes('href="javascript'));
  assert.ok(html.includes("or bad."));
  assert.match(html, /<ul style="[^"]+"><li style="[^"]+">One<\/li>/);
  // No images, no raw HTML.
  assert.ok(!html.includes("<img"));
  assert.ok(!html.includes("onerror"));
  // Every paragraph is styled inline.
  assert.ok(html.startsWith('<p style="margin:0 0 16px;">Hi '));
});

test("an auto-reply fills merge tags in a link's address, each answer encoded", () => {
  const context = {
    formName: "Contact",
    fields: [
      { id: "e", key: "email", type: "email", label: "Email" },
      { id: "w", key: "website", type: "text", label: "Site" },
    ] as FormField[],
    answers: { email: "a+b@c.test", website: "javascript:alert(1)" },
  };
  const fillAddress = (address: string) => fillFormAddress(address, context);
  assert.equal(
    fillAddress("https://x.test/b?e={{email}}"),
    "https://x.test/b?e=a%2Bb%40c.test",
  );
  // As the editor may write it.
  assert.equal(
    fillAddress("https://x.test/b?e=%7B%7Bemail%7D%7D"),
    "https://x.test/b?e=a%2Bb%40c.test",
  );
  const body =
    "[Manage your booking](https://x.test/b?e={{email}}) or [your site]({{website}})";
  const html = markdownEmailHtml(body, {
    origin: "https://shop.test",
    fillAddress,
  });
  assert.ok(html.includes('href="https://x.test/b?e=a%2Bb%40c.test"'), html);
  // An answer can't make an address of its own.
  assert.ok(!html.includes("javascript"), html);
  assert.ok(html.includes("or your site"), html);
  assert.equal(
    shortMarkdownText(body, { links: true, fillAddress }),
    "Manage your booking (https://x.test/b?e=a%2Bb%40c.test) or your site",
  );
});

test("a short field's limit counts its words, so plain text still fits once it's Markdown", () => {
  // Underscores and line breaks are escaped in Markdown: longer than the
  // words, which are at the limit.
  const plain = `${"a_b\n".repeat(49)}a_b_`;
  assert.equal(plain.length, formLimits.label);
  const markdown = plainTextMarkdown(plain);
  assert.ok(markdown.length > formLimits.label);
  const form = (label: string, format?: "markdown") => ({
    steps: [
      {
        id: "s1",
        fields: [
          {
            id: "p",
            key: "note",
            type: "paragraph",
            label,
            ...(format ? { format } : {}),
          },
        ],
      },
    ],
    settings: defaultFormSettings,
  });
  assert.ok(formDefinitionSchema.safeParse(form(plain)).success);
  assert.ok(formDefinitionSchema.safeParse(form(markdown, "markdown")).success);
  // One more letter is over, whichever way it's written.
  const over = formDefinitionSchema.safeParse(form(`${plain}x`));
  assert.ok(!over.success);
  assert.match(
    over.error.issues[0]?.message ?? "",
    /Keep it to 200 characters/,
  );
  assert.ok(
    !formDefinitionSchema.safeParse(form(`${markdown}x`, "markdown")).success,
  );
  // A link's address isn't words, up to the Markdown's own cap.
  const linked = `[Read](https://example.com/${"p".repeat(300)})`;
  assert.ok(formDefinitionSchema.safeParse(form(linked, "markdown")).success);
  assert.ok(
    !formDefinitionSchema.safeParse(
      form(
        `[Read](https://example.com/${"p".repeat(shortMarkdownCap(formLimits.label))})`,
        "markdown",
      ),
    ).success,
  );
  const bio = "x".repeat(answerLimits.bio);
  assert.ok(
    authorUpdateSchema.safeParse({ bio: `**${bio}**`, bioFormat: "markdown" })
      .success,
  );
  assert.ok(!authorUpdateSchema.safeParse({ bio: `${bio}x` }).success);
  assert.ok(
    !authorUpdateSchema.safeParse({ bio: `**${bio}x**`, bioFormat: "markdown" })
      .success,
  );
});

test("short fields refuse unsafe links once formatted, and keep plain text as typed", () => {
  const unsafe = "Writes at [Acme](javascript:alert(1))";
  const author = { name: "Ada", slug: "ada", bio: unsafe };
  assert.ok(authorInputSchema.safeParse(author).success);
  const formatted = authorInputSchema.safeParse({
    ...author,
    bioFormat: "markdown",
  });
  assert.ok(!formatted.success);
  assert.deepEqual(formatted.error.issues[0]?.path, ["bio"]);
  assert.match(formatted.error.issues[0]?.message ?? "", /javascript:/);
  assert.ok(
    !authorUpdateSchema.safeParse({ bio: unsafe, bioFormat: "markdown" })
      .success,
  );
  // Only "markdown" is a format; null is plain text again.
  assert.ok(
    !authorInputSchema.safeParse({ ...author, bioFormat: "html" }).success,
  );
  assert.ok(authorUpdateSchema.safeParse({ bioFormat: null }).success);
  assert.ok(
    !topicInputSchema.safeParse({
      name: "Billing",
      slug: "billing",
      description: unsafe,
      descriptionFormat: "markdown",
    }).success,
  );
  const reply = {
    kind: "reply",
    subject: "Thanks",
    body: unsafe,
  } as const;
  assert.ok(formDestinationConfigSchema.safeParse(reply).success);
  const replyIssue = formDestinationConfigSchema.safeParse({
    ...reply,
    format: "markdown",
  });
  assert.ok(!replyIssue.success);
  assert.deepEqual(replyIssue.error.issues[0]?.path, ["body"]);
  const form = (format?: "markdown") => ({
    steps: [
      {
        id: "s1",
        description: unsafe,
        ...(format ? { descriptionFormat: format } : {}),
        fields: [
          {
            id: "p",
            key: "note",
            type: "paragraph",
            label: "Read **this** first",
            ...(format ? { format } : {}),
          },
        ],
      },
    ],
    settings: defaultFormSettings,
  });
  assert.ok(formDefinitionSchema.safeParse(form()).success);
  const formIssue = formDefinitionSchema.safeParse(form("markdown"));
  assert.ok(!formIssue.success);
  assert.deepEqual(formIssue.error.issues[0]?.path, [
    "steps",
    0,
    "description",
  ]);
});

test("the canvas, the page and the link guard read one tree", () => {
  const tree = inlineMarkdownTree("**a** [b](/c)\n\nd");
  assert.equal(tree.children.length, 2);
  assert.equal(tree.children[0]?.type, "paragraph");
});
