/*
 * The glossary's pure parts (PRD 96): the linker (whole words, longest
 * match, aliases, plurals, names in capitals, first mention, the page cap,
 * never in headings, links or code), its speed, the terms a page needs,
 * the page plan, search, name clashes, the "What is" question, structured
 * data, the template's terms and the missing-terms heuristic.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  answerOutline,
  answerSlugSchema,
  byTermName,
  countWords,
  definitionLength,
  definitionWords,
  glossaryIndexPath,
  glossaryIndexStructuredData,
  glossaryLetter,
  glossarySlugOf,
  glossaryTermPath,
  glossaryTermStructuredData,
  isGlossaryAddress,
  isTranslation,
  type LinkTerm,
  linkTerms,
  linkTermsInMarkdown,
  markdownLinkedTerms,
  markdownTermLinks,
  pageSlugSchema,
  pageTermPlan,
  parseMarkdown,
  searchGlossary,
  siteTemplate,
  type TermPlanNode,
  type TermSegment,
  templateAnswers,
  templateGlossary,
  termClash,
  termClashMessage,
  termKey,
  termLinkState,
  termMatcher,
  termsMentioned,
  whatIs,
} from "@repo/contracts";
import { findMissingTerms } from "../../src/modules/glossary/missing.js";

const term = (
  slug: string,
  name: string,
  aliases: string[] = [],
  autoLink = true,
): LinkTerm => ({
  id: `id-${slug}`,
  slug,
  name,
  aliases,
  shortDefinition: `${name} defined.`,
  autoLink,
});
const mrr = term("monthly-recurring-revenue", "Monthly recurring revenue", [
  "MRR",
]);
const churn = term("churn", "Churn");
const churnRate = term("churn-rate", "Churn rate", ["customer churn"]);
const trial = term("free-trial", "Free trial", ["trial"], false);
const terms = [mrr, churn, churnRate, trial];
const matcher = termMatcher(terms);

/** The linked words and their slugs, in order. */
const links = (text: string, state = termLinkState()) =>
  linkTerms(text, matcher, state)
    .filter((segment) => typeof segment !== "string")
    .map((segment) =>
      typeof segment === "string" ? "" : `${segment.text}→${segment.term.slug}`,
    );

test("the linker matches whole words, ignoring case, longest first", () => {
  assert.deepEqual(links("Our churn rate fell while MRR grew."), [
    "churn rate→churn-rate",
    "MRR→monthly-recurring-revenue",
  ]);
  // Case and spacing are the writer's: the text is kept exactly.
  const segments = linkTerms("CHURN  Rate matters", matcher);
  assert.deepEqual(segments, [
    { text: "CHURN  Rate", term: churnRate },
    " matters",
  ]);
  assert.equal(
    segments.map((s) => (typeof s === "string" ? s : s.text)).join(""),
    "CHURN  Rate matters",
  );
  // Never inside a longer word or a hyphenated one.
  assert.deepEqual(links("Churned users and pre-churn signals"), []);
  assert.deepEqual(links("MRR's growth"), ["MRR→monthly-recurring-revenue"]);
});

test("plurals link; names in capitals only in capitals", () => {
  // An s or es on a name's last word.
  assert.deepEqual(links("Churn rates and churns."), [
    "Churn rates→churn-rate",
    "churns→churn",
  ]);
  const business = termMatcher([term("business", "Business")]);
  assert.deepEqual(
    linkTerms("Two businesses.", business).filter((s) => typeof s !== "string"),
    [{ text: "businesses", term: business.terms[0] }],
  );
  // "MRR" is an abbreviation: "mrr" and "Mrr" are just letters.
  assert.deepEqual(links("mrr and Mrr, then MRRs."), [
    "MRRs→monthly-recurring-revenue",
  ]);
});

