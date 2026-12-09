import assert from "node:assert/strict";
import test from "node:test";
import {
  alternativesPages,
  alternativesPath,
  buildVersusHub,
  type Competitor,
  type CostPlatform,
  checkCompetitors,
  competitorAlternativesPage,
  competitorIssues,
  competitors,
  costRows,
  formatMoney,
  formatPercent,
  ourCost,
  platformCost,
  siteBlockNames,
  siteTemplate,
  starterCode,
  theirWins,
  versusPage,
  versusPath,
  yearlyDifference,
} from "@repo/contracts";

// The comparison pages (PRD 115): the cost chart's sums, the checks every
// competitor entry passes, and the pages built from one: its comparison and
// its "Alternatives to" page (part B).

const kajabi = competitors.find((entry) => entry.key === "kajabi");
if (!kajabi) throw new Error("No Kajabi entry");
const platform = (change: Partial<CostPlatform>): CostPlatform => ({
  name: "Other",
  plan: "Basic",
  monthly: 0,
  percent: 0,
  perOrder: 0,
  ...change,
});

test("a platform's cost is its plan, its cut of sales and its fee on each order", () => {
  const other = platform({ monthly: 143, percent: 3.6, perOrder: 0.3 });
  // $10,000 of $10 orders: 1,000 orders.
  assert.equal(platformCost(other, 10000, 10), 143 + 360 + 300);
  // No average order: no orders to charge for.
  assert.equal(platformCost(other, 10000, 0), 143 + 360);
  // Nonsense counts as nothing.
  assert.equal(
    platformCost(
      platform({ monthly: Number.NaN, percent: -5, perOrder: 1 }),
      -100,
      10,
    ),
    0,
  );
});

test("the bars go cheapest first, ties in the order given", () => {
  const rows = costRows(
    [
      platform({ name: "Dear", monthly: 300 }),
      platform({ name: "Cheap", monthly: 10 }),
      platform({ name: "Also cheap", monthly: 10 }),
    ],
    1000,
    10,
  );
  assert.deepEqual(
    rows.map((row) => row.platform.name),
    ["Cheap", "Also cheap", "Dear"],
  );
  assert.deepEqual(
    rows.map((row) => row.index),
    [1, 2, 0],
  );
});

test("the yearly difference is said in words, against one platform or several", () => {
  const us = { ...ourCost };
  const one = yearlyDifference({
    platforms: [
      us,
      platform({ name: "Kajabi", monthly: 143, percent: 3.6, perOrder: 0.3 }),
    ],
    revenue: 10000,
    averageOrder: 10,
  });
  assert.equal(
    one,
    "At $10,000 a month in sales, you'd pay $1,476 a year less here than on Kajabi.",
  );
  const several = yearlyDifference({
    platforms: [
      platform({ name: "Cheap", monthly: 0 }),
      us,
      platform({ name: "Dear", monthly: 100 }),
    ],
    revenue: 1000,
    averageOrder: 0,
  });
  // Ours is $20 of hosting plus Stripe's 3.6% of $1,000: $56 a month against $100 and $0.
  assert.equal(
    several,
    "At $1,000 a month in sales, you'd pay $528 a year less here than on Dear, the dearest, and $672 more than on Cheap, the cheapest of the others.",
  );
  // Without us, or without anyone else, there's nothing to say.
  assert.equal(
    yearlyDifference({ platforms: [us], revenue: 1000, averageOrder: 10 }),
    "",
  );
  assert.equal(
    yearlyDifference({
      platforms: [platform({})],
      revenue: 1000,
      averageOrder: 10,
    }),
    "",
  );
});

