import assert from "node:assert/strict";
import test from "node:test";
import {
  indexEntry,
  type SearchSegment,
  searchDocs,
  searchTerms,
} from "@repo/contracts";
import { createSiteSearch } from "../../src/modules/seo/search.js";

// Site search (PRD 80, part F).
const plain = (segments: SearchSegment[]) =>
  segments.map((segment) => segment.text).join("");
const marked = (segments: SearchSegment[]) =>
  segments.filter((segment) => segment.match).map((segment) => segment.text);

const docs = [
  {
    path: "/pricing",
    title: "Pricing",
    description: "Plans for every team size.",
    text: "Starter, Growth and Scale plans. Every plan includes unlimited pages.",
    kind: "pages",
  },
  {
    path: "/answers/how-pricing-works",
    title: "How does pricing work?",
    description: "Monthly or yearly, cancel any time.",
    text: "You pay for the plan you choose.",
    kind: "answers",
  },
  {
    path: "/blog/cafe-launch",
    title: "Our Café launch",
    description: "",
    text: `${"Filler words about the week. ".repeat(20)}We opened a café with unlimited coffee for the team. ${"More filler. ".repeat(20)}`,
    kind: "pages",
  },
  {
    path: "/about",
    title: "About us",
    description: "Who we are.",
    text: "A small team that makes plans.",
    kind: "pages",
  },
].map((entry) => indexEntry(entry));

test("every word must match, and the title counts most", () => {
  const results = searchDocs(docs, "pricing");
  assert.deepEqual(
    results.map((result) => result.path),
    ["/pricing", "/answers/how-pricing-works"],
  );
  assert.deepEqual(
    searchDocs(docs, "pricing plans").map((r) => r.path),
    ["/pricing"],
  );
  assert.deepEqual(searchDocs(docs, "zebra"), []);
  assert.deepEqual(searchDocs(docs, "   "), []);
  // A word's start finds it as you type; one or two letters inside a word don't.
  assert.ok(searchDocs(docs, "pri").some((r) => r.path === "/pricing"));
  assert.deepEqual(searchDocs(docs, "ri"), []);
});

test("a list of entries ranks below the page it's named for", () => {
  const index = [
    indexEntry({
      path: "/topics/pricing",
      title: "Pricing",
      description: "Every answer about pricing and plans.",
      kind: "answers",
      hub: true,
    }),
    ...docs.slice(0, 1),
  ];
  assert.deepEqual(
    searchDocs(index, "pricing").map((result) => result.path),
    ["/pricing", "/topics/pricing"],
  );
  // A list named for the word still beats an entry that only mentions it.
  const answers = [
    indexEntry({
      path: "/answers",
      title: "Answers",
      description: "Answers to the questions people ask.",
      kind: "answers",
      hub: true,
    }),
    indexEntry({
      path: "/answers/sources",
      title: "Where do your answers come from?",
      description: "",
      kind: "answers",
    }),
  ];
  assert.deepEqual(
    searchDocs(answers, "answers").map((result) => result.path),
    ["/answers", "/answers/sources"],
  );
});

test("an entry named exactly what was searched for comes first", () => {
  // A longer page says "pricing" in its title, description and words; the
  // pricing page is still what someone typing "pricing" wants.
  const index = [
    indexEntry({
      path: "/use-cases/pricing-page-tests",
      title: "A/B testing for a SaaS pricing page",
      description: "Test your pricing page without a deploy.",
      text: "Pricing tests, scored on sign-ups. Change pricing copy safely.",
      kind: "pages",
    }),
    indexEntry({
      path: "/pricing",
      title: "Pricing.",
      description: "Plans for every team size.",
      text: "Pricing plans billed per organisation.",
      kind: "pages",
    }),
  ];
  assert.deepEqual(
    searchDocs(index, "pricing").map((result) => result.path),
    ["/pricing", "/use-cases/pricing-page-tests"],
  );
});

test("accents and case don't matter, and matches are marked as written", () => {
  const [hit] = searchDocs(docs, "CAFE");
  assert.equal(hit?.path, "/blog/cafe-launch");
  assert.deepEqual(marked(hit?.title ?? []), ["Café"]);
  assert.equal(plain(hit?.title ?? []), "Our Café launch");
  assert.deepEqual(searchTerms("Café, CAFE  latte!"), ["cafe", "latte"]);
});

test("the address counts by its last part only", () => {
  // "works" is only in the answer's address.
  assert.deepEqual(
    searchDocs(docs, "works").map((r) => r.path),
    ["/answers/how-pricing-works"],
  );
  // The kind of entry in an address isn't a word of it.
  assert.deepEqual(searchDocs(docs, "answers"), []);
  // Nor is a language: "fr" doesn't find every French page.
  const french = [
    indexEntry(
      { path: "/fr", title: "Accueil", description: "", kind: "pages" },
      "fr",
    ),
    indexEntry(
      { path: "/fr/tarifs", title: "Tarifs", description: "", kind: "pages" },
      "fr",
    ),
  ];
  assert.deepEqual(searchDocs(french, "fr"), []);
  assert.deepEqual(
    searchDocs(french, "tarifs").map((r) => r.path),
    ["/fr/tarifs"],
  );
});

