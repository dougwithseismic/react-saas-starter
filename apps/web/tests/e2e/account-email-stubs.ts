import type { Page } from "@playwright/test";
import {
  type AccountEmailDesign,
  type EmailList,
  type EmailVersion,
  type EmailVersionList,
  emailTreeFromTemplateHtml,
  type PagePreviewLinkCreated,
  type PagePreviewLinkList,
} from "@repo/contracts";
import { sending } from "./email-editor-stubs";

// The reset-password email's API in the editor (PRD 146, part C), stubbed:
// its draft, made from its template, saves, Publish, its row in Admin →
// Emails, its history, comments and share links.
export const accountNow = "2026-12-09T10:00:00.000Z";
const now = accountNow;

export const accountStart: AccountEmailDesign = {
  kind: "resetPassword",
  label: "Reset password",
  description: "The link to choose a new password.",
  variables: [
    { name: "name", label: "Their name", required: false },
    { name: "url", label: "The link", required: true },
    { name: "siteName", label: "Site name", required: false },
  ],
  draft: {
    design: emailTreeFromTemplateHtml(
      '<h1>Reset your password</h1><p>Hi {{name}}, use the button to choose a new one.</p><a href="{{url}}">Choose a new password</a>',
    ),
    subject: "Reset your {{siteName}} password",
    preheader: "Use the link inside to choose a new password.",
    updatedAt: now,
  },
  live: "code",
  changed: false,
  footer: {
    reason: "You're getting this because someone asked to reset your password.",
    links: [],
  },
  sample: {
    values: {
      name: "Sam",
      url: "https://acme.example/reset?token=sample",
      siteName: "Acme",
    },
    message: {},
  },
  publishedAt: null,
  publishedBy: null,
};

export const accountVersion: EmailVersion = {
  id: "ver_1",
  number: 1,
  event: "saved",
  changes: {
    added: 0,
    changed: 0,
    removed: 0,
    moved: 0,
    fields: [],
    first: true,
  },
  summary: "First saved copy",
  author: { id: "user_e2e", name: "Grace" },
  createdAt: now,
  updatedAt: now,
  snapshot: {
    design: accountStart.draft.design,
    subject: accountStart.draft.subject,
    preheader: accountStart.draft.preheader,
  },
  html: "<p>Version one, as it arrived</p>",
};

/** The account email's API: what's saved and published. */
export async function stubAccountEmail(page: Page) {
  const saves: Record<string, unknown>[] = [];
  const published: string[] = [];
  const links: string[] = [];
  let current = accountStart;
  const api = "**/api/admin/email/templates/resetPassword/design";
  // The editor shows who it sends from, so it waits for the sending setup.
  await page.route("**/api/admin/newsletter/sending", (route) =>
    route.fulfill({ json: sending }),
  );
  await page.route(api, (route) => {
    if (route.request().method() !== "PUT")
      return route.fulfill({ json: current });
    const body = route.request().postDataJSON() as Record<string, unknown>;
    saves.push(body);
    const updatedAt = new Date().toISOString();
    const { baseUpdatedAt: _base, ...fields } = body;
    current = {
      ...current,
      changed: true,
      draft: { ...current.draft, ...fields, updatedAt },
    };
    return route.fulfill({ json: { updatedAt } });
  });
  await page.route(`${api}/preview`, (route) =>
    route.fulfill({
      json: {
        subject: "Reset your Acme password",
        html: "<p>Drawn</p>",
        bytes: 4000,
      },
    }),
  );
  await page.route(`${api}/publish`, (route) => {
    published.push("resetPassword");
    current = {
      ...current,
      live: "design",
      changed: false,
      publishedAt: now,
      publishedBy: "Grace",
    };
    return route.fulfill({ json: current });
  });
  // Admin → Emails lists it among every email (PRD 146, part B1).
  await page.route("**/api/admin/email/list", (route) =>
    route.fulfill({
      json: {
        emails: [
          {
            id: "account.resetPassword",
            stream: "account",
            ref: { kind: "account", emailKind: "resetPassword" },
            name: "Reset password",
            subject: "Reset your Acme password",
            context: "Forgot password, on the sign-in page",
            to: "The member who asked",
            state: "on",
            note: null,
            scheduledAt: null,
            lastSentAt: null,
            logged: false,
            updatedAt: null,
            edited: false,
            results: null,
          },
        ],
        morePosts: 0,
      } satisfies EmailList,
    }),
  );
  const emailApi = "**/api/admin/emails/account%3AresetPassword";
  await page.route(`${emailApi}/comments`, (route) =>
    route.fulfill({ json: { threads: [] } }),
  );
  await page.route(`${emailApi}/versions`, (route) =>
    route.fulfill({
      json: { versions: [accountVersion], keep: 50 } satisfies EmailVersionList,
    }),
  );
  await page.route(`${emailApi}/versions/ver_1`, (route) =>
    route.fulfill({ json: accountVersion }),
  );
  await page.route(`${emailApi}/preview-links`, (route) => {
    if (route.request().method() !== "POST")
      return route.fulfill({
        json: { links: [], limit: 10 } satisfies PagePreviewLinkList,
      });
    links.push("made");
    return route.fulfill({
      json: {
        link: {
          id: "link_1",
          createdAt: now,
          expiresAt: "2026-12-16T10:00:00.000Z",
          createdBy: { id: "user_e2e", name: "Grace" },
        },
        token: "tok_email",
        path: "/preview/email/tok_email",
      } satisfies PagePreviewLinkCreated,
    });
  });
  return { saves, published, links };
}