test("the yearly difference is the bars' difference, each cost rounded once", () => {
  // $462.20 a month apart unrounded, $463 apart as the bars show them.
  const rows = costRows(
    [
      { ...ourCost, monthly: 680.4, percent: 0, perOrder: 0 },
      platform({ name: "Other", monthly: 1142.6 }),
    ],
    10000,
    10,
  );
  assert.deepEqual(
    rows.map((row) => formatMoney(row.cost)),
    ["$680", "$1,143"],
  );
  assert.equal(
    yearlyDifference({
      platforms: rows.map((row) => row.platform),
      revenue: 10000,
      averageOrder: 10,
    }),
    "At $10,000 a month in sales, you'd pay $5,556 a year less here than on Other.",
  );
  // And so on every page's chart, at sales across the slider.
  for (const entry of competitors) {
    const theirs = (entry.cost ?? []).map((plan) => ({
      ...plan,
      name: plan.name ?? entry.name,
    }));
    if (!theirs.length) continue;
    for (const revenue of [1000, 2500, 10000, 25000, 50000]) {
      const bars = costRows([ourCost, ...theirs], revenue, 10);
      const ours = bars.find((row) => row.platform.us);
      const dearest = bars.filter((row) => !row.platform.us).at(-1);
      assert.ok(ours && dearest);
      for (const row of bars) assert.ok(Number.isInteger(row.cost));
      const yearly = Math.abs(dearest.cost - ours.cost) * 12;
      const sentence = yearlyDifference({
        platforms: [ourCost, ...theirs],
        revenue,
        averageOrder: 10,
      });
      if (yearly)
        assert.ok(
          sentence.includes(`${formatMoney(yearly)} a year`),
          `${entry.key} at ${revenue}: ${sentence}`,
        );
    }
  }
});

test("money and percentages read the same on the server and in every browser", () => {
  assert.equal(formatMoney(1716), "$1,716");
  assert.equal(formatMoney(0.3, "USD", true), "$0.30");
  assert.equal(formatMoney(143, "USD", true), "$143");
  assert.equal(formatMoney(10, "EUR"), "€10");
  // An unknown code falls back to dollars.
  assert.equal(formatMoney(10, "dollars"), "$10");
  assert.equal(formatPercent(3.6), "3.6%");
  assert.equal(formatPercent(2.857), "2.86%");
});

test("every competitor entry passes its checks", () => {
  assert.ok(competitors.length >= 1);
  checkCompetitors(competitors);
  for (const entry of competitors) {
    assert.deepEqual(competitorIssues(entry), [], entry.key);
    assert.ok(theirWins(entry) >= 3, entry.key);
  }
});

test("an alternatives page needs reasons, three to six others and only ones in the list", () => {
  const issues = competitorIssues({
    ...kajabi,
    alternatives: {
      bestFor: " ",
      reasons: [{ title: "Only one", text: "" }],
      others: ["kajabi", "skool", "skool"],
    },
  });
  for (const expected of [
    "best for",
    "two to four reasons",
    "a heading and a sentence",
    "its own alternative",
    "once",
  ])
    assert.ok(
      issues.some((issue) => issue.includes(expected)),
      expected,
    );
  assert.throws(
    () =>
      checkCompetitors([
        {
          ...kajabi,
          alternatives: {
            ...kajabi.alternatives,
            others: ["skool", "circle", "nobody"],
          },
        },
      ]),
    /alternative "skool" isn't in the list/,
  );
});

test("a starter kit's pages compare the licence and the upkeep, and never say rent", () => {
  const kits = competitors.filter((entry) => entry.group === "kits");
  assert.equal(kits.length, 4);
  for (const kit of kits) {
    const page = versusPage(kit);
    const grid = page.sections.find((section) => section.block === "OwnVsRent")
      ?.props as Record<string, unknown>;
    assert.equal(grid.kicker, "Licence and upkeep", kit.key);
    assert.equal(grid.themLabel, `On ${kit.name}…`, kit.key);
    assert.equal(grid.usLabel, "Here…", kit.key);
    assert.doesNotMatch(JSON.stringify(page), /\brent/i, kit.key);
    assert.doesNotMatch(
      JSON.stringify(competitorAlternativesPage(kit)),
      /\brent/i,
      kit.key,
    );
  }
  // A platform you'd rent keeps the own-or-rent grid and its default columns.
  const platform = versusPage(kajabi).sections.find(
    (section) => section.block === "OwnVsRent",
  )?.props as Record<string, unknown>;
  assert.equal(platform.title, "What you rent on Kajabi, and own here.");
  assert.equal(platform.themLabel, undefined);
  // A kit entry that says "rent" anywhere is refused.
  const shipfast = kits.find((entry) => entry.key === "shipfast");
  assert.ok(shipfast);
  const renting: Competitor = {
    ...shipfast,
    picks: { ...shipfast.picks, them: "you'd rather rent than own." },
  };
  assert.ok(
    competitorIssues(renting).some((issue) =>
      issue.includes('can\'t say "rent"'),
    ),
  );
  assert.deepEqual(competitorIssues(shipfast), []);
});

