import assert from "node:assert/strict";
import test from "node:test";
import {
  type AgentToolDescriptor,
  type SiteAudit,
  type SiteAuditPage,
  siteAuditExcerpt,
  siteAuditLimits,
  toEventGoal,
} from "@repo/contracts";
import { z } from "zod";
import {
  callResult,
  handleMcp,
  type McpHandlers,
  modernVersion,
  rpcErrors,
  supportedVersions,
} from "../../src/modules/agent-tools/mcp.js";
import {
  audienceOf,
  canUse,
  createRegistry,
  defineTool,
  inputJsonSchema,
  noInput,
  windowCounter,
} from "../../src/modules/agent-tools/registry.js";
import type { CallOutcome } from "../../src/modules/agent-tools/service.js";
import {
  imagesOf,
  withImages,
} from "../../src/modules/agent-tools/tool-images.js";
import {
  type AgentToolServices,
  startingTools,
} from "../../src/modules/agent-tools/tools.js";

/** A field of a JSON-RPC reply body, for asserting on. */
function field(reply: { body: Record<string, unknown> | null }, key: string) {
  return reply.body === null ? undefined : reply.body[key];
}

const readOnly = { readOnlyHint: true, destructiveHint: false };
const tool = (name: string, input: z.ZodType = noInput) =>
  defineTool({
    name,
    title: name,
    description: name,
    audience: "public",
    input,
    annotations: readOnly,
    handler: async () => ({}),
  });

test("tool inputs are served as JSON Schema objects", () => {
  assert.deepEqual(inputJsonSchema(noInput), {
    type: "object",
    properties: {},
    additionalProperties: false,
  });
  const schema = inputJsonSchema(
    z
      .object({
        experimentId: z.string().min(1).describe("The experiment's id"),
        action: z.enum(["start", "pause"]),
        note: z.string().optional(),
      })
      .strict(),
  );
  assert.equal(schema.type, "object");
  assert.equal(schema.$schema, undefined);
  assert.deepEqual(schema.required, ["experimentId", "action"]);
  assert.deepEqual(
    (schema.properties as Record<string, { enum?: string[] }>).action?.enum,
    ["start", "pause"],
  );
  assert.equal(
    (schema.properties as Record<string, { description?: string }>).experimentId
      ?.description,
    "The experiment's id",
  );
});

test("the registry refuses bad names, duplicates and non-object inputs", () => {
  assert.throws(() => createRegistry([tool("Bad-Name")]), /snake_case/);
  assert.throws(() => createRegistry([tool("a_b"), tool("a_b")]), /twice/);
  assert.throws(
    () => createRegistry([tool("strings", z.string())]),
    /object input/,
  );
  const registry = createRegistry([tool("b_tool"), tool("a_tool")]);
  assert.deepEqual(
    registry.all.map((entry) => entry.name),
    ["a_tool", "b_tool"],
  );
});

