/*
 * The gallery's starters (PRD 95, part A): enough of them for every goal,
 * each with valid settings, layers and form, words left to fill in that
 * the gallery has samples for (and drafts keep), and the defaults the PRD
 * names for NPS, How did you hear about us? and the rest. Also the in-place
 * spot on a page, and the publish warning for words still in braces.
 * A thank-you that promises an email comes with the step that sends it.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  countdownStart,
  defaultOverlaySettings,
  type FormField,
  formAudienceProperty,
  formDefinitionSchema,
  formDestinationConfigSchema,
  formFieldScore,
  formFields,
  inPlaceNodeId,
  overlayCountdownEnded,
  overlayFits,
  overlayLiveTokens,
  overlayPlaceholdersIn,
  overlayPublishProblems,
  overlaySamples,
  overlaySettingsOf,
  overlaySettingsSchema,
  overlayShowsOn,
  overlayStarterContent,
  overlayStarterDestinations,
  overlayStarterForm,
  overlayStarterList,
  overlayStarterOwnForm,
  overlayStarterSettings,
  overlayStarters,
  type PageContent,
  pageContentSchema,
  withInPlaceOverlays,
  withOverlaySamples,
} from "@repo/contracts";

const noChecks = { linked: true, missingTargets: [], forms: [] };
const nodesOf = (content: PageContent, name: string) =>
  Object.values(content).filter((node) => node.type.resolvedName === name);
const textOf = (content: PageContent) => JSON.stringify(content);
const fieldsOf = (id: (typeof overlayStarters)[number]) =>
  formFields(overlayStarterForm(id) ?? { steps: [] }) as FormField[];

test("at least 32 starters across the five goals, plus a blank of every kind", () => {
  const goals = overlayStarterList.filter((item) => item.goal !== null);
  assert.ok(goals.length >= 32, `${goals.length} starters`);
  for (const goal of ["list", "ask", "convert", "announce", "engage"])
    assert.ok(
      goals.filter((item) => item.goal === goal).length >= 2,
      `starters to ${goal}`,
    );
  for (const kind of [
    "modal",
    "drawer",
    "banner",
    "fullscreen",
    "corner",
    "inline",
  ])
    assert.ok(
      overlayStarterList.some(
        (item) => item.goal === null && item.kind === kind,
      ),
      `a blank ${kind}`,
    );
  assert.deepEqual(
    overlayStarterList.map((item) => item.id),
    [...overlayStarters],
  );
  assert.equal(new Set(overlayStarters).size, overlayStarters.length);
});

test("every starter renders: valid settings, layers and form", () => {
  for (const item of overlayStarterList) {
    const settings = overlayStarterSettings(item.id);
    const parsed = overlaySettingsSchema.safeParse(settings);
    assert.ok(
      parsed.success,
      `${item.id}: ${parsed.error?.issues[0]?.path.join(".")} ${parsed.error?.issues[0]?.message}`,
    );
    const content = overlayStarterContent(item.id, {
      formId: "form-1",
      zone: "Europe/London",
    });
    const page = pageContentSchema.safeParse(content);
    assert.ok(page.success, `${item.id}: ${page.error?.issues[0]?.message}`);
    assert.equal(overlaySettingsOf(content)?.kind, item.kind, item.id);
    assert.ok(item.fit.length > 0, item.id);
    for (const fit of item.fit) assert.ok(overlayFits.includes(fit), item.id);
    // One made for the pricing page still opens there by itself, though
    // other popups leave it be.
    if (item.id === "pricing-nudge")
      assert.ok(overlayShowsOn(settings, "pricing"), item.id);
    // Every node's children are there, and point back to it.
    for (const [id, node] of Object.entries(content))
      for (const child of node.nodes) {
        assert.ok(content[child], `${item.id}: ${child}`);
        assert.equal(content[child]?.parent, id, `${item.id}: ${child}`);
      }
    // Buttons say what they do, and go somewhere, or wait for a link only
    // the admin knows, which publishing asks for by name.
    const unlinked = overlayPublishProblems(
      overlayStarterSettings(item.id),
      noChecks,
      null,
      content,
    ).find((problem) => problem.code === "link-missing");
    for (const node of nodesOf(content, "Button")) {
      const props = node.props as { label?: string; href?: string };
      assert.ok(props.label?.trim(), `${item.id}: a button with no words`);
      assert.ok(
        props.href?.trim() || unlinked?.message.includes(`“${props.label}”`),
        `${item.id}: ${props.label} goes nowhere`,
      );
    }
    // A form, when it has one: valid, shown by its Form block, its rules
    // naming earlier fields, and words to fill in only ones the gallery
    // knows (a discount's {code} on its thank-you).
    const form = overlayStarterForm(item.id);
    assert.equal(Boolean(form), item.form, item.id);
    if (!form) continue;
    const definition = formDefinitionSchema.safeParse(form);
    assert.ok(
      definition.success,
      `${item.id}: ${definition.error?.issues[0]?.message}`,
    );
    assert.ok(
      nodesOf(content, "Form").some(
        (node) => (node.props as { formId?: string }).formId === "form-1",
      ),
      item.id,
    );
    const fields = fieldsOf(item.id);
    fields.forEach((field, index) => {
      for (const condition of field.showIf?.conditions ?? [])
        assert.ok(
          fields
            .slice(0, index)
            .some((earlier) => earlier.id === condition.field),
          `${item.id}: ${field.key} follows ${condition.field}`,
        );
      assert.ok(field.label.trim(), `${item.id}: ${field.key} has a label`);
    });
    for (const word of JSON.stringify(form).match(/\{[a-z][a-z ]*\}/g) ?? [])
      assert.ok(word in overlaySamples, `${item.id}: ${word} in its form`);
  }
});

test("a thank-you that promises an email comes with the step that sends it", () => {
  const promised = [];
  for (const item of overlayStarterList) {
    const form = overlayStarterForm(item.id);
    const steps = overlayStarterDestinations(item.id);
    if (!form) {
      assert.deepEqual(steps, [], item.id);
      continue;
    }
    for (const step of steps)
      assert.ok(formDestinationConfigSchema.safeParse(step).success, item.id);
    const fields = fieldsOf(item.id);
    const emails = fields.some((field) => field.type === "email");
    for (const step of steps) {
      assert.ok(emails, `${item.id}: ${step.kind} needs an email field`);
      if (step.kind === "newsletter")
        assert.equal(
          fields.find((field) => field.key === step.field)?.type,
          "checkbox",
          `${item.id}: the consent box`,
        );
    }
    const thanks = `${form.settings.successTitle} ${form.settings.successMessage}`;
    // "Check your inbox", "the link is on its way": an email the site sends.
    if (/inbox|on its way|confirm your address/i.test(thanks)) {
      promised.push(item.id);
      assert.ok(
        steps.some(
          (step) => step.kind === "newsletter" || step.kind === "download",
        ),
        `${item.id}: “${thanks}” with nothing to send it`,
      );
    }
    // A download's step starts with none chosen: the admin picks it.
    for (const step of steps)
      if (step.kind === "download") assert.equal(step.slug, "", item.id);
  }
  assert.ok(promised.includes("content-upgrade"));
  assert.ok(promised.includes("newsletter"));
});

test("the gallery has a sample for every word in braces; drafts keep them", () => {
  for (const item of overlayStarterList) {
    const draft = overlayStarterContent(item.id);
    const before = textOf(draft);
    const shown = withOverlaySamples(draft);
    // Nothing left in braces but Plans' own label, which says each plan.
    const left = overlayPlaceholdersIn(shown).filter(
      (word) => word !== "{plan}" || item.kind !== "paywall",
    );
    assert.deepEqual(left, [], item.id);
    for (const word of overlayPlaceholdersIn(draft))
      assert.ok(overlaySamples[word], `${item.id}: a sample for ${word}`);
    // The draft itself is untouched.
    assert.equal(textOf(draft), before, item.id);
  }
  const members = overlayStarterContent("paywall-members");
  assert.match(textOf(members), /\{page title\} is for members/);
  const shown = textOf(withOverlaySamples(members));
  assert.match(shown, /This guide is for members/);
  // Plans' label is left for Plans, which says each plan's own name.
  assert.match(shown, /Choose \{plan\}/);
  const upgrade = textOf(
    withOverlaySamples(overlayStarterContent("paywall-upgrade")),
  );
  assert.match(upgrade, /Upgrade to Pro to see this/);
  // An empty Video block shows the room it takes, in the gallery only.
  const feature = overlayStarterContent("new-feature");
  assert.equal(nodesOf(feature, "VideoEmbed").length, 1);
  assert.equal(nodesOf(withOverlaySamples(feature), "VideoEmbed").length, 0);
});

test("publishing warns of words still in braces, but not a paywall's own", () => {
  const checks = noChecks;
  const offer = overlayStarterContent("limited-offer");
  const [problem, countdown] = overlayPublishProblems(
    overlayStarterSettings("limited-offer"),
    checks,
    null,
    offer,
  );
  assert.equal(problem?.code, "placeholder");
  assert.match(problem?.message ?? "", /\{discount\} and \{code\}/);
  assert.equal(countdown?.code, "countdown-unset");
  // Filled in, with a time to count to, nothing to say.
  const filled = JSON.parse(
    textOf(offer)
      .replaceAll("{discount}", "15%")
      .replaceAll("{code}", "WINTER")
      .replace('"at":""', '"at":"2026-12-24T17:00"'),
  ) as PageContent;
  assert.deepEqual(
    overlayPublishProblems(
      overlayStarterSettings("limited-offer"),
      checks,
      null,
      filled,
    ),
    [],
  );
  // A paywall's {page title} and {plan} are filled in on the page.
  assert.deepEqual(
    overlayPublishProblems(
      overlayStarterSettings("paywall-members"),
      checks,
      null,
      overlayStarterContent("paywall-members"),
    ),
    [],
  );
  assert.deepEqual(
    overlayPlaceholdersIn(overlayStarterContent("paywall-members")),
    [...overlayLiveTokens],
  );
});

test("links only the admin knows start empty, and publishing names the buttons", () => {
  for (const [id, labels] of [
    ["talk-to-human", ["Email us"]],
    ["follow-along", ["X", "LinkedIn", "GitHub"]],
    ["event-countdown-bar", ["Save your seat"]],
    ["launch", ["See what's new"]],
    ["blank-banner", ["Find out more"]],
  ] as const) {
    const content = overlayStarterContent(id);
    const problem = overlayPublishProblems(
      overlayStarterSettings(id),
      noChecks,
      null,
      content,
    ).find((item) => item.code === "link-missing");
    for (const label of labels)
      assert.match(problem?.message ?? "", new RegExp(`“${label}”`), id);
  }
  // No starter links to a made-up address.
  for (const item of overlayStarterList)
    assert.doesNotMatch(
      textOf(overlayStarterContent(item.id)),
      /example\.com|"href":"https:\/\/(x|github)\.com"|linkedin\.com"/,
      item.id,
    );
});

test("NPS: 0 to 10, a follow-up by score, in the corner, every 90 days", () => {
  const [score, improve, love] = fieldsOf("nps");
  assert.equal(score?.type, "rating");
  assert.equal(score?.min, 0);
  assert.equal(score?.max, 10);
  assert.equal(score?.required, true);
  assert.equal(score && formFieldScore(score), "nps");
  assert.equal(improve?.label, "What would make it a 10?");
  assert.deepEqual(improve?.showIf?.conditions, [
    { field: score?.id, op: "lt", value: "9" },
  ]);
  assert.equal(love?.label, "What do you love most?");
  assert.deepEqual(love?.showIf?.conditions, [
    { field: score?.id, op: "gt", value: "8" },
  ]);
  const settings = overlayStarterSettings("nps");
  assert.equal(settings.kind, "corner");
  assert.equal(settings.frequency.cap, "days");
  assert.equal(settings.frequency.days, 90);
  assert.equal(settings.frequency.stopWhen, "never");
  // Signed-in or returning, and not if they answered in the last 90 days
  // (part B): the overlay's own form, named once it's made.
  assert.equal(settings.audience.match, "all");
  const [who, answered] = settings.audience.conditions;
  assert.equal(who?.type, "group");
  assert.deepEqual(
    who?.type === "group" && who.match === "any"
      ? who.conditions.map((item) => item.type)
      : null,
    ["signedIn", "visitor"],
  );
  assert.deepEqual(answered, {
    type: "form",
    not: true,
    formId: overlayStarterOwnForm,
    when: "within",
    days: 90,
  });
});

test("the other questions' scores and choices", () => {
  const [heard] = fieldsOf("heard-about");
  assert.equal(heard?.type, "radio");
  assert.equal(heard?.other, true);
  assert.equal(heard?.key, "heard_from");
  assert.ok(
    heard?.options?.some((option) => /AI assistant/.test(option.label)),
  );
  assert.equal(heard && formFieldScore(heard), "choices");
  assert.equal(overlayStarterSettings("heard-about").triggers.visitPages, 2);
  assert.equal(overlayStarterSettings("heard-about").frequency.cap, "once");
  // Asked until answered, and saved to the visitor's record.
  assert.deepEqual(overlayStarterSettings("heard-about").audience.conditions, [
    {
      type: "form",
      not: true,
      formId: overlayStarterOwnForm,
    },
  ]);
  assert.equal(heard && formAudienceProperty(heard), "heard_from");
  const [csat] = fieldsOf("csat");
  assert.equal(csat?.style, "faces");
  assert.equal(csat && formFieldScore(csat), "csat");
  const [helpful, missing] = fieldsOf("page-helpful");
  assert.equal(helpful?.style, "thumbs");
  assert.equal(helpful && formFieldScore(helpful), "thumbs");
  assert.equal(missing?.label, "What was missing?");
  const [pmf] = fieldsOf("pmf");
  assert.equal(pmf && formFieldScore(pmf), "pmf");
  const [role] = fieldsOf("describes-you");
  assert.equal(role?.key, "role");
  assert.equal(role?.other, true);
  assert.equal(role && formAudienceProperty(role), "role");
  assert.deepEqual(
    overlayStarterSettings("describes-you").audience.conditions.map(
      (item) => item.type,
    ),
    ["visits", "form"],
  );
  const stopped = overlayStarterSettings("what-stopped-you");
  assert.ok(stopped.triggers.exitIntent);
  assert.deepEqual(stopped.pages.include, ["/pricing"]);
});

test("countdowns wait for the admin's time, on the site's clock, and publishing asks for it", () => {
  const now = Date.parse("2026-12-01T10:00:00Z");
  for (const id of [
    "webinar",
    "limited-offer",
    "event-countdown-bar",
  ] as const) {
    const content = overlayStarterContent(id, { zone: "America/New_York" });
    const [countdown] = nodesOf(content, "Countdown");
    const props = (countdown?.props ?? {}) as {
      at?: string;
      zone?: string;
      ending?: string;
    };
    assert.deepEqual(
      { at: props.at, zone: props.zone, ending: props.ending },
      { at: "", zone: "America/New_York", ending: "overlay" },
      id,
    );
    // Untimed, it never stops the overlay; publishing says so.
    assert.equal(overlayCountdownEnded(content, now), false, id);
    const problems = overlayPublishProblems(
      overlayStarterSettings(id),
      noChecks,
      null,
      content,
    );
    assert.ok(
      problems.some((problem) => problem.code === "countdown-unset"),
      id,
    );
    // The gallery's card counts to a week from now instead.
    const [sampled] = nodesOf(withOverlaySamples(content, now), "Countdown");
    assert.equal(
      (sampled?.props as { at?: string } | undefined)?.at,
      countdownStart(now, "America/New_York"),
      id,
    );
  }
});

test("a content upgrade sits after the article, in place, on article pages", () => {
  const settings = overlayStarterSettings("content-upgrade");
  assert.equal(settings.kind, "inline");
  assert.equal(settings.inPlace.at, "article");
  assert.equal(settings.pages.show, "only");
  assert.ok(settings.pages.include.includes("/blog/*"));
  // In place can't take a rule about the visitor: it's part of the page.
  assert.ok(
    !overlaySettingsSchema.safeParse({
      ...defaultOverlaySettings("inline"),
      audience: {
        match: "all",
        conditions: [{ type: "signedIn", not: false }],
      },
    }).success,
  );
});

test("an in-place overlay's spot: after the article's section, or at the end", () => {
  const node = (name: string, nodes: string[] = []) => ({
    type: { resolvedName: name },
    isCanvas: nodes.length > 0,
    props: {},
    displayName: name,
    custom: {},
    hidden: false,
    nodes,
    linkedNodes: {},
    parent: "ROOT",
  });
  const page: PageContent = {
    ROOT: { ...node("Page", ["hero", "body", "more"]), parent: null },
    hero: node("Section"),
    body: node("Section", ["article"]),
    article: { ...node("Article"), parent: "body" },
    more: node("Section"),
  } as unknown as PageContent;
  const placed = withInPlaceOverlays(page, [
    { id: "a", at: "article" },
    { id: "b", at: "end" },
  ]);
  assert.deepEqual(placed.ROOT?.nodes, [
    "hero",
    "body",
    inPlaceNodeId("a"),
    "more",
    inPlaceNodeId("b"),
  ]);
  assert.deepEqual(placed[inPlaceNodeId("a")]?.props, { overlay: "a" });
  // The page it was given is left as it was.
  assert.deepEqual(page.ROOT?.nodes, ["hero", "body", "more"]);
  // Without an article, after the article is at the end.
  const plain = withInPlaceOverlays(
    { ...page, body: node("Section") } as PageContent,
    [{ id: "a", at: "article" }],
  );
  assert.equal(plain.ROOT?.nodes.at(-1), inPlaceNodeId("a"));
  // A post's article is a Stack drawn as an <article>, deeper down.
  const post = withInPlaceOverlays(
    {
      ...page,
      body: node("Section", ["column"]),
      column: { ...node("Stack", ["article"]), parent: "body" },
      article: {
        ...node("Stack"),
        props: { tag: "article" },
        parent: "column",
      },
    } as PageContent,
    [{ id: "a", at: "article" }],
  );
  assert.deepEqual(post.ROOT?.nodes, [
    "hero",
    "body",
    inPlaceNodeId("a"),
    "more",
  ]);
  // One saved in the page (an agent wrote it) is left out: the server
  // places them, so none is drawn twice.
  const saved = withInPlaceOverlays(
    {
      ...page,
      more: node("Section", ["stray"]),
      stray: {
        ...node("InPlaceOverlay"),
        props: { overlay: "a" },
        parent: "more",
      },
    } as PageContent,
    [{ id: "a", at: "end" }],
  );
  assert.equal(saved.stray, undefined);
  assert.deepEqual(saved.more?.nodes, []);
  assert.equal(
    nodesOf(saved, "InPlaceOverlay").filter(
      (item) => (item.props as { overlay?: string }).overlay === "a",
    ).length,
    1,
  );
});
