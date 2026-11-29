/*
 * Agents draft answers and articles (PRD 59) without a database: the link
 * guard, the article presets, and the draft tools handing their work to the
 * answers and pages modules. The database flow (modes, 409s, revisions and
 * the "Drafted by an agent" marker) is in tests/integration/answer-drafts.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  answerDraftInputSchema,
  articleDraftInputSchema,
  articleSections,
  sourcesMarkdown,
} from "@repo/contracts";
import {
  linkChanges,
  markdownFragments,
  markdownTargets,
  refusedLinks,
  renderedTargets,
} from "../../src/modules/agent-tools/links.js";
import { createRegistry } from "../../src/modules/agent-tools/registry.js";
import {
  type AgentToolServices,
  startingTools,
} from "../../src/modules/agent-tools/tools.js";

const paths = new Set(["/", "/pricing", "/answers/how-much", "/docs/start"]);
const rules = {
  paths,
  sources: [{ url: "https://stripe.com/pricing/" }],
  origin: "https://example.test",
};

test("markdown targets: inline, reference, bare and www links; images apart; code ignored", () => {
  const { links, images } = markdownTargets(
    [
      "See [pricing](/pricing) and [docs](/docs/start 'Docs').",
      "![chart](/media/chart.png)",
      "[ref]: https://ref.example/a",
      "Visit https://bare.example/path. Or www.www.example.",
      "`https://in-code.example` and",
      "```\n[x](https://fenced.example)\n```",
    ].join("\n"),
  );
  assert.deepEqual(links.sort(), [
    "/docs/start",
    "/pricing",
    "http://www.www.example",
    "https://bare.example/path",
    "https://ref.example/a",
  ]);
  assert.deepEqual(images, ["/media/chart.png"]);
});

test("the link guard allows site pages, anchors and listed sources only", () => {
  assert.deepEqual(
    refusedLinks(
      [
        "[a](/pricing/) [b](/answers/how-much#top) [c](#faq)",
        "[d](https://stripe.com/pricing) [e](https://example.test/pricing)",
        "![img](/anything.png) ![src](https://stripe.com/pricing)",
      ],
      rules,
    ),
    [],
  );
  assert.deepEqual(
    refusedLinks(
      [
        "[made up](/answers/not-real) [off site](https://evil.example)",
        "[proto](//evil.example/x) [js](javascript:alert(1))",
        "https://bare.example ![hotlink](https://cdn.example/a.png)",
        "[site but missing](https://example.test/nope)",
        "[referral](/pricing?ref=CODE) mail@evil.example",
      ],
      rules,
    ).sort(),
    [
      "//evil.example/x",
      "/answers/not-real",
      "https://bare.example",
      "https://cdn.example/a.png",
      "https://evil.example",
      "https://example.test/nope",
      "javascript:alert(1)",
      "/pricing?ref=CODE",
      "mailto:mail@evil.example",
    ].sort(),
  );
});

test("the link guard sees every link the renderer makes", () => {
  const sneaky = [
    "[x](https://evil.example/1 (title))",
    "[a [b] c](https://evil.example/2)",
    "~~~\n```\n~~~\n[x](https://evil.example/3)",
    "[x](<https://evil.example/4 a>)",
    "[x][r]\n\n[r]: https://evil.example/5",
  ];
  for (const text of sneaky)
    assert.equal(refusedLinks([text], rules).length, 1, text);
});

test("sources become a linked list, and presets lay out an Article block", () => {
  assert.equal(sourcesMarkdown([]), "");
  assert.equal(
    sourcesMarkdown([{ title: "Stripe [pricing]", url: "https://stripe.com" }]),
    "## Sources\n\n- [Stripe pricing](<https://stripe.com>)",
  );
  // A crafted source address can't add a second link to the article.
  const crafted = sourcesMarkdown([
    { title: "ok", url: "https://ok.example/a)[evil](https://evil.example" },
  ]);
  assert.deepEqual(markdownTargets(crafted).links, [
    "https://ok.example/a%29[evil]%28https://evil.example",
  ]);
  const guide = articleSections("guide", {
    title: "T",
    lead: "L",
    markdown: "## M",
  });
  assert.deepEqual(
    guide.map((section) => section.block),
    ["Article", "RelatedCards", "LetsTalk"],
  );
  assert.equal(guide[0]?.props?.kicker, "Guide");
  // Related cards keep only guides this site has published.
  const bare = articleSections(
    "guide",
    { title: "T", lead: "", markdown: "x" },
    new Set(["/"]),
  );
  assert.deepEqual(
    bare.map((section) => section.block),
    ["Article", "LetsTalk"],
  );
  assert.deepEqual(
    articleSections("plain", { title: "T", lead: "", markdown: "x" }).map(
      (section) => section.block,
    ),
    ["Article"],
  );
  // Inputs are strict: an agent can't slip in a status.
  assert.equal(
    answerDraftInputSchema.safeParse({
      question: "Q?",
      shortAnswer: "A",
      body: "",
      status: "published",
    }).success,
    false,
  );
  assert.equal(
    articleDraftInputSchema.safeParse({
      title: "T",
      slug: "guides/t",
      markdown: "x",
      published: true,
    }).success,
    false,
  );
});

const context = {
  session: { user: { id: "admin-1" } },
  headers: new Headers(),
} as never;

function services(calls: { name: string; args: unknown[] }[]) {
  const record =
    (name: string, result: unknown) =>
    async (...args: unknown[]) => {
      calls.push({ name, args });
      return result;
    };
  return {
    siteAddresses: async () => paths,
    origin: "https://example.test",
    answers: {
      draft: record("answers.draft", {
        outcome: "revised",
        answer: {
          id: "a1",
          slug: "how-much",
          question: "How much?",
          status: "published",
          updatedAt: "2026-11-01T00:00:00.000Z",
        },
      }),
    },
    pages: {
      create: record("pages.create", {
        id: "p9",
        title: "Choose a plan",
        slug: "guides/choose-a-plan",
        status: "draft",
      }),
    },
  } as unknown as AgentToolServices;
}

test("draft_answer refuses made-up links before saving, and never publishes", async () => {
  const calls: { name: string; args: unknown[] }[] = [];
  const registry = createRegistry(startingTools(services(calls)));
  const draft = registry.get("draft_answer");
  assert.ok(draft);
  assert.equal(draft.audience, "admin");
  assert.equal(draft.annotations.readOnlyHint, false);
  await assert.rejects(
    draft.handler(
      draft.input.parse({
        question: "How much?",
        shortAnswer: "See [our plans](/plans).",
        body: "",
      }),
      context,
    ),
    (error: Error & { code?: string }) =>
      error.code === "INVALID_INPUT" && /\/plans/.test(error.message),
  );
  assert.equal(calls.length, 0);
  const result = (await draft.handler(
    draft.input.parse({
      answerId: "a1",
      updatedAt: "2026-11-01T00:00:00.000Z",
      question: "How much?",
      shortAnswer: "See [pricing](/pricing) and [Stripe](https://stripe.com).",
      body: "",
      sources: [{ title: "Stripe", url: "https://stripe.com" }],
    }),
    context,
  )) as { message: string; editor: string };
  assert.equal(calls[0]?.name, "answers.draft");
  assert.equal(calls[0]?.args[0], "admin-1");
  assert.match(result.message, /live answer, which hasn't changed/);
  assert.equal(result.editor, "/admin/answers/a1/edit");
});

test("draft_article makes an unpublished, marked page with its sources listed", async () => {
  const calls: { name: string; args: unknown[] }[] = [];
  const registry = createRegistry(startingTools(services(calls)));
  const article = registry.get("draft_article");
  assert.ok(article);
  assert.equal(article.annotations.readOnlyHint, false);
  await assert.rejects(
    article.handler(
      article.input.parse({
        title: "Choose a plan",
        slug: "guides/choose-a-plan",
        markdown: "Read [this](https://unlisted.example).",
      }),
      context,
    ),
    /unlisted\.example/,
  );
  assert.equal(calls.length, 0);
  const result = (await article.handler(
    article.input.parse({
      title: "Choose a plan",
      slug: "guides/choose-a-plan",
      preset: "post",
      lead: "Which plan fits.",
      markdown: "## Why\n\nSee [pricing](/pricing).",
      sources: [{ title: "Stripe", url: "https://stripe.com" }],
    }),
    context,
  )) as { page: { status: string; path: string } };
  assert.equal(result.page.status, "draft");
  assert.equal(result.page.path, "/guides/choose-a-plan");
  assert.equal(calls.length, 1);
  const [actor, input, draft] = (calls[0] as (typeof calls)[number]).args as [
    string,
    { title: string; slug: string },
    {
      byAgent: boolean;
      content: { sections: { props: Record<string, unknown> }[] };
    },
  ];
  assert.equal(actor, "admin-1");
  assert.deepEqual(input, {
    title: "Choose a plan",
    slug: "guides/choose-a-plan",
  });
  assert.equal(draft.byAgent, true);
  assert.equal("status" in input, false);
  const markdown = JSON.stringify(draft.content);
  assert.match(markdown, /## Sources/);
  assert.match(markdown, /https:\/\/stripe\.com/);
});

test("a translation keeps the original's link and image addresses (PRD 60)", () => {
  const original =
    "See [pricing](/pricing), [Stripe](https://stripe.com/pricing/) and ![chart](/images/chart.png). Again: [pricing](/pricing).";
  // Translated words around the same addresses, in another order.
  assert.deepEqual(
    linkChanges(
      original,
      "Voir ![graphique](/images/chart.png), [les tarifs](/pricing), [Stripe](https://stripe.com/pricing/) et [tarifs](/pricing).",
    ),
    { added: [], dropped: [] },
  );
  // A localised address is both an added and a dropped target.
  assert.deepEqual(
    linkChanges(
      original,
      "Voir [tarifs](/fr/pricing), [Stripe](https://stripe.com/pricing/), ![graphique](/images/chart.png) et [tarifs](/pricing).",
    ),
    { added: ["/fr/pricing"], dropped: ["/pricing"] },
  );
  // A dropped image or a new bare link counts too.
  assert.deepEqual(
    linkChanges(
      original,
      "Voir [tarifs](/pricing) et [tarifs](/pricing), https://evil.example/ et [Stripe](https://stripe.com/pricing/).",
    ),
    { added: ["https://evil.example/"], dropped: ["/images/chart.png"] },
  );
});

test("a translation's reference links count once per use, images apart (PRD 60)", () => {
  const original = "Read [the plans][r].\n\n[r]: https://evil.example/x";
  // One definition used three times renders an image and two links.
  assert.deepEqual(
    renderedTargets("![x][r] [a][r] [b][R]\n\n[r]: https://evil.example/x"),
    {
      links: ["https://evil.example/x", "https://evil.example/x"],
      images: ["https://evil.example/x"],
    },
  );
  assert.deepEqual(
    linkChanges(
      original,
      "![x][r] [a][r] [b][r]\n\n[r]: https://evil.example/x",
    ),
    { added: ["https://evil.example/x"], dropped: [] },
  );
  // A link turned into an image is a change.
  assert.deepEqual(
    linkChanges(
      original,
      "Lire ![les offres][r].\n\n[r]: https://evil.example/x",
    ),
    { added: ["https://evil.example/x"], dropped: ["https://evil.example/x"] },
  );
  // Labels match case-insensitively; an unused definition renders nothing.
  assert.deepEqual(
    linkChanges(
      original,
      "Lire [les offres][R].\n\n[r]: https://evil.example/x\n[spare]: https://other.example",
    ),
    { added: [], dropped: [] },
  );
  // Inline in place of a reference is the same link.
  assert.deepEqual(
    linkChanges(original, "Lire [les offres](https://evil.example/x)."),
    { added: [], dropped: [] },
  );
  // A reference without a definition is text, so the link is dropped.
  assert.deepEqual(linkChanges(original, "Lire [les offres][nope]."), {
    added: [],
    dropped: ["https://evil.example/x"],
  });
  // The draft guard still checks a definition nothing uses.
  assert.deepEqual(
    refusedLinks(["Plain text.\n\n[spare]: https://evil.example/y"], rules),
    ["https://evil.example/y"],
  );
});

test("a translation's in-page anchors are left to the headings (PRD 60)", () => {
  assert.deepEqual(
    linkChanges(
      "See [setup](#set-it-up) and [pricing](/pricing).",
      "Voir [installation](#linstaller) et [tarifs](/pricing).",
    ),
    { added: [], dropped: [] },
  );
  assert.deepEqual(
    markdownFragments("[a](#linstaller) [b](#caf%C3%A9) [c](#) [d](/x#y)"),
    ["linstaller", "café"],
  );
});
