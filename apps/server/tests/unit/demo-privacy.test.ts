import assert from "node:assert/strict";
import test from "node:test";
import { csvExports, exportsPeople, readsWhole } from "@repo/contracts";
import {
  fullView,
  hiddenInDemo,
  initials,
  maskEmail,
  maskEmailsIn,
  privacyFor,
} from "../../src/lib/demo-privacy.js";
import { maskedAuthRead } from "../../src/middleware/read-only.js";
import { studentLabel } from "../../src/modules/courses/imports.js";
import { scoredAnswersShown } from "../../src/modules/forms/privacy.js";
import {
  mcpHarnessShown,
  mcpIntentsShown,
  mcpMissingShown,
  mcpPlaceholders,
  mcpQueryFor,
  mcpSessionShown,
  mcpToolFor,
  mcpToolNameShown,
  mcpToolShown,
  mcpUsageShown,
  type ToolKeys,
} from "../../src/modules/mcp-analytics/privacy.js";
import { forAgents } from "../../src/modules/mcp-analytics/tools.js";

const viewer = privacyFor({ id: "viewer_1", role: "viewer" });

test("an email keeps its first letters and its top-level domain", () => {
  assert.equal(maskEmail("jane.doe@example.com"), "j•••@e•••.com");
  assert.equal(maskEmail("ünal@mail.co.uk"), "ü•••@m•••.uk");
  assert.equal(maskEmail("root@localhost"), "r•••@l•••");
  assert.equal(maskEmail("not-an-email"), "n•••");
  assert.equal(maskEmail(""), "");
});

test("a name becomes its initials, at most three", () => {
  assert.equal(initials("Jane Doe"), "J. D.");
  assert.equal(initials("  ana  maría   de la cruz "), "A. M. D.");
  assert.equal(initials("Ōsaka Studio"), "Ō. S.");
  // A name that's an email is masked as one.
  assert.equal(initials("jane@example.com"), "j•••@e•••.com");
  // Masking twice changes nothing.
  assert.equal(initials(initials("Jane Doe")), "J. D.");
  assert.equal(maskEmail(maskEmail("jane@example.com")), "j•••@e•••.com");
});

test("emails inside text are masked, the rest left alone", () => {
  assert.equal(
    maskEmailsIn("Emailed jane@example.com and bo+x@work.io."),
    "Emailed j•••@e•••.com and b•••@w•••.io.",
  );
  assert.equal(maskEmailsIn("No address here"), "No address here");
});

test("admins, members and signed-out callers see everything", () => {
  for (const user of [
    null,
    undefined,
    { id: "a", role: "admin" },
    { id: "o", role: "owner" },
    { id: "m", role: null },
  ])
    assert.equal(privacyFor(user), fullView);
  assert.equal(fullView.email("jane@example.com"), "jane@example.com");
  assert.equal(fullView.limitsSearch("jane"), false);
});

test("a viewer sees sample rows and their own whole, everyone else masked", () => {
  assert.equal(viewer.masks, true);
  assert.equal(viewer.shows("sample_user_1"), true);
  assert.equal(viewer.shows("viewer_1"), true);
  assert.equal(viewer.shows("user_2", null, undefined), false);
  assert.equal(viewer.shows("user_2", "sample_org_1"), true);
  assert.equal(viewer.email("jane@example.com", "user_2"), "j•••@e•••.com");
  assert.equal(
    viewer.email("jane@example.com", "sample_x"),
    "jane@example.com",
  );
  assert.equal(viewer.name("Jane Doe", "user_2"), "J. D.");
  assert.equal(viewer.text("Call me on 555", "user_2"), hiddenInDemo);
  assert.equal(viewer.text(null), null);
  assert.equal(viewer.text(""), "");
  assert.equal(viewer.drop("203.0.113.9", "user_2"), null);
  assert.deepEqual(
    viewer.person({
      id: "user_2",
      name: "Jane Doe",
      email: "jane@example.com",
    }),
    { id: "user_2", name: "J. D.", email: "j•••@e•••.com" },
  );
  assert.equal(viewer.limitsSearch("  "), false);
  assert.equal(viewer.limitsSearch("jane"), true);
});

test("scrub masks people, their words and their addresses in any JSON", () => {
  const blob = {
    id: "evt_1",
    customer: { id: "cus_1", name: "Jane Doe", email: "jane@example.com" },
    title: "Spring launch",
    message: "Please call me",
    ipAddress: "203.0.113.9",
    shippingAddress: { line1: "1 High St", city: "Leeds", country: "GB" },
    status: "paid",
    amount: 1900,
    sample: { id: "sample_order_1", note: "Leave at the door" },
  };
  assert.deepEqual(viewer.scrub(blob), {
    id: "evt_1",
    customer: { id: "cus_1", name: "J. D.", email: "j•••@e•••.com" },
    title: "Spring launch",
    message: hiddenInDemo,
    ipAddress: null,
    shippingAddress: { line1: hiddenInDemo, city: hiddenInDemo, country: "GB" },
    status: "paid",
    amount: 1900,
    sample: { id: "sample_order_1", note: "Leave at the door" },
  });
});

