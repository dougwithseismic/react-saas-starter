/*
 * Content fixes (PRD 133): words in the database that a release changes
 * but the site patch can't reach. It replaces a template page nobody
 * edited, but the answers library, the glossary and the showcases' forms
 * are installed once and never replaced, and an overlay a person made
 * isn't the template's at all. Each fix names a row and a field, with the
 * words as they were and the words now, and the site patch writes the new
 * words only where the stored ones are still exactly the old: a person's
 * later edit always wins, and a second run finds nothing to do. The dry
 * run lists each.
 *
 * The answers and the glossary name the product, WithSeismic Starter
 * (PRD 144), where they said "the starter" and then, from PRD 133,
 * "Operator Stack". Their words now are the template's. As they were is
 * the template's with `renamed` undone, and as PRD 133 left them is the
 * template's under the former name (`asFormerName`); a test holds each to
 * its text's hash, and a site at either gets today's. The Get started
 * form's step 2 paragraph and the free-guide overlay are production's own
 * words, typed in the admin, then PRD 133's (`interim`), and the form's
 * ends were the template's before the launch small ones (PRD 136, #282)
 * sent its answers to the code, the demo or an account.
 *
 * Words that said "the starter" until the follow-ups of 2026-12-09: the
 * launch checklist's line in its overlay and its download's description,
 * and the montage clip's description in the library (its four files' alt).
 * The clip's own recording still has to be published again for its new
 * pictures; the description is fixed here so it names the product now.
 */
import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  answerPath,
  demoRoles,
  glossaryTermPath,
  launchChecklistLine,
  montageClip,
  overlayFolder,
  pagePath,
  showcaseFormIds,
  showcaseForms,
  templateAnswers,
  templateDownload,
  templateGlossary,
} from "@repo/contracts";
import { eq, inArray, schema, type Transaction } from "@repo/db";
import { demoMediaId } from "../demo/clips.js";
import { recordVersion } from "./versions.js";

/** An answer's or glossary term's field the template wrote. */
type TextField = "shortAnswer" | "body" | "nextStep.text";

/** An answer's or glossary term's words the template wrote, then renamed. */
export type Released = {
  kind: "answer" | "glossary";
  slug: string;
  field: TextField;
  /** The first 16 hex digits of the sha256 of the words as released. */
  released: string;
  /** The same of the words PRD 133 left, under the former name. */
  formerly: string;
};

type FormEnds = { redirectUrl: string; routes: unknown[] };

export type ContentFix =
  | Released
  | {
      kind: "form-field";
      form: string;
      /** The field's id in the form's steps. */
      field: string;
      label: string;
      was: string;
      /** Words an earlier fix wrote in their place, changed like `was`. */
      interim?: string[];
      now: string;
    }
  | {
      kind: "form-ends";
      form: string;
      label: string;
      was: FormEnds;
      now: FormEnds;
    }
  | {
      kind: "page-text";
      slug: string;
      /** The layer whose `text` it is. */
      node: string;
      label: string;
      was: string;
      /** Words an earlier fix wrote in their place, changed like `was`. */
      interim?: string[];
      now: string;
    }
  | {
      kind: "download-text";
      /** The download's slug. */
      slug: string;
      label: string;
      was: string;
      now: string;
    }
  | {
      kind: "media-alt";
      /** The library files that share the words: a clip's and its companions'. */
      ids: string[];
      /** Where an admin finds them. */
      where: string;
      label: string;
      was: string;
      now: string;
    };

/** Whether a fix is to the template's answers or glossary. */
export const isReleased = (fix: ContentFix): fix is Released =>
  fix.kind === "answer" || fix.kind === "glossary";

/**
 * What PRD 133 renamed in the answers and the glossary, under today's name
 * (PRD 144): now, then as released.
 */
