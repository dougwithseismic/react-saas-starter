/*
 * The site template's sample components (PRD 78, part A2): the Feature card
 * and Stat card the about page's cards are instances of
 * (packages/contracts/src/site-template/components.ts). The site patch,
 * Install site template, site:reset and the demo stage add them, published,
 * as pages are added: a missing one once, and never one an admin deleted.
 *
 * Each has a fixed `sample_` id. For each:
 *
 * - Missing, and never in the audit log: added, published, with its first
 *   version, and recorded in the audit log in the same transaction. Missing
 *   with an entry (that add, its delete or its purge) means an admin
 *   deleted it, so it stays deleted.
 * - Deleted (its row kept a week, `deleted_at` set): left alone.
 * - The template's still: nothing to do.
 * - An older template's copy, its draft and its published copy both a
 *   fingerprint on record (template-versions.json `components`): it becomes
 *   the template's, published, with a version, as an untouched page is
 *   replaced.
 * - Anything else was changed by a person, saved or not, whatever the audit
 *   log says: left alone, as an edited page is.
 *
 * `ready` is the ones a template page may hold instances of: those whose
 * published copy is the template's. A page written next to them has its
 * instances of the rest (missing, deleted, or changed by an admin, whose
 * props or variants may no longer fit the page) drawn as the plain layers
 * they'd make (withSampleComponents), so it shows the template's cards
 * whatever the site's components hold.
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
import {
  componentFingerprint,
  sitePatchActor,
  templatePoint,
} from "../pages/template-patch.js";
import templateVersions from "../pages/template-versions.json" with {
  type: "json",
};

const {
  siteComponents: components,
  siteComponentVersions: versions,
  auditLog,
} = schema;

/** Each sample component's fingerprints on record, every template's, by id. */
const recorded =
  (templateVersions as { components?: Record<string, string[]> }).components ??
  {};

/** Why one was left alone or out. */
export type SampleKept =
  /** An admin deleted it. */
  | "deleted"
  /** A person changed it, published: pages draw its cards as layers. */
  | "changed"
  /** A person has unpublished changes to it; its live copy is the template's. */
  | "draft"
  /** The site has as many components as it can. */
  | "full"
  /** Another component took its name while this ran. */
  | "name";

export type SampleComponents = {
  /** Names of the ones it added (or, in a dry run, would add). */
  added: string[];
  /** Names of older template copies it brought up to the template. */
  updated: string[];
  /** The ones it left alone or out, and why. */
  kept: { name: string; reason: SampleKept }[];
  /** Ids of the ones template pages may hold instances of after the run. */
  ready: Set<string>;
};

/** Who records what it writes in the audit log, and with what details. */
export type SampleAudit = {
  actorId: string;
  actorEmail: string;
  details: Record<string, unknown>;
};

/**
 * Adds the missing sample components and brings older template copies up
 * to the template; with `apply` false, says what it would do. Each add and
 * update is recorded in the audit log as `audit`'s actor, in the
 * transaction, and the rows and versions name `actorId` (the admin who
 * installed the template; nobody for the site patch). `known` is each
 * one's fingerprints on record, for tests.
 */
export async function installSampleComponents(
  tx: Database | Transaction,
  {
    apply,
    at = new Date(),
    audit,
    actorId = null,
    known = recorded,
  }: {
    apply: boolean;
    at?: Date;
    audit: SampleAudit;
    actorId?: string | null;
    known?: Record<string, readonly string[]>;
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
    .selectDistinct({ id: auditLog.targetId })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.targetType, "component"),
        inArray(auditLog.targetId, ids),
      ),
    );
  const seen = new Set(entries.map((entry) => entry.id));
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
      const live = !!row.published && sameTree(row.published, copy);
      if (live && sameTree(row.draft, data)) {
        result.ready.add(sample.id);
        continue;
      }
      // An older template's copy, draft and live: nothing of anyone's in it.
      const prints = new Set([
        ...(known[sample.id] ?? []),
        componentFingerprint(data),
        componentFingerprint(copy),
      ]);
      const older =
        !!row.published &&
        prints.has(componentFingerprint(row.draft)) &&
        prints.has(componentFingerprint(row.published));
      if (!older) {
        result.kept.push({
          name: row.name,
          reason: live ? "draft" : "changed",
        });
        if (live) result.ready.add(sample.id);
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
          publishedBy: actorId,
          updatedBy: actorId,
          // An editor open on the old copy is told to reload.
          updatedAt: at,
        })
        .where(eq(components.id, sample.id));
      await addVersion(tx, sample.id, row.name, copy, at, actorId);
      note("component.published", sample.id, row.name);
      continue;
    }
    if (room <= 0) {
      result.kept.push({ name: sample.name, reason: "full" });
      continue;
    }
    // A component of its name that's the site's own keeps it.
    const name = freeName(sample.name, names);
    if (!apply) {
      room -= 1;
      names.push({ id: sample.id, name });
      result.added.push(name);
      result.ready.add(sample.id);
      continue;
    }
    // No target: a name an admin took since the names were read (the name
    // index) is skipped too, rather than undoing everything else the run
    // did.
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
      .onConflictDoNothing()
      .returning({ id: components.id });
    if (!inserted) {
      const [theirs] = await tx
        .select({
          published: components.published,
          deletedAt: components.deletedAt,
        })
        .from(components)
        .where(eq(components.id, sample.id));
      // Another run added it a moment ago: theirs stands.
      if (theirs) {
        if (!theirs.deletedAt && sameTree(theirs.published, copy))
          result.ready.add(sample.id);
      } else result.kept.push({ name, reason: "name" });
      continue;
    }
    room -= 1;
    names.push({ id: sample.id, name });
    result.added.push(name);
    result.ready.add(sample.id);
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
 * The sample components template pages may hold instances of now, without
 * adding any: those whose published copy is the template's. For a caller
 * that writes template pages but doesn't install the samples (a store's
 * system pages, the site patch with `--skip sample-components`).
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
  return new Set(
    rows
      .filter((row) => {
        const sample = templateComponents.find((each) => each.id === row.id);
        return (
          !!sample &&
          !!row.published &&
          sameTree(row.published, publishedCopy(sample.data))
        );
      })
      .map((row) => row.id),
  );
}

const reasons: Record<SampleKept, string> = {
  deleted: "an admin deleted it",
  changed:
    "an admin changed it, so the template's pages draw its cards as plain layers instead",
  draft:
    "it has unpublished changes (its live copy is still the template's, so pages keep using it)",
  full: `the site has ${componentLimits.components} components, the most it can, so the template's pages draw its cards as plain layers`,
  name: "a component took its name while the patch ran, so the template's pages draw its cards as plain layers",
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
      `${apply ? "brought" : "brings"} the sample ${list(result.updated)} up to the template, as ${result.updated.length > 1 ? "they were" : "it was"} an older template's copy`,
    );
  for (const kept of result.kept)
    parts.push(
      `left ${kept.name} ${kept.reason === "full" || kept.reason === "name" ? "out" : "alone"}, because ${reasons[kept.reason]}`,
    );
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

/**
 * The site patch's `components` with `--skip sample-components`: none
 * added, and template pages hold instances only of the ones already there.
 */
export async function skippedSampleComponents(
  tx: Database | Transaction,
): Promise<{ line: string; ready: ReadonlySet<string> }> {
  return {
    line: "Components: sample components left out, as --skip sample-components asks.",
    ready: await readySampleComponents(tx),
  };
}
