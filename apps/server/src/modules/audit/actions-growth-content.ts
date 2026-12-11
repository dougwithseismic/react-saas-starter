import type { AuditRule } from "./actions-shared.js";

export const growthContentAuditRules: AuditRule[] = [
  // Affiliates.
  {
    method: "POST",
    path: "/api/admin/affiliates/flags/{flagId}",
    action: "affiliate.flag_reviewed",
    target: { type: "affiliate_flag", param: "flagId" },
  },
  {
    method: "POST",
    path: "/api/admin/affiliates/groups",
    action: "affiliate_group.created",
    target: { type: "affiliate_group", response: "id" },
  },
  {
    method: "PATCH",
    path: "/api/admin/affiliates/groups/{groupId}",
    action: "affiliate_group.updated",
    target: { type: "affiliate_group", param: "groupId" },
  },
  {
    method: "POST",
    path: "/api/admin/affiliates/groups/{groupId}/default",
    action: "affiliate_group.made_default",
    target: { type: "affiliate_group", param: "groupId" },
  },
  {
    method: "POST",
    path: "/api/admin/affiliates/groups/{groupId}/archive",
    action: "affiliate_group.archived",
    target: { type: "affiliate_group", param: "groupId" },
  },
  {
    method: "POST",
    path: "/api/admin/affiliates/invites",
    action: "affiliate_invite.created",
    target: { type: "affiliate_invite", response: "id" },
  },
  {
    method: "DELETE",
    path: "/api/admin/affiliates/invites/{inviteId}",
    action: "affiliate_invite.revoked",
    target: { type: "affiliate_invite", param: "inviteId" },
  },
  {
    method: "POST",
    path: "/api/admin/affiliates/payouts",
    action: "affiliate.payout_recorded",
    target: { type: "affiliate", body: "affiliateId" },
  },
  {
    method: "POST",
    path: "/api/admin/affiliates/{affiliateId}/decision",
    action: "affiliate.decided",
    target: { type: "affiliate", param: "affiliateId" },
  },
  {
    method: "PUT",
    path: "/api/admin/affiliates/{affiliateId}/rate",
    action: "affiliate.rate_changed",
    target: { type: "affiliate", param: "affiliateId" },
  },
  {
    method: "PUT",
    path: "/api/admin/affiliates/{affiliateId}/group",
    action: "affiliate.group_changed",
    target: { type: "affiliate", param: "affiliateId" },
  },
  {
    method: "POST",
    path: "/api/admin/affiliates/{affiliateId}/links",
    action: "affiliate.link_created",
    target: { type: "affiliate", param: "affiliateId" },
  },
  {
    method: "PATCH",
    path: "/api/admin/affiliates/{affiliateId}/links/{linkId}",
    action: "affiliate.link_updated",
    target: { type: "affiliate", param: "affiliateId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/affiliates/{affiliateId}/links/{linkId}",
    action: "affiliate.link_deleted",
    target: { type: "affiliate", param: "affiliateId" },
  },
  // Coupon codes (PRD 45).
  {
    method: "POST",
    path: "/api/admin/affiliates/{affiliateId}/coupons",
    action: "affiliate.coupon_created",
    target: { type: "affiliate", param: "affiliateId" },
  },
  {
    method: "PATCH",
    path: "/api/admin/affiliates/{affiliateId}/coupons/{couponId}",
    action: "affiliate.coupon_updated",
    target: { type: "affiliate", param: "affiliateId" },
  },
  // Answers library (PRD 34).
  {
    method: "POST",
    path: "/api/admin/answers",
    action: "answer.created",
    target: { type: "answer", response: "id" },
  },
  {
    method: "PATCH",
    path: "/api/admin/answers/{answerId}",
    action: "answer.updated",
    target: { type: "answer", param: "answerId" },
  },
  {
    method: "POST",
    path: "/api/admin/answers/{answerId}/publish",
    action: "answer.published",
    target: { type: "answer", param: "answerId" },
  },
  {
    method: "POST",
    path: "/api/admin/answers/{answerId}/unpublish",
    action: "answer.unpublished",
    target: { type: "answer", param: "answerId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/answers/{answerId}",
    action: "answer.deleted",
    target: { type: "answer", param: "answerId" },
  },
  // Agents' revisions of live answers (PRD 59).
  {
    method: "POST",
    path: "/api/admin/answers/{answerId}/revision/publish",
    action: "answer.revision_published",
    target: { type: "answer", param: "answerId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/answers/{answerId}/revision",
    action: "answer.revision_discarded",
    target: { type: "answer", param: "answerId" },
  },
  // Translated answers (PRD 60).
  {
    method: "POST",
    path: "/api/admin/answers/{answerId}/translations",
    action: "answer.translation_created",
    target: { type: "answer", param: "answerId" },
  },
  {
    method: "PATCH",
    path: "/api/admin/answers/{answerId}/translations/{language}",
    action: "answer.translation_updated",
    target: { type: "answer", param: "answerId" },
  },
  {
    method: "POST",
    path: "/api/admin/answers/{answerId}/translations/{language}/publish",
    action: "answer.translation_published",
    target: { type: "answer", param: "answerId" },
  },
  {
    method: "POST",
    path: "/api/admin/answers/{answerId}/translations/{language}/unpublish",
    action: "answer.translation_unpublished",
    target: { type: "answer", param: "answerId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/answers/{answerId}/translations/{language}",
    action: "answer.translation_deleted",
    target: { type: "answer", param: "answerId" },
  },
  // The glossary (PRD 96). A slug change on a published term is recorded
  // as glossary.renamed too, by the route.
  {
    method: "POST",
    path: "/api/admin/glossary",
    action: "glossary.created",
    target: { type: "glossary_term", response: "id" },
  },
  {
    method: "PATCH",
    path: "/api/admin/glossary/{termId}",
    action: "glossary.updated",
    target: { type: "glossary_term", param: "termId" },
  },
  {
    method: "POST",
    path: "/api/admin/glossary/{termId}/publish",
    action: "glossary.published",
    target: { type: "glossary_term", param: "termId" },
  },
  {
    method: "POST",
    path: "/api/admin/glossary/{termId}/unpublish",
    action: "glossary.unpublished",
    target: { type: "glossary_term", param: "termId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/glossary/{termId}",
    action: "glossary.deleted",
    target: { type: "glossary_term", param: "termId" },
  },
  {
    method: "POST",
    path: "/api/admin/glossary/{termId}/revision/publish",
    action: "glossary.revision_published",
    target: { type: "glossary_term", param: "termId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/glossary/{termId}/revision",
    action: "glossary.revision_discarded",
    target: { type: "glossary_term", param: "termId" },
  },
  // An import (PRD 96, part B) records its counts, never the file.
  {
    method: "POST",
    path: "/api/admin/glossary/import",
    action: "glossary.imported",
    routeDetails: true,
  },
  // A term's translations (PRD 96, part B), each against the term.
  {
    method: "POST",
    path: "/api/admin/glossary/{termId}/translations",
    action: "glossary.translation_created",
    target: { type: "glossary_term", param: "termId" },
  },
  {
    method: "PATCH",
    path: "/api/admin/glossary/{termId}/translations/{language}",
    action: "glossary.translation_updated",
    target: { type: "glossary_term", param: "termId" },
  },
  {
    method: "POST",
    path: "/api/admin/glossary/{termId}/translations/{language}/publish",
    action: "glossary.translation_published",
    target: { type: "glossary_term", param: "termId" },
  },
  {
    method: "POST",
    path: "/api/admin/glossary/{termId}/translations/{language}/unpublish",
    action: "glossary.translation_unpublished",
    target: { type: "glossary_term", param: "termId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/glossary/{termId}/translations/{language}",
    action: "glossary.translation_deleted",
    target: { type: "glossary_term", param: "termId" },
  },
  {
    method: "POST",
    path: "/api/admin/authors",
    action: "author.created",
    target: { type: "author", response: "id" },
  },
  {
    method: "PATCH",
    path: "/api/admin/authors/{authorId}",
    action: "author.updated",
    target: { type: "author", param: "authorId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/authors/{authorId}",
    action: "author.deleted",
    target: { type: "author", param: "authorId" },
  },
  {
    method: "POST",
    path: "/api/admin/topics",
    action: "topic.created",
    target: { type: "topic", response: "id" },
  },
  {
    method: "PATCH",
    path: "/api/admin/topics/{topicId}",
    action: "topic.updated",
    target: { type: "topic", param: "topicId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/topics/{topicId}",
    action: "topic.deleted",
    target: { type: "topic", param: "topicId" },
  },
  // Agent tools.
  {
    method: "PATCH",
    path: "/api/admin/agent-tools/{name}",
    action: "agent_tool.updated",
    target: { type: "agent_tool", param: "name" },
  },
  {
    method: "POST",
    path: "/api/admin/agent-tools/proposals/{proposalId}/approve",
    action: "agent_proposal.approved",
    target: { type: "agent_proposal", param: "proposalId" },
  },
  {
    method: "POST",
    path: "/api/admin/agent-tools/proposals/{proposalId}/decline",
    action: "agent_proposal.declined",
    target: { type: "agent_proposal", param: "proposalId" },
  },
  // Jobs for your agent (PRD 152). Agents' claims and finishes are tool
  // calls, recorded as agent_tool.called.
  {
    method: "POST",
    path: "/api/admin/agent-jobs/schedules",
    action: "agent_job.schedule_created",
    target: { type: "agent_job_schedule", response: "id" },
  },
  // A ready-made job (part B): its details name the template.
  {
    method: "POST",
    path: "/api/admin/agent-jobs/schedules/from-template",
    action: "agent_job.schedule_created",
    target: { type: "agent_job_schedule", response: "id" },
  },
  {
    method: "PATCH",
    path: "/api/admin/agent-jobs/schedules/{scheduleId}",
    action: "agent_job.schedule_updated",
    target: { type: "agent_job_schedule", param: "scheduleId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/agent-jobs/schedules/{scheduleId}",
    action: "agent_job.schedule_deleted",
    target: { type: "agent_job_schedule", param: "scheduleId" },
  },
  {
    method: "POST",
    path: "/api/admin/agent-jobs/schedules/{scheduleId}/run",
    action: "agent_job.schedule_run",
    target: { type: "agent_job_schedule", param: "scheduleId" },
  },
  {
    method: "POST",
    path: "/api/admin/agent-jobs/{jobId}/cancel",
    action: "agent_job.cancelled",
    target: { type: "agent_job", param: "jobId" },
  },
  // MCP analytics (PRD 113): full capture and sending to PostHog.
  {
    method: "PATCH",
    path: "/api/admin/mcp-analytics/settings",
    action: "mcp_analytics.settings_updated",
  },
  // Marking what agents found missing (PRD 113, part B); details hold the
  // group and its new status.
  {
    method: "PATCH",
    path: "/api/admin/mcp-analytics/missing/{key}",
    action: "mcp_analytics.capability_updated",
  },
  // Removing the sample agent activity (PRD 113, part A2); details hold how
  // many calls went.
  {
    method: "DELETE",
    path: "/api/admin/mcp-analytics/samples",
    action: "mcp_analytics.samples_removed",
  },
  // Audience.
  {
    method: "PATCH",
    path: "/api/admin/audience/enquiries/{enquiryId}",
    action: "enquiry.status_changed",
    target: { type: "enquiry", param: "enquiryId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/audience/subscribers/{subscriberId}",
    action: "subscriber.deleted",
    target: { type: "subscriber", param: "subscriberId" },
  },
  {
    method: "POST",
    path: "/api/admin/audience/downloads",
    action: "download.created",
    target: { type: "download", response: "id" },
  },
  {
    method: "PATCH",
    path: "/api/admin/audience/downloads/{downloadId}",
    action: "download.updated",
    target: { type: "download", param: "downloadId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/audience/downloads/{downloadId}",
    action: "download.deleted",
    target: { type: "download", param: "downloadId" },
  },
  // Support chat (PRD 140): Admin → Support. A message's words aren't
  // kept here, only its kind (the route says).
  {
    method: "POST",
    path: "/api/admin/support/conversations/{conversationId}/messages",
    action: "support.message_sent",
    target: { type: "support_conversation", param: "conversationId" },
    routeDetails: true,
  },
  {
    method: "PATCH",
    path: "/api/admin/support/conversations/{conversationId}",
    action: "support.conversation_updated",
    target: { type: "support_conversation", param: "conversationId" },
  },
  {
    method: "PUT",
    path: "/api/admin/support/contacts/{contactId}/block",
    action: "support.contact_blocked",
    target: { type: "support_contact", param: "contactId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/support/contacts/{contactId}/block",
    action: "support.contact_unblocked",
    target: { type: "support_contact", param: "contactId" },
  },
  {
    method: "PUT",
    path: "/api/admin/support/settings",
    action: "support.settings_updated",
  },
  // Your agent answers support (PRD 142): its mode and name, its drafts
  // sent or discarded (the words stay in the conversation), and Make it an
  // answer.
  {
    method: "PUT",
    path: "/api/admin/support/agent",
    action: "support.agent_updated",
    routeDetails: true,
  },
  {
    method: "POST",
    path: "/api/admin/support/drafts/{draftId}/send",
    action: "support.draft_sent",
    target: { type: "support_conversation", response: "conversation.id" },
    routeDetails: true,
  },
  {
    method: "DELETE",
    path: "/api/admin/support/drafts/{draftId}",
    action: "support.draft_discarded",
    routeDetails: true,
  },
  {
    method: "POST",
    path: "/api/admin/support/conversations/{conversationId}/answer",
    action: "support.answer_drafted",
    target: { type: "support_conversation", param: "conversationId" },
    routeDetails: true,
  },
  // Say hi from Admin → Live (PRD 141, part B): the page they were on,
  // never the words, which the conversation keeps once their tab takes it.
  {
    method: "POST",
    path: "/api/admin/live/hello",
    action: "support.hello_said",
    routeDetails: true,
  },
  // Running support well (PRD 143): saved replies and who gets new
  // conversations.
  {
    method: "POST",
    path: "/api/admin/support/replies",
    action: "support.saved_reply_created",
    target: { type: "support_saved_reply", response: "id" },
  },
  {
    method: "PATCH",
    path: "/api/admin/support/replies/{replyId}",
    action: "support.saved_reply_updated",
    target: { type: "support_saved_reply", param: "replyId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/support/replies/{replyId}",
    action: "support.saved_reply_deleted",
    target: { type: "support_saved_reply", param: "replyId" },
  },
  {
    method: "PUT",
    path: "/api/admin/support/team",
    action: "support.team_updated",
  },
  // The support export (PRD 143): who asked, and which export; never what's
  // in it.
  {
    method: "POST",
    path: "/api/admin/support/export",
    action: "support.exported",
    routeDetails: true,
  },
  // Everything the site owns as a zip (PRD 134, part B): who asked, and
  // which export; never what's in it. Downloading it is a read, as with
  // the other exports, and isn't recorded.
  {
    method: "POST",
    path: "/api/admin/exports/site",
    action: "site.exported",
    routeDetails: true,
  },
  // The import of past conversations (PRD 143, part B2): its counts, never
  // the file (words, names and emails). Its check writes nothing and isn't
  // recorded (`auditSkip`).
  {
    method: "POST",
    path: "/api/admin/support/import",
    action: "support.imported",
    routeDetails: true,
  },
];
