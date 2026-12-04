/*
 * The site template's sample components (PRD 78, parts A2 and B3): the
 * Feature card and Stat card the about page's cards are instances of, and
 * the Let's talk section and Page hero most of its pages hold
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
 * - An older template's copy: its draft and its published copy both a
 *   fingerprint on record (template-versions.json `components`), and last
 *   published by one of these runs (its publish is the time of an entry of
 *   theirs), not by a person restoring that copy. It becomes the
 *   template's, published, with a version, as an untouched page is
 *   replaced, so every instance shows the template's copy at once. Unless
 *   a page the run doesn't write holds one (the site's own pages, a
 *   language, a split test, an audience, a saved page template) and the
 *   template's copy drops a prop, a choice, a variant or a layer the older
 *   one had: those instances' overrides would stop applying, so it's left
 *   alone ("used"). site:versions refuses a release whose sample drops one,
 *   so that's for a template that got past it.
 * - Anything else was changed by a person, saved or not, whatever the audit
 *   log says: left alone, as an edited page is.
 *
 * `ready` is the ones a template page may hold instances of: those whose
 * published copy is the template's. A page written next to them has its
 * instances of the rest (missing, deleted, changed by an admin, or kept
 * for the site's own pages, whose props or variants may not fit the page)
 * drawn as the plain layers they'd make (withSampleComponents), so it
 * draws what the template does whatever the site's components hold.
 *
 * Its rows are locked in the order every write that meets components
 * takes them in (pages, then translations, then site_components by id);
 * the site patch and site:reset lock the pages they write first, and
 * Install, which only inserts pages, locks none.
 */
