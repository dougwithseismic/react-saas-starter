import {
  expect,
  type Locator,
  type Page,
  type Route,
  test,
} from "@playwright/test";
import {
  type EmailTemplateLibrary,
  emailStarters,
  type Flow,
  type FlowActivity,
  type FlowDetail,
  type FlowInput,
  type FlowList,
  type FlowRun,
  type FlowStepStats,
  type FlowTrigger,
  flowProblem,
  flowStarter,
  flowStarters,
  type PeopleSegment,
  type PeopleSegmentCount,
  type PeopleSegmentInput,
  starterEmailTree,
  starterInput,
} from "@repo/contracts";
import { stubShell } from "./shell";

// Automations for people (PRD 123, parts A and B). The API is stubbed: the
// engine, triggers, branches, segments and sends are tested against a
// database in apps/server.
const now = new Date().toISOString();
const hourAgo = new Date(Date.now() - 3_600_000).toISOString();

async function pickOption(page: Page, trigger: Locator, label: string) {
  await trigger.click();
  await page.getByRole("option", { name: label, exact: true }).click();
}

function makeFlow(id: string, input: FlowInput, extra: Partial<Flow> = {}) {
  return {
    id,
    ...structuredClone(input),
    status: "draft",
    starter: null,
    createdBy: { name: "Grace", agent: false },
    updatedBy: { name: "Grace", agent: false },
    createdAt: hourAgo,
    updatedAt: hourAgo,
    enabledAt: null,
    problem: flowProblem(input),
    cantFire: null,
    ...extra,
  } satisfies Flow;
}

// What the server says of a trigger billing sets off while billing is off
// (apps/server's can-fire.ts decides; its unit test holds the words). The
// store's checkout runs on billing's keys, so a purchase waits for it too.
const needsBilling: Partial<Record<FlowTrigger["type"], string>> = {
  bought: "nobody can buy from the store",
  plan_started: "nobody can start a paid plan",
  plan_cancelled: "nobody has a paid plan to cancel",
  plan_changed: "nobody can change plan",
  payment_failed: "no payments are taken",
};
const billingOffFor = (type: FlowTrigger["type"]) => {
  const reason = needsBilling[type];
  return reason
    ? `Billing is switched off, so ${reason} yet. Add your Stripe keys to switch it on.`
    : null;
};
const billingOff = billingOffFor("plan_started") ?? "";

/** On, from an agent's draft: a thank-you a day after a store order. */
const thankBuyers = makeFlow(
  "flow_thanks",
  {
    name: "Thank buyers",
    description: "A thank-you a day after an order.",
    trigger: { type: "bought", product: "starter-kit" },
    conditions: [],
    repeat: true,
    steps: [
      { id: "wait-1", type: "wait", amount: 1, unit: "days" },
      {
        id: "thank-you",
        type: "email",
        subject: "Thanks for buying",
        preheader: "",
        body: "Hi {{first_name}}, thank you.",
      },
    ],
  },
  {
    status: "on",
    enabledAt: hourAgo,
    createdBy: { name: "Claude", agent: true },
    updatedBy: { name: "Claude", agent: true },
  },
);

/** A draft with an email still to write. */
const courseNudge = makeFlow("flow_nudge", {
  name: "Course nudge",
  description: "",
  trigger: { type: "course_enrolled", courseId: null },
  conditions: [{ type: "course_unfinished", courseId: null }],
  repeat: false,
  steps: [{ id: "nudge", type: "email", subject: "", preheader: "", body: "" }],
});

const zeroStats = (stepId: string): FlowStepStats => ({
  stepId,
  here: 0,
  done: 0,
  skipped: 0,
  failed: 0,
  sent: 0,
  unsubscribes: 0,
  earned: [],
  buyers: 0,
  opened: 0,
  yes: 0,
  no: 0,
});

/** A saved segment that an automation uses, so it can't be deleted. */
const vips: PeopleSegment = {
  id: "seg_vips",
  name: "VIPs",
  description: "",
  rules: { match: "all", conditions: [{ type: "has_tag", tag: "vip" }] },
  updatedBy: "Grace",
  createdAt: hourAgo,
  updatedAt: hourAgo,
  usedBy: {
    automations: [{ id: "flow_thanks", name: "Thank buyers" }],
    posts: [],
    campaigns: [],
  },
};

/** 60 people through Thank buyers: 3 waiting, 50 done, 7 gone. */
const thankPeople: FlowRun[] = Array.from({ length: 60 }, (_, index) => {
  const status = index < 3 ? "active" : index < 53 ? "done" : "left";
  return {
    id: `run_${index}`,
    email: `person${index}@example.com`,
    name: index % 2 ? `Person ${index}` : null,
    userId: `user_${index}`,
    status,
    stepId: status === "active" ? "wait-1" : "thank-you",
    dueAt:
      status === "active"
        ? new Date(Date.now() + 86_400_000).toISOString()
        : null,
    startedAt: new Date(Date.now() - (index + 2) * 3_600_000).toISOString(),
    finishedAt: status === "active" ? null : hourAgo,
    reason: status === "left" ? "They stopped matching its conditions." : null,
  };
});

const activity: FlowActivity[] = [
  {
    id: "act_1",
    runId: "run_3",
    email: "person3@example.com",
    stepId: "thank-you",
    outcome: "sent",
    detail: "Sent",
    at: now,
  },
  {
    id: "act_2",
    runId: "run_3",
    email: "person3@example.com",
    stepId: "wait-1",
    outcome: "done",
    detail: "Waited 1 day",
    at: hourAgo,
  },
];

