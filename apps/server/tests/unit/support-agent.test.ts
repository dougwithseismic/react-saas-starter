import assert from "node:assert/strict";
import test from "node:test";
import {
  asksForPerson,
  supportAgentPrompt,
  supportAgentSettingsInputSchema,
  supportReplyToolInputSchema,
} from "@repo/contracts";
import {
  answerFrom,
  cleanReply,
  questionFrom,
  scrubber,
  shortAnswerFrom,
  withoutIntro,
} from "../../src/modules/support/answer-from.js";

/*
 * Your agent answers support (PRD 142), the parts without a database: what
 * counts as asking for a person, and how a resolved conversation becomes
 * a draft answer with nobody's name, email or number left in it.
 */

test("a customer asks for a person in their own words", () => {
  for (const text of [
    "Can I talk to a person please?",
    "I want to speak with a real human",
    "let me chat to someone",
    "Get through to a member of staff",
    "is there an actual person there",
    "human please",
    "Not the bot, thanks",
    "STOP THE AI",
    "can I speak to your team member",
  ])
    assert.equal(asksForPerson(text), true, text);
  for (const text of [
    "How do I reset my password?",
    "The person on my team can't sign in",
    "Talk me through the import",
    "Is the API rate limited per human user?",
    // Handing over can't be undone, so ordinary questions don't.
    "Can I add one more person, please?",
    "Is it not AI-powered?",
    "Where's the live people count?",
    "Do I need to talk to people in my team first?",
    "",
  ])
    assert.equal(asksForPerson(text), false, text);
});

test("the agent's settings take a name and one of three modes", () => {
  assert.deepEqual(
    supportAgentSettingsInputSchema.parse({ mode: "approval", name: "  Ada " }),
    { mode: "approval", name: "Ada" },
  );
  assert.equal(
    supportAgentSettingsInputSchema.safeParse({ mode: "on", name: "   " })
      .success,
    false,
  );
  assert.equal(
    supportAgentSettingsInputSchema.safeParse({ mode: "auto", name: "Ada" })
      .success,
    false,
  );
  assert.equal(
    supportAgentSettingsInputSchema.safeParse({
      mode: "on",
      name: "Ada",
      extra: true,
    }).success,
    false,
  );
  // A reply needs words and a real conversation id.
  assert.equal(
    supportReplyToolInputSchema.safeParse({
      conversation: crypto.randomUUID(),
      body: "  ",
    }).success,
    false,
  );
  assert.equal(
    supportReplyToolInputSchema.safeParse({ conversation: "x", body: "Hi" })
      .success,
    false,
  );
});

test("the prompt names the agent and the tools it uses", () => {
  const prompt = supportAgentPrompt("Ada, the assistant");
  assert.ok(prompt.includes('"Ada, the assistant"'));
  for (const tool of [
    "list_support_conversations",
    "read_support_conversation",
    "search_help",
    "draft_support_reply",
    "send_support_reply",
    "draft_answer_from_conversation",
  ])
    assert.ok(prompt.includes(tool), tool);
  assert.match(prompt, /internal/);
});

test("names, emails and phone numbers come out", () => {
  const scrub = scrubber(["Nia Okafor", "Ben Carter", null, "", "x"]);
  assert.equal(
    scrub("Thanks NIA OKAFOR, nia okafor and Nia, from Ben."),
    "Thanks [name], [name] and [name], from [name].",
  );
  assert.equal(
    scrub("Write to nia.okafor@example.co.uk or call +44 (0)20 7946 0958."),
    "Write to [email] or call [phone].",
  );
  // Dates, prices and words that merely contain a name stay.
  assert.equal(
    scrub("On 2026-12-08 it's $1,299. Benefits and Niagara stay."),
    "On 2026-12-08 it's $1,299. Benefits and Niagara stay.",
  );
  // Names in other scripts are whole words too.
  assert.equal(
    scrubber(["Zoë Ångström"])("zoë ångström wrote"),
    "[name] wrote",
  );
  // A name with regex characters is taken literally.
  assert.equal(scrubber(["J.R. (Bob)"])("Hi J.R. (Bob)!"), "Hi [name]!");
  // A part in any case, unless it's an everyday word too.
  assert.equal(
    scrubber(["Nia Okafor", "Will Price"])(
      "I've emailed nia. You will see the price. Will Price, WILL and Price.",
    ),
    "I've emailed [name]. You will see the price. [name], [name] and [name].",
  );
  // A name nobody had on file, given in the message.
  assert.equal(
    scrubber([])("hi, my name is jonathan and My name's Zoë-Ann."),
    "hi, my name is [name] and My name's [name].",
  );
  // Emails spelled out go too.
  assert.equal(
    scrubber([])(
      "Write to nia at acme dot io or ben [at] acme [dot] co [dot] uk.",
    ),
    "Write to [email] or [email].",
  );
  // An account named like a role isn't a name: "Admin → Billing" stays.
  assert.equal(
    scrubber(["Admin", "Support Team", "Ada Admin"])(
      "Ada: open Admin → Billing, or ask the support team.",
    ),
    "[name]: open Admin → Billing, or ask the support team.",
  );
});