export const renamed: [now: string, was: string][] = [
  ["## The rule WithSeismic Starter uses", "## The rule the starter uses"],
  ["## How WithSeismic Starter decides", "## How the starter decides"],
  ["In WithSeismic Starter", "In the starter"],
  ["WithSeismic Starter's sample plans", "The starter's example plans"],
  [
    "one of WithSeismic Starter's experiment templates",
    "one of the starter's experiment templates",
  ],
  ["WithSeismic Starter's example terms", "The starter's example terms"],
  ["WithSeismic Starter's experiments use", "The starter's experiments use"],
  ["WithSeismic Starter suggests", "The starter suggests"],
  [
    "WithSeismic Starter also receives webhooks",
    "The starter also receives webhooks",
  ],
  ["and WithSeismic Starter turns", "and the starter turns"],
  ["WithSeismic Starter estimates", "the starter estimates"],
  ["WithSeismic Starter ships each", "The starter ships each"],
  ["WithSeismic Starter writes Variant B", "the starter writes Variant B"],
  ["setting WithSeismic Starter up", "setting the starter up"],
];

/** The template's words as the release before PRD 133 wrote them. */
export const asReleased = (text: string) =>
  renamed.reduce((out, [now, was]) => out.replaceAll(now, was), text);

/** The product's name, and the one PRD 133 gave it until PRD 144. */
export const productName = "WithSeismic Starter";
export const formerName = "Operator Stack";

/** The template's words as PRD 133 left them: today's, under the former name. */
export const asFormerName = (text: string) =>
  text.replaceAll(productName, formerName);

/** How a released text is pinned: the first 16 hex digits of its sha256. */
export const releasedHash = (text: string) =>
  createHash("sha256").update(text).digest("hex").slice(0, 16);

const answer = (
  slug: string,
  field: TextField,
  released: string,
  formerly: string,
): Released => ({
  kind: "answer",
  slug,
  field,
  released,
  formerly,
});
const term = (slug: string, released: string, formerly: string): Released => ({
  kind: "glossary",
  slug,
  field: "body",
  released,
  formerly,
});

const getStarted = showcaseForms.find(
  (form) => form.id === showcaseFormIds.getStarted,
);
if (!getStarted) throw new Error("The template has no Get started form");

/** Where Get started's answers went before the launch small ones (PRD 106). */
const formerEnds: FormEnds = {
  redirectUrl: "/features",
  routes: (
    [
      ["saas", "/use-cases/self-serve-onboarding"],
      ["shop", "/features/store"],
      ["course", "/features/courses"],
      ["newsletter", "/features/newsletter"],
      ["clients", "/features/page-editor"],
    ] as const
  ).map(([value, to], index) => ({
    id: `r${index + 1}`,
    when: {
      match: "all",
      conditions: [{ field: "f1", op: "equals", value }],
    },
    to,
  })),
};