test("people masks emails and names but leaves other text", () => {
  assert.deepEqual(
    viewer.people({
      user: { id: "u", name: "Jane Doe" },
      message: "Sent to jane@example.com",
      page: { name: "Pricing" },
    }),
    {
      user: { id: "u", name: "J. D." },
      message: "Sent to j•••@e•••.com",
      page: { name: "Pricing" },
    },
  );
});

test("who masks only who did what, never the content", () => {
  const page = {
    title: "Contact",
    content: { address: "1 High St", email: "hello@site.example" },
    publishedBy: "Jane Doe",
    updatedBy: { id: "u", name: "Jane Doe", email: "jane@example.com" },
    author: { id: "sample_user_1", name: "Sam Sample" },
  };
  assert.deepEqual(viewer.who(page), {
    title: "Contact",
    content: { address: "1 High St", email: "hello@site.example" },
    publishedBy: "J. D.",
    updatedBy: { id: "u", name: "J. D.", email: "j•••@e•••.com" },
    author: { id: "sample_user_1", name: "Sam Sample" },
  });
});

test("an imported student's address is masked for a viewer only", () => {
  const student = { email: "jane.doe@example.com" };
  assert.equal(studentLabel(student), "jane.doe@example.com");
  assert.equal(studentLabel(student, fullView), "jane.doe@example.com");
  assert.equal(studentLabel(student, viewer), "j•••@e•••.com");
});

test("scrub keeps a code under a free-text key and hides what someone wrote", () => {
  assert.deepEqual(
    viewer.scrub({
      state: "closed",
      reason: "hard_bounce",
      ban: { reason: "Kept posting Margot's number" },
      message: "Call me on 07700 900461",
    }),
    {
      state: "closed",
      reason: "hard_bounce",
      ban: { reason: hiddenInDemo },
      message: hiddenInDemo,
    },
  );
});

test("a real person's avatar goes with their name, a sample one's stays", () => {
  assert.deepEqual(
    viewer.who({
      people: [
        { id: "u", name: "Margot Fielding", image: "https://x.io/m.jpg" },
        {
          id: "sample_user_1",
          name: "Sam Sample",
          image: "https://x.io/s.jpg",
        },
      ],
      page: { image: "https://x.io/hero.jpg" },
    }),
    {
      people: [
        { id: "u", name: "M. F.", image: null },
        {
          id: "sample_user_1",
          name: "Sam Sample",
          image: "https://x.io/s.jpg",
        },
      ],
      page: { image: "https://x.io/hero.jpg" },
    },
  );
});

test("a sample record's own fields read whole, a real person inside it doesn't", () => {
  assert.deepEqual(
    viewer.scrub({
      id: "sample_post_1",
      title: "Welcome",
      author: { id: "user_real", name: "Margot Fielding", email: "m@x.io" },
      replies: [{ id: "reply_real", body: "My number is 07700 900461" }],
    }),
    {
      id: "sample_post_1",
      title: "Welcome",
      author: { id: "user_real", name: "M. F.", email: "m•••@x•••.io" },
      replies: [{ id: "reply_real", body: hiddenInDemo }],
    },
  );
});

test("details keep ids, numbers and codes, and hide every other string", () => {
  const details = {
    reason: "hard_bounce",
    banReason: "Harassing Margot",
    note: "Asked by phone, 07700 900461",
    name: "Margot Fielding",
    email: "margot@example.com",
    tokenId: "aev_0b9e3f0e-5a52-4b4c-9a51-7d3f2c1e9a10",
    ids: ["rsHAxuoNhrpHl8lFZOviaM4OyFJmKz5H", "sample_user_1"],
    count: 3,
    banned: true,
    detail: "Bounced for margot@example.com",
    from: "user",
    to: "admin",
    status: "Margot's status",
    changes: { title: "Margot's launch", position: 2 },
  };
  assert.deepEqual(viewer.details(details), {
    reason: "hard_bounce",
    banReason: hiddenInDemo,
    note: hiddenInDemo,
    name: "M. F.",
    email: "m•••@e•••.com",
    tokenId: "aev_0b9e3f0e-5a52-4b4c-9a51-7d3f2c1e9a10",
    // Better Auth's random ids could be anything someone sent as one.
    ids: [hiddenInDemo, hiddenInDemo],
    count: 3,
    banned: true,
    detail: hiddenInDemo,
    from: "user",
    to: "admin",
    status: hiddenInDemo,
    changes: { title: hiddenInDemo, position: 2 },
  });
  // The demo's own target reads whole, and admins read everything.
  assert.deepEqual(viewer.details(details, "sample_user_1"), details);
  assert.deepEqual(fullView.details(details), details);
});

