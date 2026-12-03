/*
 * The site template's sample components (PRD 78, part A2): the Feature card
 * and Stat card the about page's cards are instances of
 * (packages/contracts/src/site-template/components.ts). The site patch,
 * Install site template and site:reset add them, published, as pages are
 * added: a missing one once, and never one an admin deleted.
 *
 * Each has a fixed `sample_` id. For each:
 *
 * - Missing, and never in the audit log: added, published, with its first
 *   version. Missing with an entry (its delete, its purge, or the patch
 *   adding it before) means an admin deleted it, so it stays deleted.
 * - Deleted (its row kept a week, `deleted_at` set): left alone.
 * - The template's still: nothing to do.
 * - Changed by a person (any audit entry of theirs: an edit, a publish, a
 *   restore): left alone, as an edited page is.
 * - Otherwise it's an older template's copy nobody touched: it becomes the
 *   template's, published, with a version, as an untouched page is
 *   replaced.
 *
 * `ready` is the ones live pages can show afterwards. A template page
 * written next to them has its instances of the rest expanded into plain
 * layers (withSampleComponents), so nothing on it hangs on a component the
 * site doesn't have.
 *
 * Call it after locking the pages a caller writes: its rows are locked in
 * the order every write that meets components takes them in (pages by id,
 * then translations, then site_components by id).
 */
import {
  type ComponentData,
  componentLimits,
  freeName,
  publishedCopy,
  sameTree,
  templateComponents,
} from "@repo/contracts";
import {
  and,
  type Database,
  desc,
  eq,
  inArray,
  isNull,
  schema,
  type Transaction,
} from "@repo/db";
import { sitePatchActor, templatePoint } from "../pages/template-patch.js";

const {
  siteComponents: components,
  siteComponentVersions: versions,
  auditLog,
} = schema;

export type SampleComponents = {
  /** Names of the ones it added (or, in a dry run, would add). */
  added: string[];
  /** Names of untouched ones it brought up to the template. */
  updated: string[];
  /** The ones it left alone, and why. */
  kept: { name: string; reason: string }[];
  /** Ids of the sample components live pages can show after the run. */
  ready: Set<string>;
};

/** Who records what it writes in the audit log, and with what details. */
export type SampleAudit = {
  actorId: string;
  actorEmail: string;
  details: Record<string, unknown>;
};

/**
 * Adds the missing sample components and brings untouched ones up to the
 * template; with `apply` false, says what it would do. With `audit`, each
 * add and update is recorded as that actor (the site patch). Install site
 * template's own entry covers what it adds, made by `actorId`, which
 * counts as nobody changing them.
 */
export async function installSampleComponents(
  tx: Database | Transaction,
  {
    apply,
    at = new Date(),
    audit,
    actorId = null,
  }: {
    apply: boolean;
    at?: Date;
    audit?: SampleAudit;
    actorId?: string | null;
  },
): Promise<SampleComponents> {
  const ids = templateComponents.map((component) => component.id);
  const rows = await tx
    .select({
      id: components.id,
      name: components.name,
      draft: components.draft,
      published: components.published,
      deletedAt: components.deletedAt,
    })
    .from(components)
    .where(inArray(components.id, ids))
    .orderBy(components.id)
    .for("update");
  const entries = await tx
    .selectDistinct({ id: auditLog.targetId, actorId: auditLog.actorId })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.targetType, "component"),
        inArray(auditLog.targetId, ids),
      ),
    );
  const seen = new Set(entries.map((entry) => entry.id));
  const touched = new Set(
    entries
      .filter((entry) => entry.actorId !== sitePatchActor.actorId)
      .map((entry) => entry.id),
  );
  const live = await tx
    .select({ id: components.id, name: components.name })
    .from(components)
    .where(isNull(components.deletedAt));
  const names = live.filter((row) => !ids.includes(row.id));
  let room = componentLimits.components - live.length;

  const result: SampleComponents = {
    added: [],
    updated: [],
    kept: [],
    ready: new Set(),
  };
  const notes: (typeof auditLog.$inferInsert)[] = [];
  const note = (
    action: "component.created" | "component.published",
    id: string,
    name: string,
  ) =>
    audit &&
    notes.push({
      id: crypto.randomUUID(),
      createdAt: at,
      actorId: audit.actorId,
      actorEmail: audit.actorEmail,
      action,
      targetType: "component",
      targetId: id,
      targetLabel: name,
      details: { ...audit.details, sample: true },
    });

  for (const sample of templateComponents) {
    const data = sample.data;
    const copy = publishedCopy(data);
    const row = rows.find((each) => each.id === sample.id);
    if (row?.deletedAt || (!row && seen.has(sample.id))) {
      result.kept.push({ name: row?.name ?? sample.name, reason: "deleted" });
      continue;
    }
    if (row) {
      const current =
        sameTree(row.draft, data) &&
        !!row.published &&
        sameTree(row.published, copy);
      if (current || touched.has(sample.id)) {
        if (!current) result.kept.push({ name: row.name, reason: "changed" });
        if (row.published) result.ready.add(sample.id);
        continue;
      }
      result.updated.push(row.name);
      result.ready.add(sample.id);
      if (!apply) continue;
      await tx
        .update(components)
        .set({
          draft: data,
          published: copy,
          publishedAt: at,
          publishedBy: null,
          updatedBy: null,
          // An editor open on the old copy is told to reload.
          updatedAt: at,
        })
        .where(eq(components.id, sample.id));
      await addVersion(tx, sample.id, row.name, copy, at, null);
      note("component.published", sample.id, row.name);
      continue;
    }
    if (room <= 0) {
      result.kept.push({ name: sample.name, reason: "full" });
      continue;
    }
    room -= 1;
    // A component of its name that's the site's own keeps it.
    const name = freeName(sample.name, names);
    names.push({ id: sample.id, name });
    result.added.push(name);
    result.ready.add(sample.id);
    if (!apply) continue;
    const [inserted] = await tx
      .insert(components)
      .values({
        id: sample.id,
        name,
        draft: data,
        published: copy,
        publishedAt: at,
        publishedBy: actorId,
        createdBy: actorId,
        updatedBy: actorId,
        createdAt: at,
        updatedAt: at,
      })
      .onConflictDoNothing({ target: components.id })
      .returning({ id: components.id });
    // Another run added it a moment ago: theirs stands.
    if (!inserted) continue;
    await addVersion(tx, sample.id, name, copy, at, actorId);
    note("component.created", sample.id, name);
  }
  if (notes.length) await tx.insert(auditLog).values(notes);
  return result;
}

