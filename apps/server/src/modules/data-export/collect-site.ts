/*
 * Everything (PRD 134, part B): what goes in the zip of the whole business
 * an admin asks for from Site settings → Export. It's built off the request
 * like PRD 71's exports (service.ts), into a `zipWriter`, so a big table is
 * read a page at a time and only its compressed bytes are held.
 *
 * - The four lists of part A (orders, customers, students, members), as the
 *   screens' own Export buttons give them (`site-export/service.ts`).
 * - courses.json: each course with its modules and lessons in order, and
 *   each lesson's words in courses/<course>/, one file per lesson.
 * - The site's tables, each in json/ and csv/ as PRD 71 writes them, named
 *   as they are in the database: products with their variants and bundles'
 *   items, pages, newsletter posts and subscribers, affiliates (with their
 *   name and email) and their commissions, the community's posts (with the
 *   author and space), and every support conversation (`collectSupport`).
 *
 * Secret columns are left out as in every export (`isSecretColumn`), and
 * so are columns that are private to one person or are Stripe's own
 * (`drop`: affiliates' payout method and details, a product's private
 * download address, a commission's Stripe event), and the demo's sample
 * rows: ids starting `sample_`, and rows that belong to one (a made-up
 * person's post, the sample affiliate's commissions, the sample course's
 * modules, lessons and their pages). Every CSV cell goes through
 * `lib/csv.ts`.
 *
 * `renew` runs after every page of rows, every course and every list, so
 * the build keeps its lease (service.ts); it throws to stop the build.
 */
