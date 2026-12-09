import {
  type AdminSearchGroup,
  type AdminSearchHit,
  type AdminSearchKind,
  type AdminSearchResult,
  adminSearchKindInfo,
  adminSearchKinds,
  adminSearchLimit,
  communityHref,
} from "@repo/contracts";
import {
  and,
  type Database,
  desc,
  eq,
  ilike,
  not,
  or,
  type SQL,
  type SQLWrapper,
  schema,
  sql,
} from "@repo/db";
import { type Privacy, sampleRow } from "../../lib/demo-privacy.js";
import type { Logger } from "../../lib/logger.js";
import type { Admin } from "../admin/service.js";
import { communityView } from "../community/privacy.js";
import type { Community, CommunityScope } from "../community/service.js";
import { overlayPages } from "../overlays/site.js";
import type { OrderAdmin } from "../store/order-admin.js";
import { orderRowShown } from "../store/privacy.js";
import type { Store } from "../store/service.js";

/** Who is asking: how they see people, and the community spaces they read. */
export type AdminSearchContext = {
  privacy: Privacy;
  communityScope: () => Promise<CommunityScope>;
};

/** `seeAll` when the kind's list lives somewhere only the server knows. */
type Found = { hits: AdminSearchHit[]; more: boolean; seeAll?: string };
type Source = (q: string, context: AdminSearchContext) => Promise<Found>;

export type AdminSearchDeps = {
  admin: Pick<Admin, "users">;
  store: Pick<Store, "listProducts">;
  orders: Pick<OrderAdmin, "list">;
  community: Pick<Community, "search" | "settings">;
};

// A term matched anywhere in a column, with LIKE's wildcards escaped.
const contains = (term: string) =>
  `%${term.replace(/[\\%_]/g, (match) => `\\${match}`)}%`;

// Rows whose title is the words, then starts with them, then the rest.
const closest = (column: SQLWrapper, q: string): SQL =>
  sql`case when lower(${column}) = lower(${q}) then 0 when starts_with(lower(${column}), lower(${q})) then 1 else 2 end`;

const words = (...parts: (string | null | undefined)[]) =>
  parts.filter((part): part is string => Boolean(part)).join(" · ");

const capitalised = (value: string) =>
  value ? value[0]?.toUpperCase() + value.slice(1) : value;

/** One more than shown, so "See all" knows there are more. */
const cut = (hits: AdminSearchHit[]): Found => ({
  hits: hits.slice(0, adminSearchLimit),
  more: hits.length > adminSearchLimit,
});

/**
 * Finds records across the admin for the command bar (PRD 139). Each kind
 * asks its own module's query, or a light one over its titles, five at a
 * time; a viewer's search on people matches the demo's rows only, as the
 * lists it opens do.
 */
