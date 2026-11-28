import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { headingId } from "@repo/contracts";
import { z } from "zod";
import {
  environmentMarkdown,
  routesMarkdown,
} from "../../src/modules/handbook/reference.js";
import {
  createHandbook,
  extractHeadings,
  parseFrontmatter,
  parsePage,
  searchPages,
} from "../../src/modules/handbook/service.js";

test("frontmatter is split off and quotes are dropped", () => {
  const { data, body } = parseFrontmatter(
    '---\ntitle: "Billing"\nsummary: Plans: and prices.\norder: 20\n---\n\n## Rules\n',
  );
  assert.deepEqual(data, {
    title: "Billing",
    summary: "Plans: and prices.",
    order: "20",
  });
  assert.equal(body, "\n## Rules\n");
  assert.deepEqual(parseFrontmatter("## No frontmatter").data, {});
});

test("headings skip code blocks and number repeats like the browser", () => {
  const markdown = [
    "## Change it",
    "### Add a plan",
    "```sh",
    "## not a heading",
    "```",
    "### Add a plan",
    "#### Too deep",
    "## `pnpm verify` and gates",
  ].join("\n");
  assert.deepEqual(extractHeadings(markdown), [
    { depth: 2, text: "Change it", id: "change-it" },
    { depth: 3, text: "Add a plan", id: "add-a-plan" },
    { depth: 3, text: "Add a plan", id: "add-a-plan-1" },
    { depth: 2, text: "pnpm verify and gates", id: "pnpm-verify-and-gates" },
  ]);
  assert.equal(headingId("What's in it?"), "whats-in-it");
  assert.equal(headingId("!!!"), "section");
});

test("a page takes its slug from the file and drops a repeated title", () => {
  const page = parsePage(
    "20-billing.md",
    "---\ntitle: Billing\narea: Product\nsummary: Money.\n---\n# Billing\n\n## Rules\n",
  );
  assert.equal(page?.slug, "billing");
  assert.equal(page?.order, 20);
  assert.equal(page?.area, "Product");
  assert.equal(page?.source, "docs/handbook/20-billing.md");
  assert.equal(page?.markdown, "## Rules");
  assert.equal(parsePage("billing.md", "x"), null);
  assert.equal(parsePage("20-Billing.md", "x"), null);
  // An unknown area falls back rather than hiding the page.
  assert.equal(parsePage("1-x.md", "---\narea: Nope\n---\n")?.area, "Platform");
});

test("search ranks title matches first and names the nearest heading", () => {
  const pages = [
    parsePage("1-other.md", "---\ntitle: Other\n---\n## Notes\nwebhook once\n"),
    parsePage(
      "2-webhooks.md",
      "---\ntitle: Webhooks\n---\n## Intro\nNone here.\n## Rules\nThe **webhook** writes [state](billing).\n",
    ),
  ].filter((page) => page !== null);
  const results = searchPages(pages, "WEBHOOK");
  assert.deepEqual(
    results.map((result) => result.slug),
    ["webhooks", "other"],
  );
  assert.equal(results[0]?.heading?.id, "rules");
  assert.equal(results[0]?.excerpt, "The webhook writes state.");
  assert.deepEqual(searchPages(pages, "nothing"), []);
});

test("the handbook lists files and generated pages in order", async () => {
  const dir = await mkdtemp(join(tmpdir(), "handbook-"));
  await writeFile(join(dir, "10-b.md"), "---\ntitle: B\norder: 10\n---\nb");
  await writeFile(join(dir, "00-a.md"), "---\ntitle: A\norder: 0\n---\na");
  await writeFile(join(dir, "notes.txt"), "ignored");
  const handbook = createHandbook({
    dir,
    generated: [
      {
        slug: "reference",
        title: "Reference",
        summary: "Generated.",
        area: "Reference",
        order: 90,
        build: async () => "## Routes\n",
      },
    ],
  });
  assert.deepEqual(
    (await handbook.list()).map((page) => page.slug),
    ["a", "b", "reference"],
  );
  assert.equal((await handbook.page("reference"))?.headings[0]?.id, "routes");
  assert.equal(await handbook.page("missing"), null);
  assert.match(await handbook.markdown(), /<!-- handbook: b -->\n# B\n\nb/);
  // A missing folder is an empty handbook, not a crash.
  const empty = createHandbook({ dir: join(dir, "nope") });
  assert.deepEqual(await empty.list(), []);
});

test("the reference lists routes by tag and variables without values", () => {
  const routes = routesMarkdown({
    paths: {
      "/api/x": {
        get: {
          tags: ["Things"],
          security: [{ sessionCookie: [] }],
          responses: { 200: { description: "A | thing" } },
        },
      },
      "/health": { get: { responses: { 200: { description: "Up" } } } },
    },
  });
  assert.match(routes, /### Things/);
  assert.match(
    routes,
    /\| `GET` \| `\/api\/x` \| signed in \| A \\\| thing \|/,
  );
  assert.match(routes, /### Other[\s\S]*`\/health` \| public \| Up/);
  const env = environmentMarkdown(
    z.object({
      NEEDED: z.string(),
      MAYBE: z.string().optional(),
      PORT: z.coerce.number().default(4301),
    }),
  );
  assert.match(env, /`NEEDED` \| required/);
  assert.match(env, /`MAYBE` \| optional/);
  assert.match(env, /`PORT` \| has a default/);
});
