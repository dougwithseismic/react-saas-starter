import { randomUUID } from "node:crypto";
import {
  type AuditAction,
  type AuditEntry,
  type AuditListQuery,
  type AuditTargetType,
  type AutomationRecipe,
  annotationLabel,
  auditActionLabel,
  automationRecipes,
  communityExcerpt,
  type DesignTaskPreset,
  designTaskPresetLabels,
  isSampleData,
  licenseKeyEnding,
  toCsv,
  type WorkspaceAuditEntry,
  type WorkspaceAuditQuery,
  welcomeCampaign,
  welcomeCampaignLabel,
  workspaceAuditActions,
  workspaceAuditDays,
  workspaceAuditPageSize,
} from "@repo/contracts";
import {
  and,
  count,
  type Database,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  or,
  type SQL,
  schema,
  sql,
} from "@repo/db";
import { fullView, type Privacy, sampleRow } from "../../lib/demo-privacy.js";
import type { Logger } from "../../lib/logger.js";

export type AuditRecord = {
  actorId: string;
  actorEmail: string;
  impersonatedUserId?: string | null;
  action: AuditAction;
  targetType?: AuditTargetType | null;
  targetId?: string | null;
  targetLabel?: string | null;
  details?: Record<string, unknown>;
  ipAddress?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
  // The workspace the change belongs to (PRD 68).
  organizationId?: string | null;
};

// What a target looked like: a readable label and the fields a change to it
// is usually about, so the log can show "from" alongside "to".
export type Snapshot = { label: string | null; state: Record<string, unknown> };

const contains = (term: string) =>
  `%${term.replace(/[\\%_]/g, (match) => `\\${match}`)}%`;