export const contentFixes: ContentFix[] = [
  {
    kind: "form-field",
    form: showcaseFormIds.getStarted,
    field: "flymgrm",
    label: `its step 2 paragraph says ${productName}, spelt right`,
    was: "The greate thing about our Starter Kit is that you start with a working business out-of-the-box, with a best practice marketing site, SAAS app, and admin control panel.",
    interim: [
      "The great thing about Operator Stack is that you start with a working business out of the box: a marketing site built on best practice, a SaaS app and an admin control panel.",
    ],
    now: "The great thing about WithSeismic Starter is that you start with a working business out of the box: a marketing site built on best practice, a SaaS app and an admin control panel.",
  },
  {
    kind: "form-ends",
    form: showcaseFormIds.getStarted,
    label: "its answers go to the code, the demo or an account",
    was: formerEnds,
    now: {
      redirectUrl: getStarted.definition.settings.redirectUrl ?? "",
      routes: getStarted.definition.settings.routes ?? [],
    },
  },
  {
    kind: "page-text",
    slug: `${overlayFolder}/free-guide`,
    node: "nc8vBSj_oy",
    label: "its note speaks to visitors",
    was: "Heads up, this is an editable overlay & form that you can edit to your liking, including when to trigger it, and who sees it!",
    interim: [
      "This popup is an Operator Stack overlay. On your own site you choose what it says, when it opens and who sees it.",
    ],
    now: "This popup is a WithSeismic Starter overlay. On your own site you choose what it says, when it opens and who sees it.",
  },
  {
    kind: "page-text",
    slug: `${overlayFolder}/launch-checklist`,
    node: "form-1",
    label: `its line names ${productName}`,
    was: "The checks we run before a product built on the starter goes live: auth, billing, email, analytics, the site and the deploy. Leave your email and we'll send you the link.",
    now: launchChecklistLine,
  },
  {
    kind: "download-text",
    slug: templateDownload.slug,
    label: `its description names ${productName}`,
    was: "The checks we run before a product built on the starter goes live: auth, billing, email, analytics, the site and the deploy.",
    now: templateDownload.description,
  },
  {
    kind: "media-alt",
    ids: demoRoles.map((role) => demoMediaId(montageClip.key, role)),
    where: "Media → Demos",
    label: `the montage clip's description names ${productName}`,
    was: "The starter in quick cuts: its home page, pricing and contact form as a visitor sees them, the home page in the editor, a finished test's results, the affiliate programme and an agent's proposal waiting for approval.",
    now: `${productName} in quick cuts: its home page, pricing and contact form as a visitor sees them, the home page in the editor, a finished test's results, the affiliate programme and an agent's proposal waiting for approval.`,
  },
  answer(
    "how-to-ab-test-a-landing-page",
    "body",
    "3c801cd6f547b88b",
    "2cce325f157b210c",
  ),
  answer(
    "how-long-should-an-ab-test-run",
    "shortAnswer",
    "0a18e6a137c142c0",
    "805d1b1ef6b17538",
  ),
  answer(
    "how-long-should-an-ab-test-run",
    "body",
    "53e0041ecab166c0",
    "aa727eec476e6b9f",
  ),
  answer(
    "what-to-ab-test-first",
    "shortAnswer",
    "dd317c875ab4df86",
    "72df30cf01b32990",
  ),
  answer(
    "what-to-ab-test-first",
    "body",
    "348859b9399ec614",
    "0678103d0c3affe1",
  ),
  answer(
    "what-should-a-saas-pricing-page-show",
    "body",
    "dd9aa6307a846bd1",
    "5baa0530675e4bbc",
  ),
  answer(
    "how-does-an-affiliate-program-pay-out",
    "body",
    "eea786387e86e82d",
    "a3852c6e528914c4",
  ),
  answer(
    "how-to-get-found-by-ai-assistants",
    "nextStep.text",
    "f862ae9d9818190d",
    "abe3c5f03e12a35e",
  ),
  term("ab-test", "df87c51d41fb6d1b", "69c801039c212daf"),
  term("conversion-rate", "01de1a33529dbec5", "77174c729713b58f"),
  term("statistical-significance", "1a5aede11ad523c2", "027769057ceb38b9"),
  term("entitlement", "d556550b53181b84", "68774df1e55c615f"),
  term("single-sign-on", "f6487954f62a4762", "8e39d1425be28013"),
  term("webhook", "80fb3d3130b8fb8f", "e30eb8165e13a37e"),
  term("api-token", "882cb8093d4291f0", "57be7b79d6db9d98"),
  term("audit-log", "ecd404f0488274b4", "21c5b66792ae70a7"),
  term("lead-magnet", "01e782014bbd63df", "ede4a86a07fb6bb3"),
  term("exit-intent", "90b64aaf9e812d91", "9dcba32570f30101"),
  term("free-trial", "dcf831091358f936", "570ae5bef59eb46a"),
  term("affiliate-programme", "45b9334c289c287e", "cfc04676d922be8a"),
  term("refund-window", "5cb64298ec32634b", "3f98b600efa256fb"),
  term("structured-data", "294a5156723f2641", "7efad03e1024475c"),
];

/** A template answer's or term's words now, or null when it has none. */
export function templateText(fix: Released): string | null {
  const row =
    fix.kind === "answer"
      ? templateAnswers.answers.find((item) => item.slug === fix.slug)
      : templateGlossary.terms.find((item) => item.slug === fix.slug);
  if (!row) return null;
  if (fix.field === "nextStep.text") return row.nextStep?.text ?? null;
  if (fix.field === "shortAnswer")
    return "shortAnswer" in row ? row.shortAnswer : null;
  return row.body;
}

/** Each copy's state: to fix, done already, or changed by a person. */
type Copy = "fix" | "done" | "edited";

type Json = Record<string, unknown>;

/** Every wording a fix changes: the first, and what earlier fixes wrote. */
const formerWords = (fix: { was: string; interim?: string[] }): unknown[] => [
  fix.was,
  ...(fix.interim ?? []),
];

