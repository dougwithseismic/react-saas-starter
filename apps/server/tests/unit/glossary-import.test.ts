import assert from "node:assert/strict";
import test from "node:test";
import {
  type GlossaryImportResultRow,
  glossaryCsv,
  glossaryCsvHeader,
  glossaryImportFields,
  glossaryImportInputSchema,
  glossaryImportLimits,
  glossaryImportTooLarge,
  glossaryImportTooManyRows,
  importBytes,
  importedBody,
  importedDefinition,
  listedImportRows,
  looksLikeHtml,
  parseCsv,
  parseGlossaryFile,
  readNames,
} from "@repo/contracts";

// PRD 96, part B: reading a glossary from a CSV, or a Framer or Webflow CMS
// export (hand-made fixtures laid out like each export), and writing it
// back out as a CSV the import reads. Planning against a database, the
// routes and who may call them are in the integration test.

const rowsOf = (source: "csv" | "framer" | "webflow", text: string) => {
  const file = parseGlossaryFile(source, text);
  assert.ok(file.ok, file.ok ? "" : file.message);
  return file.rows;
};

test("Webflow: Name and Slug, its flags, custom fields, and the rest ignored", () => {
  const file = [
    "Name,Slug,Collection ID,Locale ID,Item ID,Archived,Draft,Created On,Updated On,Published On,Short Definition,Explanation,Aliases,Category",
    'Churn rate,churn-rate,c1,l1,i1,false,false,"Mon Jan 01 2024 10:00:00 GMT+0000",,,"The share of customers who leave in a period.","<h2>How to work it out</h2><p>Divide <strong>lost</strong> customers by the total.</p>",Churn,growth-marketing',
    "Old term,old-term,c1,l1,i2,true,false,,,,Gone,,,",
    "Lifetime value,ltv,c1,l1,i3,false,true,,,,What a customer is worth.,,LTV; CLV,",
  ].join("\n");
  const at = glossaryImportFields("webflow", parseCsv(file).header);
  assert.equal(at.name, 0);
  assert.equal(at.slug, 1);
  assert.equal(at.archived, 5);
  assert.equal(at.draft, 6);
  assert.equal(at.shortDefinition, 10);
  assert.equal(at.body, 11);
  assert.equal(at.aliases, 12);
  assert.equal(at.topics, 13);
  const [churn, old, ltv] = rowsOf("webflow", file);
  assert.deepEqual(churn, {
    line: 2,
    name: "Churn rate",
    slug: "churn-rate",
    slugGiven: true,
    aliases: ["Churn"],
    shortDefinition: "The share of customers who leave in a period.",
    body: "## How to work it out\n\nDivide **lost** customers by the total.",
    // A reference field's slug reads as a name.
    topics: ["Growth marketing"],
    draft: false,
    skip: null,
  });
  assert.equal(old?.skip, "Archived in Webflow, so it was left out.");
  assert.equal(ltv?.draft, true, "a Webflow draft stays a draft");
  assert.deepEqual(ltv?.aliases, ["LTV", "CLV"]);
  assert.equal(ltv?.body, null, "a blank cell says nothing");
  assert.equal(ltv?.topics, null);
});

test("Framer: Title is the name, Slug and the collection's fields", () => {
  const file = [
    "Title,Slug,Definition,Content,Tags",
    'Burn rate,burn-rate,How fast a company spends its cash.,"<p>Cash at the start, minus cash at the end.</p>","Finance, Startups"',
    "Runway,,Months of cash left.,,",
  ].join("\n");
  const at = glossaryImportFields("framer", parseCsv(file).header);
  assert.equal(at.name, 0);
  assert.equal(at.shortDefinition, 2);
  assert.equal(at.body, 3);
  assert.equal(at.topics, 4);
  const [burn, runway] = rowsOf("framer", file);
  assert.equal(burn?.name, "Burn rate");
  assert.equal(burn?.body, "Cash at the start, minus cash at the end.");
  assert.deepEqual(burn?.topics, ["Finance", "Startups"]);
  // No slug: the editor's own address for the name.
  assert.equal(runway?.slug, "runway");
  assert.equal(runway?.slugGiven, false);
  // Framer has no Name column.
  const missing = parseGlossaryFile("framer", "Name,Slug\nA,a\n");
  assert.ok(missing.ok, "Name is read when there's no Title");
  const none = parseGlossaryFile("framer", "Heading,Slug\nA,a\n");
  assert.equal(none.ok, false);
  if (!none.ok) {
    assert.equal(none.status, 400);
    assert.match(none.message, /no Title column/);
  }
});

