/*
 * Glossary import and export (PRD 96, part B). A file (a CSV, or a Framer
 * or Webflow CMS export) is read by the shared parser, then planned against
 * the glossary: each row adds a term, updates one, leaves one as it is, or
 * is skipped with its reason. Preview plans and writes nothing; apply plans
 * again inside one transaction and carries the plan out with the editor's
 * own rules for names and topics, so running the same file twice changes
 * nothing the second time. Nothing here logs a row.
 *
 * Matching: by the file's slug first, then by the row's name against every
 * term's name and aliases. An update changes only what the file says (a
 * blank cell leaves a field alone), keeps the term's address and status,
 * and a live term must still have what publishing needs.
 */
import { randomUUID } from "node:crypto";
import {
  byTermName,
  type GlossaryImportCounts,
  type GlossaryImportInput,
  type GlossaryImportResult,
  type GlossaryImportResultRow,
  type GlossaryImportRow,
  type GlossaryImportSource,
  glossaryCsv,
  glossaryImportOrigin,
  glossaryLimits,
  glossaryPublishIssues,
  glossaryTermPath,
  listedImportRows,
  parseGlossaryFile,
  slugFrom,
  termClashMessage,
  termKey,
} from "@repo/contracts";
import { asc, type Database, eq, schema } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type {
  Glossary,
  GlossaryTransaction,
  GlossaryWriteRules,
} from "./service.js";

const {
  glossaryTerms,
  glossaryNames,
  glossaryTermTopics,
  glossaryRedirects,
  topics,
} = schema;

type Reader = Pick<Database, "select"> | Pick<GlossaryTransaction, "select">;

type Term = {
  id: string;
  slug: string;
  name: string;
  aliases: string[];
  shortDefinition: string;
  body: string;
  status: string;
  topics: { slug: string; name: string }[];
};

type State = {
  terms: Term[];
  names: { key: string; termId: string }[];
  redirects: string[];
};

type Write =
  | {
      kind: "create";
      id: string;
      row: GlossaryImportRow;
      aliases: string[];
      live: boolean;
    }
  | {
      kind: "update";
      id: string;
      set: Partial<Pick<Term, "name" | "aliases" | "shortDefinition" | "body">>;
      names: { name: string; aliases: string[] } | null;
      topics: string[] | null;
      live: boolean;
    };

type Planned = GlossaryImportResultRow & { write?: Write };

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((item, i) => item === b[i]);

/** The file's topics against a term's, in order, as `topicIdsFor` finds them. */
const sameTopics = (wanted: string[], had: Term["topics"]) =>
  wanted.length === had.length &&
  wanted.every((name, i) => {
    const topic = had[i];
    return (
      !!topic &&
      (slugFrom(name, 60) === topic.slug ||
        name.toLowerCase() === topic.name.toLowerCase())
    );
  });

/** Every term with its names and topics, and the old addresses. */
async function readState(db: Reader): Promise<State> {
  const [terms, links, names, redirects] = await Promise.all([
    db
      .select({
        id: glossaryTerms.id,
        slug: glossaryTerms.slug,
        name: glossaryTerms.name,
        aliases: glossaryTerms.aliases,
        shortDefinition: glossaryTerms.shortDefinition,
        body: glossaryTerms.body,
        status: glossaryTerms.status,
      })
      .from(glossaryTerms),
    db
      .select({
        termId: glossaryTermTopics.termId,
        slug: topics.slug,
        name: topics.name,
      })
      .from(glossaryTermTopics)
      .innerJoin(topics, eq(glossaryTermTopics.topicId, topics.id))
      .orderBy(asc(glossaryTermTopics.position), asc(topics.name)),
    db
      .select({ key: glossaryNames.key, termId: glossaryNames.termId })
      .from(glossaryNames),
    db.select({ from: glossaryRedirects.fromPath }).from(glossaryRedirects),
  ]);
  const topicsOf = new Map<string, Term["topics"]>();
  for (const link of links) {
    const list = topicsOf.get(link.termId) ?? [];
    list.push({ slug: link.slug, name: link.name });
    topicsOf.set(link.termId, list);
  }
  return {
    terms: terms.map((term) => ({
      ...term,
      topics: topicsOf.get(term.id) ?? [],
    })),
    names,
    redirects: redirects.map((row) => row.from),
  };
}

/**
 * What each row does against the glossary as it is, in the file's order:
 * a row sees the names and addresses the rows before it take.
 */