test("addresses, emails and dotted names are whole words", () => {
  const node = term("node-js", "Node.js");
  const dotted = termMatcher([node, churn]);
  const found = (text: string) =>
    linkTerms(text, dotted, termLinkState())
      .filter((s) => typeof s !== "string")
      .map((s) => (typeof s === "string" ? "" : s.text));
  assert.deepEqual(found("We run Node.js daily."), ["Node.js"]);
  // Not the churn in someone's email address or a domain.
  assert.deepEqual(found("Write to help@churn.io or churn.example.com."), []);
  // A full stop that ends a sentence isn't part of the word.
  assert.deepEqual(found("It all comes down to churn."), ["churn"]);
});

test("names link as written, whatever their lower case is", () => {
  const city = termMatcher([term("istanbul", "İstanbul")]);
  assert.deepEqual(
    linkTerms("We opened in İstanbul.", city).filter(
      (s) => typeof s !== "string",
    ),
    [{ text: "İstanbul", term: city.terms[0] }],
  );
});

test("only the first mention links, and a page holds at most ten", () => {
  const state = termLinkState();
  assert.deepEqual(links("Churn, churn and churn.", state), ["Churn→churn"]);
  assert.deepEqual(links("More churn here.", state), []);
  // Aliases count as the same term.
  assert.deepEqual(links("Customer churn, then churn rate.", termLinkState()), [
    "Customer churn→churn-rate",
  ]);
  const many = Array.from({ length: 14 }, (_, i) =>
    term(`term-${i}`, `Word${String.fromCharCode(97 + i)}x`),
  );
  const wide = termMatcher(many);
  const text = many.map((item) => item.name).join(" and ");
  const linked = linkTerms(text, wide).filter((s) => typeof s !== "string");
  assert.equal(linked.length, 10);
});

test("terms that don't link automatically, skips and the term's own page", () => {
  // "Free trial" is off: only Term links show it.
  assert.deepEqual(links("Start a free trial today."), []);
  assert.deepEqual(links("MRR and churn.", termLinkState({ skip: [mrr.id] })), [
    "churn→churn",
  ]);
  assert.deepEqual(
    links("Churn rate and MRR.", termLinkState({ current: churnRate.id })),
    ["MRR→monthly-recurring-revenue"],
  );
  assert.deepEqual(
    links("Churn rate and MRR.", termLinkState({ only: [mrr.id] })),
    ["MRR→monthly-recurring-revenue"],
  );
  // An empty glossary links nothing.
  assert.deepEqual(linkTerms("MRR", termMatcher([])), ["MRR"]);
});

/** The links a Markdown body gets, as `text→slug`, in order. */
function markdownLinks(markdown: string, state = termLinkState()) {
  const tree = parseMarkdown(markdown);
  linkTermsInMarkdown(tree, matcher, state, markdown);
  const out: string[] = [];
  const walk = (node: {
    type: string;
    data?: { hProperties?: Record<string, unknown> };
    children?: unknown[];
  }) => {
    const slug = node.data?.hProperties?.dataTerm;
    if (node.type === "link" && typeof slug === "string") {
      const [first] = (node.children ?? []) as { value?: string }[];
      out.push(`${first?.value}→${slug}`);
    }
    for (const child of node.children ?? []) walk(child as typeof node);
  };
  walk(tree);
  return out;
}

test("Markdown links mentions outside headings, links, code and HTML", () => {
  const body = [
    "## Churn rate",
    "",
    "Use `MRR` with care.",
    "",
    "<div>Churn</div>",
    "",
    "[churn rate](https://example.com) and MRR and churn rate.",
    "",
    "```",
    "churn",
    "```",
    "",
    "| Metric | Note |",
    "| --- | --- |",
    "| Churn | rises |",
  ].join("\n");
  assert.deepEqual(markdownLinks(body), [
    "MRR→monthly-recurring-revenue",
    "churn rate→churn-rate",
    "Churn→churn",
  ]);
  // A docs ::video line is never linked.
  assert.deepEqual(markdownLinks('::video{id="v" title="Churn"}\n\nChurn.'), [
    "Churn→churn",
  ]);
});

