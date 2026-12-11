import { designSources } from "@repo/contracts";
import { type AuditRule, designRules } from "./actions-shared.js";

export const communityEventsAuditRules: AuditRule[] = [
  // The community (PRD 102, part A1): Admin → Community.
  {
    method: "POST",
    path: "/api/admin/community/spaces",
    action: "community.space_created",
    target: { type: "community_space", response: "id" },
  },
  {
    method: "PATCH",
    path: "/api/admin/community/spaces/{spaceId}",
    action: "community.space_updated",
    target: { type: "community_space", param: "spaceId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/community/spaces/{spaceId}",
    action: "community.space_deleted",
    target: { type: "community_space", param: "spaceId" },
  },
  {
    method: "POST",
    path: "/api/admin/community/groups",
    action: "community.group_created",
    target: { type: "community_group", response: "id" },
  },
  {
    method: "PATCH",
    path: "/api/admin/community/groups/{groupId}",
    action: "community.group_updated",
    target: { type: "community_group", param: "groupId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/community/groups/{groupId}",
    action: "community.group_deleted",
    target: { type: "community_group", param: "groupId" },
  },
  {
    method: "PUT",
    path: "/api/admin/community/layout",
    action: "community.layout_updated",
  },
  {
    method: "POST",
    path: "/api/admin/community/moderators",
    action: "community.moderator_added",
    target: { type: "community_moderator", response: "id" },
  },
  {
    method: "DELETE",
    path: "/api/admin/community/moderators/{moderatorId}",
    action: "community.moderator_removed",
    target: { type: "community_moderator", param: "moderatorId" },
  },
  {
    method: "PUT",
    path: "/api/admin/community/settings",
    action: "community.settings_updated",
  },
  {
    method: "POST",
    path: "/api/admin/community/page",
    action: "community.page_added",
  },
  // What moderators do to posts and replies, whoever they are. An author
  // deleting their own post isn't moderation, and its route skips this.
  // A refusal is recorded by the routes themselves (it answers 403).
  ...(
    [
      ["POST", "hide", "community.post_hidden"],
      ["DELETE", "hide", "community.post_unhidden"],
      ["POST", "restore", "community.post_restored"],
      ["POST", "pin", "community.post_pinned"],
      ["DELETE", "pin", "community.post_unpinned"],
      ["POST", "close", "community.post_closed"],
      ["DELETE", "close", "community.post_reopened"],
      ["POST", "move", "community.post_moved"],
    ] as const
  ).map(
    ([method, verb, action]): AuditRule => ({
      method,
      path: `/api/community/posts/{postId}/${verb}`,
      action,
      target: { type: "community_post", param: "postId" },
      everyone: true,
    }),
  ),
  {
    method: "DELETE",
    path: "/api/community/posts/{postId}",
    action: "community.post_deleted",
    target: { type: "community_post", param: "postId" },
    everyone: true,
  },
  // Part A2: held first posts, reports, mutes, bans and agents' drafts.
  {
    method: "POST",
    path: "/api/community/posts/{postId}/approve",
    action: "community.post_approved",
    target: { type: "community_post", param: "postId" },
    everyone: true,
  },
  {
    method: "POST",
    path: "/api/community/posts/{postId}/decline",
    action: "community.post_declined",
    target: { type: "community_post", param: "postId" },
    everyone: true,
  },
  // PRD 124, part A: a request to join, decided; the member is the target.
  {
    method: "POST",
    path: "/api/community/join-requests/{requestId}/approve",
    action: "community.join_approved",
    target: { type: "user", response: "userId" },
    routeDetails: true,
    everyone: true,
  },
  {
    method: "POST",
    path: "/api/community/join-requests/{requestId}/decline",
    action: "community.join_declined",
    target: { type: "user", response: "userId" },
    routeDetails: true,
    everyone: true,
  },
  {
    method: "POST",
    path: "/api/community/moderation/{postId}",
    action: "community.report_resolved",
    target: { type: "community_post", param: "postId" },
    everyone: true,
  },
  {
    method: "POST",
    path: "/api/community/mutes",
    action: "community.member_muted",
    target: { type: "user", response: "userId" },
    everyone: true,
  },
  {
    method: "DELETE",
    path: "/api/community/mutes/{muteId}",
    action: "community.member_unmuted",
    everyone: true,
  },
  {
    method: "POST",
    path: "/api/admin/community/bans",
    action: "community.member_banned",
    target: { type: "user", response: "userId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/community/bans/{userId}",
    action: "community.member_unbanned",
    target: { type: "user", param: "userId" },
  },
  {
    method: "POST",
    path: "/api/admin/community/drafts/{draftId}/publish",
    action: "community.draft_published",
    target: { type: "community_post", response: "id" },
  },
  {
    method: "DELETE",
    path: "/api/admin/community/drafts/{draftId}",
    action: "community.draft_discarded",
  },
  // Comments on lessons and posts (PRD 101, part B): Admin → Comments.
  ...(
    [
      ["POST", "/approve", "comment.approved"],
      ["POST", "/hide", "comment.hidden"],
      ["DELETE", "/hide", "comment.unhidden"],
      ["DELETE", "", "comment.deleted"],
      ["POST", "/dismiss", "comment.reports_dismissed"],
      ["POST", "/pin", "comment.pinned"],
      ["DELETE", "/pin", "comment.unpinned"],
    ] as const
  ).map(
    ([method, verb, action]): AuditRule => ({
      method,
      path: `/api/admin/comments/{commentId}${verb}`,
      action,
      target: { type: "comment", param: "commentId" },
    }),
  ),
  {
    method: "POST",
    path: "/api/admin/comments/mutes/{userId}",
    action: "comment.member_muted",
    target: { type: "user", param: "userId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/comments/mutes/{userId}",
    action: "comment.member_unmuted",
    target: { type: "user", param: "userId" },
  },
  {
    method: "PUT",
    path: "/api/admin/comments/settings",
    action: "comment.settings_updated",
  },
  // Verified reviews (PRD 129): Admin → Reviews. Never the reason or the
  // review's words: the hide's body (its reason) isn't summarised.
  {
    method: "POST",
    path: "/api/admin/reviews/{reviewId}/hide",
    action: "review.hidden",
    target: { type: "review", param: "reviewId" },
    routeDetails: true,
  },
  {
    method: "DELETE",
    path: "/api/admin/reviews/{reviewId}/hide",
    action: "review.unhidden",
    target: { type: "review", param: "reviewId" },
  },
  {
    method: "PUT",
    path: "/api/admin/reviews/settings",
    action: "review.settings_updated",
  },
  // Part B: events.
  {
    method: "POST",
    path: "/api/admin/community/events",
    action: "community.event_created",
    target: { type: "community_event", response: "id" },
  },
  {
    method: "PATCH",
    path: "/api/admin/community/events/{eventId}",
    action: "community.event_updated",
    target: { type: "community_event", param: "eventId" },
  },
  {
    method: "POST",
    path: "/api/admin/community/events/{eventId}/cancel",
    action: "community.event_cancelled",
    target: { type: "community_event", param: "eventId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/community/events/{eventId}",
    action: "community.event_deleted",
    target: { type: "community_event", param: "eventId" },
  },
  {
    method: "POST",
    path: "/api/admin/community/events/{eventId}/replay",
    action: "community.event_replayed",
    target: { type: "community_event", param: "eventId" },
  },
  // Events for anyone (PRD 147): the Event and Events pages.
  {
    method: "POST",
    path: "/api/admin/event-pages",
    action: "events.pages_added",
  },
  // Tickets (PRD 147, part B): an event's tiers from its Tickets tab.
  {
    method: "PUT",
    path: "/api/admin/events/{eventId}/tickets",
    action: "events.tickets_saved",
    target: { type: "community_event", param: "eventId" },
  },
  // Part B2b: a request answered, and Refund everyone.
  {
    method: "POST",
    path: "/api/admin/events/{eventId}/tickets/requests/{requestId}/{answer}",
    action: "events.ticket_request_answered",
    target: { type: "community_event", param: "eventId" },
  },
  {
    method: "POST",
    path: "/api/admin/events/{eventId}/tickets/refund",
    action: "events.tickets_refunded",
    target: { type: "community_event", param: "eventId" },
  },
  // Part C1: the door staff link, made (or renewed) and turned off.
  {
    method: "POST",
    path: "/api/admin/events/{eventId}/door-link",
    action: "events.door_link_made",
    target: { type: "community_event", param: "eventId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/events/{eventId}/door-link",
    action: "events.door_link_closed",
    target: { type: "community_event", param: "eventId" },
  },
  // Part C2: messages to an event's attendees.
  {
    method: "POST",
    path: "/api/admin/events/{eventId}/messages",
    action: "events.message_created",
    target: { type: "community_event", param: "eventId" },
  },
  {
    method: "PUT",
    path: "/api/admin/events/{eventId}/messages/{messageId}",
    action: "events.message_saved",
    target: { type: "community_event", param: "eventId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/events/{eventId}/messages/{messageId}",
    action: "events.message_deleted",
    target: { type: "community_event", param: "eventId" },
  },
  {
    method: "POST",
    path: "/api/admin/events/{eventId}/messages/{messageId}/test",
    action: "events.message_tested",
    target: { type: "community_event", param: "eventId" },
  },
  {
    method: "POST",
    path: "/api/admin/events/{eventId}/messages/{messageId}/send",
    action: "events.message_sent",
    target: { type: "community_event", param: "eventId" },
  },
  // PRD 155, part C: event designs (their pages), and each event's.
  ...designRules("/api/admin/event-designs", "events.", {
    path: "/api/admin/events/{eventId}/design",
    type: "community_event",
    param: "eventId",
  }),
  // PRD 156, part A2: product and category designs (their pages), and
  // each product's and category's; part C2: course designs and each
  // course's.
  ...(["product", "category"] as const).flatMap((source) =>
    designRules(
      `/api/admin/store/${source}-designs`,
      `store.${source}_` as const,
      {
        path: `/api/admin/store/${designSources[source].many}/{${source}Id}/design`,
        type: source,
        param: `${source}Id`,
      },
    ),
  ),
  ...designRules("/api/admin/course-designs", "course.", {
    path: "/api/admin/courses/{courseId}/design",
    type: "course",
    param: "courseId",
  }),
  // Part C: levels, points and reaction rings.
  {
    method: "PUT",
    path: "/api/admin/community/levels",
    action: "community.levels_updated",
  },
  {
    method: "POST",
    path: "/api/admin/community/points/{userId}",
    action: "community.points_adjusted",
    target: { type: "user", param: "userId" },
  },
  {
    method: "POST",
    path: "/api/admin/community/point-flags/dismiss",
    action: "community.point_flag_dismissed",
    target: { type: "user", body: "a" },
  },
  // Markers on a video's timeline (PRD 132).
  {
    method: "POST",
    path: "/api/admin/videos/{key}/markers",
    action: "video.marker_added",
    target: { type: "video_marker", response: "id" },
  },
  {
    method: "PATCH",
    path: "/api/admin/videos/markers/{id}",
    action: "video.marker_updated",
    target: { type: "video_marker", param: "id" },
  },
  {
    method: "DELETE",
    path: "/api/admin/videos/markers/{id}",
    action: "video.marker_deleted",
    target: { type: "video_marker", param: "id" },
  },
  // Short links and QR codes (PRD 148). Archiving is a change.
  {
    method: "POST",
    path: "/api/admin/links",
    action: "link.created",
    target: { type: "short_link", response: "link.id" },
  },
  {
    method: "PATCH",
    path: "/api/admin/links/{linkId}",
    action: "link.updated",
    target: { type: "short_link", param: "linkId" },
  },
  {
    method: "POST",
    path: "/api/admin/links/{linkId}/history/{changeId}/restore",
    action: "link.restored",
    target: { type: "short_link", param: "linkId" },
  },
  {
    method: "POST",
    path: "/api/admin/links/{linkId}/swaps",
    action: "link.swap_scheduled",
    target: { type: "short_link", param: "linkId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/links/{linkId}/swaps/{swapId}",
    action: "link.swap_removed",
    target: { type: "short_link", param: "linkId" },
  },
  // Part B: Share makes a thing's link (or answers with the one it has), and
  // a rotation's winner takes everyone.
  {
    method: "POST",
    path: "/api/admin/links/share",
    action: "link.shared",
    target: { type: "short_link", response: "link.id" },
  },
  // PRD 149 part B: a link for each variant of a test, on the test.
  {
    method: "POST",
    path: "/api/admin/links/variant-links",
    action: "link.variant_links_made",
    target: { type: "experiment", body: "experimentId" },
  },
  {
    method: "POST",
    path: "/api/admin/links/{linkId}/rotation/winner",
    action: "link.winner_picked",
    target: { type: "short_link", param: "linkId" },
  },
  // Part B2: an import records its counts, never the file.
  {
    method: "POST",
    path: "/api/admin/links/import",
    action: "link.imported",
    routeDetails: true,
  },
  // Part C: the short domain (its host, never the token), and links read
  // from another tool with a pasted key (the tool and a count, never the
  // key or a link).
  {
    method: "PUT",
    path: "/api/admin/links/domain",
    action: "link.domain_set",
    routeDetails: true,
  },
  {
    method: "POST",
    path: "/api/admin/links/domain/check",
    action: "link.domain_checked",
    routeDetails: true,
  },
  {
    method: "DELETE",
    path: "/api/admin/links/domain",
    action: "link.domain_removed",
    routeDetails: true,
  },
  {
    method: "POST",
    path: "/api/admin/links/import/fetch",
    action: "link.import_fetched",
    routeDetails: true,
  },
];