test("the starting tools are valid, and only the writers are off by default", () => {
  const registry = createRegistry(startingTools({} as AgentToolServices));
  const names = registry.all.map((entry) => entry.name);
  for (const expected of [
    "list_site_pages",
    "get_pricing",
    "get_affiliate_terms",
    "get_my_account",
    "get_my_subscription",
    "get_my_affiliate_summary",
    "get_admin_overview",
    "get_experiments_dashboard",
    "get_growth_opportunities",
    "get_experiment_results",
    "list_affiliate_applications",
    "list_commissions",
    "decide_affiliate_application",
    "set_experiment_status",
    "get_page_text",
    "save_page_translation",
    "propose_section_test",
    "propose_page_edit",
    "list_handbook_pages",
    "read_handbook_page",
    "search_handbook",
    "list_answers",
    "get_answer",
    "draft_answer",
    "draft_article",
    "list_automations",
    "get_automation",
    "draft_automation",
    "update_automation",
    "get_answer_text",
    "save_answer_translation",
    "list_blocks",
    "import_page",
    "list_media",
    "set_media_alt",
    "list_forms",
    "get_form",
    "list_form_submissions",
    "draft_form",
    "get_site_audit",
    "get_site_status",
    "set_site_status",
    "list_overlays",
    "create_overlay",
    "update_overlay_settings",
    "list_paywalls",
    "list_locked_pages",
    "set_page_access",
    "get_paywall_overview",
    "set_answer_access",
    "set_free_reads",
    "list_components",
    "get_component",
    "list_glossary_terms",
    "get_glossary_term",
    "draft_glossary_term",
    "find_missing_terms",
    "get_glossary_term_text",
    "save_glossary_term_translation",
    "get_course",
    "course_funnel",
    "get_course_text",
    "save_course_translation",
    "check_course_import",
    "create_course",
    "add_lesson",
    "set_lesson_chapters",
    "draft_post",
    "update_post",
    "schedule_post",
    "post_results",
    "newsletter_health",
    "get_post_text",
    "save_post_translation",
    "community_digest",
    "draft_community_post",
    "community_poll_results",
    "create_community_event",
    "community_moderation_queue",
    "community_moderate",
    "community_levels",
    "community_set_levels",
    "community_correct_points",
    "create_event",
    "publish_event",
    "get_event_report",
    "list_event_designs",
    "choose_event_design",
    "list_product_designs",
    "choose_product_design",
    "list_category_designs",
    "choose_category_design",
    "list_course_designs",
    "choose_course_design",
    "list_event_attendees",
    "list_comments",
    "comment_moderation_queue",
    "moderate_comment",
    "summarise_feedback",
    "list_app_events",
    "list_hooks",
    "hook_runs",
    "list_jobs",
    "job_runs",
    "create_feed",
    "update_feed_rules",
    "feed_health",
    "list_links",
    "get_link_stats",
    "create_link",
    "set_link_destination",
    "get_link_qr_code",
    "events_status",
    "ad_returns",
    "revenue_report",
    "list_products",
    "get_product",
    "draft_product",
    "create_bundle",
    "bundle_results",
    "orders_summary",
    "get_design_map",
    "get_mcp_usage",
    "list_design_tasks",
    "get_component_context",
    "save_component_variants",
    "update_design_task",
    "list_annotations",
    "reply_to_annotation",
    "mark_annotation_fixed",
    "get_status",
    "draft_incident_update",
    "get_review_bundle",
    "write_review_brief",
    "list_support_conversations",
    "read_support_conversation",
    "search_help",
    "draft_support_reply",
    "send_support_reply",
    "resolve_support_conversation",
    "draft_answer_from_conversation",
    "list_emails",
    "get_email_design",
    "insert_email_block",
    "update_email_block",
    "remove_email_block",
    "check_email",
    "send_email_test",
    "list_agent_jobs",
    "claim_agent_job",
    "finish_agent_job",
    "list_licenses",
    "get_license",
    "disable_license",
    "enable_license",
    "list_bookings",
    "get_booking",
    "list_booking_types",
    "list_booking_packages",
    "get_booking_availability",
    "cancel_booking",
  ])
    assert.ok(names.includes(expected), expected);
  const writers = registry.all
    .filter((entry) => !entry.annotations.readOnlyHint)
    .map((entry) => entry.name);
  assert.deepEqual(writers.sort(), [
    "add_lesson",
    "cancel_booking",
    "choose_category_design",
    "choose_course_design",
    "choose_event_design",
    "choose_product_design",
    "claim_agent_job",
    "community_correct_points",
    "community_moderate",
    "community_set_levels",
    "create_bundle",
    "create_community_event",
    "create_course",
    "create_event",
    "create_experiment",
    "create_feed",
    "create_link",
    "create_overlay",
    "decide_affiliate_application",
    "disable_license",
    "draft_answer",
    "draft_answer_from_conversation",
    "draft_article",
    "draft_automation",
    "draft_community_post",
    "draft_form",
    "draft_glossary_term",
    "draft_incident_update",
    "draft_post",
    "draft_product",
    "draft_support_reply",
    "enable_license",
    "finish_agent_job",
    "import_page",
    "insert_email_block",
    "mark_annotation_fixed",
    "moderate_comment",
    "propose_page_edit",
    "propose_section_test",
    "publish_event",
    "remove_email_block",
    "reply_to_annotation",
    "request_capability",
    "resolve_support_conversation",
    "save_answer_translation",
    "save_component_variants",
    "save_course_translation",
    "save_glossary_term_translation",
    "save_page_translation",
    "save_post_translation",
    "schedule_post",
    "send_email_test",
    "send_support_reply",
    "set_answer_access",
    "set_experiment_status",
    "set_free_reads",
    "set_lesson_chapters",
    "set_link_destination",
    "set_media_alt",
    "set_page_access",
    "set_site_status",
    "show_variant_to_audience",
    "update_automation",
    "update_design_task",
    "update_email_block",
    "update_feed_rules",
    "update_overlay_settings",
    "update_post",
    "write_review_brief",
  ]);
  // No tool calls a model from the server.
  assert.equal(names.includes("write_variants"), false);
  // No agent can refund, cancel, fulfil, publish or grant in the store
  // (PRD 93, parts C and D1): its writers draft. The one exception is
  // cancelling a booking (PRD 153, part B), which always waits for an
  // admin's approval and runs as that admin, as the host's cancel in
  // Admin → Bookings does.
  for (const name of names.filter((each) => each !== "cancel_booking"))
    assert.doesNotMatch(
      name,
      /refund|cancel|fulfil|publish_product|set_product_status|grant|revoke/,
    );
  assert.equal(registry.get("cancel_booking")?.needsApproval, true);
  assert.equal(
    registry.get("cancel_booking")?.annotations.destructiveHint,
    true,
  );
  // Only a person resolves or deletes a note (PRD 111).
  for (const name of names)
    assert.doesNotMatch(name, /(resolve|delete|remove)_annotation/);
  // Only a person approves or publishes a review board (PRD 112).
  for (const name of names)
    assert.doesNotMatch(name, /approve|publish_(review|board|ship)|^publish$/);
  // Every writer is an admin's, but asking for a missing tool (PRD 113,
  // part B), which writes only to the analytics log.
  for (const name of writers)
    assert.equal(
      registry.get(name)?.audience,
      name === "request_capability" ? "public" : "admin",
      name,
    );
});