test("a link to a term page counts as the term's mention", () => {
  const body =
    "[Losing customers](/glossary/churn-rate) is why churn rate matters.\n\nSee [the metric][mrr].\n\n[mrr]: /glossary/monthly-recurring-revenue";
  // Both linked by hand: nothing more to link.
  assert.deepEqual(markdownLinks(body), []);
  assert.deepEqual(
    [...markdownTermLinks(body)],
    ["churn-rate", "monthly-recurring-revenue"],
  );
  assert.deepEqual(
    [...markdownLinkedTerms(`${body}\n\nChurn too.`, matcher)],
    [churnRate.id, mrr.id, churn.id],
  );
  assert.deepEqual(
    [...markdownLinkedTerms("Churn too.", matcher, { auto: false })],
    [],
  );
  assert.equal(glossarySlugOf("/glossary/churn-rate?x=1"), "churn-rate");
  assert.equal(glossarySlugOf("/answers/churn-rate"), null);
});

test("a translated term links to its page in its language (part B)", () => {
  assert.equal(glossaryTermPath("churn"), "/glossary/churn");
  assert.equal(glossaryTermPath("churn", "fr"), "/fr/glossary/churn");
  assert.equal(glossaryIndexPath("pt-br"), "/pt-br/glossary");
  assert.equal(glossaryIndexPath(null), "/glossary");
  // A language's prefix is still the term's address; nothing deeper is.
  assert.equal(glossarySlugOf("/fr/glossary/churn-rate"), "churn-rate");
  assert.equal(glossarySlugOf("/pt-br/glossary/churn-rate#how"), "churn-rate");
  assert.equal(glossarySlugOf("/fr/fr/glossary/churn-rate"), null);
  assert.equal(glossarySlugOf("/answers/glossary/churn-rate"), null);

  const french = termMatcher([
    { ...churnRate, name: "Taux d'attrition", aliases: [], language: "fr" },
  ]);
  const tree = parseMarkdown("Le taux d'attrition monte.");
  linkTermsInMarkdown(tree, french, termLinkState(), "");
  const urls: string[] = [];
  const walk = (node: { type: string; url?: string; children?: unknown[] }) => {
    if (node.type === "link" && node.url) urls.push(node.url);
    for (const child of node.children ?? []) walk(child as typeof node);
  };
  walk(tree);
  assert.deepEqual(urls, ["/fr/glossary/churn-rate"]);
  // A written link to the translation counts as its mention.
  assert.deepEqual(
    [...markdownTermLinks("[Le taux](/fr/glossary/churn-rate) monte.")],
    ["churn-rate"],
  );
});

/** Text and its links, as one string: `[words→slug]` for each link. */
const shown = (segments: TermSegment[]) =>
  segments
    .map((s) => (typeof s === "string" ? s : `[${s.text}→${s.term.slug}]`))
    .join("");

test("a page's own terms link exactly what the whole glossary would", () => {
  // Names inside names, aliases, plurals and terms that never link.
  const glossary = [
    ...terms,
    term("revenue", "Revenue"),
    term("recurring-revenue", "Recurring revenue", ["RR"]),
    term("customer", "Customer", ["customers"]),
    term("customer-churn-score", "Customer churn score"),
    term("rate", "Rate"),
  ];
  const full = termMatcher(glossary);
  const words =
    "monthly recurring revenue MRR churn rate rates customer customers churn score free trial revenue RR the and of".split(
      " ",
    );
  let seed = 7;
  const next = () => {
    seed = (seed * 16807) % 2147483647;
    return seed;
  };
  for (let round = 0; round < 200; round++) {
    const text = Array.from(
      { length: 40 },
      () => words[next() % words.length],
    ).join(next() % 5 ? " " : ", ");
    const own = termsMentioned(full, { texts: [text] });
    const mine = termMatcher(own);
    const state = () => termLinkState({ max: 1000 });
    assert.equal(
      shown(linkTerms(text, mine, state())),
      shown(linkTerms(text, full, state())),
      text,
    );
    // Never more than the text mentions.
    assert.ok(own.length <= glossary.length);
  }
  // Markdown too, links by hand included, in the glossary's order.
  const markdown =
    "Customer churn score and [the rate](/glossary/rate).\n\n## MRR";
  assert.deepEqual(
    termsMentioned(full, { markdown: [markdown] }).map((item) => item.slug),
    ["customer-churn-score", "rate"],
  );
  assert.deepEqual(termsMentioned(full, { texts: ["Nothing here."] }), []);
});