async function stub(
  page: Page,
  {
    role = "admin",
    flows = [thankBuyers, courseNudge],
    email = { ready: true, reason: null },
    billing = true,
  }: {
    role?: "admin" | "viewer";
    flows?: Flow[];
    email?: FlowList["email"];
    /** Off: plan, payment and store triggers can't fire, and the server says so. */
    billing?: boolean;
  } = {},
) {
  const cantFire = (trigger: FlowTrigger) =>
    billing ? null : billingOffFor(trigger.type);
  /** A flow as the server sends it: with what its saved trigger waits for. */
  const sent = (flow: Flow): Flow => ({
    ...flow,
    cantFire: cantFire(flow.trigger),
  });
  const state = new Map(flows.map((flow) => [flow.id, structuredClone(flow)]));
  const usedBy = new Map<string, string>();
  const creates: unknown[] = [];
  const puts: unknown[] = [];
  const turns: unknown[] = [];
  const tests: unknown[] = [];
  const deletes: string[] = [];
  const peopleAsked: URLSearchParams[] = [];
  const segments = new Map([[vips.id, structuredClone(vips)]]);
  const segmentWrites: { method: string; body: unknown }[] = [];
  const counted: unknown[] = [];
  let made = 0;

  const options: FlowList["options"] = {
    plans: [
      { id: "free", name: "Free" },
      { id: "pro", name: "Pro" },
      { id: "team", name: "Team" },
    ],
    courses: [{ id: "course_1", title: "Writing for the web" }],
    products: [{ slug: "starter-kit", title: "Starter kit" }],
    tags: ["paid-customer", "vip"],
    segments: [],
    events: [{ id: "event_1", title: "Spring meetup" }],
  };
  const optionsNow = (): FlowList["options"] => ({
    ...options,
    segments: [...segments.values()].map(({ id, name }) => ({ id, name })),
  });
  const peopleOf = (flow: Flow) =>
    flow.id === thankBuyers.id ? thankPeople : [];
  const counts = (flow: Flow) => {
    const people = peopleOf(flow);
    return {
      active: people.filter((each) => each.status === "active").length,
      done: people.filter((each) => each.status === "done").length,
      left: people.filter((each) => each.status === "left").length,
    };
  };
  const list = (): FlowList => ({
    flows: [...state.values()].map((flow) => ({
      id: flow.id,
      name: flow.name,
      description: flow.description,
      status: flow.status,
      trigger: flow.trigger,
      steps: flow.steps.length,
      emails: flow.steps.filter((step) => step.type === "email").length,
      starter: flow.starter,
      counts: counts(flow),
      updatedAt: flow.updatedAt,
      updatedBy: flow.updatedBy,
      cantFire: cantFire(flow.trigger),
    })),
    starters: flowStarters.map((starter) => ({
      id: starter.id,
      name: starter.name,
      description: starter.description,
      usedBy: usedBy.get(starter.id) ?? null,
      cantFire: cantFire(starter.trigger),
    })),
    options: optionsNow(),
    email,
  });
  const detail = (flow: Flow): FlowDetail => ({
    flow: sent(flow),
    counts: counts(flow),
    stats: flow.steps.map((step) =>
      flow.id === thankBuyers.id && step.id === "wait-1"
        ? { ...zeroStats(step.id), here: 3, done: 57 }
        : flow.id === thankBuyers.id && step.id === "thank-you"
          ? {
              ...zeroStats(step.id),
              done: 50,
              skipped: 2,
              failed: 1,
              sent: 50,
              unsubscribes: 1,
              earned: [
                { currency: "gbp", amount: 4_800 },
                { currency: "usd", amount: 1_200 },
              ],
              buyers: 3,
            }
          : zeroStats(step.id),
    ),
    email,
  });
  const refuse = (route: Route) =>
    route.fulfill({
      status: 403,
      json: { error: { message: "Viewers can look but not change" } },
    });

  await stubShell(page);
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({
      json: {
        session: {
          id: "session_e2e",
          userId: "user_e2e",
          activeOrganizationId: null,
          expiresAt: "2027-01-01T00:00:00.000Z",
          createdAt: now,
          updatedAt: now,
        },
        user: {
          id: "user_e2e",
          name: "Grace",
          email: "admin@example.com",
          emailVerified: true,
          onboardedAt: "2026-01-01T00:00:00.000Z",
          role,
          createdAt: now,
          updatedAt: now,
        },
      },
    }),
  );
  await page.route("**/api/admin/overview", (route) =>
    route.fulfill({
      json: {
        users: 3,
        admins: 1,
        newUsers30d: 1,
        organisations: 1,
        activeSubscriptions: 0,
        pastDueSubscriptions: 0,
        affiliates: 0,
        pendingApplications: 0,
        pendingProposals: 0,
        pages: 1,
        publishedPages: 1,
      },
    }),
  );
  await page.route(
    (url) => url.pathname.startsWith("/api/admin/automations/flows"),
    async (route: Route) => {
      const request = route.request();
      const method = request.method();
      const url = new URL(request.url());
      if (url.pathname === "/api/admin/automations/flows") {
        if (method === "GET") return route.fulfill({ json: list() });
        if (role === "viewer") return refuse(route);
        const body = request.postDataJSON() as FlowInput | { starter: string };
        creates.push(body);
        made++;
        const id = `flow_new_${made}`;
        let flow: Flow;
        if ("starter" in body) {
          const starter = flowStarter(body.starter);
          if (!starter)
            return route.fulfill({
              status: 400,
              json: { error: { message: "There's no starter by that name" } },
            });
          flow = makeFlow(id, starterInput(starter, { billing }), {
            starter: starter.id,
          });
          usedBy.set(starter.id, id);
        } else flow = makeFlow(id, body);
        state.set(id, flow);
        return route.fulfill({ status: 201, json: sent(flow) });
      }
      const [, flowId, action] =
        url.pathname.match(
          /^\/api\/admin\/automations\/flows\/([^/]+)(?:\/([^/]+))?$/,
        ) ?? [];
      const flow = flowId ? state.get(flowId) : undefined;
      if (!flow)
        return route.fulfill({
          status: 404,
          json: { error: { message: "There's no automation by that id" } },
        });
      if (!action && method === "GET")
        return route.fulfill({ json: detail(flow) });
      if (action === "people") {
        peopleAsked.push(url.searchParams);
        const status = url.searchParams.get("status");
        const step = url.searchParams.get("step");
        const offset = Number(url.searchParams.get("offset") ?? 0);
        const matching = peopleOf(flow).filter(
          (person) =>
            (!status || person.status === status) &&
            (!step || person.stepId === step),
        );
        return route.fulfill({
          json: {
            people: matching.slice(offset, offset + 50),
            total: matching.length,
          },
        });
      }
      if (action === "activity")
        return route.fulfill({
          json: { activity: flow.id === thankBuyers.id ? activity : [] },
        });
      if (role === "viewer") return refuse(route);
      if (!action && method === "PUT") {
        const body = request.postDataJSON() as FlowInput;
        puts.push(body);
        Object.assign(flow, structuredClone(body), {
          updatedAt: new Date().toISOString(),
          problem: flowProblem(body),
        });
        return route.fulfill({ json: sent(flow) });
      }
      if (!action && method === "DELETE") {
        if (flow.status === "on")
          return route.fulfill({
            status: 409,
            json: { error: { message: "Turn it off before deleting it" } },
          });
        deletes.push(flow.id);
        state.delete(flow.id);
        return route.fulfill({ status: 204 });
      }
      if (action === "turn") {
        const body = request.postDataJSON() as { on: boolean };
        turns.push(body);
        if (body.on && flow.problem)
          return route.fulfill({
            status: 400,
            json: { error: { message: flow.problem } },
          });
        flow.status = body.on ? "on" : "off";
        if (body.on) flow.enabledAt = new Date().toISOString();
        return route.fulfill({ json: sent(flow) });
      }
      if (action === "test") {
        tests.push(request.postDataJSON());
        return route.fulfill({ json: { sentTo: "admin@example.com" } });
      }
      return route.fulfill({
        status: 404,
        json: { error: { message: "Not found" } },
      });
    },
  );
  await page.route(
    (url) => url.pathname.startsWith("/api/admin/automations/segments"),
    async (route: Route) => {
      const request = route.request();
      const method = request.method();
      const url = new URL(request.url());
      const path = url.pathname.replace("/api/admin/automations/segments", "");
      if (path === "/count") {
        counted.push(JSON.parse(url.searchParams.get("rules") ?? "null"));
        return route.fulfill({
          json: {
            subscribers: 120,
            subscribersMatching: 14,
            accounts: 80,
            accountsMatching: 9,
          } satisfies PeopleSegmentCount,
        });
      }
      if (path === "" && method === "GET")
        return route.fulfill({
          json: {
            segments: [...segments.values()],
            options: {
              plans: options.plans,
              products: options.products,
              tags: options.tags,
            },
          },
        });
      if (role === "viewer") return refuse(route);
      const body = request.postDataJSON() as PeopleSegmentInput | null;
      segmentWrites.push({ method, body });
      if (path === "" && method === "POST" && body) {
        const id = `seg_new_${segments.size}`;
        const { baseUpdatedAt: _, ...input } = body;
        const made: PeopleSegment = {
          id,
          ...input,
          description: input.description ?? "",
          updatedBy: "Grace",
          createdAt: now,
          updatedAt: now,
          usedBy: { automations: [], posts: [], campaigns: [] },
        };
        segments.set(id, made);
        return route.fulfill({ status: 201, json: made });
      }
      const segment = segments.get(decodeURIComponent(path.slice(1)));
      if (!segment)
        return route.fulfill({
          status: 404,
          json: { error: { message: "There's no segment by that id" } },
        });
      if (method === "PUT" && body) {
        const { baseUpdatedAt: _, ...input } = body;
        Object.assign(segment, input, { updatedAt: new Date().toISOString() });
        return route.fulfill({ json: segment });
      }
      if (method === "DELETE") {
        segments.delete(segment.id);
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({
        status: 404,
        json: { error: { message: "Not found" } },
      });
    },
  );
  return {
    creates,
    puts,
    turns,
    tests,
    deletes,
    peopleAsked,
    state,
    segmentWrites,
    counted,
  };
}

