/*
 * The locks that name a store product (PRD 94, part C): a page's or a
 * folder's lock, an answer's, a community space's, and Locked blocks in a
 * page (its draft or what's live, in any language), a test's variant, an
 * audience's copy of a page or a component. Its buyers get in through
 * them, so the store won't delete a product one of them names, and a lock
 * can't be saved naming a product the store hasn't got.
 */
import {
  answerPath,
  lockedBlockProducts,
  pagePath,
  readAccessRule,
} from "@repo/contracts";
import {
  type AnyPgColumn,
  and,
  type Database,
  eq,
  inArray,
  isNull,
  or,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";

const {
  pages,
  pageTranslations,
  pageFolderAccess,
  pageRules,
  answers,
  communitySpaces,
  experimentVariants,
  siteComponents,
  storeProducts,
} = schema;
type Reader = Pick<Database, "select">;

const names = (rule: unknown, productId: string) => {
  const read = readAccessRule(rule);
  return !!read && "products" in read && read.products.includes(productId);
};
const blockNames = (productId: string, ...values: unknown[]) =>
  values.some((value) => lockedBlockProducts(value).includes(productId));

/**
 * Refuses a "Bought a product" rule naming a product the store hasn't got:
 * one deleted since would lock everyone out with nothing to buy. Any other
 * rule (or a space's own kinds) passes.
 */
export async function assertRuleProducts(db: Reader, rule: unknown) {
  const read = readAccessRule(rule);
  if (!read || !("products" in read)) return;
  const found = await db
    .select({ id: storeProducts.id })
    .from(storeProducts)
    .where(inArray(storeProducts.id, read.products));
  if (found.length !== new Set(read.products).size)
    throw new HTTPException(400, {
      message:
        "One of those products doesn't exist any more. Pick from Admin → Store's products.",
    });
}

/**
 * What names the product, as short phrases ("the page /guide", "a Locked
 * block on /pricing", "the community space “Insiders”"), pages first.
 */
export async function locksNaming(
  db: Reader,
  productId: string,
): Promise<string[]> {
  const list = sql`${JSON.stringify([productId])}::jsonb`;
  // A tree that mentions the id at all; the walk below decides.
  const text = `%"${productId}"%`;
  const mentions = (column: AnyPgColumn) =>
    sql<boolean>`${column}::text like ${text}`;
  const [
    pageRows,
    folderRows,
    translationRows,
    ruleRows,
    answerRows,
    spaceRows,
    variantRows,
    componentRows,
  ] = await Promise.all([
    db
      .select({
        slug: pages.slug,
        access: pages.access,
        content: pages.content,
        published: pages.published,
      })
      .from(pages)
      .where(
        or(
          sql`${pages.access} -> 'rule' -> 'products' @> ${list}`,
          mentions(pages.content),
          mentions(pages.published),
        ),
      ),
    db
      .select({ folder: pageFolderAccess.folder })
      .from(pageFolderAccess)
      .where(
        sql`${pageFolderAccess.access} -> 'rule' -> 'products' @> ${list}`,
      ),
    db
      .select({
        slug: pages.slug,
        content: pageTranslations.content,
        published: pageTranslations.published,
      })
      .from(pageTranslations)
      .innerJoin(pages, eq(pages.id, pageTranslations.pageId))
      .where(
        or(
          mentions(pageTranslations.content),
          mentions(pageTranslations.published),
        ),
      ),
    db
      .select({ slug: pages.slug, content: pageRules.content })
      .from(pageRules)
      .innerJoin(pages, eq(pages.id, pageRules.pageId))
      .where(mentions(pageRules.content)),
    db
      .select({ slug: answers.slug })
      .from(answers)
      .where(sql`${answers.access} -> 'rule' -> 'products' @> ${list}`),
    db
      .select({ name: communitySpaces.name, access: communitySpaces.access })
      .from(communitySpaces)
      .where(sql`${communitySpaces.access} -> 'products' @> ${list}`),
    db
      .select({
        name: experimentVariants.name,
        content: experimentVariants.content,
      })
      .from(experimentVariants)
      .where(mentions(experimentVariants.content)),
    db
      .select({
        name: siteComponents.name,
        draft: siteComponents.draft,
        published: siteComponents.published,
      })
      .from(siteComponents)
      .where(
        and(
          isNull(siteComponents.deletedAt),
          or(
            mentions(siteComponents.draft),
            mentions(siteComponents.published),
          ),
        ),
      ),
  ]);
  const found = new Set<string>();
  for (const row of pageRows) {
    const access = row.access as { rule?: unknown } | null;
    if (names(access?.rule, productId))
      found.add(`the page ${pagePath(row.slug)}`);
    if (blockNames(productId, row.content, row.published))
      found.add(`a Locked block on ${pagePath(row.slug)}`);
  }
  for (const row of folderRows)
    found.add(`the folder ${pagePath(row.folder)}/`);
  for (const row of [...translationRows, ...ruleRows])
    if (
      blockNames(
        productId,
        row.content,
        "published" in row ? row.published : null,
      )
    )
      found.add(`a Locked block on ${pagePath(row.slug)}`);
  for (const row of answerRows) found.add(`the answer ${answerPath(row.slug)}`);
  for (const row of spaceRows)
    if (names(row.access, productId))
      found.add(`the community space “${row.name}”`);
  for (const row of variantRows)
    if (blockNames(productId, row.content))
      found.add(`a Locked block in the test variant “${row.name}”`);
  for (const row of componentRows)
    if (blockNames(productId, row.draft, row.published))
      found.add(`a Locked block in the component “${row.name}”`);
  return [...found];
}

/** Why a product a lock names can't be deleted, naming up to three. */
export function productInLockMessage(locks: readonly string[]) {
  const shown = locks.slice(0, 3);
  const more = locks.length - shown.length;
  const list =
    shown.length === 1
      ? shown[0]
      : `${shown.slice(0, -1).join(", ")}${more ? ", " : " and "}${shown.at(-1)}${more ? ` and ${more} more` : ""}`;
  const sentence = `${list} ${locks.length === 1 ? "opens" : "open"} for its buyers, so deleting it would lock them out. Take it off ${locks.length === 1 ? "that lock" : "those locks"} first, or archive it: archived, its buyers keep what they bought.`;
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}