test("details pass only codes the product names, and only ids that look like ids", () => {
  assert.deepEqual(
    viewer.details({
      // An impersonation's reason, typed as one word.
      changes: [
        { reason: "margot" },
        { reason: "07700900461" },
        { reason: "margot.quillfeather" },
      ],
      status: "margot",
      type: "margot",
      to: "margot",
      state: "margot-quillfeather-07700900461",
      source: "margot.quillfeather.x1",
      userId: "Margot Quillfeather, 07700 900461",
      customer_id: "Biscuit knows the plan",
      referrerId: "margot",
      phone: 447700900461,
      mobileNumber: 7700900461,
    }),
    {
      changes: [
        { reason: hiddenInDemo },
        { reason: hiddenInDemo },
        { reason: hiddenInDemo },
      ],
      status: hiddenInDemo,
      type: hiddenInDemo,
      to: hiddenInDemo,
      state: hiddenInDemo,
      source: hiddenInDemo,
      userId: hiddenInDemo,
      phone: hiddenInDemo,
      // customer_id, referrerId and mobileNumber: keys nobody named.
      "Other keys (3)": hiddenInDemo,
    },
  );
  // The product's own codes and ids still read.
  const codes = {
    reason: "complaint",
    status: "approved",
    type: "discussion",
    role: "owner",
    from: "member",
    to: "admin,member",
    pageId: "0b9e3f0e-5a52-4b4c-9a51-7d3f2c1e9a10",
    organizationId: "org_0b9e3f0e-5a52-4b4c-9a51-7d3f2c1e9a10",
    count: 7700,
  };
  assert.deepEqual(viewer.details(codes), codes);
  // A code-shaped word under a free-text key is someone's words in a scrub.
  assert.deepEqual(viewer.scrub({ reason: "margot", state: "closed" }), {
    reason: hiddenInDemo,
    state: "closed",
  });
});

test("details show only the keys the product names, and numbers only as counts", () => {
  // Better Auth keeps whatever else a body sends, so a key can be anything.
  assert.deepEqual(
    viewer.details({
      name: "Margot's second team",
      slug: "margots-second",
      metadata: {
        "Margot Quillfeather 07700 900461": true,
        "margot.quillfeather@fernmail.example": 1,
        whatsapp: 447700900461,
        kind: "New",
      },
      "Margot Quillfeather": true,
      "margot@fernmail.example": 1,
      contactNumber: 7700900461,
      nested: { "Margot Quillfeather": { "07700 900461": false } },
      amount: 447700900461,
      phone: 7700900461,
      count: 3,
      ownerId: "margot-quillfeather-fernmail-example",
      userId: "MargotQuillfeather1984",
      referrerId: "margot_quillfeather_07700900461",
      customer_id: "Biscuit-knows-the-plan-2",
      tokenId: "447700900461447700900461",
      ids: [
        "sample_margot_quillfeather",
        "0b9e3f0e-5a52-4b4c-9a51-7d3f2c1e9a10",
      ],
      changes: { title: "x", position: 2, Margot: 1 },
    }),
    {
      name: "M. S. T.",
      slug: hiddenInDemo,
      metadata: hiddenInDemo,
      amount: hiddenInDemo,
      phone: hiddenInDemo,
      count: 3,
      userId: hiddenInDemo,
      tokenId: hiddenInDemo,
      ids: [hiddenInDemo, "0b9e3f0e-5a52-4b4c-9a51-7d3f2c1e9a10"],
      changes: {
        title: hiddenInDemo,
        position: 2,
        "Other keys (1)": hiddenInDemo,
      },
      "Other keys (7)": hiddenInDemo,
    },
  );
  // Metadata with nothing in it says so.
  assert.deepEqual(viewer.details({ metadata: null }), { metadata: null });
});

test("what a sample record holds without an id of its own reads whole", () => {
  assert.deepEqual(
    viewer.people({
      submissions: [
        {
          id: "sample_sub_1",
          email: "sam.sample@sample.example",
          answers: ["Name: Sam Sample", "Work email: sam@sample.example"],
        },
        {
          id: "sub_real_1",
          email: "margot@fernmail.example",
          answers: ["Work email: margot@fernmail.example"],
        },
      ],
      order: {
        id: "sample_order_1",
        customer: { name: "Sam Sample", email: "sam@sample.example" },
        // A real person's record inside it keeps its own masking.
        notes: [{ id: "note_real", author: { name: "Margot Quillfeather" } }],
      },
    }),
    {
      submissions: [
        {
          id: "sample_sub_1",
          email: "sam.sample@sample.example",
          answers: ["Name: Sam Sample", "Work email: sam@sample.example"],
        },
        {
          id: "sub_real_1",
          email: "m•••@f•••.example",
          answers: ["Work email: m•••@f•••.example"],
        },
      ],
      order: {
        id: "sample_order_1",
        customer: { name: "Sam Sample", email: "sam@sample.example" },
        notes: [{ id: "note_real", author: { name: "M. Q." } }],
      },
    },
  );
});

test("a person's workspaces read by their initials, the demo's whole", () => {
  assert.deepEqual(
    viewer.people({
      user: { id: "viewer_1", name: "Demo Viewer", email: "demo@example.com" },
      organisations: [
        { id: "sample_demo_org", name: "Northwind", slug: "northwind" },
        { id: "org_real", name: "Margot's team", slug: "margots-team" },
      ],
    }),
    {
      user: { id: "viewer_1", name: "Demo Viewer", email: "demo@example.com" },
      organisations: [
        { id: "sample_demo_org", name: "Northwind", slug: "northwind" },
        { id: "org_real", name: "M. T.", slug: "m•••" },
      ],
    },
  );
});