test("a customer's introduction loses the name, not the words around it", () => {
  assert.equal(
    withoutIntro("i'm jonathan and I can't sign in"),
    "i'm [name] and I can't sign in",
  );
  assert.equal(
    withoutIntro("Hi, this is Nia from Acme. I'm Nia, by the way."),
    "Hi, this is [name] from Acme. I'm [name], by the way.",
  );
  // Not names: how they feel, or what they're doing.
  for (const text of [
    "I'm sorry, it broke again.",
    "I'm stuck.",
    "I'm trying to export",
    "I'm new here",
  ])
    assert.equal(withoutIntro(text), text);
});

test("a reply loses its greeting and sign-off", () => {
  assert.equal(
    cleanReply(
      "Hi [name],\n\nThanks for getting in touch! You can pay yearly from Billing.\n\nThanks,\n[name]",
    ),
    "You can pay yearly from Billing.",
  );
  assert.equal(
    cleanReply("Hello there! open Settings → Billing."),
    "Open Settings → Billing.",
  );
  assert.equal(
    cleanReply("Good morning [name]. It's on the Pro plan.\n— [name]"),
    "It's on the Pro plan.",
  );
  // A reply that starts with "Hi" as a word of its own keeps it.
  assert.equal(
    cleanReply("Highlights are under Reports."),
    "Highlights are under Reports.",
  );
});

test("the question is the first thing asked", () => {
  assert.equal(
    questionFrom("Hi there, I'm on the team plan. Can I pay yearly? Thanks"),
    "Can I pay yearly?",
  );
  assert.equal(questionFrom("Hello!"), "");
  assert.equal(
    questionFrom("My invoice shows the wrong address"),
    "My invoice shows the wrong address",
  );
  const long = shortAnswerFrom(
    `${"One two three four five six seven eight nine ten. ".repeat(8)}`,
  );
  assert.ok(long.split(/\s+/).length <= 60);
  assert.ok(long.length > 0);
});

test("a conversation becomes an answer with nobody in it", () => {
  const made = answerFrom({
    asked: [
      "Hello!",
      "Hi, I'm Nia Okafor (nia@example.com). Can I move my plan to yearly billing?",
    ],
    replies: [
      "Hi Nia,\n\nYes: open Billing and pick Yearly. Ben on our team can help on +1 415 555 0134.\n\nCheers,\nBen",
      "Nia, it's done.",
    ],
    names: ["Nia Okafor", "Ben Carter"],
  });
  assert.equal(made.question, "Can I move my plan to yearly billing?");
  const all = JSON.stringify(made);
  for (const word of ["Nia", "Okafor", "Ben", "nia@example.com", "555"])
    assert.ok(!all.includes(word), `${word} is gone: ${all}`);
  assert.match(made.body, /open Billing and pick Yearly/);
  assert.match(made.shortAnswer, /^Yes: open Billing/);

  // What an agent writes itself is cleaned the same way.
  const written = answerFrom({
    asked: ["How?"],
    replies: ["Like this."],
    names: ["Nia Okafor"],
    overrides: {
      question: "How does Nia pay yearly?",
      shortAnswer: "Email nia@example.com",
      body: "Ask Nia Okafor.",
    },
  });
  assert.deepEqual(written, {
    question: "How does [name] pay yearly?",
    shortAnswer: "Email [email]",
    body: "Ask [name].",
  });
});
