/*
 * A resolved support conversation as a draft answer (PRD 142): the
 * customer's question and the team's replies, with the names, emails and
 * phone numbers taken out, for an admin to edit and publish in Answers.
 * Pure, so its rules are tested on their own.
 */
import { answerLimits } from "@repo/contracts";
import { clip } from "../seo/og.js";

const letter = "[\\p{L}\\p{N}]";
const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const email = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;
// "nia at acme dot io", "nia [at] acme [dot] io": an email spelled out.
const spelledEmail =
  /[\p{L}\p{N}._%+-]+\s*(?:\[at\]|\(at\)|\sat\s)\s*[\p{L}\p{N}-]+(?:\s*(?:\[dot\]|\(dot\)|\sdot\s)\s*[\p{L}\p{N}-]+)+/giu;
// A run of digits, spaces and phone punctuation: a phone number when it
// has 9 digits or more, so dates and prices stay.
const phoneish = /\+?\d[\d\s().-]{6,}\d/g;

// Names that are everyday words too, so "you will" and "the price" stay:
// these are only taken out as names are written (Will, WILL).
const everyday = new Set(
  (
    "will may june april august bill mark rose grace hope joy faith max sky " +
    "summer autumn dawn ray art pat sue rob don guy jack frank chase drew " +
    "rich sandy penny ruby amber iris holly ivy jade pearl ginger cliff dale " +
    "glen hunter mason miles reed wade young king brown green white black " +
    "gray grey long page bell ward hall love star case price stone wood lane " +
    "hill park little short best day field banks bond cash major bishop baker " +
    "cook carter cooper fisher porter turner walker rice sunny lucky angel " +
    "honey crystal destiny unity"
  ).split(" "),
);
// Words an account's name may be that aren't names ("Admin", "Support
// team"): left alone, or "Admin → Billing" would lose its "Admin".
const notNames = new Set(
  (
    "admin administrator user owner team support test tester member editor " +
    "viewer customer staff manager help helpdesk sales info demo account " +
    "the and of"
  ).split(" "),
);
// "My name is Jonathan": a name nobody had on file.
const sayName = /\b(my name is|my name's|name's)\s+\p{L}[\p{L}'-]*/giu;
// "I'm Jonathan, ...", "i'm jonathan and ...", "this is Nia from Acme": a
// customer giving their name, ahead of a comma, full stop, "and", "from"
// or "here". Customers' messages only: a reply's "I'm sorry," stays.
const introName =
  /\b((?:i'm|i’m|i am|this is)\s+)(\p{L}[\p{L}'’-]*)(?=\s*(?:[,.!]|$)|\s+(?:and|from|here)\b)/giu;
const notIntros = new Set(
  (
    "sorry new stuck confused back fine good ok okay sure not so also just " +
    "still done ready lost afraid glad happy interested curious wondering " +
    "trying looking using getting having here there in on out away busy " +
    "aware unsure"
  ).split(" "),
);

/** A customer's message with the name they gave as an introduction out. */
export function withoutIntro(text: string) {
  return text.replace(introName, (match, lead: string, name: string) =>
    notIntros.has(name.toLowerCase()) ? match : `${lead}[name]`,
  );
}

/**
 * Takes out who's who: each full name in any case, each part of one in
 * any case too (everyday words only as names are written: as given,
 * capitalised or in capitals; "Admin" and the like not at all), a name
 * given with "my name is", emails, spelled out too, and phone numbers.
 */
export function scrubber(names: readonly (string | null | undefined)[]) {
  const full = new Set<string>();
  const parts = new Set<string>();
  for (const name of names) {
    const trimmed = name?.trim();
    if (
      !trimmed ||
      trimmed.length < 2 ||
      trimmed
        .toLowerCase()
        .split(/\s+/)
        .every((word) => notNames.has(word))
    )
      continue;
    full.add(trimmed);
    for (const part of trimmed.split(/\s+/))
      if (
        part.length >= 2 &&
        /^\p{L}/u.test(part) &&
        !notNames.has(part.toLowerCase())
      )
        parts.add(part);
  }
  const byLength = (a: string, b: string) => b.length - a.length;
  const whole = (source: string, flags: string) =>
    new RegExp(`(?<!${letter})${source}(?!${letter})`, flags);
  const patterns = [
    ...[...full]
      .sort(byLength)
      .map((name) => whole(literal(name).replace(/\s+/g, "\\s+"), "giu")),
    ...[...parts].sort(byLength).flatMap((part) => {
      if (part.length >= 3 && !everyday.has(part.toLowerCase()))
        return [whole(literal(part), "giu")];
      const capital = part.charAt(0).toUpperCase() + part.slice(1);
      return [...new Set([part, capital, part.toUpperCase()])].map((form) =>
        whole(literal(form), "gu"),
      );
    }),
  ];
  return (text: string) => {
    let out = text
      .replace(sayName, (_match, said: string) => `${said} [name]`)
      .replace(email, "[email]")
      .replace(spelledEmail, "[email]")
      .replace(phoneish, (match) =>
        (match.match(/\d/g)?.length ?? 0) >= 9 ? "[phone]" : match,
      );
    for (const pattern of patterns) out = out.replace(pattern, "[name]");
    return out;
  };
}

// "Hi Nia,", "Hello there!", "Good morning [name]." at the start, and a
// name left after one ("Hi there, [name]!").
const greetingWords =
  /^\s*(?:hi|hello|hey|hiya|dear|good (?:morning|afternoon|evening))\b(?:[\s,]+(?:[\p{L}'-]+|\[name\])){0,3}?\s*(?:[,.!?:]+|\n|$)\s*/iu;
const withoutGreeting = (text: string) =>
  text.replace(greetingWords, "").replace(/^\s*\[name\][,.!:]*\s*/, "");
const thanksForWriting =
  /^\s*thanks? (?:you )?for (?:writing|getting in touch|reaching out|your (?:message|patience|question))[^\n.!]*[.!]+\s*/i;
// "Thanks,\n[name]" or "— [name]" at the end.
const signOff =
  /\n+\s*(?:(?:thanks|thank you|cheers|best|regards|best regards|kind regards|best wishes|all the best)[,.!]?\s*)?(?:[-—–]\s*)?(?:\[name\]\s*)?$/i;

const capitalise = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);

/** A reply without its "Hi Nia," and its "Thanks, Ben". */
export function cleanReply(text: string) {
  const out = withoutGreeting(text)
    .replace(thanksForWriting, "")
    .replace(signOff, "")
    .trim();
  return capitalise(out);
}

/** The first question asked, or the first sentence; "" for a hello. */
export function questionFrom(text: string) {
  const clean = withoutGreeting(text).trim();
  const sentences = clean.match(/[^.!?\n]+[.!?]*/g) ?? [];
  const asked =
    sentences.find((sentence) => sentence.trim().endsWith("?")) ??
    sentences[0] ??
    "";
  return capitalise(clip(asked.trim(), answerLimits.question));
}

/** The first reply's opening sentences, up to about 60 words. */
export function shortAnswerFrom(text: string) {
  const sentences = text.match(/[^.!?\n]+[.!?]*/g) ?? [text];
  let out = "";
  for (const sentence of sentences) {
    const next = `${out} ${sentence.trim()}`.trim();
    if (out && next.split(/\s+/).length > 60) break;
    out = next;
  }
  return clip(out, answerLimits.shortAnswer);
}

/**
 * The draft answer's question, short answer and body, from the customer's
 * messages and the team's replies (oldest first), with `names`, emails
 * and phone numbers taken out of everything, an agent's overrides too.
 */
export function answerFrom({
  asked,
  replies,
  names,
  overrides = {},
}: {
  asked: readonly string[];
  replies: readonly string[];
  names: readonly (string | null | undefined)[];
  overrides?: { question?: string; shortAnswer?: string; body?: string };
}) {
  const scrub = scrubber(names);
  const cleaned = replies
    .map((reply) => cleanReply(scrub(reply)))
    .filter((reply) => reply.length > 0);
  // The first message that asks something, or the first that says more
  // than hello.
  const questions = asked.map((text) =>
    questionFrom(scrub(withoutIntro(text))),
  );
  const question =
    overrides.question !== undefined
      ? scrub(overrides.question)
      : (questions.find((each) => each.endsWith("?")) ??
        questions.find((each) => each.length > 0) ??
        "");
  const shortAnswer = scrub(
    overrides.shortAnswer ?? shortAnswerFrom(cleaned[0] ?? ""),
  );
  const body = scrub(overrides.body ?? cleaned.join("\n\n"));
  return {
    question: clip(question, answerLimits.question),
    shortAnswer: clip(shortAnswer, answerLimits.shortAnswer),
    body: body.slice(0, answerLimits.body),
  };
}
