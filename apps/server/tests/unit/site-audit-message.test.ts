import assert from "node:assert/strict";
import test from "node:test";
import type { SiteAudit } from "@repo/contracts";
import {
  auditSlack,
  slackSlice,
} from "../../src/modules/automations/audit-message.js";

const audit: SiteAudit = {
  checkedAt: "2026-11-30T08:00:00.000Z",
  staleDays: 180,
  checked: { pages: 2, links: 3, images: 0 },
  counts: {
    links: 1,
    alt: 0,
    descriptions: 0,
    speed: 0,
    unreachable: 0,
    unchecked: 0,
    stale: 1,
  },
  externalLinks: 0,
  externalChecked: 0,
  externalSkipped: 0,
  pages: [
    {
      kind: "page",
      pageId: "page_1",
      language: null,
      title: "*New* _pricing_ ~soon~ & <more>",
      path: "/pricing",
      editPath: "/admin/pages/page_1/edit",
      issues: [
        {
          kind: "broken-link",
          message: "The link to /old_*plans* goes nowhere",
          block: null,
          target: "/old_*plans*",
        },
      ],
      more: 0,
    },
  ],
  stale: [
    {
      pageId: "page_2",
      title: "Our_story",
      path: "/our_story",
      editPath: "/admin/pages/page_2/edit",
      changedAt: "2025-01-01T00:00:00.000Z",
      days: 700,
    },
  ],
  truncated: false,
  pagesLeftOut: 3,
};

test("the site audit's Slack message keeps page titles from breaking its formatting", () => {
  const message = auditSlack(audit, {
    site: "Acme",
    url: "https://acme.test/admin/automations?recipe=site-audit",
    test: false,
  });
  const texts = message.blocks.flatMap((block) =>
    "text" in block && block.text ? [block.text.text] : [],
  );
  const page = texts.find((text) => text.includes("pricing"));
  assert.ok(page);
  // The bold heading holds no *, _ or ~ of the title's own, and < & > are escaped.
  const heading = page.split("\n")[0] ?? "";
  assert.match(heading, /^\*[^*_~]+\*$/);
  assert.match(heading, /&amp; &lt;more&gt;/);
  assert.doesNotMatch(page.split("\n")[1] ?? "", /[*_]/);
  // A path in a code span stays as it is.
  assert.ok(texts.some((text) => text.includes("`/our_story`")));
  // The pages left out of the list are still counted.
  assert.match(texts[1] ?? "", /across 4 pages/);
});

test("Slack text is cut without leaving half an entity", () => {
  assert.equal(slackSlice("Tom &amp; Jerry", 7), "Tom ");
  assert.equal(slackSlice("Tom &amp; Jerry", 9), "Tom &amp;");
  assert.equal(slackSlice("short", 10), "short");
});