test("linking stays fast with a thousand terms of ten aliases each", () => {
  const vocabulary =
    "the customer subscription revenue plan billing monthly annual price page visitor signup checkout invoice discount team account member role workspace report chart metric growth funnel".split(
      " ",
    );
  let seed = 1;
  const pick = () => {
    seed = (seed * 16807) % 2147483647;
    return vocabulary[seed % vocabulary.length] as string;
  };
  // Names start with the words the text is made of, so most words reach
  // into the matcher: the slow case.
  const many = Array.from({ length: 1000 }, (_, i) => ({
    ...term(`t${i}`, `${pick()} ${pick()} zz${i}`),
    aliases: Array.from({ length: 10 }, (_, j) =>
      j % 2 ? `AL${i}Q${j}` : `${pick()} ${pick()}s q${i}x${j}`,
    ),
  }));
  const big = termMatcher(many);
  assert.equal(big.size, 11_000);
  const text = Array.from({ length: 12_000 }, pick).join(" ").slice(0, 60_000);
  let best = Number.POSITIVE_INFINITY;
  for (let run = 0; run < 7; run++) {
    const started = performance.now();
    linkTerms(text, big, termLinkState({ max: 100_000 }));
    best = Math.min(best, performance.now() - started);
  }
  assert.ok(best < 10, `a 60,000 character pass took ${best.toFixed(1)}ms`);
});

test("the page plan links the first mention in reading order, body text only", () => {
  const node = (
    name: string,
    props: Record<string, unknown>,
    nodes: string[] = [],
  ): TermPlanNode => ({ type: { resolvedName: name }, props, nodes });
  const nodes: Record<string, TermPlanNode> = {
    ROOT: node("Page", {}, [
      "heading",
      "intro",
      "label",
      "box",
      "article",
      "again",
    ]),
    heading: node("Text", { tag: "h2", text: "Churn rate" }),
    intro: node("Text", { tag: "p", text: "We track MRR every week." }),
    label: node("Text", { tag: "label", text: "Churn" }),
    box: node("Container", { href: "/pricing" }, ["inLink"]),
    inLink: node("Text", { tag: "p", text: "Churn" }),
    article: node("Article", {
      markdown: "## Churn\n\nChurn rate and MRR again, then churn.",
    }),
    again: node("Text", { tag: "p", text: "Churn rate once more." }),
  };
  const plan = pageTermPlan(nodes, matcher);
  assert.deepEqual([...plan.text.keys()], ["intro"]);
  assert.deepEqual(plan.markdown.get("article"), [churnRate.id, churn.id]);
  // Off for the page, or this term skipped here.
  assert.equal(
    pageTermPlan(
      { ...nodes, ROOT: node("Page", { termLinks: false }, nodes.ROOT?.nodes) },
      matcher,
    ).text.size,
    0,
  );
  const skipped = pageTermPlan(
    {
      ...nodes,
      ROOT: node("Page", { termLinkSkips: [mrr.id] }, nodes.ROOT?.nodes),
    },
    matcher,
  );
  assert.equal(skipped.text.size, 0);
});

test("search finds names, aliases and definitions; names that start with it come first", () => {
  const cards = [
    {
      name: "Annual recurring revenue",
      aliases: ["ARR"],
      shortDefinition: "Yearly MRR.",
    },
    {
      name: "Monthly recurring revenue",
      aliases: ["MRR"],
      shortDefinition: "Monthly.",
    },
    { name: "Churn rate", aliases: [], shortDefinition: "Customers lost." },
  ];
  assert.deepEqual(
    searchGlossary(cards, "mrr").map((card) => card.name),
    ["Monthly recurring revenue", "Annual recurring revenue"],
  );
  assert.deepEqual(
    searchGlossary(cards, "recurring").map((card) => card.name),
    ["Annual recurring revenue", "Monthly recurring revenue"],
  );
  assert.equal(searchGlossary(cards, "").length, 3);
  assert.equal(searchGlossary(cards, "nothing like it").length, 0);
});