// The tools a server registers, by their input keys.
const registered: ToolKeys = (name) =>
  ({ get_my_account: new Set<string>(), get_form: new Set(["formId"]) })[name];

test("MCP analytics shows a caller's client and words only on sample calls", () => {
  const call = (id: string, sessionKey: string) => ({
    id,
    tool: "get_my_account",
    at: "2026-12-03T00:00:00.000Z",
    ok: false,
    durationMs: 4,
    errorType: "invalid_input" as const,
    errorMessage: "No account for Margot",
    harness: "Other (Margot's agent)",
    clientVersion: "quillfeather-1",
    source: "mcp",
    sessionKey,
    argKeys: ["note"],
    arguments: '{"note":"Biscuit knows"}',
    response: null,
    intent: "Renewing Margot Quillfeather's plan",
  });
  const session = (key: string, user: { id: string } | null) => ({
    key,
    harness: "Claude Code",
    clientVersion: "2.1.0",
    user: user && {
      ...user,
      name: "Margot Quillfeather",
      email: "m@f.example",
    },
    explicit: false,
    startedAt: "2026-12-03T00:00:00.000Z",
    endedAt: "2026-12-03T00:00:00.000Z",
    calls: 1,
    errors: 1,
    tools: ["get_my_account"],
    intent: "Renewing Margot Quillfeather's plan",
  });
  const real = mcpSessionShown(
    {
      session: session("c:real", { id: "user_real" }),
      calls: [call("c1", "c:real")],
    },
    viewer,
    registered,
  );
  assert.deepEqual(real.session.user, {
    id: "user_real",
    name: "M. Q.",
    email: "m•••@f•••.example",
  });
  // A harness this app names, and a version that looks like one, stay.
  assert.equal(real.session.harness, "Claude Code");
  assert.equal(real.session.clientVersion, "2.1.0");
  assert.equal(real.calls[0]?.harness, "Other (M. A.)");
  assert.equal(real.calls[0]?.clientVersion, hiddenInDemo);
  assert.equal(real.calls[0]?.arguments, hiddenInDemo);
  assert.equal(real.calls[0]?.errorMessage, hiddenInDemo);
  assert.equal(real.calls[0]?.response, null);
  // What the agent said it was doing can name who it helped.
  assert.equal(real.calls[0]?.intent, hiddenInDemo);
  assert.equal(real.session.intent, hiddenInDemo);
  // get_my_account takes no input: a key sent to it is a caller's.
  assert.deepEqual(real.calls[0]?.argKeys, ["Other keys (1)"]);
  // The demo seed's calls and callers read whole.
  const sample = mcpSessionShown(
    {
      session: session("c:sample_seed", { id: "sample_user_priya" }),
      calls: [call("sample_mcp_20261203_1", "c:seed")],
    },
    viewer,
    registered,
  );
  assert.equal(sample.session.user?.name, "Margot Quillfeather");
  assert.equal(sample.calls[0]?.arguments, '{"note":"Biscuit knows"}');
  assert.deepEqual(sample.calls[0]?.argKeys, ["note"]);
  assert.equal(sample.calls[0]?.intent, "Renewing Margot Quillfeather's plan");
  assert.equal(sample.session.intent, "Renewing Margot Quillfeather's plan");
  assert.equal(
    mcpHarnessShown("Other (Margot's agent)", viewer, "sample_mcp_1"),
    "Other (Margot's agent)",
  );
  assert.equal(
    mcpHarnessShown("Other (Margot's agent)", fullView),
    "Other (Margot's agent)",
  );
  // Filtering by a client's own name finds nothing; by this app's, it does.
  assert.notEqual(
    mcpQueryFor({ harness: "Other (Margot's agent)" }, viewer, registered)
      .harness,
    "Other (Margot's agent)",
  );
  assert.equal(
    mcpQueryFor({ harness: "Cursor" }, viewer, registered).harness,
    "Cursor",
  );
  assert.equal(
    mcpQueryFor({ harness: "Other (Margot's agent)" }, fullView, registered)
      .harness,
    "Other (Margot's agent)",
  );
  const usage = mcpUsageShown(
    {
      harnesses: ["Claude Code", "Other (Margot's agent)"],
      clients: [{ harness: "Other (Margot's agent)", clientVersion: "1.4.2" }],
      tools: [],
      harness: null,
    } as never,
    viewer,
    registered,
  );
  assert.deepEqual(usage.harnesses, ["Claude Code", "Other (M. A.)"]);
  assert.deepEqual(
    usage.clients.map(({ harness, clientVersion }) => ({
      harness,
      clientVersion,
    })),
    [{ harness: "Other (M. A.)", clientVersion: "1.4.2" }],
  );
});