/** A form definition with the fix made, and what its copy was. */
function fixForm(
  definition: unknown,
  fix: Extract<ContentFix, { kind: "form-field" | "form-ends" }>,
): { state: Copy; next?: Json } | null {
  if (!definition || typeof definition !== "object") return null;
  const form = definition as Json & {
    steps?: { fields?: Json[] }[];
    settings?: Json;
  };
  if (fix.kind === "form-field") {
    const field = form.steps
      ?.flatMap((step) => step.fields ?? [])
      .find((item) => item.id === fix.field);
    if (!field) return null;
    if (field.label === fix.now) return { state: "done" };
    if (!formerWords(fix).includes(field.label)) return { state: "edited" };
    return {
      state: "fix",
      next: {
        ...form,
        steps: form.steps?.map((step) => ({
          ...step,
          fields: step.fields?.map((item) =>
            item.id === fix.field ? { ...item, label: fix.now } : item,
          ),
        })),
      },
    };
  }
  const settings = form.settings ?? {};
  const ends = { redirectUrl: settings.redirectUrl, routes: settings.routes };
  if (isDeepStrictEqual(ends, fix.now)) return { state: "done" };
  if (!isDeepStrictEqual(ends, fix.was)) return { state: "edited" };
  return {
    state: "fix",
    next: { ...form, settings: { ...settings, ...fix.now } },
  };
}

/** A page's layers with the fix made, and what its copy was. */
function fixLayers(
  content: unknown,
  fix: Extract<ContentFix, { kind: "page-text" }>,
): { state: Copy; next?: Json } | null {
  const nodes = content as Record<string, { props?: Json }> | null;
  const node = nodes?.[fix.node];
  if (!node || typeof node.props?.text !== "string") return null;
  if (node.props.text === fix.now) return { state: "done" };
  if (!formerWords(fix).includes(node.props.text)) return { state: "edited" };
  return {
    state: "fix",
    next: {
      ...nodes,
      [fix.node]: { ...node, props: { ...node.props, text: fix.now } },
    },
  };
}

/** A row with one copy, such as an answer: no draft beside what's live. */
const one = "its only copy";

/** One fix on one site: where, what, and which copies it changes or leaves. */
export type ContentFixResult = {
  label: string;
  where: string;
  /** The copies to fix ("draft", "live", or `one`), or none. */
  fixed: string[];
  /** The copies a person changed, which stay as they are. */
  edited: string[];
};

type NextStep = { label: string; href: string; text: string };

/** A site's answer or glossary term, as the fix reads it. */
async function readReleased(
  tx: Transaction,
  fix: Released,
): Promise<{
  id: string;
  shortAnswer?: string;
  body: string;
  nextStep: NextStep | null;
} | null> {
  if (fix.kind === "answer") {
    const [row] = await tx
      .select({
        id: schema.answers.id,
        shortAnswer: schema.answers.shortAnswer,
        body: schema.answers.body,
        nextStep: schema.answers.nextStep,
      })
      .from(schema.answers)
      .where(eq(schema.answers.slug, fix.slug))
      .for("update");
    return row ?? null;
  }
  const [row] = await tx
    .select({
      id: schema.glossaryTerms.id,
      body: schema.glossaryTerms.body,
      nextStep: schema.glossaryTerms.nextStep,
    })
    .from(schema.glossaryTerms)
    .where(eq(schema.glossaryTerms.slug, fix.slug))
    .for("update");
  return row ?? null;
}

const fieldNames: Record<TextField, string> = {
  shortAnswer: "its short answer",
  body: "its explanation",
  "nextStep.text": "its next step's text",
};