const card = (page: Page, title: string) =>
  page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: title, exact: true }) });

/** A step by its whole name: "Step 1" is in a path step's name too. */
const step = (page: Page, name: string) =>
  page
    .getByRole("list", { name: "Steps" })
    .getByRole("listitem", { name, exact: true });

/** Sideways overflow of the page and of the admin's scrolling column. */
const overflow = (page: Page) =>
  page.evaluate(() => {
    const column = document.querySelector(
      '[data-slot="settings-page"]',
    )?.parentElement;
    return Math.max(
      document.documentElement.scrollWidth - window.innerWidth,
      column ? column.scrollWidth - column.clientWidth : 0,
    );
  });

test("an admin uses a starter, changes its trigger and steps, and saves", async ({
  page,
  isMobile,
}) => {
  const api = await stub(page);
  await page.goto("/admin/automations/people");
  await expect(
    page.getByRole("heading", { name: "Automations", exact: true }),
  ).toBeVisible();
  const tabs = page.getByRole("navigation", { name: "Automations" });
  await expect(tabs.getByRole("link", { name: "For people" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(
    tabs.getByRole("link", { name: "Reports and notices" }),
  ).not.toHaveAttribute("aria-current", "page");
  if (!isMobile)
    await expect(
      page
        .getByRole("navigation", { name: "Admin sections" })
        .locator('[aria-current="page"]'),
    ).toHaveCount(1);
  // Sending is ready, so there's no notice.
  await expect(page.getByText("Emails are skipped")).toHaveCount(0);

  const flows = page.getByRole("list", { name: "Automations" });
  await expect(flows.getByRole("listitem")).toHaveCount(2);
  const thanks = flows.getByRole("listitem", { name: "Thank buyers" });
  await expect(thanks).toContainText("Buys from the store: Starter kit");
  await expect(thanks).toContainText("On");
  await expect(thanks).toContainText("Drafted by an agent");
  await expect(thanks).toContainText("2 steps · 1 email");
  await expect(thanks).toContainText("3 in it now · 50 done · 7 left");
  await expect(
    flows.getByRole("listitem", { name: "Course nudge" }),
  ).toContainText("Draft");

  const starters = page.getByRole("list", { name: "Starters" });
  await expect(starters.getByRole("listitem")).toHaveCount(flowStarters.length);
  await starters
    .getByRole("listitem", { name: "Welcome to Pro" })
    .getByRole("button", { name: "Use this" })
    .click();
  await expect(page).toHaveURL(/\/admin\/automations\/people\/flow_new_1$/);
  expect(api.creates).toEqual([{ starter: "welcome-pro" }]);
  await expect(
    page.getByRole("heading", { name: "Welcome to Pro", level: 1 }),
  ).toBeVisible();

  // The trigger: a paid plan, then a tag instead.
  const trigger = card(page, "Trigger");
  const when = trigger.getByLabel("Starts when someone");
  await expect(when).toContainText("Starts a paid plan");
  await expect(trigger.getByLabel("Plan")).toContainText("Pro");
  // A ticket's triggers (PRD 147, part C2) name an event, or any; the
  // event stays from one to the other.
  await pickOption(page, when, "Buys a ticket");
  await expect(trigger.getByLabel("Event")).toContainText("Any event");
  await pickOption(page, trigger.getByLabel("Event"), "Spring meetup");
  await pickOption(page, when, "Checks in");
  await expect(trigger.getByLabel("Event")).toContainText("Spring meetup");
  await pickOption(page, when, "Gets a tag");
  await trigger.getByLabel("Tag").fill("VIP ");
  await trigger
    .getByRole("checkbox", {
      name: "Let someone go through it again each time it's set off",
    })
    .click();

  // A step: the first email's subject, and a new tag step moved up a place.
  const save = page.getByRole("button", { name: "Save", exact: true });
  await expect(save).toBeEnabled();
  await step(page, "Step 1: Send an email")
    .getByLabel("Subject")
    .fill("Welcome aboard, {{first_name}}");
  await page
    .getByRole("group", { name: "Add a step" })
    .getByRole("button", { name: "Add or remove a tag" })
    .click();
  await step(page, "Step 4: Add or remove a tag")
    .getByLabel("Tag")
    .fill("pro-welcomed");
  await page.getByRole("button", { name: "Move step 4 up" }).click();
  await expect(step(page, "Step 3: Add or remove a tag")).toBeVisible();
  // Unsaved, it can't be turned on.
  await expect(page.getByRole("button", { name: "Turn on" })).toBeDisabled();

  await save.click();
  await expect.poll(() => api.puts.length).toBe(1);
  const starter = flowStarter("welcome-pro");
  if (!starter) throw new Error("No welcome-pro starter");
  const [welcome, wait, tips] = starter.steps;
  expect(api.puts[0]).toEqual({
    name: "Welcome to Pro",
    description: starter.description,
    trigger: { type: "tag_added", tag: "vip" },
    conditions: [{ type: "plan", plans: ["pro"] }],
    steps: [
      { ...welcome, subject: "Welcome aboard, {{first_name}}" },
      wait,
      {
        id: expect.stringMatching(/^tag-[a-z0-9]{4}$/),
        type: "tag",
        action: "add",
        tag: "pro-welcomed",
      },
      tips,
    ],
    repeat: true,
  });
  await expect(save).toBeDisabled();
  await expect(page.getByText("Unsaved changes")).toHaveCount(0);
  await expect(trigger.getByLabel("Tag")).toHaveValue("vip");
  await expect(page.getByRole("button", { name: "Turn on" })).toBeEnabled();

  // Back on the list, the starter links to what was made from it.
  await tabs.getByRole("link", { name: "For people" }).click();
  await expect(
    starters
      .getByRole("listitem", { name: "Welcome to Pro" })
      .getByRole("link", { name: "Open the one you made" }),
  ).toHaveAttribute("href", "/admin/automations/people/flow_new_1");
});

test("an automation's email starts from a template, and is saved as one", async ({
  page,
}) => {
  await stub(page);
  // One saved template built with blocks: its words are its blocks.
  const blocks = starterEmailTree();
  const library: EmailTemplateLibrary = {
    starters: emailStarters({ siteName: "Acme", posts: [], products: [] }),
    saved: [
      {
        id: "tpl_blocks",
        name: "Built with blocks",
        subject: "Blocks inside",
        preheader: "",
        body: "",
        design: blocks,
        updatedBy: "Grace",
        updatedAt: now,
      },
    ],
  };
  const letter = library.starters.find((starter) => starter.key === "letter");
  const saved: unknown[] = [];
  await page.route("**/api/admin/email/library", (route) => {
    if (route.request().method() !== "POST")
      return route.fulfill({ json: library });
    const body = route.request().postDataJSON() as Record<string, string>;
    saved.push(body);
    return route.fulfill({
      status: 201,
      json: { ...body, id: "tpl_new", updatedBy: "Grace", updatedAt: now },
    });
  });
  await page.route("**/api/admin/email/library/*/preview", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-2);
    return route.fulfill({
      json: { subject: id, html: `<p>Drawn: ${id}</p>`, bytes: 20 },
    });
  });
  await page.goto("/admin/automations/people/flow_nudge");
  const email = step(page, "Step 1: Send an email");
  // An empty email has nothing to save.
  await expect(
    email.getByRole("button", { name: "Save as a template" }),
  ).toBeDisabled();

  await email.getByRole("button", { name: "Start from a template" }).click();
  const dialog = page.getByRole("dialog", { name: "Start from a template" });
  const use = dialog.getByRole("button", { name: "Use this template" });
  await expect(use).toBeDisabled();
  const choice = dialog.getByRole("radio", { name: "Plain letter" });
  await expect(
    choice.frameLocator("iframe").getByText("Drawn: letter"),
  ).toBeVisible();
  await choice.click();
  await use.click();
  await expect(dialog).toBeHidden();
  await expect(email.getByLabel("Subject")).toHaveValue(letter?.subject ?? "");
  await expect(email.getByText("I read every reply.")).toBeVisible();
  await expect(page.getByText("Unsaved changes")).toBeVisible();

  await email.getByRole("button", { name: "Save as a template" }).click();
  const save = page.getByRole("dialog", { name: "Save as a template" });
  await expect(save.getByLabel("Template name")).toHaveValue(
    letter?.subject ?? "",
  );
  await save.getByLabel("Template name").fill("Course nudge letter");
  await save.getByRole("button", { name: "Save template" }).click();
  await expect(save).toBeHidden();
  expect(saved).toEqual([
    {
      name: "Course nudge letter",
      subject: letter?.subject,
      preheader: letter?.preheader,
      body: letter?.body,
      design: null,
    },
  ]);

  // An email built with blocks saves as a template with its blocks, though
  // it has no Markdown.
  await email.getByRole("button", { name: "Start from a template" }).click();
  await dialog.getByRole("radio", { name: "Built with blocks" }).click();
  await use.click();
  await expect(dialog).toBeHidden();
  await expect(email.getByRole("button", { name: "Edit email" })).toBeVisible();
  await email.getByRole("button", { name: "Save as a template" }).click();
  await save.getByLabel("Template name").fill("Blocks again");
  await save.getByRole("button", { name: "Save template" }).click();
  await expect(save).toBeHidden();
  expect(saved[1]).toMatchObject({ name: "Blocks again", design: blocks });
});

test("Turn on waits for a complete, saved automation; Turn off asks about the people in it", async ({
  page,
}) => {
  const api = await stub(page);
  await page.goto("/admin/automations/people/flow_nudge");
  await expect(
    page.getByRole("heading", { name: "Course nudge", level: 1 }),
  ).toBeVisible();
  const turnOn = page.getByRole("button", { name: "Turn on" });
  await expect(turnOn).toBeDisabled();
  await expect(
    page.getByRole("status").filter({ hasText: "Before it can be turned on" }),
  ).toContainText("Step 1's email needs a subject and words.");
  // A test sends the saved email, and this one has nothing in it yet.
  const email = step(page, "Step 1: Send an email");
  await expect(
    email.getByRole("button", { name: "Send me a test" }),
  ).toBeDisabled();

  // Nameless, it won't save.
  await page.getByLabel("Name", { exact: true }).fill("");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    page.getByText("Check this before saving. Name the automation"),
  ).toBeVisible();
  expect(api.puts).toEqual([]);
  await page.getByLabel("Name", { exact: true }).fill("Course nudge");

  await email.getByLabel("Subject").fill("Pick up where you left off");
  await email
    .getByLabel("Words")
    .fill("Hi {{first_name}}, your next lesson is waiting.");
  await expect(turnOn).toBeDisabled();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => api.puts.length).toBe(1);
  await expect(turnOn).toBeEnabled();
  await expect(page.getByText("Before it can be turned on")).toHaveCount(0);

  await email.getByRole("button", { name: "Send me a test" }).click();
  await expect(email).toContainText("Sent to admin@example.com.");
  expect(api.tests).toEqual([{ stepId: "nudge" }]);

  await turnOn.click();
  await expect(page.getByRole("button", { name: "Turn off" })).toBeVisible();
  // It turns on what the admin saw: the copy saved last.
  expect(api.turns).toEqual([
    { on: true, updatedAt: api.state.get("flow_nudge")?.updatedAt },
  ]);
  await expect(page.getByText(/^On since/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete" })).toHaveCount(0);

  await page.getByRole("button", { name: "Turn off" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Turn off “Course nudge”?");
  await expect(
    dialog.getByRole("radio", { name: /Let people in it finish/ }),
  ).toBeChecked();
  await dialog.getByRole("radio", { name: /Take everyone out now/ }).click();
  await dialog.getByRole("button", { name: "Turn off" }).click();
  await expect(dialog).toHaveCount(0);
  expect(api.turns.at(-1)).toEqual({ on: false, people: "leave" });
  await expect(turnOn).toBeVisible();

  // Off, it can go.
  await page.getByRole("button", { name: "Delete" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Delete" })
    .click();
  await expect(page).toHaveURL(/\/admin\/automations\/people$/);
  expect(api.deletes).toEqual(["flow_nudge"]);
  await expect(
    page.getByRole("list", { name: "Automations" }).getByRole("listitem"),
  ).toHaveCount(1);
});

test("each step's numbers lead to its people, and the filter lives in the URL", async ({
  page,
}) => {
  const api = await stub(page);
  await page.goto("/admin/automations/people/flow_thanks");
  await expect(
    page.getByRole("heading", { name: "Thank buyers", level: 1 }),
  ).toBeVisible();

  const email = step(page, "Step 2: Send an email");
  const numbers = email.getByRole("definition");
  await expect(email).toContainText("Sent50");
  await expect(email).toContainText("Unsubscribes1");
  await expect(numbers.filter({ hasText: "£48.00" })).toHaveCount(1);
  await expect(numbers.filter({ hasText: "$12.00" })).toHaveCount(1);
  await expect(email).toContainText("Buyers3");

  // Everyone, 50 at a time.
  const people = page.getByRole("list", { name: "People" });
  await expect(people.getByRole("listitem")).toHaveCount(50);
  await expect(page.getByText("60 people")).toBeVisible();
  await page.getByRole("button", { name: /Show more \(10 more\)/ }).click();
  await expect(people.getByRole("listitem")).toHaveCount(60);
  expect(api.peopleAsked.at(-1)?.get("offset")).toBe("50");
  await expect(
    people.getByRole("listitem").filter({ hasText: "person55@example.com" }),
  ).toContainText("They stopped matching its conditions.");

  // Here now: the people waiting at the first step.
  await step(page, "Step 1: Wait")
    .getByRole("link", { name: "Here now: 3" })
    .click();
  await expect(page).toHaveURL(/step=wait-1/);
  await expect(page).toHaveURL(/status=active/);
  await expect(people.getByRole("listitem")).toHaveCount(3);
  await expect(page.getByLabel("Status", { exact: true })).toContainText(
    "In it now",
  );
  await expect(page.getByLabel("Step", { exact: true })).toContainText(
    "Step 1: Wait (1 day)",
  );
  const asked = api.peopleAsked.at(-1);
  expect([asked?.get("status"), asked?.get("step")]).toEqual([
    "active",
    "wait-1",
  ]);
  await expect(people.getByRole("listitem").first()).toContainText(
    "Step 1: Wait (1 day)",
  );

  await pickOption(page, page.getByLabel("Status", { exact: true }), "Left");
  await pickOption(page, page.getByLabel("Step", { exact: true }), "Any step");
  await expect(page).toHaveURL(/status=left/);
  await expect(page).not.toHaveURL(/step=/);
  await expect(people.getByRole("listitem")).toHaveCount(7);

  // The filter comes back with the address.
  await page.reload();
  await expect(page.getByLabel("Status", { exact: true })).toContainText(
    "Left",
  );
  await expect(people.getByRole("listitem")).toHaveCount(7);

  // The activity names each step.
  const latest = page.getByRole("list", { name: "Activity" });
  await expect(latest.getByRole("listitem")).toHaveCount(2);
  await expect(latest.getByRole("listitem").first()).toContainText(
    "Step 2: Send an email (“Thanks for buying”): Sent",
  );
});

test("a viewer reads automations and their editor without changing anything", async ({
  page,
}) => {
  await stub(page, { role: "viewer" });
  await page.goto("/admin/automations/people");
  await expect(
    page.getByRole("list", { name: "Starters" }).getByRole("listitem"),
  ).toHaveCount(flowStarters.length);
  await expect(
    page.getByRole("button", { name: "New automation" }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Use this" })).toHaveCount(0);

  await page
    .getByRole("list", { name: "Automations" })
    .getByRole("link", { name: "Thank buyers" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Thank buyers", level: 1 }),
  ).toBeVisible();
  await expect(page.getByLabel("Name", { exact: true })).toBeDisabled();
  await expect(page.getByLabel("Starts when someone")).toBeDisabled();
  await expect(
    step(page, "Step 2: Send an email").getByLabel("Subject"),
  ).toBeDisabled();
  for (const name of ["Save", "Turn off", "Turn on", "Delete"])
    await expect(page.getByRole("button", { name, exact: true })).toHaveCount(
      0,
    );
  await expect(
    page.getByRole("button", { name: "Send me a test" }),
  ).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Add a step" })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /^Move step|^Remove step/ }),
  ).toHaveCount(0);
  // Its numbers still lead to its people.
  await expect(
    page.getByRole("list", { name: "People" }).getByRole("listitem"),
  ).toHaveCount(50);
});

test("the list and the editor fit a 375px phone, and say when emails can't go", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await stub(page, {
    email: {
      ready: false,
      reason: "Add a sending provider in Admin → Email.",
    },
  });
  await page.goto("/admin/automations/people");
  await expect(
    page.getByText(
      "Emails are skipped until sending is ready: Add a sending provider in Admin → Email. Other steps still run.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("list", { name: "Starters" }).getByRole("listitem").first(),
  ).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  await page.goto("/admin/automations/people/flow_thanks");
  await expect(
    page.getByRole("heading", { name: "Thank buyers", level: 1 }),
  ).toBeVisible();
  await expect(page.getByText("Emails are skipped")).toBeVisible();
  await expect(
    page.getByRole("list", { name: "People" }).getByRole("listitem"),
  ).toHaveCount(50);
  const email = step(page, "Step 2: Send an email");
  await expect(
    email.getByRole("button", { name: "Send me a test" }),
  ).toBeDisabled();
  await expect(email).toContainText(
    "Emails can't be sent yet: Add a sending provider in Admin → Email.",
  );
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  // Every kind of step and condition still fits.
  await card(page, "Conditions")
    .getByRole("button", { name: "Add a condition" })
    .click();
  for (const name of [
    "Wait",
    "Send an email",
    "Add or remove a tag",
    "Give or take access",
    "Tell the admins",
  ])
    await page
      .getByRole("group", { name: "Add a step" })
      .getByRole("button", { name })
      .click();
  await expect(step(page, "Step 6: Give or take access")).toContainText(
    "Adds 1 month of Pro to their organisation as a prepaid term.",
  );
  expect(await overflow(page)).toBeLessThanOrEqual(0);
});

test("an admin starts one on a change of plan, branches on an email being opened, fills both paths, and saves", async ({
  page,
}) => {
  const api = await stub(page);
  await page.goto("/admin/automations/people/flow_nudge");
  await expect(
    page.getByRole("heading", { name: "Course nudge", level: 1 }),
  ).toBeVisible();

  // Started by a move from Pro to Team, with nothing else to check.
  const trigger = card(page, "Trigger");
  await pickOption(
    page,
    trigger.getByLabel("Starts when someone"),
    "Changes plan",
  );
  await pickOption(page, trigger.getByLabel("From"), "Pro");
  await pickOption(page, trigger.getByLabel("To"), "Team");
  await card(page, "Conditions")
    .getByRole("button", { name: "Remove condition 1" })
    .click();

  const nudge = step(page, "Step 1: Send an email");
  await nudge.getByLabel("Subject").fill("Still there?");
  await nudge.getByLabel("Words").fill("Here's where you left off.");
  await page
    .getByRole("group", { name: "Add a step" })
    .getByRole("button", { name: "If, otherwise" })
    .click();
  const branch = step(page, "Step 2: If, otherwise");
  await pickOption(
    page,
    branch.getByLabel("If", { exact: true }),
    "They opened the email",
  );
  // The email before it is picked for them.
  await expect(branch.getByLabel("Email", { exact: true })).toContainText(
    "Still there?",
  );
  await expect(branch).toContainText(
    "Nothing: they go straight on to the step after the branch.",
  );

  await branch
    .getByRole("group", { name: "Add to “If yes”" })
    .getByRole("button", { name: "Add or remove a tag" })
    .click();
  await step(page, "Step 2's yes path, step 1: Add or remove a tag")
    .getByLabel("Tag")
    .fill("engaged");
  await branch
    .getByRole("group", { name: "Add to “Otherwise”" })
    .getByRole("button", { name: "Send an email" })
    .click();
  const again = step(page, "Step 2's no path, step 1: Send an email");
  await again.getByLabel("Subject").fill("In case you missed it");
  await again.getByLabel("Words").fill("Here it is again.");
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => api.puts.length).toBe(1);
  expect(api.puts[0]).toEqual({
    name: "Course nudge",
    description: "",
    trigger: { type: "plan_changed", from: "pro", to: "team" },
    conditions: [],
    repeat: false,
    steps: [
      {
        id: "nudge",
        type: "email",
        subject: "Still there?",
        preheader: "",
        body: "Here's where you left off.",
      },
      {
        id: expect.stringMatching(/^branch-[a-z0-9]{4}$/),
        type: "branch",
        condition: { type: "opened", stepId: "nudge" },
        yes: [
          {
            id: expect.stringMatching(/^tag-[a-z0-9]{4}$/),
            type: "tag",
            action: "add",
            tag: "engaged",
          },
        ],
        no: [
          {
            id: expect.stringMatching(/^email-[a-z0-9]{4}$/),
            type: "email",
            subject: "In case you missed it",
            preheader: "",
            body: "Here it is again.",
          },
        ],
      },
    ],
  });
  // Saved and complete: it can be turned on, and the branch counts its paths.
  await expect(page.getByRole("button", { name: "Turn on" })).toBeEnabled();
  await expect(branch).toContainText("Went yes");
  await expect(branch).toContainText("Went no");
});

test("an admin makes a segment, sees who it matches, and an automation checks it; one in use can't be deleted", async ({
  page,
}) => {
  const api = await stub(page);
  await page.goto("/admin/automations/segments");
  await expect(
    page
      .getByRole("navigation", { name: "Automations" })
      .getByRole("link", { name: "Segments" }),
  ).toHaveAttribute("aria-current", "page");
  const row = page
    .getByRole("list", { name: "Segments" })
    .getByRole("listitem", { name: "VIPs" });
  await expect(row).toContainText("They have the tag vip.");
  await expect(row).toContainText("Used by 1 automation");

  await row.getByRole("link", { name: "VIPs" }).click();
  await expect(
    page.getByRole("heading", { name: "VIPs", level: 1 }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete" })).toBeDisabled();
  await expect(
    page.getByRole("list", { name: "Used by" }).getByRole("link"),
  ).toHaveAttribute("href", "/admin/automations/people/flow_thanks");
  await expect(page.getByLabel("Matches")).toContainText("14 of 120 confirmed");
  await expect(page.getByLabel("Matches")).toContainText(
    "9 of 80 with a confirmed address",
  );

  await page.goto("/admin/automations/segments");
  await page.getByRole("link", { name: "New segment" }).click();
  await expect(page).toHaveURL(/\/admin\/automations\/segments\/new$/);
  await page.getByLabel("Name", { exact: true }).fill("Recent buyers");
  const first = page.getByRole("listitem", { name: "Rule 1" });
  await pickOption(
    page,
    first.getByLabel("Rule 1", { exact: true }),
    "They bought",
  );
  await first.getByLabel("In the last").fill("30");
  await page.getByRole("button", { name: "Add a rule" }).click();
  const second = page.getByRole("listitem", { name: "Rule 2" });
  await pickOption(
    page,
    second.getByLabel("Rule 2", { exact: true }),
    "They don't have the tag",
  );
  await second.getByLabel("Tag").fill("staff");
  const rules = {
    match: "all",
    conditions: [
      { type: "bought", product: null, days: 30 },
      { type: "lacks_tag", tag: "staff" },
    ],
  };
  // Counted as they're edited, before saving.
  await expect.poll(() => api.counted.at(-1)).toEqual(rules);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/automations\/segments\/seg_new_1$/);
  await expect(
    page.getByRole("heading", { name: "Recent buyers", level: 1 }),
  ).toBeVisible();
  expect(api.segmentWrites).toEqual([
    {
      method: "POST",
      body: { name: "Recent buyers", description: "", rules },
    },
  ]);
  // Nothing uses it yet, so it can go.
  await expect(page.getByRole("button", { name: "Delete" })).toBeEnabled();

  // An automation checks it as a condition.
  await page.goto("/admin/automations/people/flow_nudge");
  const conditions = card(page, "Conditions");
  await pickOption(
    page,
    conditions
      .getByRole("listitem", { name: "Condition 1" })
      .getByLabel("Condition 1", { exact: true }),
    "They're in the segment",
  );
  const segment = conditions.getByLabel("Segment", { exact: true });
  await expect(segment).toContainText("VIPs");
  await pickOption(page, segment, "Recent buyers");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => api.puts.length).toBe(1);
  expect((api.puts[0] as { conditions: unknown }).conditions).toEqual([
    { type: "in_segment", segmentId: "seg_new_1" },
  ]);
});

test("a viewer reads segments without changing them, on a 375px phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const api = await stub(page, { role: "viewer" });
  await page.goto("/admin/automations/segments");
  await expect(
    page.getByRole("list", { name: "Segments" }).getByRole("listitem"),
  ).toHaveCount(1);
  await expect(page.getByRole("link", { name: "New segment" })).toHaveCount(0);
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  await page.getByRole("link", { name: "VIPs" }).click();
  await expect(
    page.getByRole("heading", { name: "VIPs", level: 1 }),
  ).toBeVisible();
  await expect(page.getByLabel("Name", { exact: true })).toBeDisabled();
  await expect(page.getByLabel("Tag")).toBeDisabled();
  for (const name of ["Save", "Delete", "Add a rule"])
    await expect(page.getByRole("button", { name, exact: true })).toHaveCount(
      0,
    );
  await expect(page.getByLabel("Matches")).toContainText("14 of 120 confirmed");
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  expect(api.segmentWrites).toEqual([]);
});

test("an automation email's link asks, then stops the emails; a bad link says so", async ({
  page,
}) => {
  const asked: unknown[] = [];
  await page
    .context()
    .route("**/api/events", (route) => route.fulfill({ status: 204 }));
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  await page.route("**/api/automations/unsubscribe", (route) => {
    const body = route.request().postDataJSON() as { token: string };
    asked.push(body);
    return body.token === "good-token-0123456789"
      ? route.fulfill({ json: { email: "j•••@e•••.com" } })
      : route.fulfill({
          status: 404,
          json: { error: { message: "That link isn't valid" } },
        });
  });

  await page.goto("/email/automations");
  await expect(
    page.getByRole("heading", { name: "This link doesn't work" }),
  ).toBeVisible();
  expect(asked).toEqual([]);

  await page.goto("/email/automations?token=good-token-0123456789");
  await expect(
    page.getByRole("heading", { name: "Stop these emails?" }),
  ).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    /noindex/,
  );
  // Nothing stops until it's asked for.
  expect(asked).toEqual([]);
  await expect(async () => {
    await page.getByRole("button", { name: "Stop these emails" }).click();
    await expect(
      page.getByText(
        "Done. j•••@e•••.com won't get emails from these automations any more.",
      ),
    ).toBeVisible({ timeout: 2_000 });
  }).toPass();
  expect(asked.at(-1)).toEqual({ token: "good-token-0123456789" });

  await page.goto("/email/automations?token=old-token");
  await expect(async () => {
    await page.getByRole("button", { name: "Stop these emails" }).click();
    await expect(
      page.getByRole("heading", { name: "This link doesn't work" }),
    ).toBeVisible({ timeout: 2_000 });
  }).toPass();
  await expect(page.getByText("That link isn't valid.")).toBeVisible();
});

test("the Onboarding starter: a week of emails, a branch on the site's key action, and a plan reminder only for people who agreed to marketing", async ({
  page,
}) => {
  const api = await stub(page);
  await page.goto("/admin/automations/people");
  await page
    .getByRole("list", { name: "Starters" })
    .getByRole("listitem", { name: "Onboarding" })
    .getByRole("button", { name: "Use this" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Onboarding", level: 1 }),
  ).toBeVisible();
  expect(api.creates).toEqual([{ starter: "onboarding" }]);
  const welcome = step(page, "Step 1: Send an email");
  await expect(welcome.getByLabel("Subject")).toHaveValue(
    "Welcome, {{first_name}}",
  );
  await expect(
    welcome.getByRole("checkbox", { name: "It markets something" }),
  ).not.toBeChecked();
  await expect(
    step(page, "Step 3: Send an email").getByLabel("Subject"),
  ).toHaveValue("Getting started");
  // Day 3: a nudge for anyone who hasn't done the key action.
  const keyAction = step(page, "Step 5: If, otherwise");
  await expect(keyAction.getByLabel("If", { exact: true })).toContainText(
    "They've done something",
  );
  const what = keyAction.getByLabel("What they did");
  await expect(what).toContainText("Finished onboarding");
  await expect(
    step(page, "Step 5's no path, step 1: Send an email").getByLabel("Subject"),
  ).toHaveValue("You're one step from getting going");
  await expect(
    step(page, "Step 7: Send an email").getByLabel("Subject"),
  ).toHaveValue("How's your first week going?");
  // With billing on, a plan reminder for anyone on Free that markets
  // something, so only people who agreed to marketing email get it.
  const reminder = step(page, "Step 9's yes path, step 1: Send an email");
  await expect(reminder.getByLabel("Subject")).toHaveValue(
    "Try Pro free for 14 days",
  );
  await expect(
    reminder.getByRole("checkbox", { name: "It markets something" }),
  ).toBeChecked();
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  // The site's key action is the admin's to pick.
  await pickOption(page, what, "Used a free tool");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => api.puts.length).toBe(1);
  const saved = api.puts[0] as FlowInput;
  expect(saved.steps[4]).toMatchObject({
    id: "key-action",
    type: "branch",
    condition: { type: "did", event: "tool_used" },
  });
  expect(saved.steps[8]).toMatchObject({
    id: "on-free",
    condition: { type: "plan", plans: ["free"] },
    yes: [{ id: "plans", marketing: true }],
  });
});

test("a starter says when nothing can set it off yet, Turn on asks first, and the list shows one that's on and waiting", async ({
  page,
}) => {
  const api = await stub(page, { billing: false });
  await page.goto("/admin/automations/people");

  // Onboarding and the welcome, for everyone who signs up, work on any
  // site, and come first; the ones billing sets off say so before they're
  // used.
  const starters = page.getByRole("list", { name: "Starters" });
  const items = starters.getByRole("listitem");
  await expect(items.nth(0)).toHaveAccessibleName("Onboarding");
  await expect(items.nth(1)).toHaveAccessibleName("Welcome a new member");
  for (const first of [items.nth(0), items.nth(1)]) {
    await expect(first).toContainText("Works on any site");
    await expect(first).not.toContainText("Billing is switched off");
  }
  const pro = starters.getByRole("listitem", { name: "Welcome to Pro" });
  await expect(pro).toContainText(billingOff);
  await expect(
    starters.getByRole("listitem", { name: "Recover a failed payment" }),
  ).toContainText("Billing is switched off");
  // One already on that waits for a store purchase says so beside its
  // status: with billing off, nobody can buy from the store. A draft whose
  // trigger can fire says nothing.
  const flows = page.getByRole("list", { name: "Automations" });
  const thanks = flows.getByRole("listitem", { name: "Thank buyers" });
  await expect(thanks).toContainText("Can't start anyone yet");
  await expect(thanks).toContainText(billingOffFor("bought") ?? "");
  const nudge = flows.getByRole("listitem", { name: "Course nudge" });
  await expect(nudge).toContainText("Draft");
  await expect(nudge).not.toContainText("Billing is switched off");

  // Its draft says so too, and Turn on asks before it goes on.
  await pro.getByRole("button", { name: "Use this" }).click();
  await expect(
    page.getByRole("heading", { name: "Welcome to Pro", level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "Nothing can set it off yet" }),
  ).toContainText(billingOff);
  const turnOn = page.getByRole("button", { name: "Turn on", exact: true });
  await expect(turnOn).toBeEnabled();
  await turnOn.click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Turn on “Welcome to Pro” anyway?");
  await expect(dialog).toContainText(billingOff);
  await expect(dialog).toContainText("it starts people once that changes");
  await dialog.getByRole("button", { name: "Not yet" }).click();
  await expect(dialog).toHaveCount(0);
  expect(api.turns).toEqual([]);
  await turnOn.click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Turn on anyway" })
    .click();
  await expect.poll(() => api.turns.length).toBe(1);
  expect(api.turns[0]).toMatchObject({ on: true });
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "It's on, but nothing can set it off yet" }),
  ).toContainText(billingOff);

  // On and waiting: the list says so, beside its status.
  await page
    .getByRole("navigation", { name: "Automations" })
    .getByRole("link", { name: "For people" })
    .click();
  const made = flows.getByRole("listitem", { name: "Welcome to Pro" });
  await expect(made).toContainText("On");
  await expect(made).toContainText("Can't start anyone yet");
  await expect(made).toContainText(billingOff);
});

test("with billing on, Turn on goes straight on and nothing is said to wait", async ({
  page,
}) => {
  const api = await stub(page);
  await page.goto("/admin/automations/people");
  await expect(
    page.getByRole("list", { name: "Starters" }).getByRole("listitem").first(),
  ).toBeVisible();
  await expect(page.getByText("Billing is switched off")).toHaveCount(0);
  await page
    .getByRole("list", { name: "Starters" })
    .getByRole("listitem", { name: "Welcome a new member" })
    .getByRole("button", { name: "Use this" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Welcome a new member", level: 1 }),
  ).toBeVisible();
  expect(api.creates).toEqual([{ starter: "welcome-member" }]);
  await expect(page.getByText("Nothing can set it off yet")).toHaveCount(0);
  await page.getByRole("button", { name: "Turn on", exact: true }).click();
  await expect.poll(() => api.turns.length).toBe(1);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.getByText("On since")).toBeVisible();
});

test("an Ask your agent step links to the jobs and saves its instructions", async ({
  page,
}) => {
  const api = await stub(page);
  await page.goto("/admin/automations/people");
  await page
    .getByRole("list", { name: "Starters" })
    .getByRole("listitem", { name: "Welcome to Pro" })
    .getByRole("button", { name: "Use this" })
    .click();
  await expect(page).toHaveURL(/\/admin\/automations\/people\/flow_new_1$/);
  await page
    .getByRole("group", { name: "Add a step" })
    .getByRole("button", { name: "Ask your agent" })
    .click();
  const agent = step(page, "Step 4: Ask your agent");
  await expect(
    agent.getByRole("link", { name: "Agents → Jobs" }),
  ).toHaveAttribute("href", "/admin/agents/jobs");
  await agent
    .getByLabel("Instructions for your agent")
    .fill("Draft a welcome post for this member.");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => api.puts.length).toBe(1);
  const saved = api.puts[0] as { steps: unknown[] };
  expect(saved.steps.at(-1)).toEqual({
    id: expect.stringMatching(/^agent-[a-z0-9]{4}$/),
    type: "agent",
    instructions: "Draft a welcome post for this member.",
  });
});
