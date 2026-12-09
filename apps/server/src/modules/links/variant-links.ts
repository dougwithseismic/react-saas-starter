/*
 * Links for each variant (PRD 149 part B): on a test's page in Admin →
 * Experiments, one pinned short link and QR code per variant, made or
 * reused, for print A/B tests ("which flyer works"). These are the reads
 * it needs: the test with its page and variants, and what each link's
 * pinned visitors did. The links themselves are ordinary links with a pin,
 * made and shaped by the service.
 */
import { linkSubjectPath } from "@repo/contracts";
import { and, asc, count, type Database, eq, inArray, schema } from "@repo/db";
import { HTTPException } from "hono/http-exception";

const { experiments, experimentVariants, experimentAssignments, pages } =
  schema;

/** A test as its variant links need it. */
export type VariantLinkTest = {
  id: string;
  name: string;
  /** Its page's slug, and the address every link goes to. */
  pageSlug: string;
  pageTitle: string;
  path: string;
  /** Why links can't be made for it now, or null. */
  problem: string | null;
  /** Control first. */
  variants: { id: string; key: string; name: string }[];
};

/** The test, its page and its variants; 404 for an unknown test. */
export async function variantLinkTest(
  db: Database,
  id: string,
): Promise<VariantLinkTest> {
  const [[row], variants] = await Promise.all([
    db
      .select({
        id: experiments.id,
        name: experiments.name,
        status: experiments.status,
        productId: experiments.productId,
        pageSlug: pages.slug,
        pageTitle: pages.title,
      })
      .from(experiments)
      .innerJoin(pages, eq(pages.id, experiments.pageId))
      .where(eq(experiments.id, id)),
    db
      .select({
        id: experimentVariants.id,
        key: experimentVariants.key,
        name: experimentVariants.name,
      })
      .from(experimentVariants)
      .where(eq(experimentVariants.experimentId, id))
      .orderBy(asc(experimentVariants.position)),
  ]);
  if (!row) throw new HTTPException(404, { message: "Experiment not found" });
  return {
    id: row.id,
    name: row.name,
    pageSlug: row.pageSlug,
    pageTitle: row.pageTitle,
    path: linkSubjectPath("page", row.pageSlug),
    // As pins refuse them (`testsOnPages` leaves both out): a product
    // page's test shows one product, and a completed test opens the page
    // as published.
    problem: row.productId
      ? "This test is on a product's page, which shows one product: its variants can't have links of their own."
      : row.status === "completed"
        ? "The test has ended, so a link would open the page as published."
        : null,
    variants,
  };
}

/**
 * The people each link sent to a variant of the test (its pinned
 * assignments) and how many reached the goal, by "link:variant".
 */
export async function pinnedByLink(
  db: Database,
  experimentId: string,
  linkIds: string[],
) {
  const numbers = new Map<string, { visitors: number; conversions: number }>();
  if (linkIds.length === 0) return numbers;
  const rows = await db
    .select({
      linkId: experimentAssignments.linkId,
      variantId: experimentAssignments.variantId,
      visitors: count(),
      conversions: count(experimentAssignments.convertedAt),
    })
    .from(experimentAssignments)
    .where(
      and(
        eq(experimentAssignments.experimentId, experimentId),
        eq(experimentAssignments.pinned, true),
        inArray(experimentAssignments.linkId, linkIds),
      ),
    )
    .groupBy(experimentAssignments.linkId, experimentAssignments.variantId);
  for (const row of rows)
    numbers.set(`${row.linkId}:${row.variantId}`, {
      visitors: row.visitors,
      conversions: row.conversions,
    });
  return numbers;
}
