/*
 * The demo's sample overlays (PRD 88, part B): three drafts made from their
 * starters, so the read-only demo account has overlays to open in the
 * editor over a page and rules to read in "Who sees it". A newsletter modal
 * with its draft form, a top bar announcement and a slide-in with its draft
 * form. They stay drafts: the live site carries only published overlays,
 * so no visitor ever sees them. Every row has a fixed `sample_` id and a
 * `sample-` address, so a second run inserts nothing.
 */
import {
  type FormDefinition,
  formDestinationConfigSchema,
  type OverlaySettings,
  type OverlayStarter,
  overlayFolder,
  overlayStarterContent,
  overlayStarterDestinations,
  overlayStarterForm,
  overlayStarterSettings,
} from "@repo/contracts";
import { type Database, inArray, or, schema } from "@repo/db";

type PageRow = typeof schema.pages.$inferInsert;
type FormRow = typeof schema.forms.$inferInsert;

export const sampleOverlayIds = {
  newsletter: "sample_overlay_newsletter",
  announcement: "sample_overlay_announcement",
  slideIn: "sample_overlay_slide_in",
} as const;
export const sampleOverlayFormIds = {
  newsletter: "sample_form_newsletter",
  guide: "sample_form_guide",
} as const;

const dayMs = 24 * 60 * 60 * 1000;
const day = (date: Date) => date.toISOString().slice(0, 10);

type Sample = {
  id: string;
  name: string;
  title: string;
  starter: OverlayStarter;
  form?: { id: string; name: string; slug: string };
  /** Its rule and limits, on top of the starter's. */
  settings: (base: OverlaySettings, now: Date) => OverlaySettings;
};

const samples: Sample[] = [
  {
    id: sampleOverlayIds.newsletter,
    name: "sample-newsletter",
    title: "Sample: Newsletter signup",
    starter: "newsletter",
    form: {
      id: sampleOverlayFormIds.newsletter,
      name: "Sample: Newsletter signup",
      slug: "sample-newsletter",
    },
    // Returning visitors heading to leave, or idle for half a minute, who
    // haven't joined; it gives up after three closes.
    settings: (base) => ({
      ...base,
      triggers: { ...base.triggers, exitIntent: true, idle: 30 },
      audience: {
        match: "all",
        conditions: [
          { id: "returning", type: "visits", not: false, min: 2 },
          {
            id: "not-joined",
            type: "form",
            not: true,
            formId: sampleOverlayFormIds.newsletter,
          },
        ],
      },
      frequency: { ...base.frequency, cap: "days", days: 7, closes: 3 },
    }),
  },
  {
    id: sampleOverlayIds.announcement,
    name: "sample-announcement",
    title: "Sample: Launch week bar",
    starter: "top-bar",
    // As the page opens, for a month, to visitors from the newsletter or
    // the launch campaign, on every page but pricing.
    settings: (base, now) => ({
      ...base,
      triggers: { ...base.triggers, load: true, delay: null },
      audience: {
        match: "all",
        conditions: [
          {
            id: "this-month",
            type: "dates",
            not: false,
            from: day(now),
            to: day(new Date(now.getTime() + 30 * dayMs)),
          },
          {
            id: "campaign",
            type: "group",
            match: "any",
            conditions: [
              {
                id: "from-email",
                type: "source",
                not: false,
                values: ["email"],
              },
              {
                id: "launch-tag",
                type: "utm",
                not: false,
                key: "campaign",
                op: "contains",
                value: "launch",
              },
            ],
          },
          {
            id: "not-pricing",
            type: "page",
            not: true,
            op: "is",
            values: ["/pricing"],
          },
        ],
      },
      frequency: { ...base.frequency, cap: "session" },
    }),
  },
  {
    id: sampleOverlayIds.slideIn,
    name: "sample-free-guide",
    title: "Sample: Free guide slide-in",
    starter: "lead-magnet",
    form: {
      id: sampleOverlayFormIds.guide,
      name: "Sample: Free guide",
      slug: "sample-free-guide",
    },
    // Halfway down a page, on a computer or tablet, for half of visitors;
    // two weeks' rest after a close.
    settings: (base) => ({
      ...base,
      triggers: { ...base.triggers, scroll: 50 },
      audience: {
        match: "all",
        conditions: [
          {
            id: "not-phones",
            type: "device",
            not: true,
            values: ["phone"],
          },
          { id: "half", type: "share", not: false, percent: 50 },
        ],
      },
      frequency: { ...base.frequency, closeWait: 14 },
    }),
  },
];

export type SampleOverlaysPlan = {
  pages: PageRow[];
  forms: FormRow[];
  /** Sample ids already stored. */
  existing: string[];
  /** Addresses another page or form already has: those samples are skipped. */
  blocked: string[];
};