test("only claiming and finishing a job never wait for approval, and no tool both always and never does", () => {
  const registry = createRegistry(startingTools({} as AgentToolServices));
  // They change only the queue (PRD 152): off or on.
  assert.deepEqual(
    registry.all
      .filter((entry) => entry.noApproval)
      .map((entry) => entry.name)
      .sort(),
    ["claim_agent_job", "finish_agent_job"],
  );
  for (const entry of registry.all)
    assert.ok(!(entry.noApproval && entry.needsApproval), entry.name);
});

/** A site audit with `pages` pages of `issues` broken links each. */
function bigAudit(pages: number, issues: number, pagesLeftOut = 0): SiteAudit {
  const page = (n: number): SiteAuditPage => ({
    kind: "page",
    pageId: `page_${n}`,
    language: null,
    title: `Page ${n}`,
    path: `/page-${n}`,
    editPath: `/admin/pages/page_${n}/edit`,
    issues: Array.from({ length: issues }, (_, i) => ({
      kind: "broken-link" as const,
      message: `The link to /gone-${i} goes nowhere`,
      block: null,
      target: `/gone-${i}`,
    })),
    more: 0,
  });
  return {
    checkedAt: "2026-11-30T08:00:00.000Z",
    staleDays: 180,
    checked: { pages, links: pages * issues, images: 0 },
    counts: {
      links: pages * issues,
      alt: 0,
      descriptions: 0,
      speed: 0,
      unreachable: 0,
      unchecked: 0,
      stale: 40,
    },
    externalLinks: 0,
    externalChecked: 0,
    externalSkipped: 0,
    pages: Array.from({ length: pages }, (_, n) => page(n)),
    stale: Array.from({ length: 40 }, (_, n) => ({
      pageId: `old_${n}`,
      title: `Old ${n}`,
      path: `/old-${n}`,
      editPath: `/admin/pages/old_${n}/edit`,
      changedAt: "2025-01-01T00:00:00.000Z",
      days: 700,
    })),
    truncated: false,
    pagesLeftOut,
  };
}

test("an agent's excerpt of the site audit keeps the first pages and problems and counts the rest", () => {
  const limits = {
    pages: siteAuditLimits.agentPages,
    issues: siteAuditLimits.agentIssues,
    stale: siteAuditLimits.agentStale,
  };
  // Too many pages: the first 25, the others counted.
  const wide = siteAuditExcerpt(bigAudit(30, 4, 2), limits);
  assert.equal(wide.pages.length, 25);
  assert.equal(wide.pagesLeftOut, 2 + 5);
  assert.equal(wide.truncated, true);
  assert.equal(wide.stale.length, 25);
  assert.equal(wide.counts.links, 120, "the counts cover everything");
  // Too many problems: the page that crosses the line keeps what fits.
  const deep = siteAuditExcerpt(bigAudit(10, 20), limits);
  assert.deepEqual(
    deep.pages.map((page) => [page.issues.length, page.more]),
    [...Array.from({ length: 7 }, () => [20, 0]), [10, 10]],
  );
  assert.equal(deep.pagesLeftOut, 2);
  assert.equal(deep.truncated, true);
  // A small audit comes back whole.
  const small = bigAudit(3, 2);
  small.stale = small.stale.slice(0, 2);
  assert.deepEqual(siteAuditExcerpt(small, limits), small);
});

test("agents read the latest site audit; it runs nothing and calls no model", async () => {
  const audit = bigAudit(30, 4);
  let reads = 0;
  const registry = createRegistry(
    startingTools({
      automations: {
        latestAudit: async () => {
          reads++;
          return {
            audit,
            run: null,
            running: {
              startedAt: "",
              checked: 1,
              total: 4,
              startedBy: null,
              trigger: "schedule",
            },
            failed: null,
          };
        },
      },
    } as unknown as AgentToolServices),
  );
  const tool = registry.get("get_site_audit");
  assert.ok(tool);
  assert.equal(tool.audience, "admin");
  assert.equal(tool.annotations.readOnlyHint, true);
  assert.match(tool.description, /get_page_text/);
  assert.match(tool.description, /propose_page_edit/);
  assert.match(tool.description, /typos/);
  const context = {
    session: { user: { id: "admin-1" } },
    headers: new Headers(),
  } as never;
  // At most 25 pages: an agent's context isn't the whole site.
  assert.deepEqual(await tool.handler(tool.input.parse({}), context), {
    audit: siteAuditExcerpt(audit, {
      pages: siteAuditLimits.agentPages,
      issues: siteAuditLimits.agentIssues,
      stale: siteAuditLimits.agentStale,
    }),
    running: true,
    failed: null,
  });
  assert.match(tool.description, /at most 25 pages and 150 problems/);
  assert.equal(reads, 1);
  // Without automations on the server, it says so.
  const bare = createRegistry(startingTools({} as AgentToolServices));
  await assert.rejects(
    bare.get("get_site_audit")?.handler({}, context) ?? Promise.resolve(),
    /Automations aren't loaded/,
  );
});

