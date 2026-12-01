// Run: the business underneath (PRD 104). One recipe per feature, in catalogue order.
import { type Recipe, stub } from "./recipe";

export const runRecipes: Recipe[] = [
  stub(
    "sign-in",
    "Sign-in and accounts",
    "The sign-in page's methods, a passkey sign-in, then two-factor turned on in Account → Security.",
    "sign-in-and-accounts",
  ),
  stub(
    "organisations",
    "Organisations and roles",
    "An organisation's members: someone invited by email, a role changed, and the invitation link copied.",
    "organisations-members-and-roles",
  ),
  stub(
    "organisation-settings",
    "Organisation settings",
    "Organisation settings: the logo uploaded on General, three addresses invited at once on Members, then the Billing and Audit log tabs.",
    "organisations-members-and-roles",
  ),
  stub(
    "sso",
    "Single sign-on and audit log",
    "Single sign-on settings with the redirect URI copied, then the team's audit log filtered and exported.",
    "single-sign-on-and-the-audit-log",
  ),
  stub(
    "billing",
    "Stripe billing",
    "The billing page's plans, an upgrade through Stripe Checkout, and the plan's limits in place.",
    "plans-and-billing",
  ),
  stub(
    "admin-panel",
    "Admin panel",
    "The admin panel's users and organisations searched and opened, then the audit log.",
    "the-admin-panel",
  ),
  stub(
    "agents",
    "Agents and the API",
    "Admin → Agents: a tool set to Approval, an agent's proposed page edit reviewed and approved.",
    "agents-and-the-api",
  ),
  stub(
    "automations",
    "Automations",
    "The weekly report previewed and sent as a test, then the site audit's broken links.",
    "automations",
  ),
  stub(
    "webhooks",
    "Webhooks and alerts",
    "A webhook added in Admin → Integrations and tested, then a Slack alert switched on.",
    "webhooks-and-alerts",
  ),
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
        "Hooks run your own code when things happen: a sign-up, a payment, a form answer.",
      );
      await d.hold(1400);
      await d.point(page.getByText('"user.signed_up": ['));
      d.caption(
        "Register a function for an event in one file. It runs after the change is saved, and is retried if it fails.",
      );
      await d.hold(1800);
      await d.point(page.getByText("pnpm hooks:fire user.signed_up"));
      d.caption("Fire an event at your local database to watch it run.");
      await d.hold(1400);
      await d.click(page.getByText(/^The \d+ events you can hook$/));
      await d.point(
        page.getByRole("list", { name: "Events" }).getByText("payment.first"),
      );
      d.poster();
      d.caption(
        "Every event you can hook, with when it's sent. The ones marked can go to a webhook too.",
      );
      await d.hold(1800);
      await d.scrollTo(page.getByRole("list", { name: "Guards" }));
      d.caption(
        "Guards run before a sign-up or a new organisation, and can turn it away with your message.",
      );
      await d.point(page.getByRole("listitem", { name: "Before sign-up" }));
      await d.hold(1800);
      d.caption(
        "Each run lands here, with every attempt, its error and Retry now.",
      );
      await d.point(page.getByText("No runs yet"));
      await d.hold(1600);
    },
  },
  stub(
    "email",
    "Email",
    "Admin → Setup's email checks, then a sign-in link arriving and opening the app.",
    "email",
  ),
  stub(
    "deploy",
    "Deploy to Railway",
    "The Railway template deployed from the deploy guide, then the live site's health check.",
    "deploy-to-railway",
  ),
];