/** A publish's version, numbered after the component's newest. */
async function addVersion(
  tx: Database | Transaction,
  id: string,
  name: string,
  snapshot: ComponentData,
  at: Date,
  publishedBy: string | null,
) {
  const [newest] = await tx
    .select({ number: versions.number })
    .from(versions)
    .where(eq(versions.componentId, id))
    .orderBy(desc(versions.number))
    .limit(1);
  await tx.insert(versions).values({
    id: crypto.randomUUID(),
    componentId: id,
    number: (newest?.number ?? 0) + 1,
    name,
    snapshot,
    publishedBy,
    createdAt: at,
  });
}

/**
 * The sample components live pages can show now, without adding any: for a
 * caller that writes template pages but doesn't install them (a store's
 * system pages).
 */
export async function readySampleComponents(
  tx: Database | Transaction,
): Promise<Set<string>> {
  const rows = await tx
    .select({ id: components.id, published: components.published })
    .from(components)
    .where(
      and(
        inArray(
          components.id,
          templateComponents.map((component) => component.id),
        ),
        isNull(components.deletedAt),
      ),
    );
  return new Set(rows.filter((row) => row.published).map((row) => row.id));
}

const reasons: Record<string, string> = {
  deleted: "an admin deleted it",
  changed: "an admin changed it",
  full: `the site has ${componentLimits.components} components, the most it can`,
};

/** The site patch's line about the sample components. */
export function describeSampleComponents(
  result: Pick<SampleComponents, "added" | "updated" | "kept">,
  apply: boolean,
): string {
  const list = (names: string[]) =>
    names.length > 1
      ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
      : (names[0] ?? "");
  const parts: string[] = [];
  if (result.added.length)
    parts.push(
      `${apply ? "added" : "adds"} the sample ${list(result.added)}, published, which the about page's cards are made of`,
    );
  if (result.updated.length)
    parts.push(
      `${apply ? "brought" : "brings"} the sample ${list(result.updated)} up to the template, as nobody had changed ${result.updated.length > 1 ? "them" : "it"}`,
    );
  for (const kept of result.kept)
    parts.push(`left ${kept.name} alone, because ${reasons[kept.reason]}`);
  if (!parts.length) return "Components: the sample components are up to date.";
  const line = parts.join("; ");
  return `Components: ${line[0]?.toUpperCase()}${line.slice(1)}.${result.added.length || result.updated.length ? " Insert → Components in the page editor shows them." : ""}`;
}

/**
 * The site patch's `components` (runSitePatch): with `install`, adds them
 * as the "Site patch" actor and says so in a line; otherwise only reads
 * which the site has.
 */
export async function sitePatchComponents(
  tx: Database | Transaction,
  { apply, at, install }: { apply: boolean; at: Date; install: boolean },
): Promise<{ line?: string; ready: ReadonlySet<string> }> {
  if (!install) return { ready: await readySampleComponents(tx) };
  const result = await installSampleComponents(tx, {
    apply,
    at,
    audit: {
      ...sitePatchActor,
      details: { sitePatch: true, templatePoint },
    },
  });
  return { line: describeSampleComponents(result, apply), ready: result.ready };
}