test("scripts with marks, without spaces, and Greek match as words", () => {
  const entries = [
    { path: "/hi", title: "हिन्दी में सहायता", text: "" },
    { path: "/ja", title: "東京の料金プラン", text: "" },
    { path: "/zh", title: "当社の価格は月額です", text: "" },
    { path: "/el", title: "Η ΟΔΟΣ", text: "" },
  ].map((entry) => indexEntry({ ...entry, description: "", kind: "pages" }));
  // Vowel signs belong to the word, so Hindi isn't split into letters.
  assert.deepEqual(searchTerms("हिन्दी"), ["हिन्दी"]);
  assert.deepEqual(
    searchDocs(entries, "हिन्दी").map((r) => r.path),
    ["/hi"],
  );
  assert.deepEqual(searchDocs(entries, "न"), []);
  // Two characters inside unbroken Japanese or Chinese text still match.
  assert.deepEqual(
    searchDocs(entries, "料金").map((r) => r.path),
    ["/ja"],
  );
  assert.deepEqual(
    searchDocs(entries, "月額").map((r) => r.path),
    ["/zh"],
  );
  // A final sigma matches any sigma, and accents don't matter.
  assert.deepEqual(
    searchDocs(entries, "οδός").map((r) => r.path),
    ["/el"],
  );
  assert.deepEqual(
    searchDocs(entries, "ΟΔΟΣ").map((r) => r.path),
    ["/el"],
  );
});

test("a snippet never cuts an emoji in half", () => {
  const text = `${"😀".repeat(120)}needle${"😀".repeat(120)}`;
  for (let pad = 0; pad < 4; pad++) {
    const [hit] = searchDocs(
      [
        indexEntry({
          path: "/emoji",
          title: "Emoji",
          description: "",
          text: "x".repeat(pad) + text,
          kind: "pages",
        }),
      ],
      "needle",
    );
    const snippet = plain(hit?.snippet ?? []);
    // A lone half of a pair can't be encoded.
    assert.doesNotThrow(() => encodeURIComponent(snippet), snippet);
    assert.match(snippet, /needle/);
  }
});

test("the snippet is the text around the first match, or the description", () => {
  const [coffee] = searchDocs(docs, "coffee");
  const snippet = plain(coffee?.snippet ?? []);
  assert.match(snippet, /^…/);
  assert.match(snippet, /unlimited coffee for the team/);
  assert.ok(snippet.length <= 170, snippet);
  assert.deepEqual(marked(coffee?.snippet ?? []), ["coffee"]);
  // Described: the description shows, marked.
  const [described] = searchDocs(docs, "yearly");
  assert.equal(
    plain(described?.snippet ?? []),
    "Monthly or yearly, cancel any time.",
  );
  assert.deepEqual(marked(described?.snippet ?? []), ["yearly"]);
});

test("search finds published entries in the visitor's language only, never private or left-out ones", async () => {
  const search = createSiteSearch({
    sources: [
      {
        name: "pages",
        entries: async () => [
          { path: "/team", title: "Team", description: "", lastmod: "" },
          {
            path: "/fr/team",
            title: "Équipe team",
            description: "",
            lastmod: "",
          },
          {
            path: "/team-secret",
            title: "Team secret",
            description: "",
            lastmod: "",
            private: true,
          },
          {
            path: "/team-hidden",
            title: "Team hidden",
            description: "",
            lastmod: "",
            unsearched: true,
          },
          // Listed by two sources: the first wins.
          { path: "/team", title: "Team again", description: "", lastmod: "" },
        ],
      },
      {
        name: "docs",
        entries: async () => [
          {
            path: "/docs/team",
            title: "Team docs",
            description: "",
            lastmod: "",
            text: "## Inviting\n\nOpen **Settings** and [invite](https://example.com/invite) people.",
          },
          // An index is found by its name, not the words of what it lists.
          {
            path: "/docs",
            title: "Guides",
            description: "Every guide.",
            lastmod: "",
            text: "Team docs: inviting people",
            hub: true,
          },
        ],
      },
    ],
    languages: async () => ["fr"],
  });
  const english = await search.search("team");
  assert.deepEqual(
    english.map((r) => [r.path, r.kind]),
    [
      ["/team", "pages"],
      ["/docs/team", "docs"],
    ],
  );
  assert.deepEqual(
    (await search.search("équipe", { language: "fr" })).map((r) => r.path),
    ["/fr/team"],
  );
  // A guide's markdown is searched and shown as words.
  const [guide, ...others] = await search.search("invite");
  assert.equal(guide?.path, "/docs/team");
  assert.deepEqual(others, []);
  assert.equal(
    plain(guide?.snippet ?? []),
    "Inviting Open Settings and invite people.",
  );
  assert.deepEqual(
    (await search.search("guides")).map((r) => r.path),
    ["/docs"],
  );
  // A language the site doesn't offer searches the default.
  assert.deepEqual(
    (await search.search("team", { language: "de", limit: 1 })).map(
      (r) => r.path,
    ),
    ["/team"],
  );
});