test("agents translate pages through two tools; the server calls no model", async () => {
  const saved: unknown[][] = [];
  const services = {
    pages: {
      languages: async () => ({ defaultLanguage: "en", languages: ["fr"] }),
      list: async () => ({
        pages: [
          { id: "p1", slug: "pricing", title: "Pricing" },
          { id: "h1", slug: "site-header", title: "Header" },
        ],
        folderPasswords: [],
      }),
    },
    translations: {
      text: async () => ({
        translation: null,
        baseUpdatedAt: null,
        fields: [
          {
            key: "@title",
            label: "Page title",
            text: "Pricing",
            translated: null,
          },
        ],
      }),
      saveText: async (...args: unknown[]) => {
        saved.push(args);
        return { pageId: "p1", language: "fr", status: "draft" };
      },
    },
  } as unknown as AgentToolServices;
  const registry = createRegistry(startingTools(services));
  const read = registry.get("get_page_text");
  const save = registry.get("save_page_translation");
  assert.ok(read && save);
  assert.equal(read.audience, "admin");
  assert.equal(read.annotations.readOnlyHint, true);
  assert.equal(save.audience, "admin");
  assert.equal(save.annotations.readOnlyHint, false);
  const context = {
    session: { user: { id: "admin-1" } },
    headers: new Headers(),
  } as never;
  // By address, a language prefix allowed; the header needs its id.
  const text = (await read.handler(
    read.input.parse({ path: "/fr/pricing", language: "fr" }),
    context,
  )) as Record<string, unknown>;
  assert.deepEqual(text.page, { id: "p1", title: "Pricing", path: "/pricing" });
  assert.deepEqual(text.language, { code: "fr", name: "French" });
  assert.deepEqual(text.siteLanguages, [{ code: "fr", name: "French" }]);
  assert.equal(text.baseUpdatedAt, null);
  assert.match(String(text.instructions), /brand/);
  assert.equal(
    (
      (await read.handler(
        read.input.parse({ pageId: "h1", language: "fr" }),
        context,
      )) as { page: { path: string | null } }
    ).page.path,
    null,
  );
  await assert.rejects(
    read.handler(read.input.parse({ path: "/nope", language: "fr" }), context),
    /no page at that address/,
  );
  assert.equal(read.input.safeParse({ language: "fr" }).success, false);
  assert.equal(read.input.safeParse({ path: "/pricing" }).success, true);
  // Saving hands the fields and the concurrency token to the service, which
  // writes the draft only.
  const result = (await save.handler(
    save.input.parse({
      pageId: "p1",
      language: "fr",
      fields: [{ key: "@title", text: "Tarifs" }],
      baseUpdatedAt: null,
    }),
    context,
  )) as { message: string; editor: string };
  assert.deepEqual(saved, [
    ["admin-1", "p1", "fr", [{ key: "@title", text: "Tarifs" }], null],
  ]);
  assert.match(result.message, /Nothing is published/);
  assert.equal(result.editor, "/admin/pages/p1/edit?language=fr");
  assert.equal(
    save.input.safeParse({
      pageId: "p1",
      language: "fr",
      fields: [],
      baseUpdatedAt: null,
    }).success,
    false,
  );
});

/** A page draft with a hero and a pricing section, as the editor saves it. */
function testPage() {
  const node = (
    resolvedName: string,
    props: Record<string, unknown>,
    parent: string | null,
    nodes: string[] = [],
  ) => ({
    type: { resolvedName },
    isCanvas: nodes.length > 0,
    props,
    displayName: resolvedName,
    custom: {},
    hidden: false,
    nodes,
    linkedNodes: {},
    parent,
  });
  return {
    ROOT: node("Page", {}, null, ["hero", "plans"]),
    hero: {
      ...node("Section", {}, "ROOT", ["heading", "cta"]),
      custom: { displayName: "Hero" },
    },
    heading: node("Text", { text: "Simple pricing", tag: "h1" }, "hero"),
    cta: node("Button", { label: "Start free", href: "/sign-up" }, "hero"),
    plans: node("Section", {}, "ROOT", ["copy"]),
    copy: node(
      "Text",
      {
        text: "Read [the terms](https://example.com/terms) first.",
        alt: "A chart of plans",
      },
      "plans",
    ),
  };
}