test("names and aliases clash ignoring case, naming the owner", () => {
  const others = [
    { id: "a", name: "Monthly recurring revenue", aliases: ["MRR"] },
  ];
  const clash = termClash({ name: "Recurring", aliases: ["mrr"] }, others);
  assert.deepEqual(clash, {
    text: "mrr",
    owner: { id: "a", name: "Monthly recurring revenue" },
  });
  assert.match(
    termClashMessage(clash as NonNullable<typeof clash>),
    /already belongs to "Monthly recurring revenue"/,
  );
  const same = termClash(
    { name: "monthly  Recurring revenue", aliases: [] },
    others,
  );
  assert.match(
    termClashMessage(same as NonNullable<typeof same>),
    /is already a term/,
  );
  // An agent is told what it can do about it.
  assert.match(
    termClashMessage(same as NonNullable<typeof same>, { agent: true }),
    /Redraft "Monthly recurring revenue" instead/,
  );
  assert.match(
    termClashMessage(clash as NonNullable<typeof clash>, { agent: true }),
    /leave it out or ask a person to move it/,
  );
  // A term never clashes with itself.
  assert.equal(termClash({ id: "a", name: "MRR", aliases: [] }, others), null);
  assert.equal(termKey("  Churn \n Rate "), "churn rate");
});

test("what is, letters, A–Z order and the definition's length", () => {
  assert.equal(whatIs("Churn rate"), "What is churn rate?");
  assert.equal(whatIs("MRR"), "What is MRR?");
  assert.equal(whatIs("A/B test"), "What is A/B test?");
  assert.equal(whatIs("Stripe Checkout"), "What is Stripe Checkout?");
  assert.equal(glossaryLetter("Élan"), "E");
  assert.equal(glossaryLetter("3-D Secure"), "#");
  assert.deepEqual(
    [{ name: "beta" }, { name: "Alpha" }, { name: "alpha" }]
      .sort(byTermName)
      .map((item) => item.name),
    ["Alpha", "alpha", "beta"],
  );
  assert.equal(definitionLength("").fits, false);
  assert.match(definitionLength("Too short.").hint, /a little short/);
  assert.equal(
    definitionLength("word ".repeat(definitionWords.min)).fits,
    true,
  );
  assert.match(definitionLength("word ".repeat(50)).hint, /trim it/);
});