test("a CSV: the glossary's own columns, Status, and a Description column", () => {
  const [term] = rowsOf(
    "csv",
    "Name,Slug,Aliases,Short definition,Body,Topics,Status\nMRR,mrr,Monthly recurring revenue,Revenue a month.,## Why,Billing,draft\n",
  );
  assert.equal(term?.draft, true);
  assert.equal(term?.body, "## Why");
  // Description alone is the short definition; beside a definition, the
  // explanation.
  let at = glossaryImportFields("csv", ["Name", "Description"]);
  assert.equal(at.shortDefinition, 1);
  assert.equal(at.body, -1);
  at = glossaryImportFields("csv", ["Name", "Definition", "Description"]);
  assert.equal(at.shortDefinition, 1);
  assert.equal(at.body, 2);
  const [archived] = rowsOf("csv", "Name,Status\nGone,archived\n");
  assert.equal(archived?.skip, "Archived in the file, so it was left out.");
});

test("HTML becomes Markdown: scripts and styles go, and so do javascript: links", () => {
  const html =
    '<p>Read <a href="javascript:alert(1)">this</a> and <a href="https://example.com/guide">the guide</a>.</p><script>steal()</script><style>p{}</style><ul><li>One</li><li>Two</li></ul><img src="data:image/png;base64,AAAA" alt="x"><iframe src="https://evil.example"></iframe>';
  assert.ok(looksLikeHtml(html));
  const markdown = importedBody(html);
  assert.equal(
    markdown,
    "Read this and [the guide](https://example.com/guide).\n\n- One\n- Two",
  );
  assert.doesNotMatch(markdown, /javascript|steal|script|data:|iframe/);
  // Markdown stays Markdown, a less-than sign included.
  assert.equal(
    importedBody("## Why\r\n\r\nIf a < b, *a* wins."),
    "## Why\n\nIf a < b, *a* wins.",
  );
  assert.equal(looksLikeHtml("If a < b"), false);
  // A short definition is plain text.
  assert.equal(
    importedDefinition("<p>The <strong>share</strong> of\n customers.</p>"),
    "The share of customers.",
  );
  // A Markdown link to a script address is skipped, with the site's reason.
  const [unsafe] = rowsOf(
    "csv",
    'Name,Body\nBad,"[click](javascript:alert(1))"\n',
  );
  assert.match(unsafe?.skip ?? "", /can't go to a javascript: address/);
});

test("aliases: one cell, split on ; | or lines, else commas, each once", () => {
  assert.deepEqual(readNames("MRR; Monthly revenue"), [
    "MRR",
    "Monthly revenue",
  ]);
  assert.deepEqual(readNames("MRR | MR"), ["MRR", "MR"]);
  assert.deepEqual(readNames("MRR\nMR"), ["MRR", "MR"]);
  assert.deepEqual(readNames("MRR, MR"), ["MRR", "MR"]);
  assert.deepEqual(readNames("Profit, and loss; P&L"), [
    "Profit, and loss",
    "P&L",
  ]);
  const [term] = rowsOf(
    "csv",
    'Name,Aliases\nMRR,"mrr; MR;  mr ;Monthly  revenue"\n',
  );
  // The name itself and repeats drop; spaces collapse.
  assert.deepEqual(term?.aliases, ["MR", "Monthly revenue"]);
  const eleven = Array.from({ length: 11 }, (_, i) => `A${i}`).join("; ");
  const [many] = rowsOf("csv", `Name,Aliases\nX,"${eleven}"\n`);
  assert.equal(many?.skip, "Up to 10 aliases a term: this row has 11.");
});

test("rows the file repeats are skipped, by name, alias or address", () => {
  const rows = rowsOf(
    "csv",
    [
      "Name,Slug,Aliases",
      "Churn rate,churn,Churn",
      "churn  RATE,other,",
      "Attrition,attrition,Churn",
      "Something,churn,",
      ",nameless,",
    ].join("\n"),
  );
  assert.equal(rows[0]?.skip, null);
  assert.equal(
    rows[1]?.skip,
    '"churn RATE" is also on line 2: each name and alias belongs to one term.',
  );
  assert.equal(
    rows[2]?.skip,
    '"Churn" is also on line 2: each name and alias belongs to one term.',
  );
  assert.equal(rows[3]?.skip, "Line 2 has the same address (churn).");
  assert.equal(rows[4]?.skip, "No name, so this row was skipped.");
});

test("the export defuses formulas, and imports back as it was", () => {
  const terms = [
    {
      name: '=HYPERLINK("https://evil.example")',
      slug: "formula",
      aliases: ["+1 rate", "@mention"],
      shortDefinition: "-5% is a fall.",
      body: '- One\n- Two, with a "quote"',
      topics: ["Growth"],
      status: "published",
    },
    {
      name: "Churn rate",
      slug: "churn-rate",
      aliases: [],
      shortDefinition: "The share who leave.",
      body: "",
      topics: [],
      status: "draft",
    },
  ];
  const csv = glossaryCsv(terms);
  const [header, first] = csv.split("\r\n");
  assert.equal(header, glossaryCsvHeader.join(","));
  // Every cell a spreadsheet would run starts with ' instead.
  assert.ok(
    first?.startsWith(`"'=HYPERLINK(""https://evil.example"")",formula,`),
  );
  assert.match(first ?? "", /,'-5% is a fall\.,/);
  for (const cell of parseCsv(csv).rows.flatMap((row) => row.cells))
    assert.doesNotMatch(cell, /^[=+\-@]/);
  const [formula, churn] = rowsOf("csv", csv);
  assert.equal(formula?.name, terms[0]?.name);
  assert.deepEqual(formula?.aliases, terms[0]?.aliases);
  assert.equal(formula?.shortDefinition, terms[0]?.shortDefinition);
  assert.equal(formula?.body, terms[0]?.body);
  assert.deepEqual(formula?.topics, ["Growth"]);
  assert.equal(formula?.draft, false);
  assert.equal(churn?.draft, true);
  assert.equal(churn?.aliases, null);
});

test("the limits: bytes, rows, field lengths, and the listed rows", () => {
  const big = `Name\n${"a".repeat(glossaryImportLimits.bytes)}`;
  const tooLarge = parseGlossaryFile("csv", big);
  assert.deepEqual(tooLarge, {
    ok: false,
    status: 413,
    message: glossaryImportTooLarge,
  });
  // Bytes, not characters: "é" is two.
  assert.equal(importBytes("é"), 2);
  const many = `Name\n${Array.from({ length: glossaryImportLimits.rows + 1 }, (_, i) => `Term ${i}`).join("\n")}`;
  assert.deepEqual(parseGlossaryFile("csv", many), {
    ok: false,
    status: 400,
    message: glossaryImportTooManyRows,
  });
  const atLimit = `Name\n${Array.from({ length: glossaryImportLimits.rows }, (_, i) => `Term ${i}`).join("\n")}`;
  assert.ok(parseGlossaryFile("csv", atLimit).ok);
  assert.equal(parseGlossaryFile("csv", "Name\n").ok, false);
  const [long] = rowsOf("csv", `Name,Short definition\nX,${"w".repeat(601)}\n`);
  assert.equal(long?.skip, "The short definition is over 600 characters.");
  const [longName] = rowsOf("csv", `Name\n${"n".repeat(121)}\n`);
  assert.equal(longName?.skip, "The name is over 120 characters.");
  const [topics] = rowsOf("csv", 'Name,Topics\nX,"a;b;c;d;e;f;g"\n');
  assert.equal(topics?.skip, "Up to 6 topics a term: this row has 7.");
  // A request can't be empty.
  assert.equal(
    glossaryImportInputSchema.safeParse({ source: "csv", text: "" }).success,
    false,
  );
  assert.equal(
    glossaryImportInputSchema.parse({ source: "csv", text: "Name\nA" }).publish,
    false,
  );

  // Past the cap: skips first, then the file's order.
  const rows: GlossaryImportResultRow[] = Array.from(
    { length: glossaryImportLimits.listed + 10 },
    (_, i) => ({
      line: i + 2,
      name: `T${i}`,
      slug: `t${i}`,
      action: i >= glossaryImportLimits.listed ? "skip" : "unchanged",
    }),
  );
  const listed = listedImportRows(rows);
  assert.equal(listed.rows.length, glossaryImportLimits.listed);
  assert.equal(listed.moreRows, 10);
  assert.equal(listed.rows.filter((row) => row.action === "skip").length, 10);
  assert.deepEqual(
    listed.rows.map((row) => row.line),
    [...listed.rows.map((row) => row.line)].sort((a, b) => a - b),
  );
});