/** Builds the sample overlays and their forms, and reads what's stored. */
export async function planSampleOverlays(
  db: Database,
  { now }: { now: Date },
): Promise<SampleOverlaysPlan> {
  const pages: PageRow[] = [];
  const forms: FormRow[] = [];
  for (const sample of samples) {
    const settings = sample.settings(
      overlayStarterSettings(sample.starter),
      now,
    );
    const definition: FormDefinition | null = overlayStarterForm(
      sample.starter,
    );
    if (sample.form && definition)
      forms.push({
        id: sample.form.id,
        name: sample.form.name,
        slug: sample.form.slug,
        status: "draft",
        draft: definition,
        createdBy: null,
        createdAt: now,
        updatedAt: now,
      });
    pages.push({
      id: sample.id,
      slug: `${overlayFolder}/${sample.name}`,
      title: sample.title,
      content: overlayStarterContent(sample.starter, {
        title: sample.title,
        formId: sample.form?.id,
        settings,
      }),
      // A draft: never published, so never carried to visitors.
      published: null,
      publishedAt: null,
      createdAt: now,
      updatedAt: now,
    });
  }
  const pageIds = pages.map((page) => page.id as string);
  const formIds = forms.map((form) => form.id as string);
  const storedPages = await db
    .select({ id: schema.pages.id, slug: schema.pages.slug })
    .from(schema.pages)
    .where(
      or(
        inArray(schema.pages.id, pageIds),
        inArray(
          schema.pages.slug,
          pages.map((page) => page.slug),
        ),
      ),
    );
  const storedForms = await db
    .select({ id: schema.forms.id, slug: schema.forms.slug })
    .from(schema.forms)
    .where(
      or(
        inArray(schema.forms.id, formIds),
        inArray(
          schema.forms.slug,
          forms.map((form) => form.slug),
        ),
      ),
    );
  const stored = [...storedPages, ...storedForms];
  const ours = new Set([...pageIds, ...formIds]);
  return {
    pages,
    forms,
    existing: stored.filter((row) => ours.has(row.id)).map((row) => row.id),
    blocked: stored.filter((row) => !ours.has(row.id)).map((row) => row.slug),
  };
}

export type SampleOverlaysResult = { overlays: number; forms: number };

/**
 * Writes the drafts and their forms; a stored id or a taken address is
 * skipped, so a second run inserts nothing. A sample whose address another
 * page has is left out with its form.
 */
export async function applySampleOverlays(
  db: Pick<Database, "insert">,
  plan: SampleOverlaysPlan,
): Promise<SampleOverlaysResult> {
  const blocked = new Set(plan.blocked);
  const pages = plan.pages.filter((page) => !blocked.has(page.slug));
  const formIds = new Set(
    samples
      .filter((sample) => pages.some((page) => page.id === sample.id))
      .flatMap((sample) => (sample.form ? [sample.form.id] : [])),
  );
  const forms = plan.forms.filter(
    (form) => formIds.has(form.id as string) && !blocked.has(form.slug),
  );
  // Forms first: an overlay's Form block names its form.
  const insertedForms = forms.length
    ? await db
        .insert(schema.forms)
        .values(forms)
        .onConflictDoNothing()
        .returning({ id: schema.forms.id })
    : [];
  // Where their answers go, as the starter makes them: the newsletter's
  // confirmation email, and the guide's download (to be chosen).
  const steps = samples.flatMap((sample) =>
    sample.form && insertedForms.some((form) => form.id === sample.form?.id)
      ? overlayStarterDestinations(sample.starter).map((config, index) => ({
          id: `${sample.form?.id}_step_${index + 1}`,
          formId: sample.form?.id as string,
          kind: config.kind,
          config: formDestinationConfigSchema.parse(config),
        }))
      : [],
  );
  if (steps.length)
    await db
      .insert(schema.formDestinations)
      .values(steps)
      .onConflictDoNothing();
  const insertedPages = pages.length
    ? await db
        .insert(schema.pages)
        .values(pages)
        .onConflictDoNothing()
        .returning({ id: schema.pages.id })
    : [];
  return { overlays: insertedPages.length, forms: insertedForms.length };
}

/** Deletes the sample overlays and their forms (with any answers). */
export async function removeSampleOverlays(db: Pick<Database, "delete">) {
  const overlays = await db
    .delete(schema.pages)
    .where(inArray(schema.pages.id, Object.values(sampleOverlayIds)))
    .returning({ id: schema.pages.id });
  const forms = await db
    .delete(schema.forms)
    .where(inArray(schema.forms.id, Object.values(sampleOverlayFormIds)))
    .returning({ id: schema.forms.id });
  return { overlays: overlays.length, forms: forms.length };
}

/** What a run would write, for the dry run's output. */
export function describeSampleOverlays(plan: SampleOverlaysPlan) {
  return [
    "Overlays, as drafts no visitor sees:",
    ...plan.pages.map(
      (page) =>
        `  ${page.id}: "${page.title}" at /${page.slug}${plan.existing.includes(page.id as string) ? " (stored)" : ""}${plan.blocked.includes(page.slug) ? " (skipped: another page has this address)" : ""}`,
    ),
    ...plan.forms.map(
      (form) =>
        `  ${form.id}: draft form "${form.name}"${plan.existing.includes(form.id as string) ? " (stored)" : ""}${plan.blocked.includes(form.slug) ? " (skipped: another form has this address)" : ""}`,
    ),
  ].join("\n");
}