/** Fixes a site's copy of a released answer or term, if it's still as released. */
async function fixReleased(
  tx: Transaction,
  fix: Released,
  { apply, at }: { apply: boolean; at: Date },
): Promise<{ result: ContentFixResult; target?: AuditTarget } | null> {
  const now = templateText(fix);
  const row = now === null ? null : await readReleased(tx, fix);
  if (now === null || !row) return null;
  const stored =
    fix.field === "nextStep.text"
      ? row.nextStep?.text
      : fix.field === "shortAnswer"
        ? row.shortAnswer
        : row.body;
  if (stored === undefined || stored === now) return null;
  const where =
    fix.kind === "answer" ? answerPath(fix.slug) : glossaryTermPath(fix.slug);
  const label = `${fieldNames[fix.field]} says ${productName}`;
  if (stored !== asReleased(now) && stored !== asFormerName(now))
    return { result: { label, where, fixed: [], edited: [one] } };
  const result = { label, where, fixed: [one], edited: [] };
  if (!apply) return { result };
  const set =
    fix.field === "nextStep.text" && row.nextStep
      ? { nextStep: { ...row.nextStep, text: now } }
      : { [fix.field]: now };
  const changes = { ...set, updatedBy: null, updatedAt: at };
  if (fix.kind === "answer")
    await tx
      .update(schema.answers)
      .set(changes)
      .where(eq(schema.answers.id, row.id));
  else
    await tx
      .update(schema.glossaryTerms)
      .set(changes)
      .where(eq(schema.glossaryTerms.id, row.id));
  return {
    result,
    target: {
      action: fix.kind === "answer" ? "answer.updated" : "glossary.updated",
      type: fix.kind === "answer" ? "answer" : "glossary_term",
      id: row.id,
      label: where,
      fields: [fix.field],
    },
  };
}

type AuditTarget = {
  action:
    | "answer.updated"
    | "glossary.updated"
    | "form.updated"
    | "page.updated"
    | "download.updated"
    | "media.updated";
  type: string;
  id: string;
  label: string;
  fields: string[];
};

/**
 * Makes each content fix that's still due on this site, with `apply`;
 * without, lists them. Every row it changes is in the audit log as the
 * site patch, with `details` (the run's template point).
 */
export async function runContentFixes(
  tx: Transaction,
  {
    apply,
    at,
    actor,
    details,
    fixes = contentFixes,
  }: {
    apply: boolean;
    at: Date;
    actor: { actorId: string; actorEmail: string };
    details: Record<string, unknown>;
    fixes?: ContentFix[];
  },
): Promise<ContentFixResult[]> {
  const results: ContentFixResult[] = [];
  const targets: AuditTarget[] = [];
  for (const fix of fixes) {
    if (isReleased(fix)) {
      const made = await fixReleased(tx, fix, { apply, at });
      if (made) results.push(made.result);
      if (made?.target) targets.push(made.target);
      continue;
    }
    if (fix.kind === "form-field" || fix.kind === "form-ends") {
      const [form] = await tx
        .select({
          id: schema.forms.id,
          name: schema.forms.name,
          draft: schema.forms.draft,
          published: schema.forms.published,
        })
        .from(schema.forms)
        .where(eq(schema.forms.id, fix.form))
        .for("update");
      if (!form) continue;
      const draft = fixForm(form.draft, fix);
      const live = fixForm(form.published, fix);
      const result = summed(fix.label, `Forms → ${form.name}`, {
        draft,
        live,
      });
      if (!result) continue;
      results.push(result);
      if (!apply || !result.fixed.length) continue;
      await tx
        .update(schema.forms)
        .set({
          ...(draft?.next ? { draft: draft.next } : {}),
          ...(live?.next ? { published: live.next } : {}),
          updatedAt: at,
        })
        .where(eq(schema.forms.id, form.id));
      targets.push({
        action: "form.updated",
        type: "form",
        id: form.id,
        label: form.name,
        fields: [fix.kind === "form-field" ? fix.field : "routes"],
      });
      continue;
    }
    if (fix.kind === "download-text") {
      const [row] = await tx
        .select({
          id: schema.downloads.id,
          description: schema.downloads.description,
        })
        .from(schema.downloads)
        .where(eq(schema.downloads.slug, fix.slug))
        .for("update");
      if (!row || row.description === fix.now) continue;
      const where = `Audience → Downloads → ${fix.slug}`;
      if (row.description !== fix.was) {
        results.push({ label: fix.label, where, fixed: [], edited: [one] });
        continue;
      }
      results.push({ label: fix.label, where, fixed: [one], edited: [] });
      if (!apply) continue;
      await tx
        .update(schema.downloads)
        .set({ description: fix.now, updatedAt: at })
        .where(eq(schema.downloads.id, row.id));
      targets.push({
        action: "download.updated",
        type: "download",
        id: row.id,
        label: fix.slug,
        fields: ["description"],
      });
      continue;
    }
    if (fix.kind === "media-alt") {
      const files = await tx
        .select({
          id: schema.mediaAssets.id,
          filename: schema.mediaAssets.filename,
          alt: schema.mediaAssets.alt,
        })
        .from(schema.mediaAssets)
        .where(inArray(schema.mediaAssets.id, fix.ids))
        .for("update");
      const due = files.filter((file) => file.alt === fix.was);
      const edited = files.filter(
        (file) => file.alt !== fix.was && file.alt !== fix.now,
      );
      if (!due.length && !edited.length) continue;
      results.push({
        label: fix.label,
        where: fix.where,
        fixed: due.map((file) => file.filename),
        edited: edited.map((file) => file.filename),
      });
      if (!apply || !due.length) continue;
      await tx
        .update(schema.mediaAssets)
        .set({ alt: fix.now, updatedAt: at })
        .where(
          inArray(
            schema.mediaAssets.id,
            due.map((file) => file.id),
          ),
        );
      for (const file of due)
        targets.push({
          action: "media.updated",
          type: "media",
          id: file.id,
          label: file.filename,
          fields: ["alt"],
        });
      continue;
    }
    const [page] = await tx
      .select({
        id: schema.pages.id,
        slug: schema.pages.slug,
        content: schema.pages.content,
        published: schema.pages.published,
        publishedAt: schema.pages.publishedAt,
      })
      .from(schema.pages)
      .where(eq(schema.pages.slug, fix.slug))
      .for("update");
    if (!page) continue;
    const draft = fixLayers(page.content, fix);
    const live = fixLayers(page.published?.content, fix);
    const result = summed(fix.label, pagePath(page.slug), { draft, live });
    if (!result) continue;
    results.push(result);
    if (!apply || !result.fixed.length) continue;
    const published =
      live?.next && page.published
        ? { ...page.published, content: live.next }
        : null;
    // The copy visitors saw stays in the page's history to restore.
    if (published)
      await recordVersion(tx, page, published, { actorId: null, at });
    await tx
      .update(schema.pages)
      .set({
        ...(draft?.next ? { content: draft.next } : {}),
        ...(published ? { published, publishedAt: at } : {}),
        updatedBy: null,
        // An editor open on the old copy is told to reload.
        updatedAt: at,
      })
      .where(eq(schema.pages.id, page.id));
    targets.push({
      action: "page.updated",
      type: "page",
      id: page.id,
      label: pagePath(page.slug),
      fields: [fix.node],
    });
  }
  if (targets.length)
    await tx.insert(schema.auditLog).values(
      targets.map((target) => ({
        id: randomUUID(),
        createdAt: at,
        ...actor,
        action: target.action,
        targetType: target.type,
        targetId: target.id,
        targetLabel: target.label,
        details: { ...details, contentFix: true, fields: target.fields },
      })),
    );
  return results;
}