test("MCP analytics names only the tools and keys the server has", () => {
  const row = (tool: string, calls: number, p95Ms: number | null) => ({
    tool,
    known: false,
    calls,
    errors: 1,
    errorRate: 1 / calls,
    p50Ms: 5,
    p95Ms,
    topHarness: "Cursor",
    lastError: null,
    series: [calls, 0],
  });
  const usage = mcpUsageShown(
    {
      harnesses: [],
      clients: [
        {
          harness: "Cursor",
          clientVersion: "2.3.1",
          failingTool: { tool: "margot_q", errors: 1 },
        },
      ],
      tools: [
        { ...row("get_form", 10, 40), known: true },
        row("margot_q", 3, 90),
        row("(invalid name)", 2, 10),
        row("quillfeather.r", 1, null),
      ],
      harness: null,
    } as never,
    viewer,
    registered,
  );
  // The made-up names are one row, their calls added up.
  assert.deepEqual(
    usage.tools.map(({ tool, calls, errors, p95Ms, series }) => ({
      tool,
      calls,
      errors,
      p95Ms,
      series,
    })),
    [
      { tool: "get_form", calls: 10, errors: 1, p95Ms: 40, series: [10, 0] },
      {
        tool: "(invalid name)",
        calls: 2,
        errors: 1,
        p95Ms: 10,
        series: [2, 0],
      },
      { tool: "Unknown tool", calls: 4, errors: 2, p95Ms: 90, series: [4, 0] },
    ],
  );
  assert.equal(usage.clients[0]?.failingTool?.tool, "Unknown tool");
  // A tool's drawer: the keys it takes, then how many others.
  const detail = mcpToolShown(
    {
      tool: "get_form",
      known: true,
      range: "7d",
      days: 7,
      calls: 4,
      errors: [],
      slowest: [],
      harnesses: [],
      parameters: [
        { key: "formId", calls: 4 },
        { key: "margot_q", calls: 3 },
        { key: "quillfeather", calls: 2 },
      ],
      samples: [],
      intents: [
        {
          label: "Finding Margot's form",
          calls: 3,
          sessions: 2,
          tools: [{ tool: "get_form", calls: 3 }],
          wordings: ["Margot's form"],
          sessionKeys: ["c:real", "c:sample_one"],
          lastAt: "2026-12-03T00:00:00.000Z",
        },
        {
          label: "Checking the sample form",
          calls: 1,
          sessions: 1,
          tools: [{ tool: "get_form", calls: 1 }],
          wordings: [],
          sessionKeys: ["c:sample_two"],
          lastAt: "2026-12-03T00:00:00.000Z",
        },
      ],
    },
    viewer,
    registered,
  );
  assert.deepEqual(detail.parameters, [
    { key: "formId", calls: 4 },
    { key: "Other keys (2)", calls: 4 },
  ]);
  // Intents: a cluster with any real session is hidden, counts kept; the
  // seed's read whole.
  assert.deepEqual(detail.intents[0], {
    label: hiddenInDemo,
    calls: 3,
    sessions: 2,
    tools: [{ tool: "get_form", calls: 3 }],
    wordings: [],
    sessionKeys: ["c:sample_one"],
    lastAt: "2026-12-03T00:00:00.000Z",
  });
  assert.equal(detail.intents[1]?.label, "Checking the sample form");
  // A name no tool has opens empty, and filters on one match nothing.
  assert.equal(mcpToolFor("get_form", viewer, registered), "get_form");
  assert.notEqual(mcpToolFor("margot_q", viewer, registered), "margot_q");
  assert.equal(mcpToolFor("margot_q", fullView, registered), "margot_q");
  assert.notEqual(
    mcpQueryFor({ tool: "margot_q" }, viewer, registered).tool,
    "margot_q",
  );
  assert.equal(
    mcpQueryFor({ tool: "get_form" }, viewer, registered).tool,
    "get_form",
  );
  // The call log: a made-up name reads "Unknown tool", except the seed's.
  assert.equal(
    mcpToolNameShown("margot_q", viewer, registered, "call_1"),
    "Unknown tool",
  );
  assert.equal(
    mcpToolNameShown("margot_q", viewer, registered, "sample_mcp_1"),
    "margot_q",
  );
  assert.equal(
    mcpToolNameShown("margot_q", fullView, registered, "call_1"),
    "margot_q",
  );
});