test("agents read a page's sections and propose a draft section test", async () => {
  const created: Record<string, unknown>[] = [];
  const updated: { content: Record<string, never> }[] = [];
  const removed: string[] = [];
  const acted: unknown[] = [];
  let failUpdate = false;
  const services = {
    pages: {
      languages: async () => ({ defaultLanguage: "en", languages: ["fr"] }),
      list: async () => ({
        pages: [
          { id: "p1", slug: "pricing", title: "Pricing" },
          { id: "h1", slug: "site-header", title: "Header" },
        ],
        folderPasswords: [],
      }),
      get: async (id: string) => {
        if (id === "h1")
          return {
            id,
            slug: "site-header",
            title: "Header",
            content: testPage(),
          };
        if (id !== "p1") throw new Error("404");
        return { id, slug: "pricing", title: "Pricing", content: testPage() };
      },
      update: async (_actor: string, _id: string, input: never) => {
        if (failUpdate) throw new Error("The page changed");
        updated.push(input);
        return input;
      },
    },
    experiments: {
      create: async (_actor: string, input: Record<string, unknown>) => {
        created.push(input);
        const names = ["Control", ...(input.arms as string[])];
        return {
          id: "exp-1",
          name: input.name,
          status: "draft",
          variants: names.map((name, index) => ({
            key: "abcdefgh".charAt(index),
            name,
          })),
        };
      },
      remove: async (id: string) => {
        removed.push(id);
      },
      act: async (...args: unknown[]) => {
        acted.push(args);
      },
    },
  } as unknown as AgentToolServices;
  const registry = createRegistry(startingTools(services));
  const read = registry.get("get_page_text");
  const propose = registry.get("propose_section_test");
  assert.ok(read && propose);
  assert.equal(propose.audience, "admin");
  assert.equal(propose.annotations.readOnlyHint, false);
  const context = {
    session: { user: { id: "admin-1" } },
    headers: new Headers(),
  } as never;

  // Without a language: the draft's sections, text only, no alt text.
  const text = (await read.handler(
    read.input.parse({ path: "/pricing" }),
    context,
  )) as {
    sections: { sectionId: string; label: string; fields: { key: string }[] }[];
    instructions: string;
  };
  assert.deepEqual(
    text.sections.map(({ sectionId, label, fields }) => ({
      sectionId,
      label,
      keys: fields.map((field) => field.key),
    })),
    [
      { sectionId: "hero", label: "Hero", keys: ["heading:text", "cta:label"] },
      { sectionId: "plans", label: "Section", keys: ["copy:text"] },
    ],
  );
  assert.match(text.instructions, /propose_section_test/);
  assert.match(text.instructions, /propose_page_edit/);
  // The header has no sections to test.
  assert.deepEqual(
    (
      (await read.handler(read.input.parse({ pageId: "h1" }), context)) as {
        sections: unknown[];
      }
    ).sections,
    [],
  );

  const input = (extra: Record<string, unknown> = {}) =>
    propose.input.parse({
      pageId: "p1",
      sectionId: "hero",
      variants: [
        {
          name: "Price first",
          fields: [{ key: "heading:text", text: "From $0" }],
        },
        { name: "Shorter", fields: [{ key: "cta:label", text: "Go" }] },
      ],
      ...extra,
    });
  const result = (await propose.handler(input(), context)) as {
    experiment: { id: string; status: string; variants: { name: string }[] };
    editor: string;
    results: string;
    message: string;
  };
  // A block test with one named arm per variant, through the usual create.
  assert.equal(created.length, 1);
  assert.equal(created[0]?.kind, "block");
  assert.deepEqual(created[0]?.arms, ["Price first", "Shorter"]);
  assert.equal(created[0]?.name, "Hero on Pricing");
  assert.deepEqual(created[0]?.goal, toEventGoal({ type: "signup" }));
  assert.equal(created[0]?.allocation, "split");
  assert.equal(result.experiment.status, "draft");
  assert.equal(result.editor, "/admin/pages/p1/edit");
  assert.equal(result.results, "/admin/experiments/exp-1");
  assert.match(result.message, /Nothing runs until a person/);
  // Never started.
  assert.deepEqual(acted, []);
  // The draft's hero became a split test: control as it was, each arm with
  // its own text; links stay.
  const tree = updated[0]?.content as unknown as Record<
    string,
    {
      type: { resolvedName: string };
      props: Record<string, unknown>;
      custom?: Record<string, unknown>;
      nodes: string[];
      linkedNodes: Record<string, string>;
    }
  >;
  const [splitId, split] =
    Object.entries(tree).find(
      ([, entry]) => entry.type.resolvedName === "SplitTest",
    ) ?? [];
  assert.ok(splitId && split);
  assert.equal(split.props.experimentId, "exp-1");
  assert.deepEqual(split.custom, { section: "hero" });
  assert.deepEqual(tree.ROOT?.nodes, [splitId, "plans"]);
  assert.equal(tree.hero, undefined);
  const armText = (slot: string) => {
    const arm = tree[split.linkedNodes[slot] as string];
    const section = tree[arm?.nodes[0] as string];
    return section?.nodes.map((id) => tree[id]?.props);
  };
  assert.deepEqual(armText("arm-a"), [
    { text: "Simple pricing", tag: "h1" },
    { label: "Start free", href: "/sign-up" },
  ]);
  assert.deepEqual(armText("arm-b"), [
    { text: "From $0", tag: "h1" },
    { label: "Start free", href: "/sign-up" },
  ]);
  assert.deepEqual(armText("arm-c")?.[1], { label: "Go", href: "/sign-up" });

  // Refused: keys outside the section, moved links, a section that isn't
  // there or is in a test, the header, and repeated names.
  await assert.rejects(
    propose.handler(
      input({
        variants: [{ name: "B", fields: [{ key: "copy:text", text: "Hi" }] }],
      }),
      context,
    ),
    /aren't text in that section: copy:text/,
  );
  await assert.rejects(
    propose.handler(
      input({
        sectionId: "plans",
        variants: [
          {
            name: "B",
            fields: [
              {
                key: "copy:text",
                text: "Read [it](https://evil.example) now.",
              },
            ],
          },
        ],
      }),
      context,
    ),
    /Keep the link addresses as they are in: Text/,
  );
  await assert.rejects(
    propose.handler(input({ sectionId: "heading" }), context),
    /no section heading/,
  );
  await assert.rejects(
    propose.handler(input({ pageId: "h1" }), context),
    /header and footer/,
  );
  await assert.rejects(
    propose.handler(
      input({
        variants: [
          { name: "Control", fields: [{ key: "cta:label", text: "Go" }] },
        ],
      }),
      context,
    ),
    /its own name/,
  );
  assert.equal(
    propose.input.safeParse({
      pageId: "p1",
      sectionId: "hero",
      variants: Array.from({ length: 5 }, (_, index) => ({
        name: `V${index}`,
        fields: [{ key: "cta:label", text: "Go" }],
      })),
    }).success,
    false,
  );
  assert.equal(created.length, 1);
  // A draft that can't be saved takes its test away with it.
  failUpdate = true;
  await assert.rejects(propose.handler(input(), context), /The page changed/);
  assert.deepEqual(removed, ["exp-1"]);
});