test("an entry with a clip the catalogue doesn't have, too few rows it wins or an undated source is refused", () => {
  const broken: Competitor = {
    ...kajabi,
    clips: ["no-such-feature"],
    rows: kajabi.rows.map((row) => ({ ...row, them: "no" as const })),
    sources: [{ label: "A blog", href: "http://example.com", read: "lately" }],
  };
  const issues = competitorIssues(broken);
  assert.ok(
    issues.some((issue) => issue.includes('no feature "no-such-feature"')),
  );
  assert.ok(issues.some((issue) => issue.includes("wins 0 rows")));
  assert.ok(issues.some((issue) => issue.includes("https address")));
  assert.ok(issues.some((issue) => issue.includes("date it was read")));
  assert.ok(issues.some((issue) => issue.includes("fees: true")));
  assert.throws(() => checkCompetitors([broken]), /no-such-feature/);
  assert.throws(() => checkCompetitors([kajabi, kajabi]), /listed twice/);
});

test("a competitor's page is built from its entry, in the page's order", () => {
  const page = versusPage(kajabi);
  assert.equal(page.slug, "compare/starter-vs-kajabi");
  assert.equal(`/${page.slug}`, versusPath("kajabi"));
  const blocks = page.sections.map((section) => section.block);
  assert.deepEqual(
    blocks.filter((block) => block !== "FeatureClip"),
    [
      "VersusHero",
      "OwnVsRent",
      "Comparison",
      "CostCurve",
      "AgentSession",
      "ProcessSteps",
      "FaqList",
      "PhotoBand",
    ],
  );
  // The Operator Stack look (PRD 133): a photograph behind the names, the
  // code first and the demo second, and the product by its name.
  const hero = page.sections[0]?.props as {
    us: string;
    image?: { src?: string };
    primary: { href: string };
    secondary: { href: string };
  };
  assert.equal(hero.us, "WithSeismic Starter");
  assert.match(hero.image?.src ?? "", /hero-canyon-\d\.webp$/);
  assert.equal(hero.primary.href, starterCode);
  assert.equal(hero.secondary.href, "/sign-in?demo=1");
  // Never the old "the starter", nor the name before this one. "The
  // Starter", capital S, is the new name's short form (PRD 144).
  assert.ok(!/\b[Tt]he starter\b/.test(JSON.stringify(page)));
  assert.ok(!/operator stack/i.test(JSON.stringify(page)));
  assert.equal(
    blocks.filter((block) => block === "FeatureClip").length,
    kajabi.clips.length,
  );
  for (const block of blocks)
    assert.ok(
      (siteBlockNames as readonly string[]).includes(block as string),
      block,
    );
  // The cost chart has us, highlighted, and the platform's own figures.
  const cost = page.sections.find((section) => section.block === "CostCurve");
  const platforms = cost?.props?.platforms as CostPlatform[];
  assert.equal(platforms.filter((each) => each.us).length, 1);
  assert.ok(platforms.some((each) => each.name === "Kajabi"));
  // The last question says where the facts come from, with dates.
  const faqs = page.sections.find((section) => section.block === "FaqList")
    ?.props?.items as { question: string; answer: string }[];
  assert.match(faqs.at(-1)?.answer ?? "", /read 1 December 2026/);
  // An entry without fees has no cost chart.
  const { cost: _, ...free } = kajabi;
  assert.ok(
    !versusPage(free).sections.some((section) => section.block === "CostCurve"),
  );
});