test("MCP analytics hides versions that aren't one, and the demo login's own sessions", () => {
  const usage = (clientVersion: string) =>
    mcpUsageShown(
      {
        harnesses: [],
        clients: [{ harness: "Cursor", clientVersion }],
        tools: [],
        harness: null,
      } as never,
      viewer,
      registered,
    ).clients[0]?.clientVersion;
  for (const shaped of [
    "2.1.4",
    "v1.107.0",
    "0.4.0",
    "1.0.0-beta.2",
    "0.9.0-rc1",
    "1.107.0-insider",
    "2025.1",
    "2025.12.31",
  ])
    assert.equal(usage(shaped), shaped);
  for (const named of [
    "1.0-margot.quillfeather",
    "2-margot.quill",
    "3-margot",
    "7-margot-quillfeather",
    "1.2.3-beta-margot",
    "1.0+margot",
    "quillfeather-1",
    // A phone number split like a version has more digits than one needs.
    "07700.900461",
    "7700.900.461",
    "1.0.0-rc.7700.900461",
  ])
    assert.equal(usage(named), hiddenInDemo);

  // The demo login is everyone's: its own session reads masked too.
  const own = mcpSessionShown(
    {
      session: {
        key: "d:mx735sw0.abc",
        harness: "Other (Margot Quillfeather's laptop)",
        clientVersion: "9-margot",
        user: {
          id: "viewer_1",
          name: "Demo Viewer",
          email: "demo@site.example",
        },
        explicit: false,
        startedAt: "2026-12-03T00:00:00.000Z",
        endedAt: "2026-12-03T00:00:00.000Z",
        calls: 2,
        errors: 1,
        tools: ["get_my_account", "margot.quillfeather.07700900461"],
        intent: null,
      },
      calls: [],
    },
    viewer,
    registered,
  ).session;
  assert.equal(own.harness, "Other (M. Q. L.)");
  assert.equal(own.clientVersion, hiddenInDemo);
  assert.deepEqual(own.tools, ["get_my_account", "Unknown tool"]);
  // The demo account itself is no one's secret.
  assert.equal(own.user?.name, "Demo Viewer");
});

test("MCP analytics reads the sample activity's sessions whole", () => {
  const seeded = mcpSessionShown(
    {
      session: {
        key: "d:sample_3_1",
        harness: "Cursor",
        clientVersion: "2.3.1",
        user: {
          id: "user_real",
          name: "Margot Quillfeather",
          email: "m@f.example",
        },
        explicit: false,
        startedAt: "2026-12-03T00:00:00.000Z",
        endedAt: "2026-12-03T00:00:00.000Z",
        calls: 1,
        errors: 0,
        tools: ["create_page"],
      },
      calls: [
        {
          id: "sample_mcp_3_1_0",
          tool: "create_page",
          at: "2026-12-03T00:00:00.000Z",
          ok: false,
          durationMs: 3,
          errorType: "unknown_tool",
          errorMessage: "No such tool",
          harness: "Cursor",
          clientVersion: "2.3.1",
          source: "mcp",
          sessionKey: "d:sample_3_1",
          argKeys: ["title"],
          arguments: null,
          response: null,
        },
      ],
    } as never,
    viewer,
    registered,
  );
  assert.equal(seeded.session.harness, "Cursor");
  assert.deepEqual(seeded.session.tools, ["create_page"]);
  assert.equal(seeded.calls[0]?.tool, "create_page");
  assert.equal(seeded.calls[0]?.errorMessage, "No such tool");
  // A Claude Code session's key names its conversation.
  assert.equal(
    mcpSessionShown(
      { session: { ...seeded.session, key: "c:sample_3_2" }, calls: [] },
      viewer,
      registered,
    ).session.user?.name,
    "Margot Quillfeather",
  );
});

test("MCP analytics shows the sample activity's intents and requests, and hides a real agent's", () => {
  const at = "2026-12-03T00:00:00.000Z";
  const cluster = (label: string, sessionKeys: string[]) => ({
    label,
    calls: 4,
    sessions: 2,
    tools: [{ tool: "get_pricing", calls: 4 }],
    wordings: [`${label}, put another way`],
    sessionKeys,
    lastAt: at,
  });
  const intents = mcpIntentsShown(
    {
      range: "7d",
      days: 7,
      calls: 9,
      withIntent: 8,
      read: 8,
      clusters: [
        cluster("Comparing plans for a team", ["c:sample_1", "d:sample_2"]),
        {
          ...cluster("Renewing Margot's plan", ["c:real", "d:sample_3"]),
          tools: [
            { tool: "get_form", calls: 2 },
            { tool: "renew_margot", calls: 1 },
            { tool: "email_margot", calls: 1 },
          ],
        },
        cluster("Reading the terms", []),
      ],
    },
    viewer,
    registered,
  );
  assert.equal(intents.clusters[0]?.label, "Comparing plans for a team");
  assert.equal(intents.clusters[1]?.label, hiddenInDemo);
  assert.deepEqual(intents.clusters[1]?.wordings, []);
  assert.deepEqual(intents.clusters[1]?.sessionKeys, ["d:sample_3"]);
  assert.equal(intents.clusters[1]?.calls, 4);
  // A name no tool has is one "Unknown tool", its calls added up.
  assert.deepEqual(intents.clusters[1]?.tools, [
    { tool: "get_form", calls: 2 },
    { tool: "Unknown tool", calls: 2 },
  ]);
  assert.equal(intents.clusters[2]?.label, hiddenInDemo);

  const example = (sessionKey: string, harness: string) => ({
    goal: "Helping Margot renew",
    wanted: "A renewal tool",
    harness,
    sessionKey,
    at,
  });
  const group = {
    count: 2,
    callers: 2,
    lastAt: at,
    suggested: ["get_pricing"],
    status: "open" as const,
    builtTool: null,
    updatedAt: null,
  };
  const missing = mcpMissingShown(
    {
      range: "7d",
      groups: [
        {
          ...group,
          key: "r:sample_mcp_v1_req_0",
          kind: "request",
          label: "A tool to create a page",
          examples: [example("c:sample_1", "Other (margot-bot)")],
        },
        {
          ...group,
          key: "r:3f1c",
          kind: "request",
          label: "A renewal tool",
          // A real request, though its newest example came from a sample.
          examples: [example("c:sample_2", "Cursor")],
        },
        {
          ...group,
          key: "tool:renew_margot",
          kind: "unknown_tool",
          label: "renew_margot",
          examples: [example("c:real", "Other (margot-bot)")],
        },
      ],
      feedback: {
        ratings: 2,
        average: 4,
        notes: [
          {
            rating: 5,
            note: "Lovely",
            harness: "Cursor",
            sessionKey: "c:sample_1",
            at,
          },
          {
            rating: 3,
            note: "Margot says hi",
            harness: "Other (margot-bot)",
            sessionKey: "c:real",
            at,
          },
        ],
      },
    },
    viewer,
  );
  const [seeded, real, unknown] = missing.groups;
  assert.equal(seeded?.label, "A tool to create a page");
  assert.equal(seeded?.examples[0]?.harness, "Other (margot-bot)");
  assert.equal(real?.label, hiddenInDemo);
  assert.equal(real?.count, 2);
  assert.equal(unknown?.label, "Unknown tool");
  assert.doesNotMatch(unknown?.key ?? "", /margot/);
  assert.equal(unknown?.examples[0]?.goal, hiddenInDemo);
  assert.doesNotMatch(unknown?.examples[0]?.harness ?? "", /margot/);
  assert.equal(missing.feedback.notes[0]?.note, "Lovely");
  assert.equal(missing.feedback.notes[1]?.note, hiddenInDemo);
  assert.doesNotMatch(missing.feedback.notes[1]?.harness ?? "", /margot/);
  assert.equal(mcpMissingShown(missing, fullView), missing);
});

