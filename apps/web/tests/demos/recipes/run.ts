// Run: the business underneath (PRD 104). One recipe per feature, in catalogue order.
// Nothing here calls Stripe, Resend, Railway or any other outside service: billing
// and email show what the demo server (which has no keys for them) honestly shows.
import type { Recipe } from "./recipe";
import { asVisitor, paste, revealed, signedInAgain } from "./steps";

export const runRecipes: Recipe[] = [
  {
    feature: "sign-in",
    title: "Sign-in and accounts",
    alt: "The sign-in page's passkey, password and single sign-on choices, then Account → Security, where a passkey is added and two-factor is turned on.",
    docs: "sign-in-and-accounts",
    as: "admin",
    async run(d) {
      const { page } = d;
      const cookies = await asVisitor(d);
      await d.open(
        "/sign-in",
        page.getByRole("button", { name: "Use a passkey" }),
      );
      d.caption("Sign in with a passkey, or with an email and password.");
      await d.point(page.getByRole("button", { name: "Use a passkey" }));
      await d.hold(1200);
      await d.point(page.getByRole("textbox", { name: "Email" }));
      await d.hold(1100);
      d.caption(
        "People whose company uses single sign-on go through its provider.",
      );
      await d.click(page.getByRole("link", { name: "Sign in with SSO" }));
      await d.waitFor(page.getByRole("button", { name: "Continue with SSO" }));
      await d.hold(2400);
      await signedInAgain(d, cookies);
      await d.open(
        "/account?tab=security",
        page.getByRole("button", { name: "Add a passkey" }),
      );
      d.caption("Signed in, each person adds passkeys in Account → Security.");
      await d.point(page.getByRole("button", { name: "Add a passkey" }));
      await d.hold(2600);
      d.caption(
        "Two-factor takes three steps: confirm the password, scan the code, save the backup codes.",
      );
      await d.click(page.getByRole("button", { name: "Turn on" }));
      await d.waitFor(page.getByRole("dialog"));
      await d.hold(600);
      await d.point(page.getByRole("dialog").getByLabel("Current password"));
      d.poster();
      await d.hold(2400);
    },
  },
  {
    feature: "organisations",
    title: "Organisations and roles",
    alt: "An organisation's members: someone invited by email as an admin, their invitation link copied, and a member's role changed.",
    docs: "organisations-members-and-roles",
    as: "admin",
    async run(d) {
      const { page } = d;
      const addresses = page.getByRole("textbox", { name: /Email addresses/ });
      await d.open("/organisation/members", addresses);
      d.caption("Everyone in the organisation, and the role each one has.");
      await d.point(
        page.getByRole("combobox", { name: "Role for Marcus Reed" }),
      );
      await d.hold(1500);
      d.caption("Invite people by email, as a member, an admin or an owner.");
      await d.click(addresses);
      // Pasted: typed letter by letter, the box flags each half-typed
      // address as not an email address until it is whole.
      await paste(d, "sam@northwind.example");
      await d.hold(500);
      await d.click(page.getByRole("radio", { name: /^Admin/ }));
      await d.click(page.getByRole("button", { name: "Send invitation" }));
      await d.waitFor(page.getByText("Invited sam@northwind.example"));
      await d.hold(900);
      d.caption("Or copy the invitation's link and send it yourself.");
      await d.click(
        page.getByRole("button", {
          name: "Copy the invitation link for sam@northwind.example",
        }),
      );
      await d.hold(1500);
      d.caption("Change anyone's role from the list.");
      const marcus = page.getByRole("combobox", {
        name: "Role for Marcus Reed",
      });
      // The last row, under the invitation's toasts: they close first.
      await d.recorder.offCamera(() =>
        page.waitForFunction(
          () => !document.querySelector("[data-sonner-toast]"),
          undefined,
          { timeout: 20_000 },
        ),
      );
      await d.click(marcus);
      await d.hold(400);
      await d.click(page.getByRole("option", { name: /^Admin/ }));
      await d.waitFor(page.getByText("Marcus Reed is now an admin"));
      // Admins are listed before members, so the row has moved up.
      await d.point(
        page.getByRole("combobox", { name: "Role for Marcus Reed" }),
      );
      d.poster();
      await d.hold(2000);
    },
  },
  {
    feature: "organisation-settings",
    title: "Organisation settings",
    alt: "Organisation settings: a logo uploaded on General, three addresses pasted and invited at once on Members, then the seats on Billing and the changes in the Audit log.",
    docs: "organisations-members-and-roles",
    as: "admin",
    async run(d) {
      const { page } = d;
      const logo = page.getByLabel("Logo image");
      await d.open(
        "/organisation",
        page.getByRole("heading", { name: "Details" }),
      );
      // A square logo, drawn off camera; the file picker isn't something a clip can show.
      const png = await d.recorder.offCamera(() =>
        page.evaluate(() => {
          const canvas = document.createElement("canvas");
          canvas.width = 256;
          canvas.height = 256;
          const pen = canvas.getContext("2d");
          if (!pen) return "";
          pen.fillStyle = "#12343b";
          pen.fillRect(0, 0, 256, 256);
          pen.beginPath();
          pen.moveTo(64, 192);
          pen.lineTo(64, 64);
          pen.lineTo(192, 192);
          pen.lineTo(192, 64);
          pen.lineWidth = 28;
          pen.strokeStyle = "#f2b33d";
          pen.lineJoin = "round";
          pen.lineCap = "round";
          pen.stroke();
          return canvas.toDataURL("image/png").split(",")[1] ?? "";
        }),
      );
      d.caption("General holds the organisation's name, address and logo.");
      const upload = page.getByText("Upload logo", { exact: true });
      await d.point(
        upload.or(page.getByText("Replace logo", { exact: true })).first(),
      );
      await d.hold(1800);
      await logo.setInputFiles({
        name: "northwind.png",
        mimeType: "image/png",
        buffer: Buffer.from(png, "base64"),
      });
      await d.waitFor(page.getByText("Logo saved"));
      d.caption(
        "The logo shows in the switcher, for everyone in the organisation.",
      );
      await d.point(
        page.locator('img[src*="/api/organization-logos/"]').first(),
      );
      await d.hold(1600);
      d.caption(
        "On Members, paste a list of addresses to invite them all at once.",
      );
      await d.click(page.getByRole("link", { name: "Members", exact: true }));
      const addresses = page.getByRole("textbox", { name: /Email addresses/ });
      await d.waitFor(addresses);
      await d.click(addresses);
      await paste(
        d,
        "ana@northwind.example, ben@northwind.example, chloe@northwind.example",
      );
      await d.hold(700);
      await d.click(page.getByRole("button", { name: "Send 3 invitations" }));
      await d.waitFor(page.getByText(/Invited 3/));
      await d.hold(1200);
      d.caption(
        "Billing shows the plan, the seats it includes, and the invitations holding one.",
      );
      await d.click(
        page.getByRole("link", { name: "Billing", exact: true }).last(),
      );
      await d.waitFor(page.getByText(/seats used/));
      await d.point(page.getByText(/seats used/));
      await d.hold(1700);
      d.caption(
        "The audit log records each change: who made it, when, and from where.",
      );
      await d.click(page.getByRole("link", { name: "Audit log", exact: true }));
      await d.waitFor(page.getByRole("table"));
      await d.point(page.getByRole("row").nth(1));
      d.poster();
      await d.hold(2000);
    },
  },
  {
    feature: "sso",
    title: "Single sign-on and audit log",
    alt: "Single sign-on settings for an OpenID Connect provider: the redirect URI copied, a verified domain and single sign-on made required, then the audit log filtered to that change, ready to export.",
    docs: "single-sign-on-and-the-audit-log",
    as: "admin",
    async run(d) {
      const { page } = d;
      await d.open(
        "/organisation/sso",
        page.getByText("Redirect URI", { exact: true }),
      );
      d.caption(
        "Single sign-on works with Okta, Google, Entra or any OpenID Connect provider.",
      );
      await d.hold(3600);
      d.caption(
        "Give your provider this redirect URI, then fill in what it gives you.",
      );
      await d.click(page.getByRole("button", { name: "Copy", exact: true }));
      await d.hold(900);
      await d.point(page.getByRole("textbox", { name: "Client ID" }));
      await d.hold(1300);
      d.caption(
        "Once the domain is verified, people there sign in through the provider.",
      );
      const verified = page.getByText("Verified", { exact: true });
      await d.scrollTo(verified, "center");
      await d.point(verified);
      await d.hold(2100);
      d.caption(
        "Make it required, and it's the only way in. Owners keep the others.",
      );
      await d.click(
        page.getByRole("switch", { name: "Require single sign-on" }),
      );
      await d.hold(2600);
      d.caption("The audit log shows who changed what, when, and from where.");
      await d.click(page.getByRole("link", { name: "Audit log", exact: true }));
      const action = page.getByRole("combobox", { name: "Action" });
      await d.waitFor(action);
      await d.point(action);
      await d.recorder.offCamera(async () => {
        await action.selectOption({
          label: "Turned required single sign-on on or off",
        });
        // The other entries stay, faded, until the filtered list arrives.
        await page
          .getByRole("table", { name: "Audit log" })
          .getByText("Invited a member")
          .first()
          .waitFor({ state: "detached" });
        await d.hold(300);
      });
      await d.hold(1200);
      d.caption(
        "Filter it by person or action, or export it as a spreadsheet.",
      );
      await d.point(page.getByRole("link", { name: "Export CSV" }));
      d.poster();
      await d.hold(2000);
    },
  },
  {
    feature: "billing",
    title: "Stripe billing",
    alt: "The pricing page's plans, an organisation's plan, seats and plans on its billing page, and every subscription's status in the admin panel. The demo server has no Stripe keys, so it says billing is switched off.",
    docs: "plans-and-billing",
    as: "admin",
    async run(d) {
      const { page } = d;
      const cookies = await asVisitor(d);
      await d.open("/pricing", page.getByRole("heading", { level: 1 }));
      await revealed(d);
      d.caption(
        "Plans, their prices and what each unlocks are set in one file.",
      );
      await d.hold(900);
      await d.scrollBy(520);
      await d.hold(1800);
      await signedInAgain(d, cookies);
      await d.open("/organisation/billing", page.getByText(/seats used/));
      d.caption(
        "This demo has no Stripe keys, so billing is switched off and it says so.",
      );
      await d.point(page.getByText(/Billing is switched off/));
      await d.hold(3000);
      d.caption(
        "Each organisation's billing page: its plan, what it includes and the seats taken.",
      );
      await d.point(page.getByText(/^Renews on/).first());
      await d.hold(1500);
      await d.point(page.getByText(/seats used/));
      await d.hold(1600);
      d.caption(
        "With Stripe keys set, owners and admins pick a plan here and pay through Stripe Checkout.",
      );
      await d.scrollTo(page.getByRole("heading", { name: "Plans" }), "start");
      await d.point(page.locator(".plan-badge", { hasText: "Current plan" }));
      await d.hold(2600);
      await d.open("/admin/subscriptions", page.getByRole("table"));
      d.caption(
        "Stripe's webhook keeps every subscription up to date, failed payments included.",
      );
      await d.point(page.getByText("Payment failing").first());
      d.poster();
      await d.hold(3000);
    },
  },
  {
    feature: "admin-panel",
    title: "Admin panel",
    alt: "The admin panel's overview, a user searched for and opened with their role and actions, the organisations with their plans, then the audit log.",
    docs: "the-admin-panel",
    as: "admin",
    async run(d) {
      const { page } = d;
      await d.open("/admin", page.getByRole("heading", { name: "Overview" }));
      d.caption(
        "The admin panel: everyone and everything in the product, at a glance.",
      );
      await d.point(page.getByText("Payment failing").first());
      await d.hold(2900);
      d.caption("Find anyone by name or email.");
      await d.click(page.getByRole("link", { name: /^Users/ }).first());
      const search = page.getByRole("searchbox").first();
      await d.waitFor(search);
      await d.click(search);
      await d.type(search, "lena");
      await d.click(page.getByText("Lena Fischer").first());
      const impersonate = page.getByRole("button", { name: "Impersonate" });
      await d.waitFor(impersonate);
      d.caption(
        "Change their role, see the app as they do, ban them or sign them out everywhere.",
      );
      await d.point(impersonate);
      d.poster();
      await d.hold(3000);
      d.caption("Every organisation, with its plan and members.");
      await d.click(page.getByRole("link", { name: /^Organisations/ }).first());
      await d.waitFor(page.getByRole("table"));
      await d.point(page.getByText("Shipyard").first());
      await d.hold(1500);
      d.caption("The audit log records what admins and people changed.");
      await d.click(
        page.getByRole("link", { name: "Audit", exact: true }).first(),
      );
      await d.waitFor(page.getByRole("table"));
      await d.point(page.getByRole("row").nth(1));
      await d.hold(1600);
    },
  },
  {
    feature: "agents",
    title: "Agents and the API",
    alt: "Admin → Agents: an agent's proposed experiment with its reasoning, approved and run, then a writing tool set to ask for approval.",
    docs: "agents-and-the-api",
    as: "admin",
    async run(d) {
      const { page } = d;
      const proposal = page
        .locator("article, li, section")
        .filter({ hasText: "Pricing call to action" })
        .filter({ has: page.getByRole("button", { name: "Approve and run" }) })
        .last();
      await d.open("/admin/agents", proposal);
      d.caption(
        "When an agent calls a tool set to Approval, the call waits here.",
      );
      await d.hold(2800);
      d.caption("It shows what the agent asked for, and why.");
      await d.point(
        proposal.getByText("Saying what the trial gives", { exact: false }),
      );
      await d.hold(1900);
      d.caption("Approve it, and it runs as you.");
      await d.click(proposal.getByRole("button", { name: "Approve and run" }));
      const approved = page.getByText(/approved by Avery Chen/).first();
      await d.waitFor(approved);
      await d.point(approved);
      d.poster();
      await d.hold(1600);
      d.caption("Agents connect over MCP and act as the person signed in.");
      const endpoint = page.getByText("MCP endpoint", { exact: true });
      await d.scrollTo(endpoint, "center");
      await d.point(endpoint);
      await d.hold(1800);
      d.caption("Tools that write start off. Set any of them to ask first.");
      const mode = page.getByRole("radiogroup", {
        name: "What set_page_access does when an agent calls it",
      });
      await d.scrollTo(mode, "center");
      await d.hold(900);
      await d.click(mode.getByRole("radio", { name: "Approval" }));
      await d.hold(2000);
    },
  },
  {
    feature: "mcp-analytics",
    title: "MCP analytics",
    alt: "Admin → Agents → Analytics: three weeks of agent calls against the week before, a tool's errors and slowest calls, what the people agents helped were doing, and what agents asked for that isn't there yet.",
    docs: "mcp-analytics",
    as: "admin",
    async run(d) {
      const { page } = d;
      const busiest = page.getByRole("region", { name: "Busiest tools" });
      await d.open("/admin/agents/analytics", busiest.getByRole("row").nth(1));
      d.caption("See which agents call your MCP server, and how it goes.");
      await d.hold(2400);
      d.caption("Calls, errors, speed and sessions, against the week before.");
      await d.point(page.getByText("Error rate", { exact: true }).first());
      d.poster();
      await d.hold(2000);
      const view = page.getByRole("radiogroup", { name: "View" });
      d.caption("Every tool: how often it's called, fails and runs slowly.");
      await d.click(view.getByRole("radio", { name: "Tools" }));
      const tools = page.getByRole("region", { name: "Tools", exact: true });
      const tool = tools.getByText("propose_page_edit", { exact: true });
      await d.waitFor(tool);
      await d.hold(1400);
      await d.click(tool);
      const drawer = page.getByRole("complementary", { name: "Details" });
      await d.waitFor(drawer.getByText("Slowest calls"));
      d.caption("Open one for its errors, its slowest calls and who calls it.");
      await d.hold(2600);
      d.caption(
        "What the person each agent helped was doing, worded alike together.",
      );
      await d.click(view.getByRole("radio", { name: "Intents" }));
      const intents = page.getByRole("region", { name: "Intents" });
      await d.waitFor(intents.getByRole("listitem").first());
      await d.hold(2800);
      d.caption(
        "And what agents asked for that isn't here yet, to plan or mark built.",
      );
      await d.click(view.getByRole("radio", { name: "Missing" }));
      const missing = page.getByRole("region", { name: "Missing" });
      await d.waitFor(missing.getByRole("listitem").first());
      await d.point(missing.getByRole("combobox").first());
      await d.hold(2800);
    },
  },
  {
    feature: "automations",
    title: "Automations",
    alt: "Admin → Automations: the weekly report turned on with its schedule, where it goes and the numbers it would send, then the site audit's settings. This server has no channels set up, so it says nothing will be sent.",
    docs: "automations",
    as: "admin",
    async run(d) {
      const { page } = d;
      const weekly = page.getByRole("switch", {
        name: "Turn on Weekly report",
      });
      await d.open("/admin/automations", weekly);
      d.caption(
        "Three automations: a weekly report, a note when someone publishes, and a site audit.",
      );
      await d.hold(4200);
      d.caption("Each is off until you turn it on and pick when it runs.");
      await d.click(weekly);
      await d.waitFor(page.getByText("Weekly report is on"));
      await d.hold(1900);
      d.caption(
        "It goes by email, to Slack or to a webhook. None is set up here, so it says so.",
      );
      const where = page.getByText("Where it goes", { exact: true });
      await d.scrollTo(where, "start");
      await d.point(
        page.getByText("Nothing will be sent", { exact: true }).first(),
      );
      await d.hold(2600);
      d.caption("This week's numbers show what the report would send now.");
      const numbers = page.getByText("This week's numbers", { exact: true });
      await d.scrollTo(numbers, "start");
      d.poster();
      await d.hold(2500);
      d.caption("The site audit looks for broken links and missing alt text.");
      await d.click(page.getByRole("link", { name: "Site audit" }).first());
      await d.waitFor(page.getByRole("switch", { name: "Turn on Site audit" }));
      await d.hold(2000);
    },
  },
  {
    feature: "webhooks",
    title: "Webhooks and alerts",
    alt: "Admin → Integrations: a webhook sending first payments to a CRM, its deliveries with a retried attempt and the signed payload, the events a new webhook can hear, then Admin → Alerts.",
    docs: "webhooks-and-alerts",
    as: "admin",
    async run(d) {
      const { page } = d;
      await d.open(
        "/admin/integrations",
        page.getByRole("link", { name: "Deliveries" }),
      );
      d.caption(
        "Webhooks send events to Zapier, Make or your own server as they happen.",
      );
      await d.point(page.getByText("New paying customers to the CRM").first());
      await d.hold(2900);
      d.caption("Every delivery is logged, and a failed one is retried.");
      await d.click(page.getByRole("link", { name: "Deliveries" }));
      // Newest first: the second delivery is the one that took two tries.
      const attempts = page.getByText("Attempts and payload").nth(1);
      await d.waitFor(attempts);
      await d.hold(900);
      await d.click(attempts);
      await d.hold(500);
      await d.point(page.getByText("Service Unavailable", { exact: true }));
      await d.hold(1000);
      d.caption("Each attempt's response, and the signed JSON that was sent.");
      await d.scrollBy(240);
      d.poster();
      await d.hold(2500);
      await d.open(
        "/admin/integrations",
        page.getByRole("button", { name: "Add webhook" }),
      );
      d.caption("A new webhook picks the events it hears.");
      await d.click(page.getByRole("button", { name: "Add webhook" }));
      await d.waitFor(page.getByRole("dialog"));
      await d.point(page.getByRole("dialog").getByRole("checkbox").first());
      await d.hold(2000);
      await d.press("Escape");
      await d.open(
        "/admin/alerts",
        page.getByText("What to send", { exact: true }),
      );
      d.caption(
        "Alerts send the moments that need you to Slack, or to any webhook.",
      );
      await d.point(
        page.getByText("A customer's payment failed", { exact: true }),
      );
      await d.hold(2200);
    },
  },
  {
    feature: "hooks",
    title: "Hooks",
    alt: "Admin → Developers before any hook is registered: the example to copy, the events a hook can run on, the guards and the empty run log.",
    docs: "hooks",
    as: "admin",
    async run(d) {
      const { page } = d;
      await d.open(
        "/admin/developers",
        page.getByRole("heading", { name: "Developers", exact: true }),
      );
      d.caption(
        "Hooks run your own code when something happens, such as a sign-up.",
      );
      await d.hold(2800);
      await d.point(page.getByText('"user.signed_up": ['));
      d.caption(
        "Register a function for an event in one file. Failed runs are retried.",
      );
      await d.hold(2900);
      await d.point(page.getByText("pnpm hooks:fire user.signed_up"));
      d.caption("Fire an event at your local database to watch it run.");
      await d.hold(1400);
      await d.click(page.getByText(/^The \d+ events you can hook$/));
      await d.point(
        page.getByRole("list", { name: "Events" }).getByText("payment.first"),
      );
      d.poster();
      d.caption("Every event you can hook, and when each one is sent.");
      await d.hold(2000);
      await d.scrollTo(page.getByRole("list", { name: "Guards" }));
      d.caption(
        "Guards run before a sign-up or a new organisation, and can turn it away.",
      );
      await d.point(page.getByRole("listitem", { name: "Before sign-up" }));
      await d.hold(2900);
      d.caption(
        "Each run lands here, with every attempt, its error and Retry now.",
      );
      await d.point(page.getByText("No runs yet"));
      await d.hold(2600);
    },
  },
  {
    feature: "email",
    title: "Email",
    alt: "Admin → Setup's email checks, which name the settings email still needs, then the email guide they link to.",
    docs: "email",
    as: "admin",
    async run(d) {
      const { page } = d;
      await d.open(
        "/admin/setup",
        page.getByRole("heading", { name: "Email", exact: true }),
      );
      d.caption(
        "Setup checks email live: this server has no Resend key or from address, so no email goes out.",
      );
      const email = page.getByRole("heading", { name: "Email", exact: true });
      await d.scrollTo(email, "start");
      await d.point(page.getByText("Not set: RESEND_API_KEY, EMAIL_FROM"));
      d.poster();
      await d.hold(3400);
      d.caption(
        "Account emails: password resets, email checks, invitations and orders.",
      );
      await d.point(
        page.getByText(/^Password resets, verification, invitations/),
      );
      await d.hold(2600);
      d.caption(
        "Then sign-ups, downloads and enquiries, and sign-in by emailed link.",
      );
      await d.point(page.getByText("Sign-in by emailed link", { exact: true }));
      await d.hold(2700);
      d.caption("Each says what's next, and links to how to set it up.");
      const howTo = page.getByRole("link", { name: "How to set it up" });
      const link = howTo
        .and(page.locator('[href*="/admin/docs/email"]'))
        .first();
      await d.point(link);
      await d.hold(1400);
      await d.click(link);
      await d.waitFor(page.getByRole("heading", { level: 1 }));
      await d.hold(600);
      d.caption(
        "The guide says which settings to add, and how to verify your sending domain.",
      );
      await d.hold(3300);
    },
  },
  {
    feature: "support",
    title: "Support chat",
    alt: "A visitor opens the chat bubble on the pricing page, then Admin → Support: the sample conversation, its note for the team, and a reply sent with a picture.",
    docs: "support-chat",
    as: "admin",
    async run(d) {
      const { page } = d;
      const cookies = await asVisitor(d);
      const bubble = page.getByRole("button", { name: "Chat with us" });
      await d.open("/pricing", bubble);
      await revealed(d);
      d.caption(
        "A chat bubble on every page: visitors ask without an account.",
      );
      await d.click(bubble);
      const chat = page.getByRole("dialog");
      await d.waitFor(chat.getByPlaceholder("Write a message…"));
      await d.hold(1800);
      d.caption("They can attach a screenshot or a PDF to what they ask.");
      await d.point(chat.getByRole("button", { name: "Attach a file" }));
      await d.hold(2200);
      await signedInAgain(d, cookies);
      const sample = page.getByRole("link", { name: /Sam Rivera/ });
      await d.open("/admin/support", sample);
      d.caption("Every conversation lands in Admin → Support, newest first.");
      await d.point(sample);
      await d.hold(2000);
      await d.click(sample);
      const reply = page.getByRole("form", { name: "Reply" });
      await d.waitFor(reply);
      d.caption("Notes stay with your team; the customer never sees them.");
      await d.point(page.getByText(/This is a sample conversation/));
      await d.hold(2600);
      // A screenshot of the pricing page, drawn off camera; the file
      // picker isn't something a clip can show.
      const png = await d.recorder.offCamera(() =>
        page.evaluate(() => {
          const canvas = document.createElement("canvas");
          canvas.width = 640;
          canvas.height = 400;
          const pen = canvas.getContext("2d");
          if (!pen) return "";
          pen.fillStyle = "#f6f4ee";
          pen.fillRect(0, 0, 640, 400);
          pen.fillStyle = "#1f3a8a";
          pen.fillRect(0, 0, 640, 56);
          for (const [index, x] of [40, 230, 420].entries()) {
            pen.fillStyle = index === 1 ? "#f2c94c" : "#ffffff";
            pen.fillRect(x, 96, 180, 260);
            pen.fillStyle = "#1f3a8a";
            pen.fillRect(x + 24, 128, 96, 14);
            pen.fillRect(x + 24, 160, 64, 28);
          }
          return canvas.toDataURL("image/png").split(",")[1] ?? "";
        }),
      );
      d.caption("Reply with a picture or a PDF, up to 10 MB.");
      await d.click(reply.getByRole("textbox"));
      await paste(d, "Yes, here's where to find it on the pricing page.");
      await reply.locator('input[type="file"]').setInputFiles({
        name: "pricing.png",
        mimeType: "image/png",
        buffer: Buffer.from(png, "base64"),
      });
      await d.waitFor(
        reply.getByRole("button", { name: "Remove pricing.png" }),
      );
      await d.hold(1200);
      await d.click(reply.getByRole("button", { name: "Send", exact: true }));
      const sent = page
        .getByRole("list", { name: "Files" })
        .getByRole("link")
        .last();
      await d.waitFor(sent);
      d.caption(
        "Signed-in customers hear a sound and get a notification; visitors who've gone get an email.",
      );
      await d.point(sent);
      d.poster();
      await d.hold(3400);
    },
  },
  {
    feature: "deploy",
    title: "Deploy to Railway",
    alt: "The deploy guide with its Deploy on Railway button and steps, then Admin → Setup's live checks of the deployed app's address and database.",
    docs: "deploy-to-railway",
    as: "admin",
    async run(d) {
      const { page } = d;
      const cookies = await asVisitor(d);
      const deploy = page
        .getByRole("img", { name: "Deploy on Railway" })
        .first();
      await d.open("/docs/deploy-to-railway", deploy);
      await revealed(d);
      d.caption(
        "One button deploys the Railway template: the database, the API and the site.",
      );
      await d.point(deploy);
      await d.hold(3400);
      d.caption(
        "The guide's steps take it from there to a live site with you as its admin.",
      );
      await d.scrollTo(
        page.getByRole("heading", { name: "Deploy the template" }),
        "start",
      );
      await d.hold(3300);
      await signedInAgain(d, cookies);
      await d.open(
        "/admin/setup",
        page.getByText("Your address", { exact: true }),
      );
      d.caption(
        "Once it's live, Admin → Setup checks it: the address, the database and its migrations.",
      );
      await d.point(page.getByText(/migrations applied/));
      d.poster();
      await d.hold(3500);
      d.caption("Then it lists what's left to switch on, and how.");
      await d.point(page.getByText(/things? left before you can sell/));
      await d.hold(2500);
    },
  },
];
