/*
 * Email templates edited in the admin (PRD 116, part B): an edit renders in
 * the template's frame with its variables filled in and escaped, the
 * editor starts from each template's own words, and saving checks the
 * kind's variables.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  type EmailTemplateDraft,
  emailKinds,
  emailTemplateProblem,
  emailTemplateVariables,
  emailVariablesIn,
} from "@repo/contracts";
import { renderEmail, sampleData, templateDefault } from "@repo/emails";

const brand = { name: "Acme", origin: "https://acme.test" };

const doc = (...content: unknown[]) => ({ type: "doc" as const, content });
const text = (value: string, marks?: unknown[]) => ({
  type: "text",
  text: value,
  ...(marks ? { marks } : {}),
});
const paragraph = (...content: unknown[]) => ({ type: "paragraph", content });

test("an edit renders inside the template's frame with its variables filled in", async () => {
  const edit: EmailTemplateDraft = {
    subject: "Reset your {{siteName}}\npassword",
    preview: "For {{name}}",
    content: doc(
      {
        type: "heading",
        attrs: { level: 1 },
        content: [text("Hello {{name}} <b>there</b>")],
      },
      paragraph(
        text("Choose one "),
        text("here", [{ type: "link", attrs: { href: "{{url}}" } }]),
        text(" or "),
        text("not", [{ type: "link", attrs: { href: "javascript:alert(1)" } }]),
      ),
      {
        type: "button",
        attrs: { href: "{{url}}" },
        content: [text("Choose a password")],
      },
      {
        type: "twoColumns",
        content: [
          { type: "columnsColumn", content: [paragraph(text("Kept"))] },
        ],
      },
    ),
  };
  const data = sampleData("resetPassword", brand.origin);
  const email = await renderEmail("resetPassword", data, brand, edit);
  assert.equal(email.subject, "Reset your Acme password");
  assert.match(email.html, /For Sam/);
  assert.match(email.html, /Hello Sam &lt;b&gt;there&lt;\/b&gt;/);
  assert.ok(email.html.includes(`href="${data.url}"`));
  assert.ok(!email.html.includes("javascript:"));
  assert.match(email.html, /Choose a password/);
  assert.match(email.html, /Kept/);
  // The frame stays the template's: the brand on top, the footer's reason.
  assert.match(
    email.html,
    /reset this account&#x27;s password|reset this account's password/,
  );
  assert.match(email.text, /Choose a password/);
  assert.ok(data.url.startsWith(brand.origin));
});

test("{{body}} on its own line keeps the server's HTML, and a blank link drops its button", async () => {
  const email = await renderEmail(
    "notice",
    {
      name: "Sam",
      url: "",
      subject: "Weekly report",
      body: "Fallback",
      html: "<table><tr><td>Row one</td></tr></table>",
    },
    brand,
    {
      subject: "{{subject}} from {{siteName}}",
      preview: "",
      content: doc(paragraph(text("{{body}}")), {
        type: "button",
        attrs: { href: "{{url}}" },
        content: [text("Open")],
      }),
    },
  );
  assert.equal(email.subject, "Weekly report from Acme");
  assert.match(email.html, /<td>Row one<\/td>/);
  assert.ok(!email.html.includes(">Open<"));
});

test("without an edit, a kind sends its template in code", async () => {
  const data = sampleData("verifyEmail", brand.origin);
  const plain = await renderEmail("verifyEmail", data, brand);
  const none = await renderEmail("verifyEmail", data, brand, null);
  assert.equal(plain.html, none.html);
});

test("every kind's default reads as editor HTML that saving accepts", async () => {
  for (const kind of emailKinds) {
    const start = await templateDefault(kind, brand.origin);
    assert.ok(start.subject, kind);
    assert.ok(!start.html.startsWith("<!DOCTYPE"), kind);
    assert.ok(!start.html.includes("<table"), `${kind} is plain tags`);
    // The words, subject and preview use only the kind's own variables.
    const used = emailVariablesIn(
      `${start.subject} ${start.preview} ${start.html}`,
    );
    const { allowed, required } = emailTemplateVariables[kind];
    for (const name of used)
      assert.ok(allowed.includes(name as never), `${kind} shows {{${name}}}`);
    for (const name of required)
      assert.ok(used.includes(name), `${kind} starts with {{${name}}}`);
  }
  const reset = await templateDefault("resetPassword", brand.origin);
  assert.match(reset.html, /<h1>/);
  assert.match(reset.html, /data-id="react-email-button" href="\{\{url\}\}"/);
  assert.match(reset.subject, /\{\{siteName\}\}/);
});

test("saving refuses a missing required variable or one the kind isn't given", () => {
  const draft = (content: unknown[], subject = "Hi"): EmailTemplateDraft => ({
    subject,
    preview: "",
    content: doc(...content),
  });
  assert.match(
    emailTemplateProblem("resetPassword", draft([paragraph(text("Hi"))])) ?? "",
    /Add \{\{url\}\}/,
  );
  assert.match(
    emailTemplateProblem(
      "resetPassword",
      draft([paragraph(text("{{url}} for {{title}}"))]),
    ) ?? "",
    /\{\{title\}\} isn't one of this email's variables/,
  );
  // A variable in a button's link counts.
  assert.equal(
    emailTemplateProblem(
      "resetPassword",
      draft([
        { type: "button", attrs: { href: "{{ url }}" }, content: [text("Go")] },
      ]),
    ),
    null,
  );
  assert.match(
    emailTemplateProblem("order", draft([paragraph(text("Thanks"))])) ?? "",
    /Add \{\{body\}\}/,
  );
});

test("a ticket email's footer says why it came: bought, asked for, or a waitlist", async () => {
  const data = sampleData("ticket", brand.origin);
  const footer = async (
    ticketReason?: "bought" | "request" | "waitlist",
    edit?: EmailTemplateDraft,
  ) =>
    (await renderEmail("ticket", { ...data, ticketReason }, brand, edit)).html;
  assert.match(await footer(), /Tickets were bought for you at/);
  assert.match(await footer("bought"), /Tickets were bought for you at/);
  const asked = await footer("request");
  assert.match(asked, /You asked for tickets at/);
  assert.ok(!asked.includes("bought for you"));
  assert.match(
    await footer("waitlist"),
    /You joined an event&#x27;s waitlist at|You joined an event's waitlist at/,
  );
  // An admin's edit keeps the template's frame, so its footer too.
  const edited = await footer("request", {
    subject: "{{subject}}",
    preview: "",
    content: doc(paragraph(text("{{body}}"))),
  });
  assert.match(edited, /You asked for tickets at/);
});