test("an alternatives page is built from its entry and the others it names", () => {
  const page = competitorAlternativesPage(kajabi);
  assert.equal(page.slug, "alternatives/kajabi");
  assert.equal(`/${page.slug}`, alternativesPath("kajabi"));
  assert.equal(page.title, "Alternatives to Kajabi");
  assert.deepEqual(
    page.sections.map((section) => section.block),
    [
      "PhotoHero",
      "SolutionPoints",
      "Alternatives",
      "CostCurve",
      "FaqList",
      "PhotoBand",
    ],
  );
  for (const section of page.sections)
    assert.ok(
      (siteBlockNames as readonly string[]).includes(section.block as string),
    );
  // A reason each, with a heading.
  const points = page.sections[1]?.props?.items as { title: string }[];
  assert.equal(points.length, kajabi.alternatives.reasons.length);
  // Ours first, the others in the entry's order, then staying.
  const items = page.sections[2]?.props?.items as {
    name: string;
    ours: boolean;
    link: { href: string };
  }[];
  const others = kajabi.alternatives.others.map((key) => {
    const other = competitors.find((each) => each.key === key);
    assert.ok(other, key);
    return other;
  });
  assert.deepEqual(
    items.map((item) => item.name),
    [
      "WithSeismic Starter",
      ...others.map((other) => other.name),
      "Staying on Kajabi",
    ],
  );
  assert.deepEqual(
    items.map((item) => item.ours),
    [true, ...others.map(() => false), false],
  );
  assert.equal(items[0]?.link.href, versusPath("kajabi"));
  for (const [index, other] of others.entries())
    assert.equal(items[index + 1]?.link.href, versusPath(other.key));
  // The cost chart has us, Kajabi and every other with fees.
  const cost = page.sections.find((section) => section.block === "CostCurve");
  const bars = ((cost?.props?.platforms ?? []) as CostPlatform[]).map(
    (each) => each.name,
  );
  assert.ok(bars.includes("WithSeismic Starter"));
  assert.ok(bars.includes("Kajabi"));
  for (const other of others)
    for (const plan of other.cost ?? [])
      assert.ok(bars.includes(plan.name ?? other.name), other.key);
  // The questions: staying, free, moving and the dated sources.
  const faqs = page.sections.find((section) => section.block === "FaqList")
    ?.props?.items as { question: string; answer: string }[];
  assert.ok(
    faqs.some((faq) => faq.question === "When should I stay on Kajabi?"),
  );
  assert.ok(faqs.some((faq) => /free alternative/.test(faq.question)));
  assert.match(faqs.at(-1)?.answer ?? "", /read 1 December 2026/);
  assert.ok(!/\b[Tt]he starter\b/.test(JSON.stringify(page)));
  // A free platform isn't offered a free alternative; one without fees has
  // no chart unless its alternatives have.
  const free = competitorAlternativesPage({
    ...kajabi,
    alternatives: { ...kajabi.alternatives, free: true },
  });
  assert.ok(
    !JSON.stringify(free).includes("Is there a free alternative to Kajabi?"),
  );
  // Every platform has one, in the template.
  assert.equal(alternativesPages.length, competitors.length);
});

test("the hub lists every comparison by group, the starter kits' ones included", () => {
  const hub = buildVersusHub(competitors);
  assert.equal(hub.slug, "compare");
  const hrefs = JSON.stringify(hub.sections);
  for (const entry of competitors)
    assert.ok(hrefs.includes(JSON.stringify(versusPath(entry.key))), entry.key);
  assert.ok(hrefs.includes('"/compare/starter-vs-building-it-yourself"'));
  assert.ok(hrefs.includes('"/alternatives"'));
  assert.match(
    hrefs,
    /Everything you'd stitch together from Framer, Substack, Kajabi and Skool\./,
  );
  assert.ok(hub.sections.some((section) => section.block === "CostCurve"));
  // In the site template, with the footer linking to each one.
  const slugs = siteTemplate.map((page) => page.slug);
  assert.ok(slugs.includes("compare"));
  for (const entry of competitors)
    assert.ok(slugs.includes(versusPath(entry.key).slice(1)), entry.key);
  // The footer lists the ones marked for it; the hub lists the rest.
  const footer = JSON.stringify(
    siteTemplate.find((page) => page.slug === "site-footer"),
  );
  for (const entry of competitors)
    assert.equal(
      footer.includes(JSON.stringify(versusPath(entry.key))),
      Boolean(entry.footer),
      entry.key,
    );
  // And every alternatives page, in the template too.
  for (const entry of competitors) {
    assert.ok(hrefs.includes(JSON.stringify(alternativesPath(entry.key))));
    assert.ok(slugs.includes(alternativesPath(entry.key).slice(1)), entry.key);
  }
  // The brand line is the hub's alone.
  for (const page of siteTemplate)
    if (page.slug !== "compare")
      assert.doesNotMatch(
        JSON.stringify(page),
        /stitch together from Framer/,
        page.slug,
      );
});