/** A fix's result over a row's draft and live copies, or null when it has nothing to say. */
function summed(
  label: string,
  where: string,
  copies: Record<"draft" | "live", { state: Copy } | null>,
): ContentFixResult | null {
  const fixed: string[] = [];
  const edited: string[] = [];
  for (const name of ["draft", "live"] as const) {
    const state = copies[name]?.state;
    if (state === "fix") fixed.push(name);
    else if (state === "edited") edited.push(name);
  }
  return fixed.length || edited.length ? { label, where, fixed, edited } : null;
}

/** The report's lines: a summary, then a line a fix it makes or leaves. */
export function describeContentFixes(
  results: ContentFixResult[],
  apply: boolean,
): string {
  const due = results.filter((result) => result.fixed.length);
  const left = results.filter((result) => result.edited.length);
  if (!due.length && !left.length)
    return "Content fixes: none to make. Each is made already or isn't on this site.";
  const copies = (names: string[]) =>
    names[0] === one ? "" : ` (${names.join(" and ")})`;
  const lines = [
    `Content fixes: ${due.length} ${apply ? "made" : "to make"}${left.length ? `, ${left.length} left alone where a person changed the words` : ""}.`,
    ...due.map(
      (result) =>
        `  fix      ${result.where}: ${result.label}${copies(result.fixed)}`,
    ),
    ...left.map(
      (result) =>
        `  leave    ${result.where}: ${result.label}${copies(result.edited)}, as a person changed the words`,
    ),
  ];
  return lines.join("\n");
}