import { pageText, siteExportKinds } from "@repo/contracts";
import {
  type AnyPgColumn,
  and,
  asc,
  type Database,
  eq,
  exists,
  gt,
  inArray,
  isNull,
  not,
  or,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import { csvLines } from "../../lib/csv.js";
import { sampleRow } from "../../lib/demo-privacy.js";
import { createSiteExport } from "../site-export/service.js";
import { collectSupport, info, shape } from "./collect.js";
import { cellOf, type ZipWriter } from "./zip.js";

type Row = Record<string, unknown>;
/** A file in the zip and how many rows (or, for a folder, files) it has. */
export type SiteFile = { name: string; rows: number };

/** Rows read from a table at a time, unless its spec says fewer. */
export const sitePageSize = 1000;

/** Keeps the build's lease, or throws to stop it. */
export type Renew = () => Promise<void>;

/** Not the demo's: a null (no person, no parent) is nobody's sample. */
const real = (column: AnyPgColumn) =>
  or(isNull(column), not(sampleRow(column))) as SQL;

const {
  affiliateCommissions: commissions,
  affiliates,
  communityPosts: posts,
  communitySpaces: spaces,
  courseLessons: lessons,
  courseModules: modules,
  courses,
  newsletterPosts,
  pages,
  storeBundleItems: bundleItems,
  storeProducts: products,
  storeVariants: variants,
  subscribers,
  user: users,
} = schema;

/** The people a page of rows names, by id. */
async function peopleOf(db: Database, ids: unknown[]) {
  const wanted = [
    ...new Set(ids.filter((id): id is string => typeof id === "string")),
  ];
  const found = wanted.length
    ? await db
        .select({ id: users.id, name: users.name, email: users.email })
        .from(users)
        .where(inArray(users.id, wanted))
    : [];
  return new Map(found.map((person) => [person.id, person]));
}

/**
 * A table written to the zip. `where` chooses its rows; `drop` names
 * columns left out beside the secret ones; `pageSize` reads fewer rows at
 * a time than `sitePageSize`; `extra` adds columns to a page of them
 * (whose name, which space), read once a page.
 */
type SiteTable = {
  name: string;
  where: SQL;
  drop?: readonly string[];
  pageSize?: number;
  extra?: (db: Database, rows: Row[]) => Promise<(row: Row) => Row>;
};

const siteTables: SiteTable[] = [
  // A paid file's address is private to its buyers.
  { name: "store_products", where: real(products.id), drop: ["download"] },
  {
    name: "store_variants",
    where: and(real(variants.id), real(variants.productId)) as SQL,
  },
  {
    name: "store_bundle_items",
    where: and(real(bundleItems.id), real(bundleItems.bundleId)) as SQL,
  },
  // Every page, lessons too, but not the sample course's lessons. A page
  // carries its blocks twice (the draft and what's published), so it's read
  // a hundred at a time.
  {
    name: "pages",
    pageSize: 100,
    where: and(
      real(pages.id),
      not(
        exists(
          sql`(select 1 from ${lessons} where ${lessons.pageId} = ${pages.id} and (${sampleRow(lessons.id)} or ${sampleRow(lessons.courseId)}))`,
        ),
      ),
    ) as SQL,
  },
  { name: "newsletter_posts", where: real(newsletterPosts.id) },
  { name: "subscribers", where: real(subscribers.id) },
  {
    name: "affiliates",
    where: and(real(affiliates.id), real(affiliates.userId)) as SQL,
    // Where each is paid (a bank account, a PayPal or Wise address) is
    // theirs alone.
    drop: ["payout_method", "payout_details"],
    extra: async (db, rows) => {
      const people = await peopleOf(
        db,
        rows.map((row) => row.userId),
      );
      return (row) => {
        const person = people.get(String(row.userId));
        return { name: person?.name ?? null, email: person?.email ?? null };
      };
    },
  },
  {
    name: "affiliate_commissions",
    where: and(real(commissions.id), real(commissions.affiliateId)) as SQL,
    drop: ["stripe_event_id"],
  },
  {
    name: "community_posts",
    where: and(real(posts.id), real(posts.authorId)) as SQL,
    extra: async (db, rows) => {
      const spaceIds = [...new Set(rows.map((row) => String(row.spaceId)))];
      const [people, named] = await Promise.all([
        peopleOf(
          db,
          rows.map((row) => row.authorId),
        ),
        db
          .select({ id: spaces.id, name: spaces.name })
          .from(spaces)
          .where(inArray(spaces.id, spaceIds)),
      ]);
      const spaceName = new Map(named.map((space) => [space.id, space.name]));
      return (row) => {
        const author = people.get(String(row.authorId));
        return {
          space_name: spaceName.get(String(row.spaceId)) ?? null,
          author_name: author?.name ?? null,
          author_email: author?.email ?? null,
        };
      };
    },
  },
];

const indent = (text: string) => text.replace(/^/gm, "  ");

/**
 * A table as json/<name>.json and csv/<name>.csv, written as its pages are
 * read (by id, `sitePageSize` at a time), renewing the lease after each. A
 * table with no rows has no file, as in PRD 71's exports. Returns how many
 * rows it had.
 */
async function writeTable(
  db: Database,
  zip: ZipWriter,
  spec: SiteTable,
  renew: Renew,
) {
  const table = info(spec.name);
  const id = table.columns.find((column) => column.name === "id");
  if (!id) throw new Error(`${spec.name} has no id`);
  const size = spec.pageSize ?? sitePageSize;
  const dropped = new Set(spec.drop);
  const keep = (column: { name: string }) => !dropped.has(column.name);
  let files: {
    json: ReturnType<ZipWriter["open"]>;
    csv: ReturnType<ZipWriter["open"]>;
    header: string[];
  } | null = null;
  let written = 0;
  let after: unknown = null;
  for (;;) {
    const page: Row[] = await db
      .select()
      .from(table.table)
      .where(and(spec.where, after === null ? undefined : gt(id.column, after)))
      .orderBy(asc(id.column))
      .limit(size);
    if (!page.length) break;
    const more = spec.extra ? await spec.extra(db, page) : null;
    const rows = page.map((row) => ({
      ...shape(table, row, keep),
      ...more?.(row),
    }));
    if (!files) {
      const header = Object.keys(rows[0] ?? {});
      files = {
        json: zip.open(`json/${spec.name}.json`),
        csv: zip.open(`csv/${spec.name}.csv`),
        header,
      };
      files.json.write("[\n");
      files.csv.write(csvLines([header]));
    }
    const { header } = files;
    files.json.write(
      rows
        .map(
          (row, index) =>
            `${written + index ? ",\n" : ""}${indent(JSON.stringify(row, null, 2))}`,
        )
        .join(""),
    );
    files.csv.write(
      csvLines(rows.map((row) => header.map((key) => cellOf(row[key])))),
    );
    written += rows.length;
    await renew();
    if (page.length < size) break;
    after = page.at(-1)?.[id.key];
  }
  if (files) {
    files.json.write("\n]\n");
    files.json.close();
    files.csv.close();
  }
  return written;
}

/** Rows already read, written as `writeTable` writes them. */
function writeRows(zip: ZipWriter, name: string, rows: Row[]) {
  if (!rows.length) return;
  const header = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  zip.add(`json/${name}.json`, `${JSON.stringify(rows, null, 2)}\n`);
  zip.add(
    `csv/${name}.csv`,
    csvLines([
      header,
      ...rows.map((row) => header.map((key) => cellOf(row[key]))),
    ]),
  );
}

/** A name safe as a folder or file name in the zip. */
export const segment = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "untitled";

/**
 * Names not used yet. `segment` folds distinct slugs into one name
 * (`intro_1` and `intro-1`), so a second one gets a counter: `intro-1-2`.
 */
export function uniqueNames() {
  const used = new Set<string>();
  return (name: string) => {
    let candidate = name;
    for (let n = 2; used.has(candidate); n += 1) candidate = `${name}-${n}`;
    used.add(candidate);
    return candidate;
  };
}
const two = (n: number) => String(n).padStart(2, "0");

/** A lesson's words, one block per line, under its title. */
function lessonText(title: string, content: unknown) {
  let words = "";
  try {
    words = pageText(content as Parameters<typeof pageText>[0]);
  } catch {
    // A page that can't be read gives its title alone, not a failed zip.
  }
  return `# ${title}\n\n${words}\n`.replace(/\n\n\n$/, "\n");
}

/**
 * courses.json, each course with its modules and their lessons in order,
 * and each lesson's words as `courses/<course>/<module>-<lesson>-<name>.md`
 * (its draft, which is the newest). A course is read at a time.
 */
async function writeCourses(db: Database, zip: ZipWriter, renew: Renew) {
  const [courseTable, moduleTable, lessonTable] = [
    info("courses"),
    info("course_modules"),
    info("course_lessons"),
  ];
  const list = await db
    .select()
    .from(courses)
    .where(real(courses.id))
    .orderBy(asc(courses.title), asc(courses.id));
  const out: Row[] = [];
  let lessonFiles = 0;
  const folderName = uniqueNames();
  const fileName = uniqueNames();
  for (const course of list) {
    const [its, theirs] = await Promise.all([
      db
        .select()
        .from(modules)
        .where(and(eq(modules.courseId, course.id), real(modules.id)))
        .orderBy(asc(modules.position), asc(modules.id)),
      db
        .select({
          lesson: lessons,
          title: pages.title,
          slug: pages.slug,
          publishedAt: pages.publishedAt,
          content: pages.content,
        })
        .from(lessons)
        .innerJoin(pages, eq(pages.id, lessons.pageId))
        .where(and(eq(lessons.courseId, course.id), real(lessons.id)))
        .orderBy(asc(lessons.position), asc(lessons.id)),
    ]);
    const folder = `courses/${folderName(segment(course.slug))}`;
    const shownModules: Row[] = [];
    its.forEach((module, m) => {
      const shownLessons: Row[] = [];
      for (const each of theirs.filter(
        (found) => found.lesson.moduleId === module.id,
      )) {
        const file = `${fileName(`${folder}/${two(m + 1)}-${two(shownLessons.length + 1)}-${segment(each.slug.split("/").at(-1) ?? each.slug)}`)}.md`;
        zip.add(file, lessonText(each.title, each.content));
        lessonFiles += 1;
        shownLessons.push({
          ...shape(lessonTable, each.lesson),
          title: each.title,
          slug: each.slug,
          published_at: each.publishedAt?.toISOString() ?? null,
          text_file: file,
        });
      }
      shownModules.push({
        ...shape(moduleTable, module),
        lessons: shownLessons,
      });
    });
    out.push({ ...shape(courseTable, course), modules: shownModules });
    await renew();
  }
  if (out.length) zip.add("courses.json", `${JSON.stringify(out, null, 2)}\n`);
  return { courses: out.length, lessonFiles };
}

/**
 * Writes everything the site owns into `zip` and lists what it wrote, for
 * the manifest. The README and the manifest are the caller's.
 */
export async function collectSite(
  db: Database,
  zip: ZipWriter,
  renew: Renew = async () => {},
): Promise<SiteFile[]> {
  const files: SiteFile[] = [];
  const lists = createSiteExport(db);
  for (const kind of siteExportKinds) {
    const rows = await lists.rows(kind);
    zip.add(`${kind}.csv`, csvLines(rows));
    files.push({ name: `${kind}.csv`, rows: rows.length - 1 });
    await renew();
  }
  const { courses: courseCount, lessonFiles } = await writeCourses(
    db,
    zip,
    renew,
  );
  files.push({ name: "courses.json", rows: courseCount });
  files.push({ name: "courses/", rows: lessonFiles });
  for (const spec of siteTables)
    files.push({
      name: spec.name,
      rows: await writeTable(db, zip, spec, renew),
    });
  // Support (PRD 143) is small beside the rest, and read as its own export
  // reads it: notes and events too, files by name, no sample conversation.
  for (const table of await collectSupport(db)) {
    writeRows(zip, table.name, table.rows);
    files.push({ name: table.name, rows: table.rows.length });
  }
  await renew();
  return files;
}