test("audiences nest: admins can use user tools, users public ones", () => {
  assert.equal(audienceOf(null), "public");
  const session = (role: string | null) =>
    ({ user: { role } }) as unknown as Parameters<typeof audienceOf>[0];
  assert.equal(audienceOf(session("user")), "user");
  assert.equal(audienceOf(session(null)), "user");
  assert.equal(audienceOf(session("admin")), "admin");
  assert.ok(canUse("admin", "user"));
  assert.ok(canUse("user", "public"));
  assert.ok(!canUse("user", "admin"));
  assert.ok(!canUse("public", "user"));
});

test("the window counter limits per key and resets each window", () => {
  let now = 0;
  const counter = windowCounter({ limit: 2, windowMs: 1000 }, () => now);
  assert.equal(counter.take("a"), null);
  assert.equal(counter.take("a"), null);
  assert.equal(counter.take("a"), 1);
  assert.equal(counter.take("b"), null);
  now = 1000;
  assert.equal(counter.take("a"), null);
});

const descriptor: AgentToolDescriptor = {
  name: "get_pricing",
  title: "Get pricing",
  description: "Plans",
  audience: "public",
  inputSchema: { type: "object", properties: {} },
  annotations: readOnly,
};
function handlers(outcome: CallOutcome = { ok: true, result: { a: 1 } }) {
  const calls: { name: string; input: unknown }[] = [];
  const value: McpHandlers & { calls: typeof calls } = {
    signedIn: false,
    calls,
    list: async () => [descriptor],
    call: async (name, input) => {
      calls.push({ name, input });
      return outcome;
    },
  };
  return value;
}
const rpc = (message: unknown) => JSON.stringify(message);
const modern = (method: string, extra: Record<string, string> = {}) =>
  new Headers({
    "mcp-protocol-version": modernVersion,
    "mcp-method": method,
    ...extra,
  });
const meta = {
  "io.modelcontextprotocol/protocolVersion": modernVersion,
  "io.modelcontextprotocol/clientCapabilities": {},
};