test("structured data: a DefinedTermSet, and a DefinedTerm with breadcrumbs and a FAQ", () => {
  const card = {
    slug: "monthly-recurring-revenue",
    name: "Monthly recurring revenue",
    aliases: ["MRR"],
    shortDefinition: "The revenue a business can expect every month.",
    topics: [],
    publishedAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
  };
  const [set] = glossaryIndexStructuredData(
    "https://example.com",
    { terms: [card], topics: [], total: 1 },
    "Glossary",
  );
  assert.equal(set?.["@type"], "DefinedTermSet");
  assert.equal(set?.hasDefinedTerm[0]?.alternateName, "MRR");
  const [defined, crumbs, faq] = glossaryTermStructuredData(
    "https://example.com",
    {
      term: {
        ...card,
        id: "t",
        body: "",
        author: null,
        nextStep: { label: "See pricing", href: "/pricing", text: "" },
        sources: [],
        linkSkips: [],
      },
      related: [],
      answers: [],
      previous: null,
      next: null,
    },
    "Glossary",
  );
  assert.equal(defined?.["@type"], "DefinedTerm");
  assert.equal(
    (defined as { inDefinedTermSet: { url: string } }).inDefinedTermSet.url,
    "https://example.com/glossary",
  );
  assert.equal(crumbs?.["@type"], "BreadcrumbList");
  assert.equal(
    (faq as { mainEntity: { name: string }[] }).mainEntity[0]?.name,
    "What is monthly recurring revenue?",
  );

  // A translation (part B): its language's addresses, and its language.
  const [frenchSet] = glossaryIndexStructuredData(
    "https://example.com",
    { terms: [card], topics: [], total: 1, language: "fr" },
    "Glossaire",
  );
  assert.equal(frenchSet?.url, "https://example.com/fr/glossary");
  assert.equal(frenchSet?.inLanguage, "fr");
  assert.equal(
    frenchSet?.hasDefinedTerm[0]?.url,
    "https://example.com/fr/glossary/monthly-recurring-revenue",
  );
  const [frenchTerm, frenchCrumbs] = glossaryTermStructuredData(
    "https://example.com",
    {
      term: {
        ...card,
        id: "t",
        body: "",
        author: null,
        nextStep: { label: "See pricing", href: "/pricing", text: "" },
        sources: [],
        linkSkips: [],
      },
      related: [],
      answers: [],
      previous: null,
      next: null,
      language: "fr",
    },
    "Glossaire",
  );
  assert.equal(
    (frenchTerm as { url: string }).url,
    "https://example.com/fr/glossary/monthly-recurring-revenue",
  );
  assert.equal((frenchTerm as { inLanguage: string }).inLanguage, "fr");
  assert.equal(
    (frenchCrumbs as { itemListElement: { item: string }[] }).itemListElement[0]
      ?.item,
    "https://example.com/fr/glossary",
  );
});

test("the template's terms are complete, unique and linked to what exists", () => {
  const { terms: seed, topics } = templateGlossary;
  assert.equal(seed.length, 20);
  const topicSlugs = new Set([
    ...topics.map((topic) => topic.slug),
    ...templateAnswers.topics.map((topic) => topic.slug),
  ]);
  const answerSlugs = new Set(templateAnswers.answers.map((a) => a.slug));
  const slugs = new Set(seed.map((item) => item.slug));
  const keys = new Map<string, string>();
  for (const item of seed) {
    assert.ok(answerSlugSchema.safeParse(item.slug).success, item.slug);
    for (const name of [item.name, ...item.aliases]) {
      const key = termKey(name);
      assert.ok(!keys.has(key), `${name} is ${keys.get(key)}'s too`);
      keys.set(key, item.slug);
    }
    const words = countWords(item.shortDefinition);
    assert.ok(
      words >= definitionWords.min && words <= definitionWords.max,
      `${item.slug}'s definition has ${words} words`,
    );
    assert.ok(
      answerOutline(item.body).length >= 1,
      `${item.slug} has sections`,
    );
    assert.ok(item.topics.length > 0, item.slug);
    for (const topic of item.topics)
      assert.ok(topicSlugs.has(topic), `${item.slug}: ${topic}`);
    for (const related of item.related)
      assert.ok(
        slugs.has(related) && related !== item.slug,
        `${item.slug}: ${related}`,
      );
    for (const answer of item.answers)
      assert.ok(answerSlugs.has(answer), `${item.slug}: ${answer}`);
    // No raw HTML, and links stay on the site.
    assert.doesNotMatch(item.body, /<[a-z]/i, item.slug);
    for (const match of item.body.matchAll(/\]\(([^)]+)\)/g))
      assert.match(match[1] ?? "", /^\//, `${item.slug} links off the site`);
  }
  // Every glossary topic has terms.
  for (const topic of topics)
    assert.ok(
      seed.some((item) => item.topics.includes(topic.slug)),
      topic.slug,
    );
  // Every template term matches its own name through the linker.
  const linker = termMatcher(
    seed.map((item) => ({
      id: item.slug,
      slug: item.slug,
      name: item.name,
      aliases: item.aliases,
      shortDefinition: item.shortDefinition,
      autoLink: item.autoLink ?? true,
    })),
  );
  for (const item of seed.filter((each) => each.autoLink !== false)) {
    const found = linkTerms(item.name, linker).find(
      (segment) => typeof segment !== "string",
    );
    assert.equal(
      typeof found === "object" ? found.term.slug : null,
      item.slug,
      item.name,
    );
  }
});

