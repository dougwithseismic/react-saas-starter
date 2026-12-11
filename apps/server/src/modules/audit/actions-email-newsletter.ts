import type { AuditRule } from "./actions-shared.js";

export const emailNewsletterAuditRules: AuditRule[] = [
  // Account emails edited in the admin (PRD 116, part B), by kind.
  {
    method: "PUT",
    path: "/api/admin/email/templates/{kind}",
    action: "email.template_saved",
    target: { type: "email_template", param: "kind" },
  },
  {
    method: "POST",
    path: "/api/admin/email/templates/{kind}/reset",
    action: "email.template_reset",
    target: { type: "email_template", param: "kind" },
  },
  {
    method: "POST",
    path: "/api/admin/email/templates/{kind}/test",
    action: "email.template_test_sent",
    target: { type: "email_template", param: "kind" },
  },
  // Emails built on the canvas (PRD 146, part C): an account email's draft,
  // by kind, and any email's history, share links and comments, by its key
  // (`account:<kind>`, `post:<id>`…). The token is never recorded.
  {
    method: "PUT",
    path: "/api/admin/email/templates/{kind}/design",
    action: "email.account_draft_saved",
    target: { type: "email_template", param: "kind" },
  },
  {
    method: "POST",
    path: "/api/admin/email/templates/{kind}/design/publish",
    action: "email.account_published",
    target: { type: "email_template", param: "kind" },
  },
  {
    method: "POST",
    path: "/api/admin/email/templates/{kind}/design/discard",
    action: "email.account_draft_discarded",
    target: { type: "email_template", param: "kind" },
  },
  {
    method: "POST",
    path: "/api/admin/email/templates/{kind}/design/reset",
    action: "email.account_reset",
    target: { type: "email_template", param: "kind" },
  },
  {
    method: "POST",
    path: "/api/admin/email/templates/{kind}/design/test",
    action: "email.account_test_sent",
    target: { type: "email_template", param: "kind" },
  },
  {
    method: "POST",
    path: "/api/admin/emails/{key}/versions/{versionId}/restore",
    action: "email.version_restored",
    target: { type: "email", param: "key" },
  },
  {
    method: "POST",
    path: "/api/admin/emails/{key}/preview-links",
    action: "email.preview_link_created",
    target: { type: "email", param: "key" },
  },
  {
    method: "DELETE",
    path: "/api/admin/emails/{key}/preview-links/{linkId}",
    action: "email.preview_link_revoked",
    target: { type: "email", param: "key" },
  },
  {
    method: "POST",
    path: "/api/admin/emails/{key}/comments",
    action: "email.comment_added",
    target: { type: "email", param: "key" },
  },
  {
    method: "POST",
    path: "/api/admin/emails/{key}/comments/{threadId}/replies",
    action: "email.comment_replied",
    target: { type: "email", param: "key" },
  },
  {
    method: "PATCH",
    path: "/api/admin/emails/{key}/comments/{threadId}/comments/{commentId}",
    action: "email.comment_edited",
    target: { type: "email", param: "key" },
  },
  {
    method: "DELETE",
    path: "/api/admin/emails/{key}/comments/{threadId}/comments/{commentId}",
    action: "email.comment_deleted",
    target: { type: "email", param: "key" },
  },
  {
    method: "POST",
    path: "/api/admin/emails/{key}/comments/{threadId}/resolve",
    action: "email.comment_resolved",
    target: { type: "email", param: "key" },
  },
  {
    method: "POST",
    path: "/api/admin/emails/{key}/comments/{threadId}/reopen",
    action: "email.comment_reopened",
    target: { type: "email", param: "key" },
  },
  // The email brand and Admin → Emails' test sends (PRD 145, part A).
  {
    method: "PUT",
    path: "/api/admin/email/design",
    action: "email.design_saved",
  },
  {
    method: "POST",
    path: "/api/admin/email/design/reset",
    action: "email.design_reset",
  },
  {
    method: "POST",
    path: "/api/admin/email/catalog/{id}/test",
    action: "email.test_sent",
    target: { type: "email", param: "id" },
  },
  // Templates for posts and automation emails (PRD 145, part B).
  {
    method: "POST",
    path: "/api/admin/email/library",
    action: "email.saved_template_created",
    target: { type: "email_saved_template", response: "id" },
  },
  {
    method: "PUT",
    path: "/api/admin/email/library/{templateId}",
    action: "email.saved_template_updated",
    target: { type: "email_saved_template", param: "templateId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/email/library/{templateId}",
    action: "email.saved_template_deleted",
    target: { type: "email_saved_template", param: "templateId" },
  },
  // The newsletter (PRD 100, part A): every post change, send, schedule,
  // cancel and suppression change. A send that starts on publish, or
  // pauses, is recorded by the service as well (`newsletter.send_*`).
  {
    method: "POST",
    path: "/api/admin/newsletter/posts",
    action: "newsletter.post_created",
    target: { type: "newsletter_post", response: "id" },
  },
  // A campaign (PRD 145, part C) is a post: its saves, schedule and send
  // are the posts' routes.
  {
    method: "POST",
    path: "/api/admin/newsletter/campaigns",
    action: "newsletter.campaign_created",
    target: { type: "newsletter_post", response: "id" },
  },
  {
    method: "PUT",
    path: "/api/admin/newsletter/posts/{postId}",
    action: "newsletter.post_updated",
    target: { type: "newsletter_post", param: "postId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/newsletter/posts/{postId}",
    action: "newsletter.post_deleted",
    target: { type: "newsletter_post", param: "postId" },
  },
  {
    method: "POST",
    path: "/api/admin/newsletter/posts/{postId}/publish",
    action: "newsletter.post_published",
    target: { type: "newsletter_post", param: "postId" },
  },
  {
    method: "POST",
    path: "/api/admin/newsletter/posts/{postId}/schedule",
    action: "newsletter.post_scheduled",
    target: { type: "newsletter_post", param: "postId" },
  },
  {
    method: "POST",
    path: "/api/admin/newsletter/posts/{postId}/unschedule",
    action: "newsletter.post_unscheduled",
    target: { type: "newsletter_post", param: "postId" },
  },
  {
    method: "POST",
    path: "/api/admin/newsletter/posts/{postId}/archive",
    action: "newsletter.post_archived",
    target: { type: "newsletter_post", param: "postId" },
  },
  {
    method: "POST",
    path: "/api/admin/newsletter/posts/{postId}/send/cancel",
    action: "newsletter.send_cancelled",
    target: { type: "newsletter_post", param: "postId" },
  },
  {
    method: "POST",
    path: "/api/admin/newsletter/posts/{postId}/send/resume",
    action: "newsletter.send_resumed",
    target: { type: "newsletter_post", param: "postId" },
  },
  {
    method: "POST",
    path: "/api/admin/newsletter/posts/{postId}/test",
    action: "newsletter.test_sent",
    target: { type: "newsletter_post", param: "postId" },
  },
  {
    method: "PUT",
    path: "/api/admin/newsletter/settings",
    action: "newsletter.settings_updated",
  },
  // The podcast (PRD 122, part A): the show both feeds describe.
  {
    method: "PUT",
    path: "/api/admin/newsletter/podcast",
    action: "newsletter.podcast_updated",
  },
  {
    method: "POST",
    path: "/api/admin/newsletter/dns-check",
    action: "newsletter.dns_checked",
  },
  {
    method: "POST",
    path: "/api/admin/newsletter/resume",
    action: "newsletter.sending_resumed",
  },
  {
    method: "POST",
    path: "/api/admin/newsletter/suppressions",
    action: "newsletter.suppression_added",
    target: { type: "suppression", body: "email" },
  },
  {
    method: "DELETE",
    path: "/api/admin/newsletter/suppressions/{email}",
    action: "newsletter.suppression_removed",
    target: { type: "suppression", param: "email" },
  },
  {
    method: "POST",
    path: "/api/admin/newsletter/pages",
    action: "newsletter.pages_added",
  },
  // Growing it (part B): welcome emails, referrals and their milestones.
  // A reward granted and a subject test decided are recorded by the service.
  {
    method: "PUT",
    path: "/api/admin/newsletter/welcome/{id}",
    action: "newsletter.welcome_updated",
    target: { type: "welcome_email", param: "id" },
  },
  {
    method: "POST",
    path: "/api/admin/newsletter/welcome/{id}/test",
    action: "newsletter.welcome_test_sent",
    target: { type: "welcome_email", param: "id" },
  },
  {
    method: "PUT",
    path: "/api/admin/newsletter/referrals",
    action: "newsletter.referrals_updated",
  },
  {
    method: "POST",
    path: "/api/admin/newsletter/rewards",
    action: "newsletter.reward_created",
    target: { type: "referral_reward", response: "id" },
  },
  {
    method: "PUT",
    path: "/api/admin/newsletter/rewards/{rewardId}",
    action: "newsletter.reward_updated",
    target: { type: "referral_reward", param: "rewardId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/newsletter/rewards/{rewardId}",
    action: "newsletter.reward_deleted",
    target: { type: "referral_reward", param: "rewardId" },
  },
  // Imports (part C1). An import records its counts, never the files: a
  // subscriber export holds addresses.
  {
    method: "POST",
    path: "/api/admin/newsletter/imports",
    action: "newsletter.imported",
    target: { type: "newsletter_import", response: "id" },
    routeDetails: true,
  },
  // Translated posts and recommendations (PRD 100, part C2).
  {
    method: "PUT",
    path: "/api/admin/newsletter/posts/{postId}/translations/{language}",
    action: "newsletter.translation_saved",
    target: { type: "newsletter_post", param: "postId" },
    routeDetails: true,
  },
  {
    method: "POST",
    path: "/api/admin/newsletter/posts/{postId}/translations/{language}/publish",
    action: "newsletter.translation_published",
    target: { type: "newsletter_post", param: "postId" },
  },
  {
    method: "POST",
    path: "/api/admin/newsletter/posts/{postId}/translations/{language}/unpublish",
    action: "newsletter.translation_unpublished",
    target: { type: "newsletter_post", param: "postId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/newsletter/posts/{postId}/translations/{language}",
    action: "newsletter.translation_deleted",
    target: { type: "newsletter_post", param: "postId" },
  },
  {
    method: "POST",
    path: "/api/admin/newsletter/recommendations",
    action: "newsletter.recommendation_created",
    target: { type: "newsletter_recommendation", response: "id" },
  },
  {
    method: "POST",
    path: "/api/admin/newsletter/recommendations/order",
    action: "newsletter.recommendations_reordered",
  },
  {
    method: "PUT",
    path: "/api/admin/newsletter/recommendations/{id}",
    action: "newsletter.recommendation_updated",
    target: { type: "newsletter_recommendation", param: "id" },
  },
  {
    method: "DELETE",
    path: "/api/admin/newsletter/recommendations/{id}",
    action: "newsletter.recommendation_deleted",
    target: { type: "newsletter_recommendation", param: "id" },
  },
  // Product feeds and Meta's events (PRD 103, part A). A feed's address
  // holds its token, so a rotation records no details.
  {
    method: "POST",
    path: "/api/admin/store/feeds",
    action: "store.feed_created",
    target: { type: "feed", response: "id" },
  },
  {
    method: "PUT",
    path: "/api/admin/store/feeds/{feedId}",
    action: "store.feed_updated",
    target: { type: "feed", param: "feedId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/store/feeds/{feedId}",
    action: "store.feed_deleted",
    target: { type: "feed", param: "feedId" },
  },
  {
    method: "POST",
    path: "/api/admin/store/feeds/{feedId}/token",
    action: "store.feed_token_rotated",
    target: { type: "feed", param: "feedId" },
  },
  {
    method: "PUT",
    path: "/api/admin/store/feed-products/{productId}",
    action: "store.feed_product_updated",
    target: { type: "product", param: "productId" },
  },
  {
    method: "PUT",
    path: "/api/admin/store/feed-categories",
    action: "store.feed_categories_updated",
  },
  {
    method: "POST",
    path: "/api/admin/store/feeds/{feedId}/push",
    action: "store.feed_push_resumed",
    target: { type: "feed", param: "feedId" },
  },
  {
    method: "PUT",
    path: "/api/admin/store/meta",
    action: "store.meta_settings_updated",
  },
  {
    method: "POST",
    path: "/api/admin/store/meta/resume",
    action: "store.meta_resumed",
  },
  {
    method: "PUT",
    path: "/api/admin/store/meta/platforms/{platform}",
    action: "store.ad_platform_settings_updated",
  },
  {
    method: "POST",
    path: "/api/admin/store/meta/platforms/{platform}/resume",
    action: "store.ad_platform_resumed",
  },
  // Ad spend (PRD 103, part B): "Import now" reads Meta at once.
  {
    method: "POST",
    path: "/api/admin/analytics/ads/import",
    action: "analytics.ad_spend_imported",
  },
];