test("MCP framing: parse errors, batches, notifications and responses", async () => {
  const none = new Headers();
  let reply = await handleMcp("{nope", none, handlers());
  assert.equal(reply.status, 400);
  assert.equal(
    (field(reply, "error") as { code: number }).code,
    rpcErrors.parse,
  );
  reply = await handleMcp(rpc([{ jsonrpc: "2.0", id: 1 }]), none, handlers());
  assert.equal(reply.status, 400);
  assert.equal(
    (field(reply, "error") as { code: number }).code,
    rpcErrors.invalidRequest,
  );
  reply = await handleMcp(
    rpc({ jsonrpc: "2.0", method: "notifications/initialized" }),
    none,
    handlers(),
  );
  assert.deepEqual(reply, { status: 202, body: null });
  reply = await handleMcp(
    rpc({ jsonrpc: "2.0", id: 9, result: {} }),
    none,
    handlers(),
  );
  assert.deepEqual(reply, { status: 202, body: null });
  reply = await handleMcp(
    rpc({ jsonrpc: "1.0", id: 1, method: "ping" }),
    none,
    handlers(),
  );
  assert.equal(reply.status, 400);
});

test("MCP initialize negotiates a legacy version", async () => {
  const none = new Headers();
  const init = (protocolVersion: string) =>
    handleMcp(
      rpc({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion, capabilities: {}, clientInfo: {} },
      }),
      none,
      handlers(),
    );
  let reply = await init("2025-06-18");
  const result = field(reply, "result") as Record<string, unknown>;
  assert.equal(reply.status, 200);
  assert.equal(result.protocolVersion, "2025-06-18");
  assert.deepEqual(result.capabilities, { tools: { listChanged: false } });
  assert.equal((result.serverInfo as { name: string }).name.length > 0, true);
  reply = await init("1999-01-01");
  assert.equal(
    (field(reply, "result") as { protocolVersion: string }).protocolVersion,
    "2025-11-25",
  );
  // Legacy clients get tools without resultType and 200 for unknown methods.
  reply = await handleMcp(
    rpc({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
    new Headers({ "mcp-protocol-version": "2025-11-25" }),
    handlers(),
  );
  assert.equal(reply.status, 200);
  const list = field(reply, "result") as Record<string, unknown>;
  assert.equal(list.resultType, undefined);
  assert.equal((list.tools as { name: string }[])[0]?.name, "get_pricing");
  reply = await handleMcp(
    rpc({ jsonrpc: "2.0", id: 3, method: "resources/list" }),
    none,
    handlers(),
  );
  assert.equal(reply.status, 200);
  assert.equal(
    (field(reply, "error") as { code: number }).code,
    rpcErrors.methodNotFound,
  );
});

test("MCP handshakes and signed-out listings count against the caller's limit, and aren't counted past it", async () => {
  let wait: number | null = null;
  let taken = 0;
  const listed: string[] = [];
  const limited = (signedIn = false) => ({
    ...handlers(),
    signedIn,
    throttle: () => {
      taken++;
      return wait;
    },
    listed: (request: { method: string }) => {
      listed.push(request.method);
    },
  });
  const ask = (method: string, headers = new Headers(), signedIn = false) =>
    handleMcp(
      rpc({
        jsonrpc: "2.0",
        id: 1,
        method,
        params: {
          protocolVersion: "2025-11-25",
          capabilities: {},
          clientInfo: {},
          ...(method === "initialize" ? {} : { _meta: meta }),
        },
      }),
      headers,
      limited(signedIn),
    );
  assert.equal((await ask("initialize")).status, 200);
  assert.equal(
    (await ask("server/discover", modern("server/discover"))).status,
    200,
  );
  assert.equal((await ask("tools/list", modern("tools/list"))).status, 200);
  assert.deepEqual(listed, ["initialize", "server/discover", "tools/list"]);
  assert.equal(taken, 3);
  wait = 7;
  for (const [method, headers] of [
    ["initialize", new Headers()],
    ["server/discover", modern("server/discover")],
    // Each signed-out listing is counted and sent to PostHog, so a script
    // can't send the buyer's PostHog more than the limit allows.
    ["tools/list", modern("tools/list")],
  ] as const) {
    const reply = await ask(method, headers);
    assert.equal(reply.status, 429, method);
    assert.equal(reply.retryAfter, 7);
    assert.equal(
      (field(reply, "error") as { code: number }).code,
      rpcErrors.rateLimited,
    );
  }
  assert.equal(listed.length, 3, "a refused handshake isn't counted");
  // A signed-in caller's listing doesn't take from its call limit.
  taken = 0;
  assert.equal(
    (await ask("tools/list", modern("tools/list"), true)).status,
    200,
  );
  assert.equal(taken, 0);
  assert.equal(listed.length, 4);
});

test("MCP 2026-07-28 requests are checked against their headers", async () => {
  let reply = await handleMcp(
    rpc({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
      params: { _meta: meta },
    }),
    new Headers({ "mcp-protocol-version": "2030-01-01" }),
    handlers(),
  );
  assert.equal(reply.status, 400);
  const unsupported = field(reply, "error") as {
    code: number;
    data: { supported: string[]; requested: string };
  };
  assert.equal(unsupported.code, rpcErrors.unsupportedVersion);
  assert.deepEqual(unsupported.data.supported, supportedVersions);
  assert.equal(unsupported.data.requested, "2030-01-01");

  // _meta without the header.
  reply = await handleMcp(
    rpc({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
      params: { _meta: meta },
    }),
    new Headers(),
    handlers(),
  );
  assert.equal(
    (field(reply, "error") as { code: number }).code,
    rpcErrors.headerMismatch,
  );
  // The header without _meta.
  reply = await handleMcp(
    rpc({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    modern("tools/list"),
    handlers(),
  );
  assert.equal(reply.status, 400);
  assert.equal(
    (field(reply, "error") as { code: number }).code,
    rpcErrors.invalidParams,
  );
  // Mcp-Method and Mcp-Name must match the body.
  reply = await handleMcp(
    rpc({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
      params: { _meta: meta },
    }),
    modern("tools/call"),
    handlers(),
  );
  assert.equal(
    (field(reply, "error") as { code: number }).code,
    rpcErrors.headerMismatch,
  );
  reply = await handleMcp(
    rpc({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { _meta: meta, name: "get_pricing", arguments: {} },
    }),
    modern("tools/call", { "mcp-name": "other" }),
    handlers(),
  );
  assert.equal(
    (field(reply, "error") as { code: number }).code,
    rpcErrors.headerMismatch,
  );

  reply = await handleMcp(
    rpc({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/list",
      params: { _meta: meta },
    }),
    modern("tools/list"),
    handlers(),
  );
  assert.equal(reply.status, 200);
  const list = field(reply, "result") as Record<string, unknown>;
  assert.equal(list.resultType, "complete");
  assert.equal(list.ttlMs, 0);
  assert.equal(list.cacheScope, "public");
  const listed = (list.tools as Record<string, unknown>[])[0];
  assert.deepEqual(listed?.annotations, {
    title: "Get pricing",
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  });

  reply = await handleMcp(
    rpc({
      jsonrpc: "2.0",
      id: 3,
      method: "server/discover",
      params: { _meta: meta },
    }),
    modern("server/discover"),
    handlers(),
  );
  const discover = field(reply, "result") as Record<string, unknown>;
  assert.equal(discover.resultType, "complete");
  assert.deepEqual(discover.supportedVersions, supportedVersions);

  reply = await handleMcp(
    rpc({ jsonrpc: "2.0", id: 4, method: "nope", params: { _meta: meta } }),
    modern("nope"),
    handlers(),
  );
  assert.equal(reply.status, 404);
});

test("MCP tools/call returns results, tool errors and unknown tools", async () => {
  const call = (name: string, outcome?: CallOutcome) => {
    const h = handlers(outcome);
    return handleMcp(
      rpc({
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { _meta: meta, name, arguments: { x: 1 } },
      }),
      modern("tools/call", { "mcp-name": name }),
      h,
    ).then((reply) => ({ reply, h }));
  };
  let { reply, h } = await call("get_pricing");
  const result = field(reply, "result") as Record<string, unknown>;
  assert.equal(result.isError, false);
  assert.deepEqual(result.structuredContent, { a: 1 });
  assert.deepEqual(result.content, [{ type: "text", text: '{"a":1}' }]);
  assert.deepEqual(h.calls, [{ name: "get_pricing", input: { x: 1 } }]);

  ({ reply } = await call("get_my_account", {
    ok: false,
    code: "UNAUTHORIZED",
    message: "Sign in to use this tool",
    status: 401,
  }));
  const failed = field(reply, "result") as Record<string, unknown>;
  assert.equal(failed.isError, true);
  assert.deepEqual(failed.structuredContent, {
    error: { code: "UNAUTHORIZED", message: "Sign in to use this tool" },
  });

  ({ reply } = await call("missing", {
    ok: false,
    code: "NOT_FOUND",
    message: "No such tool",
    status: 404,
    missing: true,
  }));
  assert.equal(
    (field(reply, "error") as { code: number; message: string }).message,
    "Unknown tool: missing",
  );
  // A 404 from inside a tool is a tool error, not an unknown tool.
  ({ reply } = await call("get_experiment_results", {
    ok: false,
    code: "NOT_FOUND",
    message: "No such experiment",
    status: 404,
  }));
  assert.equal((field(reply, "result") as { isError: boolean }).isError, true);

  assert.deepEqual(callResult({ ok: true, result: [1, 2] }).structuredContent, {
    result: [1, 2],
  });
});

test("a result's images go to MCP as image content, and never into its JSON", () => {
  const result = withImages({ name: "Card" }, [
    { data: "AAAA", mimeType: "image/webp" },
  ]);
  const answer = callResult({ ok: true, result });
  assert.deepEqual(answer.content, [
    { type: "text", text: '{"name":"Card"}' },
    { type: "image", data: "AAAA", mimeType: "image/webp" },
  ]);
  assert.equal(JSON.stringify(answer.structuredContent), '{"name":"Card"}');
  assert.deepEqual(imagesOf({ name: "Card" }), []);
  assert.deepEqual(imagesOf(null), []);
});
