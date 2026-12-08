/*
 * Admin → Emails (PRD 145, part A): every email the product sends, by
 * stream (account, newsletter, automations, reports), each with who it
 * goes to, what sends it, whether it's on, a live render in the brand and
 * a test to the admin with sample values. Account emails open their editor;
 * the others open the page that owns them.
 */
import {
  type AutomationRecipe,
  accountEmailId,
  type EmailCatalogEntry,
  type EmailCatalogId,
  type EmailCatalogOther,
  type EmailDesign,
  type EmailKind,
  type EmailRendered,
  emailCatalogOthers,
  emailKindLabels,
  emailKindSenders,
  emailKinds,
  fromAddress,
} from "@repo/contracts";
import { count, type Database, eq, schema } from "@repo/db";
import { renderEmail } from "@repo/emails";
import { HTTPException } from "hono/http-exception";
import {
  type EmailEnv,
  emailConfigured,
  emailSetupHint,
  type SendEmail,
} from "../auth/email.js";
import { renderFlowEmail } from "../automations/flow-mail.js";
import type { Automations } from "../automations/service.js";
import type { Newsletter } from "../newsletter/index.js";
import { readSettings, type SendContent } from "../newsletter/service.js";
import { currentEmailDesign } from "./brand.js";
import type { EmailTemplates } from "./templates.js";

type Person = { id: string; email: string; name: string };

export type EmailCatalogDeps = {
  db: Database;
  env: EmailEnv;
  templates: EmailTemplates;
  send: SendEmail;
  newsletter: Pick<Newsletter, "provider" | "sending">;
  automations: Pick<Automations, "list" | "sampleEmail">;
};

const recipeOf: Partial<Record<EmailCatalogOther, AutomationRecipe>> = {
  "reports.weekly-report": "weekly-report",
  "reports.site-audit": "site-audit",
  "reports.publish-notification": "publish-notification",
};

const accountKind = (id: EmailCatalogId) =>
  id.startsWith("account.") ? (id.slice("account.".length) as EmailKind) : null;

const rendered = (subject: string, html: string): EmailRendered => ({
  subject,
  html,
  bytes: Buffer.byteLength(html),
});

/** A post to show what the newsletter looks like before there's one. */
function samplePost(siteName: string): SendContent {
  return {
    slug: "sample",
    subject: `What's new at ${siteName}`,
    preheader: "Three things we shipped this month, and what's next.",
    title: `What's new at ${siteName}`,
    subtitle: "Three things we shipped this month, and what's next.",
    cover: null,
    body: [
      "Thanks for reading. Here's what changed this month.",
      "## Faster pages",
      "Every page now loads in under a second. [See how we did it](/changelog).",
      "## Things you asked for",
      "- Saved searches\n- A dark mode for the editor\n- Exports to CSV",
      "> The quickest month we've had.",
      "Reply to this email and tell us what to build next.",
    ].join("\n\n"),
    paidBody: "",
    access: null,
    authors: ["The team"],
    webPath: "/newsletter",
  };
}

function sampleWelcome(siteName: string): SendContent {
  return {
    slug: "welcome-sample",
    subject: `Welcome to ${siteName}`,
    preheader: "What to expect, and where to start.",
    title: `Welcome to ${siteName}`,
    subtitle: "",
    cover: null,
    body: [
      "Thanks for confirming. You'll get one email a month, never more.",
      "Start with [our most read post](/newsletter), or reply and say hello.",
    ].join("\n\n"),
    paidBody: "",
    access: null,
    authors: [],
    webPath: null,
  };
}

const sampleStep = (siteName: string) => ({
  subject: `Getting started with ${siteName}, {{first_name}}`,
  preheader: "Three things to try first.",
  body: [
    "Hi {{first_name}},",
    `Welcome to ${siteName}. Here are three things to try first:`,
    "1. Set up your profile\n2. Invite a teammate\n3. [Read the guide](/docs)",
    "Reply if you get stuck: a person reads every one.",
  ].join("\n\n"),
});

