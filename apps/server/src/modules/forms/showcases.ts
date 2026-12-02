/*
 * The forms the site template's showcases use (PRD 106): the launch
 * checklist's content upgrade, Was this helpful?, Get started's "What are
 * you building?" and the Try it here sandbox. Each is installed, live,
 * beside the page that uses it, by Install site template, site:reset and
 * the site patch. They have fixed `template_` ids, so a second run finds
 * them; one a person deleted (the audit log's form.deleted) stays deleted,
 * and one whose address another form has is left out. The launch
 * checklist's download is added too, as the template has it, unless the
 * site has one at its address or a person deleted it.
 */
import {
  formDestinationConfigSchema,
  type ShowcaseForm,
  showcaseForms,
  templateDownload,
} from "@repo/contracts";
import {
  and,
  type Database,
  eq,
  inArray,
  or,
  schema,
  type Transaction,
} from "@repo/db";

export type ShowcaseFormsAdded = { id: string; name: string }[];

/**
 * Adds the showcase forms whose pages the site has (or, with `adding`, is
 * about to have) and that aren't there yet; without `apply`, lists them.
 */
export async function installShowcaseForms(
  db: Database | Transaction,
  {
    actorId,
    at = new Date(),
    apply = true,
    adding = [],
  }: {
    actorId: string | null;
    at?: Date;
    apply?: boolean;
    /** Template pages the same run adds, before they're written. */
    adding?: Iterable<string>;
  },
): Promise<ShowcaseFormsAdded> {
  const usedBy = showcaseForms.map((form) => form.usedBy);
  const there = new Set([
    ...adding,
    ...(
      await db
        .select({ slug: schema.pages.slug })
        .from(schema.pages)
        .where(inArray(schema.pages.slug, usedBy))
    ).map((row) => row.slug),
  ]);
  const wanted = showcaseForms.filter((form) => there.has(form.usedBy));
  if (!wanted.length) return [];
  const ids = wanted.map((form) => form.id);
  const taken = await db
    .select({ id: schema.forms.id, slug: schema.forms.slug })
    .from(schema.forms)
    .where(
      or(
        inArray(schema.forms.id, ids),
        inArray(
          schema.forms.slug,
          wanted.map((form) => form.slug),
        ),
      ),
    );
  const deleted = new Set(
    (
      await db
        .selectDistinct({ id: schema.auditLog.targetId })
        .from(schema.auditLog)
        .where(
          and(
            eq(schema.auditLog.action, "form.deleted"),
            inArray(schema.auditLog.targetId, ids),
          ),
        )
    ).map((row) => row.id),
  );
  const missing = wanted.filter(
    (form) =>
      !deleted.has(form.id) &&
      !taken.some((row) => row.id === form.id || row.slug === form.slug),
  );
  if (!apply || !missing.length)
    return missing.map(({ id, name }) => ({ id, name }));

  if (missing.some((form) => needsDownload(form))) await addDownload(db, at);
  const inserted = await db
    .insert(schema.forms)
    .values(
      missing.map((form) => ({
        id: form.id,
        name: form.name,
        slug: form.slug,
        status: "live",
        draft: form.definition,
        published: form.definition,
        screens: {},
        publishedScreens: {},
        createdBy: actorId,
        createdAt: at,
        updatedAt: at,
        publishedAt: at,
      })),
    )
    .onConflictDoNothing()
    .returning({ id: schema.forms.id, name: schema.forms.name });
  const steps = missing.flatMap((form) =>
    inserted.some((row) => row.id === form.id)
      ? form.destinations.map((config, index) => ({
          id: `${form.id}_step_${index + 1}`,
          formId: form.id,
          kind: config.kind,
          config: formDestinationConfigSchema.parse(config),
          createdBy: actorId,
          createdAt: at,
          updatedAt: at,
        }))
      : [],
  );
  if (steps.length)
    await db
      .insert(schema.formDestinations)
      .values(steps)
      .onConflictDoNothing();
  return inserted;
}

const needsDownload = (form: ShowcaseForm) =>
  form.destinations.some(
    (step) => step.kind === "download" && step.slug === templateDownload.slug,
  );

/**
 * The launch checklist in Audience → Downloads, as the template has it,
 * unless the site has a download at its address or a person deleted it.
 */
async function addDownload(db: Database | Transaction, at: Date) {
  const id = "template_download_launch_checklist";
  const [gone] = await db
    .select({ id: schema.auditLog.id })
    .from(schema.auditLog)
    .where(
      and(
        eq(schema.auditLog.action, "download.deleted"),
        eq(schema.auditLog.targetId, id),
      ),
    )
    .limit(1);
  if (gone) return;
  await db
    .insert(schema.downloads)
    .values({ id, ...templateDownload, createdAt: at, updatedAt: at })
    .onConflictDoNothing();
}