test("MCP analytics echoes a hidden filter as it is, and its placeholders aren't a caller's", () => {
  const query = mcpQueryFor(
    { harness: "Other (Margot Quillfeather's laptop)" },
    viewer,
    registered,
  );
  const usage = mcpUsageShown(
    {
      harnesses: [],
      clients: [
        {
          harness: "Other (Margot's agent)",
          clientVersion: "1.0-margot",
          failingTool: { tool: "margot_q", errors: 1 },
        },
      ],
      tools: [
        {
          tool: "margot_q",
          known: false,
          calls: 1,
          errors: 1,
          errorRate: 1,
          p50Ms: 1,
          p95Ms: 1,
          topHarness: "Other (Margot's agent)",
          lastError: {
            type: "unknown_tool",
            message: "No margot_q",
            at: "2026-12-03T00:00:00.000Z",
          },
          series: [1],
        },
      ],
      harness: query.harness,
    } as never,
    viewer,
    registered,
  );
  assert.equal(usage.harness, query.harness);
  assert.ok(mcpPlaceholders.has(usage.harness ?? ""));
  const agents = forAgents(usage, true);
  assert.equal(agents.harness, query.harness);
  assert.equal(agents.tools[0]?.tool, "Unknown tool");
  assert.equal(agents.tools[0]?.lastError?.message, hiddenInDemo);
  assert.equal(agents.clients[0]?.clientVersion, hiddenInDemo);
  assert.equal(agents.clients[0]?.failingTool?.tool, "Unknown tool");
  // Initials are still from a caller's text.
  assert.deepEqual(agents.clients[0]?.harness, {
    callerSupplied: "Other (M. A.)",
  });
  // For an admin, the same words are a caller's.
  assert.deepEqual(forAgents({ ...usage, harness: null }).tools[0]?.tool, {
    callerSupplied: "Unknown tool",
  });
});

test("a long run is cheap to check for an address, with an @ or without", () => {
  const run = "a".repeat(80_000);
  const started = performance.now();
  assert.equal(maskEmailsIn(run), run);
  assert.equal(viewer.details({ metadata: run }).metadata, hiddenInDemo);
  viewer.people({ note: run });
  for (const text of [`${run}@`, `${run}@${run}`, `${run}@x.com`]) {
    maskEmailsIn(text);
    viewer.details({ title: text });
    viewer.people({ note: text });
  }
  assert.ok(performance.now() - started < 200);
  // A local part past 64 characters is masked whole, not from its 65th.
  const long = `margotquillfeather${"x".repeat(70)}@fernmail.example`;
  assert.equal(maskEmailsIn(`To ${long}.`), "To m•••@f•••.example.");
  assert.equal(viewer.details({ email: long }).email, "m•••@f•••.example");
  // Not an address: no dot in the domain, or no local part.
  assert.equal(maskEmailsIn("a@localhost, @margot"), "a@localhost, @margot");
  assert.equal(maskEmailsIn("x@ü.example!"), "x•••@ü•••.example!");
  assert.equal(
    maskEmailsIn("jo@x.com and ana@y.org"),
    "j•••@x•••.com and a•••@y•••.org",
  );
});