test("the glossary's addresses, and pages that would be under them", () => {
  assert.equal(isGlossaryAddress("glossary"), true);
  assert.equal(isGlossaryAddress("glossary/mrr"), true);
  assert.equal(isGlossaryAddress("glossary-tips"), false);
  const refused = pageSlugSchema.safeParse("glossary/old");
  assert.equal(refused.success, false);
  assert.match(
    refused.error?.issues[0]?.message ?? "",
    /The glossary answers at \/glossary/,
  );
  assert.match(
    pageSlugSchema.safeParse("admin").error?.issues[0]?.message ?? "",
    /The app already uses that address/,
  );
  assert.equal(pageSlugSchema.safeParse("glossary-tips").success, true);
});

test("a translation is a page whose default language is another", () => {
  const alternates = [
    { language: "en", isDefault: true, path: "/answers/a" },
    { language: "de", isDefault: false, path: "/de/answers/a" },
  ];
  assert.equal(isTranslation({ language: "de", alternates }), true);
  assert.equal(isTranslation({ language: "en", alternates }), false);
  assert.equal(isTranslation({}), false);
});

test("the template links to the glossary from its menu and footer", () => {
  const text = JSON.stringify(siteTemplate);
  assert.ok(text.includes('"/glossary"'), "the site links to /glossary");
});

test("missing terms: acronyms, names and repeated phrases the glossary lacks", () => {
  const docs = [
    {
      path: "/answers/a",
      title: "A",
      text: "Track MRR and LTV weekly. Customer Lifetime Value guides spend. The sample size decides how long a test runs. Our APIs and the API docs help.",
    },
    {
      path: "/answers/b",
      title: "B",
      text: "LTV is what a customer pays over time. Customer Lifetime Value again. Pick a sample size before you start. Sample size matters.",
    },
    {
      path: "/docs/c",
      title: "C",
      text: "Customer Lifetime Value and the LTV ratio. A bigger sample size helps. OK, the end.",
    },
  ];
  const found = findMissingTerms(docs, ["Monthly recurring revenue", "MRR"]);
  const phrases = found.map((item) => item.phrase);
  // Defined terms are left out; "OK" isn't a term.
  assert.ok(!phrases.includes("MRR"));
  assert.ok(!phrases.includes("OK"));
  const ltv = found.find((item) => item.phrase === "LTV");
  assert.equal(ltv?.kind, "acronym");
  assert.equal(ltv?.count, 3);
  assert.equal(ltv?.documents, 3);
  assert.equal(ltv?.foundIn.length, 3);
  assert.match(ltv?.example ?? "", /LTV/);
  const clv = found.find((item) => item.phrase === "Customer Lifetime Value");
  assert.equal(clv?.kind, "name");
  assert.equal(clv?.documents, 3);
  const sample = found.find(
    (item) => item.phrase.toLowerCase() === "sample size",
  );
  assert.equal(sample?.kind, "phrase");
  assert.ok((sample?.count ?? 0) >= 4);
  // "APIs" is "API", counted together.
  assert.equal(found.find((item) => item.phrase === "API")?.count, 2);
  // Stopwords never start or end a phrase.
  assert.ok(
    phrases.every(
      (phrase) => !/^(the|a|and|of) |\s(the|a|and|of)$/i.test(phrase),
    ),
  );
  // The most widely used come first, and the limit holds.
  assert.equal(found[0]?.documents, 3);
  assert.equal(findMissingTerms(docs, [], { limit: 2 }).length, 2);
  // Defining it removes it, and so does a longer defined name holding it.
  assert.ok(
    !findMissingTerms(docs, ["LTV", "Sample size"])
      .map((item) => item.phrase.toLowerCase())
      .some((phrase) => phrase === "ltv" || phrase === "sample size"),
  );
});