function plan(
  rows: GlossaryImportRow[],
  state: State,
  { publish, source }: { publish: boolean; source: GlossaryImportSource },
): Planned[] {
  const byId = new Map(state.terms.map((term) => [term.id, term]));
  const bySlug = new Map(state.terms.map((term) => [term.slug, term]));
  // Each name's owner, as glossary_names has it, then as the plan goes.
  const owner = new Map(state.names.map((row) => [row.key, row.termId]));
  const nameOf = (id: string) => byId.get(id)?.name ?? "";
  const gone = new Set(state.redirects);
  // The line that already matched a term: one row per term.
  const matched = new Map<string, number>();

  /** A name or alias another term has, and that term. */
  function clash(id: string | null, names: string[]) {
    for (const text of names) {
      const ownerId = owner.get(termKey(text));
      if (ownerId && ownerId !== id)
        return { text, owner: { name: nameOf(ownerId) } };
    }
    return null;
  }
  function claim(id: string, before: string[], after: string[]) {
    for (const text of before)
      if (owner.get(termKey(text)) === id) owner.delete(termKey(text));
    for (const text of after) owner.set(termKey(text), id);
  }

  return rows.map((row): Planned => {
    const base = { line: row.line, name: row.name, slug: row.slug };
    const skip = (reason: string): Planned => ({
      ...base,
      action: "skip",
      reason,
    });
    if (row.skip) return skip(row.skip);

    // Which term the row is: by its address, then by its name.
    let term: Term | undefined;
    let by: "slug" | "name" | "alias" = "slug";
    if (row.slugGiven) term = bySlug.get(row.slug);
    if (!term) {
      const id = owner.get(termKey(row.name));
      term = id ? byId.get(id) : undefined;
      if (id && !term)
        return skip(
          `"${row.name}" is already a term earlier in the file. Each name and alias belongs to one term.`,
        );
      by = term && termKey(term.name) !== termKey(row.name) ? "alias" : "name";
    }

    if (!term) {
      const taken = bySlug.get(row.slug);
      if (taken)
        return skip(
          `"${taken.name}" is already at ${glossaryTermPath(row.slug)}. Add a Slug column to give this term its own address.`,
        );
      if (gone.has(glossaryTermPath(row.slug)))
        return skip(
          `${glossaryTermPath(row.slug)} is an old address that redirects to another term. Pick another slug.`,
        );
      const aliases = row.aliases ?? [];
      const clashing = clash(null, [row.name, ...aliases]);
      if (clashing) return skip(termClashMessage(clashing));
      const shortDefinition = row.shortDefinition ?? "";
      const wanted = publish && !row.draft;
      const issues = wanted
        ? glossaryPublishIssues({ name: row.name, shortDefinition })
        : [];
      const id = randomUUID();
      const created: Term = {
        id,
        slug: row.slug,
        name: row.name,
        aliases,
        shortDefinition,
        body: row.body ?? "",
        status: wanted && !issues.length ? "published" : "draft",
        topics: [],
      };
      byId.set(id, created);
      bySlug.set(row.slug, created);
      claim(id, [], [row.name, ...aliases]);
      matched.set(id, row.line);
      return {
        ...base,
        action: "create",
        ...(issues.length
          ? {
              reason: `Added as a draft until it's ready to publish. ${issues.join(". ")}.`,
            }
          : publish && row.draft
            ? {
                reason: `A draft in ${glossaryImportOrigin(source)}, so it stays a draft.`,
              }
            : {}),
        write: {
          kind: "create",
          id,
          row,
          aliases,
          live: created.status === "published",
        },
      };
    }

    const earlier = matched.get(term.id);
    if (earlier !== undefined)
      return skip(
        `Line ${earlier} is "${term.name}" already: each term once a file.`,
      );
    matched.set(term.id, row.line);
    // Found by one of its aliases: its own name stays, and the file's name
    // stays among its aliases.
    const name = by === "alias" ? term.name : row.name;
    const aliases =
      row.aliases === null
        ? term.aliases
        : by === "alias"
          ? [row.name, ...row.aliases].filter(
              (alias, i, all) =>
                termKey(alias) !== termKey(name) &&
                all.findIndex((other) => termKey(other) === termKey(alias)) ===
                  i,
            )
          : row.aliases;
    if (aliases.length > glossaryLimits.aliases)
      return skip(
        `Up to ${glossaryLimits.aliases} aliases a term: "${term.name}" would have ${aliases.length}.`,
      );
    const clashing = clash(term.id, [name, ...aliases]);
    if (clashing) return skip(termClashMessage(clashing));
    const shortDefinition = row.shortDefinition ?? term.shortDefinition;
    const body = row.body ?? term.body;
    if (term.status === "published") {
      const issues = glossaryPublishIssues({ name, shortDefinition });
      if (issues.length)
        return skip(
          `"${term.name}" is live, so it keeps what publishing needs. ${issues.join(". ")}.`,
        );
    }
    const set: Extract<Write, { kind: "update" }>["set"] = {};
    const changes: string[] = [];
    if (name !== term.name) {
      set.name = name;
      changes.push("name");
    }
    if (!sameList(aliases, term.aliases)) {
      set.aliases = aliases;
      changes.push("aliases");
    }
    if (shortDefinition !== term.shortDefinition) {
      set.shortDefinition = shortDefinition;
      changes.push("short definition");
    }
    if (body !== term.body) {
      set.body = body;
      changes.push("explanation");
    }
    const newTopics =
      row.topics !== null && !sameTopics(row.topics, term.topics)
        ? row.topics
        : null;
    if (newTopics) changes.push("topics");
    const at = { ...base, slug: term.slug };
    if (!changes.length) return { ...at, action: "unchanged" };
    const names =
      set.name !== undefined || set.aliases !== undefined
        ? { name, aliases }
        : null;
    if (names) claim(term.id, [term.name, ...term.aliases], [name, ...aliases]);
    Object.assign(term, set);
    return {
      ...at,
      action: "update",
      changes,
      write: {
        kind: "update",
        id: term.id,
        set,
        names,
        topics: newTopics,
        live: term.status === "published",
      },
    };
  });
}