export function createAudit(
  db: Database,
  {
    logger,
    now = () => new Date(),
  }: { logger?: Pick<Logger, "error">; now?: () => Date } = {},
) {
  const {
    auditLog,
    user,
    organization,
    member,
    invitation,
    pages,
    siteComponents,
    designTasks,
    experiments,
    affiliates,
    affiliateGroups,
    affiliateInvites,
    answers,
    authors,
    topics,
    glossaryTerms,
    pageCommentThreads,
    reviewBoards,
  } = schema;

  async function snapshot(
    type: AuditTargetType,
    id: string,
  ): Promise<Snapshot | null> {
    switch (type) {
      case "user": {
        const [row] = await db
          .select({
            email: user.email,
            role: user.role,
            canPublish: user.canPublish,
            banned: user.banned,
          })
          .from(user)
          .where(eq(user.id, id));
        return row
          ? {
              label: row.email,
              state: {
                role: row.role,
                canPublish: row.canPublish,
                banned: row.banned,
              },
            }
          : null;
      }
      case "organization": {
        const [row] = await db
          .select({ name: organization.name, slug: organization.slug })
          .from(organization)
          .where(eq(organization.id, id));
        return row ? { label: row.name, state: { slug: row.slug } } : null;
      }
      case "member": {
        const [row] = await db
          .select({ email: user.email, role: member.role })
          .from(member)
          .innerJoin(user, eq(member.userId, user.id))
          .where(eq(member.id, id));
        return row ? { label: row.email, state: { role: row.role } } : null;
      }
      case "invitation": {
        const [row] = await db
          .select({ email: invitation.email, role: invitation.role })
          .from(invitation)
          .where(eq(invitation.id, id));
        return row ? { label: row.email, state: { role: row.role } } : null;
      }
      case "page": {
        const [row] = await db
          .select({ slug: pages.slug, title: pages.title })
          .from(pages)
          .where(eq(pages.id, id));
        return row
          ? { label: `/${row.slug}`, state: { title: row.title } }
          : null;
      }
      case "component": {
        const [row] = await db
          .select({
            name: siteComponents.name,
            publishedAt: siteComponents.publishedAt,
          })
          .from(siteComponents)
          .where(eq(siteComponents.id, id));
        return row
          ? {
              label: row.name,
              state: { published: row.publishedAt?.toISOString() ?? null },
            }
          : null;
      }
      case "design_task": {
        const [row] = await db
          .select({
            name: designTasks.targetName,
            preset: designTasks.preset,
            status: designTasks.status,
          })
          .from(designTasks)
          .where(eq(designTasks.id, id));
        return row
          ? {
              label: `${designTaskPresetLabels[row.preset as DesignTaskPreset] ?? row.preset}${row.name ? `: ${row.name}` : ""}`,
              state: { status: row.status },
            }
          : null;
      }
      case "annotation": {
        const [row] = await db
          .select({
            pin: pageCommentThreads.pin,
            resolvedAt: pageCommentThreads.resolvedAt,
          })
          .from(pageCommentThreads)
          .where(eq(pageCommentThreads.id, id));
        return row?.pin
          ? {
              label: annotationLabel(row.pin.element.name, row.pin.name),
              state: { resolved: Boolean(row.resolvedAt) },
            }
          : null;
      }
      case "review_board": {
        const [row] = await db
          .select({
            title: reviewBoards.title,
            version: reviewBoards.version,
            publishedAt: reviewBoards.publishedAt,
          })
          .from(reviewBoards)
          .where(eq(reviewBoards.id, id));
        return row
          ? {
              label: row.title,
              state: {
                version: row.version,
                published: row.publishedAt?.toISOString() ?? null,
              },
            }
          : null;
      }
      case "experiment": {
        const [row] = await db
          .select({ name: experiments.name, status: experiments.status })
          .from(experiments)
          .where(eq(experiments.id, id));
        return row ? { label: row.name, state: { status: row.status } } : null;
      }
      case "affiliate": {
        const [row] = await db
          .select({
            email: user.email,
            status: affiliates.status,
            groupId: affiliates.groupId,
          })
          .from(affiliates)
          .innerJoin(user, eq(affiliates.userId, user.id))
          .where(eq(affiliates.id, id));
        return row
          ? {
              label: row.email,
              state: { status: row.status, groupId: row.groupId },
            }
          : null;
      }
      case "affiliate_group": {
        const [row] = await db
          .select({ name: affiliateGroups.name })
          .from(affiliateGroups)
          .where(eq(affiliateGroups.id, id));
        return row ? { label: row.name, state: {} } : null;
      }
      case "affiliate_invite": {
        const [row] = await db
          .select({ email: affiliateInvites.email })
          .from(affiliateInvites)
          .where(eq(affiliateInvites.id, id));
        return row ? { label: row.email, state: {} } : null;
      }
      // Answers library (PRD 34).
      case "answer": {
        const [row] = await db
          .select({ slug: answers.slug, status: answers.status })
          .from(answers)
          .where(eq(answers.id, id));
        return row
          ? { label: `/answers/${row.slug}`, state: { status: row.status } }
          : null;
      }
      case "author": {
        const [row] = await db
          .select({ name: authors.name })
          .from(authors)
          .where(eq(authors.id, id));
        return row ? { label: row.name, state: {} } : null;
      }
      case "topic": {
        const [row] = await db
          .select({ name: topics.name })
          .from(topics)
          .where(eq(topics.id, id));
        return row ? { label: row.name, state: {} } : null;
      }
      // The glossary (PRD 96): the term's address, as an answer's is.
      case "glossary_term": {
        const [row] = await db
          .select({
            slug: glossaryTerms.slug,
            name: glossaryTerms.name,
            status: glossaryTerms.status,
          })
          .from(glossaryTerms)
          .where(eq(glossaryTerms.id, id));
        return row
          ? {
              label: `/glossary/${row.slug}`,
              state: { name: row.name, status: row.status },
            }
          : null;
      }
      case "agent_tool":
        return { label: id, state: {} };
      // Automations (PRD 82, part A): the recipe's name.
      case "automation":
        return id in automationRecipes
          ? {
              label: automationRecipes[id as AutomationRecipe].label,
              state: {},
            }
          : null;
      // Outbound webhooks (PRD 67): the description, or the address's host.
      case "webhook": {
        const [row] = await db
          .select({
            url: schema.webhookEndpoints.url,
            description: schema.webhookEndpoints.description,
            enabled: schema.webhookEndpoints.enabled,
          })
          .from(schema.webhookEndpoints)
          .where(eq(schema.webhookEndpoints.id, id));
        return row
          ? {
              label: row.description || (URL.parse(row.url)?.host ?? "Webhook"),
              state: { enabled: row.enabled },
            }
          : null;
      }
      // The media library (PRD 75): the file's name.
      case "media": {
        const [row] = await db
          .select({
            filename: schema.mediaAssets.filename,
            kind: schema.mediaAssets.kind,
          })
          .from(schema.mediaAssets)
          .where(eq(schema.mediaAssets.id, id));
        return row ? { label: row.filename, state: { kind: row.kind } } : null;
      }
      // The store (PRD 93): what a product's or category's change left.
      case "product": {
        const [row] = await db
          .select({
            title: schema.storeProducts.title,
            slug: schema.storeProducts.slug,
            status: schema.storeProducts.status,
            price: schema.storeProducts.price,
          })
          .from(schema.storeProducts)
          .where(eq(schema.storeProducts.id, id));
        return row
          ? {
              label: row.title,
              state: { slug: row.slug, status: row.status, price: row.price },
            }
          : null;
      }
      case "category": {
        const [row] = await db
          .select({
            title: schema.storeCategories.title,
            slug: schema.storeCategories.slug,
            status: schema.storeCategories.status,
          })
          .from(schema.storeCategories)
          .where(eq(schema.storeCategories.id, id));
        return row
          ? { label: row.title, state: { slug: row.slug, status: row.status } }
          : null;
      }
      case "discount": {
        const [row] = await db
          .select({
            code: schema.storeDiscounts.code,
            active: schema.storeDiscounts.active,
          })
          .from(schema.storeDiscounts)
          .where(eq(schema.storeDiscounts.id, id));
        return row ? { label: row.code, state: { active: row.active } } : null;
      }
      // Orders (PRD 93, part C): its number, and where it stands after.
      case "order": {
        const [row] = await db
          .select({
            number: schema.storeOrders.number,
            status: schema.storeOrders.status,
            fulfilledAt: schema.storeOrders.fulfilledAt,
            cancelledAt: schema.storeOrders.cancelledAt,
            amountRefunded: schema.storeOrders.amountRefunded,
          })
          .from(schema.storeOrders)
          .where(eq(schema.storeOrders.id, id));
        return row
          ? {
              label: `#${row.number}`,
              state: {
                status: row.status,
                fulfilled: !!row.fulfilledAt,
                cancelled: !!row.cancelledAt,
                amountRefunded: row.amountRefunded,
              },
            }
          : null;
      }
      case "hook_run": {
        const [row] = await db
          .select({
            hook: schema.hookRuns.hook,
            event: schema.hookRuns.eventName,
            status: schema.hookRuns.status,
          })
          .from(schema.hookRuns)
          .where(eq(schema.hookRuns.id, id));
        return row
          ? {
              label: `${row.hook} on ${row.event}`,
              state: { status: row.status },
            }
          : null;
      }
      // Product feeds (PRD 103): the feed's name, never its address.
      case "feed": {
        const [row] = await db
          .select({
            name: schema.storeFeeds.name,
            push: schema.storeFeeds.push,
          })
          .from(schema.storeFeeds)
          .where(eq(schema.storeFeeds.id, id));
        return row ? { label: row.name, state: { push: row.push } } : null;
      }
      // The community (PRD 102): a post by its title or first words, a
      // space or group by its name, a moderator by their email and where.
      case "community_post": {
        const [row] = await db
          .select({
            title: schema.communityPosts.title,
            body: schema.communityPosts.body,
            spaceId: schema.communityPosts.spaceId,
            parentId: schema.communityPosts.parentId,
            hiddenAt: schema.communityPosts.hiddenAt,
            deletedAt: schema.communityPosts.deletedAt,
            pinnedAt: schema.communityPosts.pinnedAt,
            closedAt: schema.communityPosts.closedAt,
          })
          .from(schema.communityPosts)
          .where(eq(schema.communityPosts.id, id));
        return row
          ? {
              label: row.title || communityExcerpt(row.body, 80),
              state: {
                spaceId: row.spaceId,
                reply: !!row.parentId,
                hidden: !!row.hiddenAt,
                deleted: !!row.deletedAt,
                pinned: !!row.pinnedAt,
                closed: !!row.closedAt,
              },
            }
          : null;
      }
      case "community_space": {
        const [row] = await db
          .select({
            name: schema.communitySpaces.name,
            slug: schema.communitySpaces.slug,
            type: schema.communitySpaces.type,
            access: schema.communitySpaces.access,
          })
          .from(schema.communitySpaces)
          .where(eq(schema.communitySpaces.id, id));
        return row
          ? {
              label: row.name,
              state: { slug: row.slug, type: row.type, access: row.access },
            }
          : null;
      }
      // A profile field (PRD 124) by its name.
      case "profile_field": {
        const [row] = await db
          .select({
            label: schema.memberProfileFields.label,
            kind: schema.memberProfileFields.kind,
            private: schema.memberProfileFields.private,
          })
          .from(schema.memberProfileFields)
          .where(eq(schema.memberProfileFields.id, id));
        return row
          ? {
              label: row.label,
              state: { kind: row.kind, private: row.private },
            }
          : null;
      }
      case "community_group": {
        const [row] = await db
          .select({ name: schema.communityGroups.name })
          .from(schema.communityGroups)
          .where(eq(schema.communityGroups.id, id));
        return row ? { label: row.name, state: {} } : null;
      }
      case "community_moderator": {
        const [row] = await db
          .select({
            email: user.email,
            spaceId: schema.communityModerators.spaceId,
            space: schema.communitySpaces.name,
          })
          .from(schema.communityModerators)
          .innerJoin(user, eq(user.id, schema.communityModerators.userId))
          .leftJoin(
            schema.communitySpaces,
            eq(schema.communitySpaces.id, schema.communityModerators.spaceId),
          )
          .where(eq(schema.communityModerators.id, id));
        return row
          ? {
              label: `${row.email} in ${row.space ?? "every space"}`,
              state: { spaceId: row.spaceId },
            }
          : null;
      }
      // A comment on a lesson or post (PRD 101, part B): its first words.
      case "comment": {
        const [row] = await db
          .select({
            body: schema.comments.body,
            lessonId: schema.comments.lessonId,
            postId: schema.comments.postId,
            parentId: schema.comments.parentId,
            heldAt: schema.comments.heldAt,
            publishedAt: schema.comments.publishedAt,
            hiddenAt: schema.comments.hiddenAt,
            deletedAt: schema.comments.deletedAt,
            pinnedAt: schema.comments.pinnedAt,
          })
          .from(schema.comments)
          .where(eq(schema.comments.id, id));
        return row
          ? {
              label: communityExcerpt(row.body, 80),
              state: {
                lessonId: row.lessonId,
                postId: row.postId,
                reply: !!row.parentId,
                held: !row.publishedAt && !!row.heldAt,
                hidden: !!row.hiddenAt,
                deleted: !!row.deletedAt,
                pinned: !!row.pinnedAt,
              },
            }
          : null;
      }
      // Growing the newsletter (PRD 100, part B): a welcome email by its
      // place in the sequence, a referral milestone by its reward.
      case "welcome_email": {
        const label = welcomeCampaignLabel(welcomeCampaign(id));
        if (!label) return null;
        const [row] = await db
          .select({
            enabled: schema.newsletterWelcomeEmails.enabled,
            delayDays: schema.newsletterWelcomeEmails.delayDays,
          })
          .from(schema.newsletterWelcomeEmails)
          .where(eq(schema.newsletterWelcomeEmails.id, id));
        return { label, state: row ?? {} };
      }
      case "referral_reward": {
        const [row] = await db
          .select({
            title: schema.newsletterReferralRewards.title,
            referrals: schema.newsletterReferralRewards.referrals,
            kind: schema.newsletterReferralRewards.kind,
            enabled: schema.newsletterReferralRewards.enabled,
          })
          .from(schema.newsletterReferralRewards)
          .where(eq(schema.newsletterReferralRewards.id, id));
        return row
          ? {
              label: row.title,
              state: {
                referrals: row.referrals,
                kind: row.kind,
                enabled: row.enabled,
              },
            }
          : null;
      }
      // A newsletter this one recommends (PRD 100, part C2), by its name.
      case "newsletter_recommendation": {
        const [row] = await db
          .select({
            name: schema.newsletterRecommendations.name,
            url: schema.newsletterRecommendations.url,
          })
          .from(schema.newsletterRecommendations)
          .where(eq(schema.newsletterRecommendations.id, id));
        return row ? { label: row.name, state: { url: row.url } } : null;
      }
      case "status_incident": {
        const [row] = await db
          .select({
            title: schema.statusIncidents.title,
            status: schema.statusIncidents.status,
            impact: schema.statusIncidents.impact,
          })
          .from(schema.statusIncidents)
          .where(eq(schema.statusIncidents.id, id));
        return row
          ? {
              label: row.title,
              state: { status: row.status, impact: row.impact },
            }
          : null;
      }
      // A license key (PRD 150): by its last group, never whole.
      case "license": {
        const [row] = await db
          .select({
            key: schema.licenseKeys.key,
            disabledAt: schema.licenseKeys.disabledAt,
            revokedAt: schema.licenseKeys.revokedAt,
          })
          .from(schema.licenseKeys)
          .where(eq(schema.licenseKeys.id, id));
        return row
          ? {
              label: licenseKeyEnding(row.key),
              state: { disabled: !!row.disabledAt, refunded: !!row.revokedAt },
            }
          : null;
      }
      // A booking type (PRD 153), by its title.
      case "booking_type": {
        const [row] = await db
          .select({
            title: schema.bookingTypes.title,
            status: schema.bookingTypes.status,
            price: schema.bookingTypes.price,
          })
          .from(schema.bookingTypes)
          .where(eq(schema.bookingTypes.id, id));
        return row
          ? {
              label: row.title,
              state: { status: row.status, price: row.price },
            }
          : null;
      }
      // A package of sessions (PRD 153, part B2), by its name.
      case "booking_package": {
        const [row] = await db
          .select({
            title: schema.bookingPackages.title,
            status: schema.bookingPackages.status,
            sessions: schema.bookingPackages.sessions,
            price: schema.bookingPackages.price,
          })
          .from(schema.bookingPackages)
          .where(eq(schema.bookingPackages.id, id));
        return row
          ? {
              label: row.title,
              state: {
                status: row.status,
                sessions: row.sessions,
                price: row.price,
              },
            }
          : null;
      }
      // One buyer's sessions from a package, by the package's name, never
      // the buyer.
      case "booking_credit": {
        const [row] = await db
          .select({
            title: schema.bookingCredits.title,
            status: schema.bookingCredits.status,
            sessions: schema.bookingCredits.sessions,
            used: schema.bookingCredits.used,
            added: schema.bookingCredits.added,
            voided: schema.bookingCredits.voided,
          })
          .from(schema.bookingCredits)
          .where(eq(schema.bookingCredits.id, id));
        return row
          ? {
              label: row.title,
              state: {
                status: row.status,
                left: row.sessions + row.added - row.used - row.voided,
              },
            }
          : null;
      }
      case "feature_flag": {
        const [row] = await db
          .select({
            key: schema.featureFlags.key,
            name: schema.featureFlags.name,
            enabled: schema.featureFlags.enabled,
            rolloutPercent: schema.featureFlags.rolloutPercent,
          })
          .from(schema.featureFlags)
          .where(eq(schema.featureFlags.key, id));
        return row
          ? {
              label: `${row.name} (${row.key})`,
              state: {
                enabled: row.enabled,
                rolloutPercent: row.rolloutPercent,
              },
            }
          : null;
      }
      // A booking (PRD 153), by its type's title and start, never the
      // booker.
      case "booking": {
        const [row] = await db
          .select({
            title: schema.bookings.title,
            startsAt: schema.bookings.startsAt,
            status: schema.bookings.status,
          })
          .from(schema.bookings)
          .where(eq(schema.bookings.id, id));
        return row
          ? {
              label: `${row.title}, ${row.startsAt.toISOString().slice(0, 16).replace("T", " ")} UTC`,
              state: { status: row.status },
            }
          : null;
      }
      case "video_marker": {
        const [row] = await db
          .select({
            label: schema.videoMarkers.label,
            at: schema.videoMarkers.at,
            public: schema.videoMarkers.public,
          })
          .from(schema.videoMarkers)
          .where(eq(schema.videoMarkers.id, id));
        return row
          ? { label: row.label, state: { at: row.at, public: row.public } }
          : null;
      }
      case "roadmap_item": {
        const [row] = await db
          .select({
            title: schema.roadmapItems.title,
            status: schema.roadmapItems.status,
            category: schema.roadmapItems.category,
            isPublic: schema.roadmapItems.isPublic,
            isPinned: schema.roadmapItems.isPinned,
          })
          .from(schema.roadmapItems)
          .where(eq(schema.roadmapItems.id, id));
        return row
          ? {
              label: row.title,
              state: {
                status: row.status,
                category: row.category,
                isPublic: row.isPublic,
                isPinned: row.isPinned,
              },
            }
          : null;
      }
      default:
        return null;
    }
  }

  // One organisation's entries in the window, filtered (PRD 68).
  function workspaceWhere(
    organizationId: string,
    query: Omit<WorkspaceAuditQuery, "page">,
  ) {
    const since = new Date(now().getTime() - workspaceAuditDays * 864e5);
    const filters: SQL[] = [
      eq(auditLog.organizationId, organizationId),
      gte(auditLog.createdAt, since),
      inArray(auditLog.action, [...workspaceAuditActions]),
    ];
    if (query.actor) filters.push(eq(auditLog.actorId, query.actor));
    if (query.action) filters.push(eq(auditLog.action, query.action));
    return and(...filters);
  }
  // Targets labelled by a person's (or their workspace's) name or email.
  const personTargets = new Set<string>([
    "user",
    "organization",
    "member",
    "invitation",
    "session",
    "affiliate",
    "affiliate_flag",
    "affiliate_invite",
    "subscriber",
    "enquiry",
    "suppression",
  ]);
  // Site content only an admin changes: its details are the content (a
  // page's slug, a space's name, a redirect's paths), which a viewer reads
  // anyway. Every rule that anyone may trigger targets a person instead.
  const contentTargets = new Set<string>([
    "page",
    "component",
    "experiment",
    "answer",
    "author",
    "topic",
    "glossary_term",
    // What was asked of the agent and how it went (PRD 109).
    "design_task",
    "webhook",
    "form",
    "media",
    "automation",
    "product",
    "category",
    "course",
    "lesson",
    "cohort",
    "discount",
    "download",
    "newsletter_post",
    "feed",
    "community_space",
    "community_group",
    "affiliate_group",
    "roadmap_item",
  ] satisfies AuditTargetType[]);
  // A comment on a page is what someone wrote, not the page's content.
  const commentAction = /^page\.comment_/;
  /**
   * An entry as a read-only account sees it (PRD 114): the actor's email,
   * the target's id (a suppression's is its address) and label, and the
   * address and browser masked, unless the entry or its target is the demo
   * seed's (or the viewer's own). Its details, summarised from whatever the
   * request sent, keep only ids, numbers, codes and masked emails and
   * names, but an admin's change to site content keeps its content, with
   * only emails and people's names masked.
   */
  function shown<
    E extends {
      id: string;
      action: string;
      actorId: string | null;
      actorEmail: string;
      targetType: string | null;
      targetId: string | null;
      targetLabel: string | null;
      details: unknown;
      ipAddress: string | null;
      userAgent: string | null;
      organizationId?: string | null;
    },
  >(entry: E, privacy: Privacy): E {
    // The demo seed's own entries (its audit tour) read whole.
    if (!privacy.masks || isSampleData(entry.id)) return entry;
    // Sample by the target itself, not the workspace it's in.
    const target = entry.targetId;
    const label = entry.targetLabel;
    return {
      ...entry,
      // "Stripe" and the like stay; an address is masked.
      actorId: privacy.emailsIn(entry.actorId, entry.actorId),
      actorEmail: privacy.emailsIn(entry.actorEmail, entry.actorId),
      targetId: privacy.emailsIn(entry.targetId, target),
      targetLabel:
        entry.targetType === "community_post"
          ? privacy.text(label, target)
          : personTargets.has(entry.targetType ?? "")
            ? privacy.name(label, target)
            : privacy.emailsIn(label, target),
      // An admin's content change, not one in a workspace (a buyer's
      // agent tool writes there).
      details:
        contentTargets.has(entry.targetType ?? "") &&
        !entry.organizationId &&
        !commentAction.test(entry.action)
          ? privacy.people(entry.details, target)
          : privacy.details(entry.details, target),
      ipAddress: privacy.drop(entry.ipAddress, entry.actorId),
      userAgent: privacy.drop(entry.userAgent, entry.actorId),
    };
  }

  const workspaceColumns = {
    id: auditLog.id,
    createdAt: auditLog.createdAt,
    actorId: auditLog.actorId,
    actorEmail: auditLog.actorEmail,
    action: auditLog.action,
    targetType: auditLog.targetType,
    targetId: auditLog.targetId,
    targetLabel: auditLog.targetLabel,
    details: auditLog.details,
    ipAddress: auditLog.ipAddress,
    userAgent: auditLog.userAgent,
  };

  return {
    snapshot,

    /** The user's role in an organisation, or null for a non-member. */
    async memberRole(organizationId: string, userId: string) {
      const [row] = await db
        .select({ role: member.role })
        .from(member)
        .where(
          and(
            eq(member.organizationId, organizationId),
            eq(member.userId, userId),
          ),
        );
      return row?.role ?? null;
    },

    /** An organisation's own log, newest first, a page at a time. */
    async workspace(
      organizationId: string,
      query: WorkspaceAuditQuery,
      privacy: Privacy = fullView,
    ) {
      const where = workspaceWhere(organizationId, query);
      const [rows, [total], actors] = await Promise.all([
        db
          .select(workspaceColumns)
          .from(auditLog)
          .where(where)
          .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
          .limit(workspaceAuditPageSize)
          .offset((query.page - 1) * workspaceAuditPageSize),
        db.select({ n: count() }).from(auditLog).where(where),
        // Each actor once, by the email of their latest entry.
        db
          .selectDistinctOn([auditLog.actorId], {
            id: auditLog.actorId,
            email: auditLog.actorEmail,
          })
          .from(auditLog)
          .where(workspaceWhere(organizationId, {}))
          .orderBy(auditLog.actorId, desc(auditLog.createdAt)),
      ]);
      return {
        entries: rows.map((row): WorkspaceAuditEntry => {
          const { organizationId: _, ...entry } = shown(
            { ...row, organizationId, createdAt: row.createdAt.toISOString() },
            privacy,
          );
          return entry;
        }),
        total: total?.n ?? 0,
        page: query.page,
        pageSize: workspaceAuditPageSize,
        actors: actors
          .sort((a, b) => a.email.localeCompare(b.email))
          .map((actor) => ({
            ...actor,
            email: privacy.emailsIn(actor.email, actor.id),
          })),
      };
    },

    /** Every entry the organisation's Audit log tab shows, newest first. */
    async workspaceRows(organizationId: string) {
      return db
        .select(workspaceColumns)
        .from(auditLog)
        .where(workspaceWhere(organizationId, {}))
        .orderBy(desc(auditLog.createdAt), desc(auditLog.id));
    },

    /** The same entries, every page, as CSV. */
    async workspaceCsv(
      organizationId: string,
      query: Omit<WorkspaceAuditQuery, "page">,
    ) {
      const rows = await db
        .select(workspaceColumns)
        .from(auditLog)
        .where(workspaceWhere(organizationId, query))
        .orderBy(desc(auditLog.createdAt), desc(auditLog.id));
      return toCsv([
        ["When", "Who", "Action", "Target", "IP address", "Browser", "Details"],
        ...rows.map((row) => [
          row.createdAt.toISOString(),
          row.actorEmail,
          auditActionLabel(row.action),
          row.targetLabel ?? row.targetId,
          row.ipAddress,
          row.userAgent,
          JSON.stringify(row.details),
        ]),
      ]);
    },

    /**
     * Appends one entry. Runs after the change has been made, so a failure
     * is logged rather than thrown: the change can't be undone from here.
     */
    async record(entry: AuditRecord): Promise<void> {
      try {
        await db.insert(auditLog).values({
          id: randomUUID(),
          createdAt: now(),
          actorId: entry.actorId,
          actorEmail: entry.actorEmail,
          impersonatedUserId: entry.impersonatedUserId ?? null,
          action: entry.action,
          targetType: entry.targetType ?? null,
          targetId: entry.targetId ?? null,
          targetLabel: entry.targetLabel ?? null,
          details: entry.details ?? {},
          ipAddress: entry.ipAddress ?? null,
          userAgent: entry.userAgent ?? null,
          requestId: entry.requestId ?? null,
          organizationId: entry.organizationId ?? null,
        });
      } catch (error) {
        logger?.error(
          {
            action: entry.action,
            requestId: entry.requestId,
            errorName: error instanceof Error ? error.name : "Error",
          },
          "Recording an admin change in the audit log failed",
        );
      }
    },

    /**
     * Newest first. `reveal` is false for read-only accounts, which see
     * real people masked (`privacy`).
     */
    async list(
      query: AuditListQuery,
      {
        reveal = true,
        privacy = fullView,
      }: { reveal?: boolean; privacy?: Privacy } = {},
    ) {
      const filters: SQL[] = [];
      if (query.q) {
        const term = contains(query.q);
        // A viewer's search matches an actor's address or a target's id
        // and label only where they read whole, the demo seed's, so it
        // can't find a real person's name by its count (PRD 114).
        const limited = privacy.limitsSearch(query.q);
        const match = or(
          and(
            limited ? sampleRow(auditLog.actorId) : undefined,
            ilike(auditLog.actorEmail, term),
          ),
          and(
            limited ? sampleRow(auditLog.targetId) : undefined,
            or(
              ilike(auditLog.targetLabel, term),
              ilike(auditLog.targetId, term),
            ),
          ),
          ilike(auditLog.action, term),
        );
        if (match) filters.push(match);
      }
      if (query.action) filters.push(eq(auditLog.action, query.action));
      if (query.targetType)
        filters.push(eq(auditLog.targetType, query.targetType));
      if (query.targetId) filters.push(eq(auditLog.targetId, query.targetId));
      if (query.actorId) filters.push(eq(auditLog.actorId, query.actorId));
      // For a viewer, a target or actor that isn't the demo's (or its own)
      // matches nothing, so a count can't tell whether someone's address
      // was ever suppressed or removed (PRD 114).
      if (
        (query.targetId && !privacy.shows(query.targetId)) ||
        (query.actorId && !privacy.shows(query.actorId))
      )
        filters.push(sql`false`);
      const where = filters.length ? and(...filters) : undefined;
      const [rows, [total]] = await Promise.all([
        db
          .select()
          .from(auditLog)
          .where(where)
          .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
          .limit(query.pageSize)
          .offset((query.page - 1) * query.pageSize),
        db.select({ n: count() }).from(auditLog).where(where),
      ]);
      return {
        entries: rows.map(
          (row): AuditEntry =>
            shown(
              {
                ...row,
                createdAt: row.createdAt.toISOString(),
                ipAddress: reveal ? row.ipAddress : null,
                userAgent: reveal ? row.userAgent : null,
              },
              privacy,
            ),
        ),
        total: total?.n ?? 0,
        page: query.page,
        pageSize: query.pageSize,
      };
    },
  };
}
export type Audit = ReturnType<typeof createAudit>;