import {
  type ComponentData,
  componentDrops,
  componentLimits,
  freeName,
  pageHasAddress,
  pagePath,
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
  sql,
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
import { componentIdsInTrees } from "./live.js";

const {
  siteComponents: components,
  siteComponentVersions: versions,
  auditLog,
  pages,
  pageTranslations,
  pageRules,
  pageTemplates,
  experiments,
  experimentVariants,
} = schema;

/** Each sample component's fingerprints on record, every template's, by id. */
const recorded =
  (templateVersions as { components?: Record<string, string[]> }).components ??
  {};

/** Why one was left alone or out. */
export type SampleKept =
  /** An admin deleted it. */
  | "deleted"
  /** A person changed it, published: pages draw it as layers. */
  | "changed"
  /** A person has unpublished changes to it; its live copy is the template's. */
  | "draft"
  /** The site has as many components as it can. */
  | "full"
  /** Another component took its name while this ran. */
  | "name"
  /**
   * The template's copy drops something an older one had, and the site's
   * own pages (or others the run doesn't write) hold instances of it.
   */
  | "used";

/** One it left alone or out, and why. */
export type SampleKeptOne = {
  name: string;
  reason: SampleKept;
  /** Where it's used ("used"): addresses, languages, tests, audiences, templates. */
  places?: string[];
  /** What the template's copy drops ("used"), as componentDrops says it. */
  drops?: string[];
};

export type SampleComponents = {
  /** Names of the ones it added (or, in a dry run, would add). */
  added: string[];
  /** Names of older template copies it brought up to the template. */
  updated: string[];
  /**
   * Of those, the ones used where the run doesn't write (with nothing
   * dropped), and where: those show the template's copy now too.
   */
  elsewhere: { name: string; places: string[] }[];
  /** The ones it left alone or out, and why. */
  kept: SampleKeptOne[];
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
 * installed the template; nobody for the site patch). `owned` is the ids
 * of the pages the caller writes as the template's, or that are the
 * template's now: instances anywhere else are the site's own. `known` is
 * each one's fingerprints on record, for tests.
 */
export async function installSampleComponents(
  tx: Database | Transaction,
  {
    apply,
    at = new Date(),
    audit,
    actorId = null,
    owned = new Set(),
    known = recorded,
  }: {
    apply: boolean;
    at?: Date;
    audit: SampleAudit;
    actorId?: string | null;
    owned?: ReadonlySet<string>;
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
      publishedAt: components.publishedAt,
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
  // When each was last published by one of these runs: a later publish
  // (or none recorded) was a person's.
  const runs = await tx
    .select({ id: auditLog.targetId, at: auditLog.createdAt })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.targetType, "component"),
        inArray(auditLog.targetId, ids),
        inArray(auditLog.action, ["component.created", "component.published"]),
        sql`${auditLog.details}->>'sample' = 'true'`,
      ),
    );
  const ours = (id: string, publishedAt: Date | null) =>
    !!publishedAt &&
    runs.some(
      (run) => run.id === id && run.at.getTime() === publishedAt.getTime(),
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
    elsewhere: [],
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
      // An older template's copy, draft and live, put live by one of these
      // runs: nothing of anyone's in it (a person who restored and
      // published that copy chose it, as a page's restore is kept).
      const prints = new Set([
        ...(known[sample.id] ?? []),
        componentFingerprint(data),
        componentFingerprint(copy),
      ]);
      const older =
        !!row.published &&
        prints.has(componentFingerprint(row.draft)) &&
        prints.has(componentFingerprint(row.published)) &&
        ours(sample.id, row.publishedAt);
      if (!older) {
        result.kept.push({
          name: row.name,
          reason: live ? "draft" : "changed",
        });
        if (live) result.ready.add(sample.id);
        continue;
      }
      // Instances the run doesn't write keep their overrides only if the
      // template's copy still has every prop, choice, variant and layer
      // the older one did.
      const places = await usedElsewhere(tx, sample.id, owned);
      if (places.length) {
        const drops = [
          ...new Set([
            ...componentDrops(row.draft as ComponentData, data),
            ...componentDrops(row.published as ComponentData, copy),
          ]),
        ];
        if (drops.length) {
          result.kept.push({ name: row.name, reason: "used", places, drops });
          continue;
        }
        result.elsewhere.push({ name: row.name, places });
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

/** Whether stored JSON names this id, as a cheap first filter (`_` literal). */
const mentions = (column: unknown, id: string) =>
  sql`${column}::text like ${`%${id.replaceAll("_", "\\_")}%`}`;

/**
 * Where a sample component is used other than on the `owned` pages: the
 * site's pages (draft or live, by address, or title for one without), each
 * language of any page, split tests, audiences and saved page templates,
 * as the report names them. One query after another: they share the
 * transaction's connection.
 */
async function usedElsewhere(
  tx: Database | Transaction,
  id: string,
  owned: ReadonlySet<string>,
): Promise<string[]> {
  const holds = (value: unknown) => componentIdsInTrees(value).has(id);
  const where = (slug: string, title: string) =>
    pageHasAddress(slug) ? pagePath(slug) : title;
  const places = new Set<string>();
  const rows = await tx
    .select({
      id: pages.id,
      slug: pages.slug,
      title: pages.title,
      content: pages.content,
      published: pages.published,
    })
    .from(pages)
    .where(
      sql`(${mentions(pages.content, id)} or ${mentions(pages.published, id)})`,
    )
    .orderBy(pages.slug);
  for (const row of rows)
    if (!owned.has(row.id) && holds([row.content, row.published]))
      places.add(where(row.slug, row.title));
  const copies = await tx
    .select({
      slug: pages.slug,
      title: pages.title,
      language: pageTranslations.language,
      content: pageTranslations.content,
      published: pageTranslations.published,
    })
    .from(pageTranslations)
    .innerJoin(pages, eq(pages.id, pageTranslations.pageId))
    .where(
      sql`(${mentions(pageTranslations.content, id)} or ${mentions(pageTranslations.published, id)})`,
    )
    .orderBy(pages.slug, pageTranslations.language);
  for (const copy of copies)
    if (holds([copy.content, copy.published]))
      places.add(`${where(copy.slug, copy.title)} (${copy.language})`);
  const variants = await tx
    .select({
      name: experiments.name,
      content: experimentVariants.content,
      base: experimentVariants.base,
    })
    .from(experimentVariants)
    .innerJoin(experiments, eq(experiments.id, experimentVariants.experimentId))
    .where(
      sql`(${mentions(experimentVariants.content, id)} or ${mentions(experimentVariants.base, id)})`,
    )
    .orderBy(experiments.name);
  for (const variant of variants)
    if (holds([variant.content, variant.base]))
      places.add(`the split test ${variant.name}`);
  const rules = await tx
    .select({
      slug: pages.slug,
      title: pages.title,
      content: pageRules.content,
    })
    .from(pageRules)
    .innerJoin(pages, eq(pages.id, pageRules.pageId))
    .where(mentions(pageRules.content, id))
    .orderBy(pages.slug);
  for (const rule of rules)
    if (holds(rule.content))
      places.add(`an audience's copy of ${where(rule.slug, rule.title)}`);
  const templates = await tx
    .select({ name: pageTemplates.name, content: pageTemplates.content })
    .from(pageTemplates)
    .where(mentions(pageTemplates.content, id))
    .orderBy(pageTemplates.name);
  for (const template of templates)
    if (holds(template.content))
      places.add(`the page template ${template.name}`);
  return [...places];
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

/** "it" or "them". */
const them = (many: boolean) => (many ? "them" : "it");

/** Why one or more were left alone or out, in the report's words. */
const reasons: Record<
  Exclude<SampleKept, "used">,
  (many: boolean) => string
> = {
  deleted: (many) => `an admin deleted ${them(many)}`,
  changed: (many) =>
    `an admin changed ${them(many)}, so the template's pages draw ${them(many)} as plain layers instead`,
  draft: (many) =>
    many
      ? "they have unpublished changes (their live copies are still the template's, so pages keep using them)"
      : "it has unpublished changes (its live copy is still the template's, so pages keep using it)",
  full: (many) =>
    `the site has ${componentLimits.components} components, the most it can, so the template's pages draw ${them(many)} as plain layers`,
  name: (many) =>
    `${many ? "components took their names" : "a component took its name"} while the patch ran, so the template's pages draw ${them(many)} as plain layers`,
};

/** Names in a sentence: "a", "a and b", "a, b and c". */
const list = (names: readonly string[]) =>
  names.length > 1
    ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
    : (names[0] ?? "");

/**
 * The ones left alone or out, in the report's words: those for the same
 * reason in one clause, and each one used on the site's own pages on its own.
 */
function keptClauses(kept: readonly SampleKeptOne[]): string[] {
  const groups: { first: SampleKeptOne; names: string[] }[] = [];
  for (const one of kept) {
    const same =
      one.reason !== "used" &&
      groups.find((group) => group.first.reason === one.reason);
    if (same) same.names.push(one.name);
    else groups.push({ first: one, names: [one.name] });
  }
  return groups.map(({ first, names }) =>
    first.reason === "used"
      ? `left ${first.name} alone, because it's used on your pages (${list(first.places ?? [])}), and the template's copy drops its ${list(first.drops ?? [])}, which their instances may set, so the template's pages draw it as plain layers instead`
      : `left ${list(names)} ${first.reason === "full" || first.reason === "name" ? "out" : "alone"}, because ${reasons[first.reason](names.length > 1)}`,
  );
}

/** The site patch's line about the sample components. */
export function describeSampleComponents(
  result: Pick<SampleComponents, "added" | "updated" | "kept"> &
    Partial<Pick<SampleComponents, "elsewhere">>,
  apply: boolean,
): string {
  const parts: string[] = [];
  if (result.added.length)
    parts.push(
      `${apply ? "added" : "adds"} the sample ${list(result.added)}, published, which the template's pages use`,
    );
  if (result.updated.length)
    parts.push(
      `${apply ? "brought" : "brings"} the sample ${list(result.updated)} up to the template, as ${result.updated.length > 1 ? "they were" : "it was"} an older template's copy`,
    );
  for (const used of result.elsewhere ?? [])
    parts.push(
      `${used.name} ${apply ? "now shows" : "will show"} the template's copy on ${list(used.places)} too (it keeps every prop, variant and layer they may set)`,
    );
  parts.push(...keptClauses(result.kept));
  if (!parts.length) return "Components: the sample components are up to date.";
  const line = parts.join("; ");
  return `Components: ${line[0]?.toUpperCase()}${line.slice(1)}.${result.added.length || result.updated.length ? " Insert → Components in the page editor shows them." : ""}`;
}

/**
 * The site patch's `components` (runSitePatch): with `install`, adds them
 * as the "Site patch" actor and says so in a line; otherwise only reads
 * which the site has. `owned` is the template pages the patch replaces or
 * finds the template's; `known`, the fingerprints on record, for tests.
 */
export async function sitePatchComponents(
  tx: Database | Transaction,
  {
    apply,
    at,
    install,
    owned,
    known,
  }: {
    apply: boolean;
    at: Date;
    install: boolean;
    owned?: ReadonlySet<string>;
    known?: Record<string, readonly string[]>;
  },
): Promise<{ line?: string; ready: ReadonlySet<string> }> {
  if (!install) return { ready: await readySampleComponents(tx) };
  const result = await installSampleComponents(tx, {
    apply,
    at,
    owned,
    known,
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