test("a read-only account reads only sample rows and its own whole", () => {
  const demo = { id: "viewer_1", role: "viewer" };
  assert.equal(readsWhole(demo, "sample_user_1"), true);
  assert.equal(readsWhole(demo, "viewer_1"), true);
  assert.equal(readsWhole(demo, "user_real"), false);
  assert.equal(readsWhole(demo, null), false);
  assert.equal(readsWhole({ id: "a", role: "admin" }, "user_real"), true);
});

test("Better Auth's organisation reads mask other members and invitees", () => {
  const full = {
    id: "org_real",
    name: "Margot's team",
    slug: "margots-team",
    logo: "https://cdn.example/margot.png",
    metadata: { plan: "pro", note: "Margot's phone 07700 900461" },
    createdAt: "2026-12-01T10:00:00.000Z",
    members: [
      {
        id: "mem_1",
        organizationId: "org_real",
        userId: "user_real",
        role: "owner",
        user: {
          id: "user_real",
          name: "Margot Fielding",
          email: "margot@example.com",
          image: "https://cdn.example/face.png",
        },
      },
      {
        id: "mem_2",
        organizationId: "org_real",
        userId: "viewer_1",
        role: "admin",
        user: {
          id: "viewer_1",
          name: "Demo Viewer",
          email: "demo@site.example",
          image: null,
        },
      },
    ],
    invitations: [
      {
        id: "inv_1",
        organizationId: "org_real",
        email: "friend@example.com",
        role: "member",
        status: "pending",
        inviterId: "user_real",
      },
      {
        id: "inv_2",
        organizationId: "org_real",
        email: "DEMO@site.example",
        role: "member",
        status: "pending",
        inviterId: "user_real",
      },
    ],
  };
  assert.deepEqual(maskedAuthRead(full, viewer, "demo@site.example"), {
    ...full,
    name: "M. T.",
    slug: "m•••",
    logo: null,
    metadata: hiddenInDemo,
    members: [
      {
        ...full.members[0],
        user: {
          id: "user_real",
          name: "M. F.",
          email: "m•••@e•••.com",
          image: null,
        },
      },
      full.members[1],
    ],
    invitations: [
      { ...full.invitations[0], email: "f•••@e•••.com" },
      // An invitation to the viewer's own address reads whole.
      full.invitations[1],
    ],
  });
  assert.deepEqual(
    maskedAuthRead(
      {
        id: "inv_3",
        email: "demo@site.example",
        inviterId: "user_real",
        organizationId: "org_real",
        organizationName: "Margot's team",
        organizationSlug: "margots-team",
        inviterEmail: "margot@example.com",
      },
      viewer,
      "demo@site.example",
    ),
    {
      id: "inv_3",
      email: "demo@site.example",
      inviterId: "user_real",
      organizationId: "org_real",
      organizationName: "M. T.",
      organizationSlug: "m•••",
      inviterEmail: "m•••@e•••.com",
    },
  );
  // A sample organisation reads whole.
  const sample = { id: "sample_demo_org", name: "Acme", slug: "acme" };
  assert.deepEqual(maskedAuthRead(sample, viewer, "x@y.z"), sample);
});

test("a form's scores count real answers without what people typed", () => {
  const fields = [
    { key: "score", type: "rating" as const },
    { key: "why", type: "textarea" as const },
    { key: "found", type: "radio" as const },
    { key: "tools", type: "checkboxes" as const },
  ];
  const answers = {
    score: 9,
    why: "Margot told me, 07700 900461",
    found: "other:Margot at the gym",
    tools: ["figma", "other:Margot's spreadsheet"],
  };
  assert.deepEqual(scoredAnswersShown(answers, "sub_real", fields, viewer), {
    score: 9,
    why: hiddenInDemo,
    found: `other:${hiddenInDemo}`,
    tools: ["figma", `other:${hiddenInDemo}`],
  });
  assert.deepEqual(
    scoredAnswersShown(answers, "sample_sub_1", fields, viewer),
    answers,
  );
  assert.deepEqual(
    scoredAnswersShown(answers, "sub_real", fields, fullView),
    answers,
  );
});

test("an export of people is told from one of content or counts by its declaration", () => {
  for (const href of [
    "/api/admin/audience/subscribers/export?q=margot",
    "/api/admin/forms/form_1/submissions/export",
    "/api/admin/affiliates/statements/2026-11/export",
    "/api/organizations/org%201/audit.csv?actor=u",
    // The site's own (PRD 134).
    "/api/admin/exports/orders",
    "/api/admin/exports/customers",
    "/api/admin/exports/students",
    "/api/admin/exports/members",
  ])
    assert.ok(exportsPeople(href), href);
  for (const href of [
    ...csvExports.content,
    "/api/admin/glossary/export.csv?x=1",
    "/api/admin/overlays/page_1/results/export?days=30",
    "/api/admin/forms/a/b/submissions/export",
    "/api/admin/audience/subscribers/export/more",
    "/api/admin/exports/orders/more",
  ])
    assert.equal(exportsPeople(href), false, href);
});
