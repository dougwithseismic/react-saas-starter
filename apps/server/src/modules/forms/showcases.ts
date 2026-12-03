/*
 * The forms the site template's showcases use (PRD 106): the launch
 * checklist's content upgrade, Was this helpful?, Get started's "What are
 * you building?" and the Try it here sandbox. Each is installed, live,
 * beside the page that uses it (at the page's address or, moved, by its
 * id), by Install site template, site:reset and the site patch, each in
 * the audit log as whoever ran it. They have fixed `template_` ids, so a
 * second run finds them. One that can't be added (a person deleted it,
 * another form has its address, or a person deleted the download it
 * sends) holds its page back (showcasePagesHeld): the installs leave that
 * page out, so no showcase shows an empty form. The launch checklist's
 * download is added too, as the template has it, unless the site has one
 * at its address.
 */
import { randomUUID } from "node:crypto";
import {
  formDestinationConfigSchema,
  type ShowcaseForm,
  showcaseForms,
  showcasePages,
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

/** Who the audit log records as adding them. */
export type ShowcaseActor = { actorId: string; actorEmail: string };

const downloadId = "template_download_launch_checklist";

type Plan = { form: ShowcaseForm } & (
  | { state: "there" | "add" }
  | { state: "held"; reason: string }
);

/** For each form: there already, to add, or held back, and why. */
async function plan(
  db: Database | Transaction,
  forms: ShowcaseForm[],
): Promise<Plan[]> {
  if (!forms.length) return [];
  const ids = forms.map((form) => form.id);
  const taken = await db
    .select({ id: schema.forms.id, slug: schema.forms.slug })
    .from(schema.forms)
    .where(
      or(
        inArray(schema.forms.id, ids),
        inArray(
          schema.forms.slug,
          forms.map((form) => form.slug),
        ),
      ),
    );
  const gone = await db
    .selectDistinct({ id: schema.auditLog.targetId })
    .from(schema.auditLog)
    .where(
      or(
        and(
          eq(schema.auditLog.action, "form.deleted"),
          inArray(schema.auditLog.targetId, ids),
        ),
        and(
          eq(schema.auditLog.action, "download.deleted"),
          eq(schema.auditLog.targetId, downloadId),
        ),
      ),
    );
  const deleted = new Set(gone.map((row) => row.id));
  // The checklist's download is there if anything is at its address.
  const download = forms.some(needsDownload)
    ? await db
        .select({ id: schema.downloads.id })
        .from(schema.downloads)
        .where(eq(schema.downloads.slug, templateDownload.slug))
        .limit(1)
    : [];
  return forms.map((form): Plan => {
    if (taken.some((row) => row.id === form.id))
      return { form, state: "there" };
    const held = (reason: string): Plan => ({ form, state: "held", reason });
    if (deleted.has(form.id))
      return held(
        `the audit log shows a person deleted its form, ${form.name}, so it would show an empty form`,
      );
    if (taken.some((row) => row.slug === form.slug))
      return held(
        `another form is at its form's address (${form.slug}), so it would show an empty form`,
      );
    if (needsDownload(form) && !download.length && deleted.has(downloadId))
      return held(
        `a person deleted the download its form sends (${templateDownload.title}), so the form would promise a file that never comes`,
      );
    return { form, state: "add" };
  });
}

/**
 * The template pages whose showcase form can't be added, with why (PRD
 * 106). Install site template, site:reset and the site patch leave these
 * pages out where the site doesn't have them, rather than show an overlay
 * with an empty form. One whose form is there already is never held.
 */
export async function showcasePagesHeld(
  db: Database | Transaction,
): Promise<{ slug: string; reason: string }[]> {
  return (await plan(db, showcaseForms)).flatMap((item) =>
    item.state === "held"
      ? [{ slug: item.form.usedBy, reason: item.reason }]
      : [],
  );
}

/**
 * Adds the showcase forms whose pages the site has (at their address, or
 * moved, by id) or, with `adding`, is about to have, and that aren't there
 * yet nor held back; without `apply`, lists them. Each form, its steps and
 * the download it adds are in the audit log as `actor`, with `details`.
 */
export async function installShowcaseForms(
  db: Database | Transaction,
  {
    actor,
    createdBy = null,
    details = {},
    at = new Date(),
    apply = true,
    adding = [],
  }: {
    actor: ShowcaseActor;
    /** The person who added them, if one did. */
    createdBy?: string | null;
    /** More for the audit log: the patch's template point. */
    details?: Record<string, unknown>;
    at?: Date;
    apply?: boolean;
    /** Template pages the same run adds, before they're written. */
    adding?: Iterable<string>;
  },
): Promise<ShowcaseFormsAdded> {
  const pageIds = new Map(
    showcasePages.flatMap((page) => (page.id ? [[page.slug, page.id]] : [])),
  );
  const usedBy = showcaseForms.map((form) => form.usedBy);
  const ids = usedBy.flatMap((slug) => pageIds.get(slug) ?? []);
  const stored = await db
    .select({ id: schema.pages.id, slug: schema.pages.slug })
    .from(schema.pages)
    .where(
      or(inArray(schema.pages.slug, usedBy), inArray(schema.pages.id, ids)),
    );
  const there = new Set([
    ...adding,
    ...stored.map((row) => row.slug),
    // A page a person moved is still the showcase's, by its id.
    ...usedBy.filter((slug) =>
      stored.some((row) => row.id === pageIds.get(slug)),
    ),
  ]);
  const wanted = showcaseForms.filter((form) => there.has(form.usedBy));
  const missing = (await plan(db, wanted)).flatMap((item) =>
    item.state === "add" ? [item.form] : [],
  );
  if (!apply || !missing.length)
    return missing.map(({ id, name }) => ({ id, name }));

  const entries: (typeof schema.auditLog.$inferInsert)[] = [];
  const note = (
    action: "form.created" | "form.destination_added" | "download.created",
    target: { type: "form" | "download"; id: string; label: string },
    more: Record<string, unknown> = {},
  ) =>
    entries.push({
      id: randomUUID(),
      createdAt: at,
      ...actor,
      action,
      targetType: target.type,
      targetId: target.id,
      targetLabel: target.label,
      details: { showcase: true, ...details, ...more },
    });

  if (missing.some(needsDownload) && (await addDownload(db, at)))
    note("download.created", {
      type: "download",
      id: downloadId,
      label: templateDownload.title,
    });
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
        createdBy,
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
          createdBy,
          createdAt: at,
          updatedAt: at,
        }))
      : [],
  );
  for (const form of inserted)
    note("form.created", { type: "form", id: form.id, label: form.name });
  if (steps.length) {
    const added = await db
      .insert(schema.formDestinations)
      .values(steps)
      .onConflictDoNothing()
      .returning({
        formId: schema.formDestinations.formId,
        kind: schema.formDestinations.kind,
      });
    for (const step of added)
      note(
        "form.destination_added",
        {
          type: "form",
          id: step.formId,
          label: inserted.find((form) => form.id === step.formId)?.name ?? "",
        },
        { kind: step.kind },
      );
  }
  if (entries.length) await db.insert(schema.auditLog).values(entries);
  return inserted;
}

/** Install site template's: as the admin who pressed it. */
export async function installShowcaseFormsFor(
  db: Database | Transaction,
  userId: string,
) {
  const [person] = await db
    .select({ email: schema.user.email })
    .from(schema.user)
    .where(eq(schema.user.id, userId));
  return installShowcaseForms(db, {
    actor: { actorId: userId, actorEmail: person?.email ?? userId },
    createdBy: person ? userId : null,
  });
}

const needsDownload = (form: ShowcaseForm) =>
  form.destinations.some(
    (step) => step.kind === "download" && step.slug === templateDownload.slug,
  );

/**
 * The launch checklist in Audience → Downloads, as the template has it,
 * unless the site has a download at its address. (One a person deleted
 * holds its form back: see plan.) Whether it was added.
 */
async function addDownload(db: Database | Transaction, at: Date) {
  const added = await db
    .insert(schema.downloads)
    .values({
      id: downloadId,
      ...templateDownload,
      createdAt: at,
      updatedAt: at,
    })
    .onConflictDoNothing()
    .returning({ id: schema.downloads.id });
  return added.length > 0;
}
