/*
 * The editor's Checks read an email's subject and preview text for values
 * as its blocks are (PRD 155, part E): a misspelt event field there is an
 * error on that field, as publishing or sending refuses it. An email whose
 * subject isn't filled so (an abandoned checkout's) isn't checked.
 */
import {
  accountEmailSlots,
  checkoutEmailSlots,
  defaultEmailDesign,
  emailTreeFromMarkdown,
  eventMessageSlots,
} from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { emailChecks } from "../src/features/email-editor/checks";

const checksOf = (
  subject: string,
  preheader: string,
  slots: Parameters<typeof emailChecks>[0]["slots"],
) =>
  emailChecks({
    tree: emailTreeFromMarkdown("Hi {{first_name}}."),
    subject,
    preheader,
    design: defaultEmailDesign,
    bytes: null,
    needsSubject: true,
    slots,
  }).filter((check) => check.id.startsWith("envelope-"));

describe("the subject's and preview text's checks", () => {
  it("names a misspelt field and focuses its line", () => {
    expect(
      checksOf(
        "Reminder: {{event.titel}}",
        "{{event.start_time}}",
        eventMessageSlots,
      ).map((check) => [check.level, check.field, check.message]),
    ).toEqual([
      [
        "error",
        "subject",
        "The subject: {{event.titel}} isn't one of an event's fields, so it would arrive blank. Did you mean {{event.title}}?",
      ],
      [
        "error",
        "preheader",
        "The preview text: {{event.start_time}} isn't one of an event's fields, so it would arrive blank. Did you mean {{event.starts}}?",
      ],
    ]);
  });

  it("passes the fields an event's email is given, and skips an email that isn't checked so", () => {
    expect(
      checksOf(
        "{{event.title}}: you're in",
        "{{event.when}}",
        accountEmailSlots("event"),
      ),
    ).toEqual([]);
    expect(
      checksOf("Hi {{first_name}} {{nope}}", "", checkoutEmailSlots),
    ).toEqual([]);
  });
});