export function createEmailCatalog(deps: EmailCatalogDeps) {
  const { db, env, templates, send, newsletter, automations } = deps;
  const origin = env.APP_ORIGIN.replace(/\/+$/, "");
  const siteName = env.APP_NAME;
  const notSetUp = () =>
    new HTTPException(409, {
      message: `Email isn't set up: add ${emailSetupHint(env)}`,
    });

  async function list() {
    const accountOn = emailConfigured(env);
    const [summaries, block, [welcome], [live], recipes] = await Promise.all([
      templates.list(),
      newsletter.sending.block(),
      db
        .select({ n: count() })
        .from(schema.newsletterWelcomeEmails)
        .where(eq(schema.newsletterWelcomeEmails.enabled, true)),
      db
        .select({ n: count() })
        .from(schema.automationFlows)
        .where(eq(schema.automationFlows.status, "on")),
      automations.list(),
    ]);
    const edited = new Set(
      summaries.templates
        .filter((each) => each.edited)
        .map((each) => each.kind),
    );
    const accountStatus = accountOn
      ? "On"
      : `Off: email isn't set up (add ${emailSetupHint(env)})`;
    const account = emailKinds.map(
      (kind): EmailCatalogEntry => ({
        id: accountEmailId(kind),
        stream: "account",
        ...emailKindLabels[kind],
        ...emailKindSenders[kind],
        on: accountOn,
        status: accountStatus,
        edited: edited.has(kind),
        open: { to: `/admin/email/templates/${kind}`, label: "Edit the words" },
      }),
    );
    const newsletterOff = block ? `Off: ${block}` : null;
    const plural = (n: number, one: string) =>
      `${n} ${one}${n === 1 ? "" : "s"}`;
    const othersStatus = (id: EmailCatalogOther): [boolean, string] => {
      const recipe = recipeOf[id];
      if (recipe) {
        const found = recipes.automations.find((each) => each.id === recipe);
        if (!found?.enabled) return [false, "Off: the recipe is off"];
        if (!found.channels.email.on)
          return [false, "Off: email isn't one of its channels"];
        if (!accountOn) return [false, accountStatus];
        return [true, "On"];
      }
      if (newsletterOff) return [false, newsletterOff];
      if (id === "newsletter.welcome")
        return welcome?.n
          ? [true, `On: ${plural(welcome.n, "email")}`]
          : [false, "Off: no welcome email is on"];
      if (id === "automations.email")
        return live?.n
          ? [true, `On: ${plural(live.n, "automation")} running`]
          : [false, "Off: no automation is on"];
      return [true, "On"];
    };
    const others = (Object.keys(emailCatalogOthers) as EmailCatalogOther[]).map(
      (id): EmailCatalogEntry => {
        const { stream, label, description, to, sentBy, open } =
          emailCatalogOthers[id];
        const [on, status] = othersStatus(id);
        return {
          id,
          stream,
          label,
          description,
          to,
          sentBy,
          on,
          status,
          edited: false,
          open,
        };
      },
    );
    return { emails: [...account, ...others] };
  }

  /** The automation email's sending state, as the flow engine reads it. */
  async function automationState() {
    const sender = newsletter.provider.transport;
    if (!sender) return null;
    const { settings } = await readSettings(db);
    return {
      sender,
      from: fromAddress(settings, siteName),
      postalAddress: settings.postalAddress,
    };
  }

  /** One email with sample values, drawn in the brand (or the design given). */
  async function preview(
    id: EmailCatalogId,
    by: Person,
    design?: EmailDesign,
  ): Promise<EmailRendered> {
    const kind = accountKind(id);
    // An account email as it sends now: the admin's saved words, if any.
    if (kind)
      return templates.preview(kind, await templates.current(kind), design);
    const brand = {
      name: siteName,
      origin,
      design: design ?? (await currentEmailDesign()),
    };
    switch (id as EmailCatalogOther) {
      case "newsletter.post":
      case "newsletter.welcome": {
        const content =
          id === "newsletter.post"
            ? samplePost(siteName)
            : sampleWelcome(siteName);
        const { html } = await newsletter.sending.previewHtml(
          content,
          "full",
          design,
        );
        return rendered(content.subject, html);
      }
      case "automations.email": {
        const { settings } = await readSettings(db);
        const message = await renderFlowEmail({
          step: sampleStep(siteName),
          name: by.name,
          to: by.email,
          from: fromAddress(settings, siteName),
          siteName,
          origin,
          postalAddress: settings.postalAddress,
          links: null,
          design: brand.design,
        });
        return rendered(message.subject, message.html);
      }
      default: {
        const recipe = recipeOf[id as EmailCatalogOther] as AutomationRecipe;
        const email = await automations.sampleEmail(recipe, by);
        const notice = await renderEmail(
          "notice",
          { name: by.name, ...email },
          brand,
        );
        return rendered(notice.subject, notice.html);
      }
    }
  }

  /** A test with sample values to the admin asking, alone. */
  async function test(id: EmailCatalogId, by: Person) {
    const kind = accountKind(id);
    if (kind) {
      if (!emailConfigured(env)) throw notSetUp();
      await templates.sendTest(kind, by.email, null, send);
      return { to: by.email };
    }
    switch (id as EmailCatalogOther) {
      case "newsletter.post":
      case "newsletter.welcome": {
        try {
          await newsletter.sending.testTo(
            id === "newsletter.post"
              ? samplePost(siteName)
              : sampleWelcome(siteName),
            by.email,
          );
        } catch (error) {
          // No provider or sending domain: say so as the others do.
          if (
            error instanceof HTTPException &&
            (error.cause as { code?: string } | undefined)?.code ===
              "SENDING_BLOCKED"
          )
            throw new HTTPException(409, {
              message: `Email isn't set up: ${error.message}`,
            });
          throw error;
        }
        return { to: by.email };
      }
      case "automations.email": {
        const state = await automationState();
        if (!state)
          throw new HTTPException(409, {
            message:
              "Email isn't set up: choose the newsletter's sending provider first.",
          });
        const message = await renderFlowEmail({
          step: sampleStep(siteName),
          name: by.name,
          to: by.email,
          from: state.from,
          siteName,
          origin,
          postalAddress: state.postalAddress,
          links: null,
        });
        const [result] = await state.sender
          .send([message], crypto.randomUUID())
          .catch(() => [null]);
        // The provider's own words stay out of the answer, as account mail's do.
        if (!result?.ok)
          throw new HTTPException(502, {
            message:
              "The sending provider refused the test email. Newsletter → Sending shows its health.",
          });
        return { to: by.email };
      }
      default: {
        if (!emailConfigured(env)) throw notSetUp();
        const recipe = recipeOf[id as EmailCatalogOther] as AutomationRecipe;
        const email = await automations.sampleEmail(recipe, by);
        await send({
          kind: "notice",
          email: by.email,
          name: by.name,
          ...email,
        });
        return { to: by.email };
      }
    }
  }

  return { list, preview, test };
}

export type EmailCatalog = ReturnType<typeof createEmailCatalog>;