function summary(
  planned: Planned[],
  source: GlossaryImportSource,
  applied: boolean,
): GlossaryImportResult {
  const counts: GlossaryImportCounts = {
    create: 0,
    update: 0,
    unchanged: 0,
    skip: 0,
    published: 0,
  };
  for (const row of planned) {
    counts[row.action] += 1;
    if (row.write?.kind === "create" && row.write.live) counts.published += 1;
  }
  const { rows, moreRows } = listedImportRows(
    planned.map(({ write: _write, ...row }) => row),
  );
  return { source, applied, total: planned.length, counts, rows, moreRows };
}

/** The file as rows, or the request's error: 413 too large, 400 unreadable. */
function readFile(input: GlossaryImportInput) {
  const file = parseGlossaryFile(input.source, input.text);
  if (!file.ok)
    throw new HTTPException(file.status, {
      message: file.message,
      cause: {
        code: file.status === 413 ? "PAYLOAD_TOO_LARGE" : "UNREADABLE_FILE",
      },
    });
  return file.rows;
}

export function createGlossaryImports(
  db: Database,
  glossary: Glossary,
  { now = () => new Date() }: { now?: () => Date } = {},
) {
  async function carryOut(
    tx: GlossaryTransaction,
    rules: GlossaryWriteRules,
    planned: Planned[],
    { actorId, authorId }: { actorId: string; authorId: string | null },
  ) {
    const at = now();
    // Each topic is found or added once per import, not once per row.
    const topicIds = new Map<string, string | undefined>();
    const topicIdsFor = async (names: string[]) => {
      const ids: string[] = [];
      for (const name of names) {
        if (!topicIds.has(name))
          topicIds.set(name, (await rules.topicIdsFor([name]))[0]);
        const id = topicIds.get(name);
        if (id && !ids.includes(id)) ids.push(id);
      }
      return ids;
    };
    for (const { write } of planned) {
      if (!write) continue;
      if (write.kind === "create") {
        const { row } = write;
        await tx.insert(glossaryTerms).values({
          id: write.id,
          slug: row.slug,
          name: row.name,
          aliases: write.aliases,
          shortDefinition: row.shortDefinition ?? "",
          body: row.body ?? "",
          status: write.live ? "published" : "draft",
          publishedAt: write.live ? at : null,
          authorId,
          updatedBy: actorId,
          createdAt: at,
          updatedAt: at,
        });
        await rules.claimNames(write.id, row.name, write.aliases);
        if (row.topics?.length)
          await rules.fileUnder(write.id, await topicIdsFor(row.topics));
        continue;
      }
      // A person's edit, as the editor's: it clears "Drafted by an agent".
      await tx
        .update(glossaryTerms)
        .set({
          ...write.set,
          agentDraftedAt: null,
          updatedBy: actorId,
          updatedAt: at,
        })
        .where(eq(glossaryTerms.id, write.id));
      if (write.names)
        await rules.claimNames(write.id, write.names.name, write.names.aliases);
      if (write.topics)
        await rules.fileUnder(write.id, await topicIdsFor(write.topics));
    }
  }

  return {
    /** What importing the file would do. Writes nothing. */
    async preview(input: GlossaryImportInput): Promise<GlossaryImportResult> {
      const rows = readFile(input);
      const state = await readState(db);
      return summary(
        plan(rows, state, {
          publish: input.publish ?? false,
          source: input.source,
        }),
        input.source,
        false,
      );
    },

    /**
     * Imports the file in one transaction, planned again against the
     * glossary as it is inside it: a failure, or a name another term took
     * meanwhile, writes nothing. The same file again changes nothing.
     */
    async apply(
      actorId: string,
      input: GlossaryImportInput,
    ): Promise<GlossaryImportResult> {
      const rows = readFile(input);
      const authorId = await glossary.defaultAuthor(actorId);
      const planned = await glossary.transaction(async (tx, rules) => {
        const planned = plan(rows, await readState(tx), {
          publish: input.publish ?? false,
          source: input.source,
        });
        await carryOut(tx, rules, planned, { actorId, authorId });
        return planned;
      });
      if (planned.some((row) => row.write?.live)) glossary.forget();
      return summary(planned, input.source, true);
    },

    /** Every term A–Z as CSV, in the columns the CSV import reads. */
    async csv() {
      const { terms } = await readState(db);
      return glossaryCsv(
        terms.sort(byTermName).map((term) => ({
          ...term,
          topics: term.topics.map((topic) => topic.name),
        })),
      );
    },
  };
}

export type GlossaryImports = ReturnType<typeof createGlossaryImports>;