export function createAdminSearch(
  db: Database,
  deps: AdminSearchDeps,
  options: { logger?: Logger } = {},
) {
  const { pages, courses, forms, experiments, newsletterPosts, affiliates } =
    schema;
  const take = adminSearchLimit + 1;

  const sources: Record<AdminSearchKind, Source> = {
    async pages(q) {
      const rows = await db
        .select({
          id: pages.id,
          slug: pages.slug,
          title: pages.title,
          publishedAt: pages.publishedAt,
        })
        .from(pages)
        .where(
          and(
            not(overlayPages),
            or(ilike(pages.title, contains(q)), ilike(pages.slug, contains(q))),
          ),
        )
        .orderBy(closest(pages.title, q), desc(pages.updatedAt), pages.id)
        .limit(take);
      return cut(
        rows.map((row) => ({
          id: row.id,
          kind: "pages",
          title: row.title || row.slug,
          detail: words(
            `/${row.slug}`,
            row.publishedAt ? "Published" : "Draft",
          ),
          href: `/admin/pages/${encodeURIComponent(row.id)}/edit`,
        })),
      );
    },

    async posts(q) {
      const rows = await db
        .select({
          id: newsletterPosts.id,
          title: newsletterPosts.title,
          slug: newsletterPosts.slug,
          status: newsletterPosts.status,
          postKind: newsletterPosts.kind,
        })
        .from(newsletterPosts)
        .where(
          or(
            ilike(newsletterPosts.title, contains(q)),
            ilike(newsletterPosts.slug, contains(q)),
          ),
        )
        .orderBy(
          closest(newsletterPosts.title, q),
          desc(newsletterPosts.updatedAt),
          newsletterPosts.id,
        )
        .limit(take);
      return cut(
        rows.map((row) => ({
          id: row.id,
          kind: "posts",
          title: row.title || row.slug,
          // A campaign (PRD 145, part C) opens in Admin → Emails.
          detail:
            row.postKind === "campaign"
              ? `Campaign · ${capitalised(row.status)}`
              : capitalised(row.status),
          href:
            row.postKind === "campaign"
              ? `/admin/email/campaigns/${encodeURIComponent(row.id)}`
              : `/admin/newsletter/${encodeURIComponent(row.id)}`,
        })),
      );
    },

    async products(q) {
      const list = await deps.store.listProducts({ q, page: 1 });
      return {
        hits: list.items.slice(0, adminSearchLimit).map((row) => ({
          id: row.id,
          kind: "products",
          title: row.title,
          detail: words(capitalised(row.status), `/${row.slug}`),
          href: `/admin/store/products/${encodeURIComponent(row.id)}`,
        })),
        more: list.total > adminSearchLimit,
      };
    },

    async courses(q) {
      const rows = await db
        .select({
          id: courses.id,
          title: courses.title,
          slug: courses.slug,
          status: courses.status,
        })
        .from(courses)
        .where(
          or(
            ilike(courses.title, contains(q)),
            ilike(courses.slug, contains(q)),
          ),
        )
        .orderBy(closest(courses.title, q), desc(courses.updatedAt), courses.id)
        .limit(take);
      return cut(
        rows.map((row) => ({
          id: row.id,
          kind: "courses",
          title: row.title,
          detail: capitalised(row.status),
          href: `/admin/courses/${encodeURIComponent(row.id)}`,
        })),
      );
    },

    async community(q, context) {
      const [scope, settings] = await Promise.all([
        context.communityScope(),
        deps.community.settings(),
      ]);
      // The community's own search, masked as its route masks it.
      const found = communityView(context.privacy).search(
        await deps.community.search(scope, q),
      );
      return {
        hits: found.hits.slice(0, adminSearchLimit).map((hit) => ({
          id: hit.replyId ?? hit.postId,
          kind: "community",
          title: hit.title,
          detail: words(hit.space.name, hit.author),
          href: communityHref.post(
            settings.path,
            hit.space.slug,
            hit.postId,
            hit.replyId ?? undefined,
          ),
        })),
        more: found.more || found.hits.length > adminSearchLimit,
        // The community's own search, as the posts open on the site.
        seeAll: `${communityHref.home(settings.path)}?q=${encodeURIComponent(q)}`,
      };
    },

    async people(q, context) {
      const list = await deps.admin.users(
        { q, page: 1, pageSize: take },
        context.privacy,
      );
      return cut(
        list.users.map((row) => ({
          id: row.id,
          kind: "people",
          title: row.name || row.email,
          detail: words(row.email, row.role === "user" ? null : row.role),
          href: `/admin/users?selected=${encodeURIComponent(row.id)}`,
        })),
      );
    },

    async affiliates(q, { privacy }) {
      const rows = await db
        .select({
          id: affiliates.id,
          userId: affiliates.userId,
          status: affiliates.status,
          code: affiliates.code,
          name: schema.user.name,
          email: schema.user.email,
        })
        .from(affiliates)
        .leftJoin(schema.user, eq(schema.user.id, affiliates.userId))
        .where(
          and(
            or(
              ilike(schema.user.name, contains(q)),
              ilike(schema.user.email, contains(q)),
              ilike(affiliates.code, contains(q)),
            ),
            // As the people search: a viewer's matches are the demo's.
            privacy.limitsSearch(q) ? sampleRow(affiliates.id) : undefined,
          ),
        )
        .orderBy(desc(affiliates.createdAt), affiliates.id)
        .limit(take);
      return cut(
        rows.map((row) => {
          const ids = [row.id, row.userId];
          const name = privacy.name(row.name ?? "", ...ids);
          const email = privacy.email(row.email ?? "", ...ids);
          return {
            id: row.id,
            kind: "affiliates",
            title: name || email || row.code || "Affiliate",
            detail: words(email, row.code, capitalised(row.status)),
            href:
              row.status === "applied"
                ? "/admin/affiliates?tab=applications"
                : `/admin/affiliates?tab=affiliates&selected=${encodeURIComponent(row.id)}`,
          };
        }),
      );
    },

    async orders(q, { privacy }) {
      const list = await deps.orders.list({
        q,
        page: 1,
        sampleOnly: privacy.limitsSearch(q),
      });
      return {
        hits: list.items.slice(0, adminSearchLimit).map((item) => {
          const row = orderRowShown(item, privacy);
          return {
            id: row.id,
            kind: "orders",
            title: `Order #${row.number}`,
            detail: words(row.name, row.email, capitalised(row.status)),
            href: `/admin/store/orders/${encodeURIComponent(row.id)}`,
          };
        }),
        more: list.total > adminSearchLimit,
      };
    },

    async forms(q) {
      const rows = await db
        .select({
          id: forms.id,
          name: forms.name,
          slug: forms.slug,
          status: forms.status,
        })
        .from(forms)
        .where(
          or(ilike(forms.name, contains(q)), ilike(forms.slug, contains(q))),
        )
        .orderBy(closest(forms.name, q), desc(forms.updatedAt), forms.id)
        .limit(take);
      return cut(
        rows.map((row) => ({
          id: row.id,
          kind: "forms",
          title: row.name,
          detail: words(capitalised(row.status), `/${row.slug}`),
          href: `/admin/forms/${encodeURIComponent(row.id)}`,
        })),
      );
    },

    async experiments(q) {
      const rows = await db
        .select({
          id: experiments.id,
          name: experiments.name,
          status: experiments.status,
          kind: experiments.kind,
        })
        .from(experiments)
        .where(ilike(experiments.name, contains(q)))
        .orderBy(
          closest(experiments.name, q),
          desc(experiments.updatedAt),
          experiments.id,
        )
        .limit(take);
      return cut(
        rows.map((row) => ({
          id: row.id,
          kind: "experiments",
          title: row.name,
          detail: words(
            capitalised(row.status),
            row.kind === "block" ? "Block test" : "Page test",
          ),
          href: `/admin/experiments/${encodeURIComponent(row.id)}`,
        })),
      );
    },
  };

  return {
    /**
     * Every kind at once; a kind that fails is left out (and logged) so the
     * rest still answer. `kinds` narrows it for a role that sees less.
     */
    async search(
      q: string,
      context: AdminSearchContext,
      kinds: readonly AdminSearchKind[] = adminSearchKinds,
    ): Promise<AdminSearchResult> {
      const settled = await Promise.allSettled(
        kinds.map((kind) => sources[kind](q, context)),
      );
      const groups: AdminSearchGroup[] = [];
      settled.forEach((result, index) => {
        const kind = kinds[index] as AdminSearchKind;
        if (result.status === "rejected") {
          options.logger?.error(
            { err: result.reason, kind },
            "admin search: a kind failed",
          );
          return;
        }
        if (!result.value.hits.length) return;
        groups.push({
          kind,
          hits: result.value.hits,
          more: result.value.more,
          seeAll: result.value.seeAll ?? adminSearchKindInfo[kind].seeAll(q),
        });
      });
      return { q, groups };
    },
  };
}
export type AdminSearch = ReturnType<typeof createAdminSearch>;
