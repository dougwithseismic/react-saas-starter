import { z } from "zod";
import { adminListQuerySchema } from "./admin.js";

/**
 * Every change the audit log records, with the label Admin → Audit shows.
 * The server maps each admin write route to one of these
 * (`apps/server/src/modules/audit/actions.ts`); a test fails when an admin
 * write route has none.
 */
export const auditActions = {
  "user.role_changed": "Changed role",
  "user.banned": "Banned",
  "user.unbanned": "Lifted ban",
  "user.session_revoked": "Revoked a session",
  "user.sessions_revoked": "Signed out everywhere",
  "user.impersonation_started": "Started impersonating",
  "user.impersonation_stopped": "Stopped impersonating",
  "impersonation.write": "Changed data while impersonating",
  // An admin's own passkeys: what admin changes are confirmed with.
  "user.passkey_added": "Added a passkey",
  "user.passkey_removed": "Removed a passkey",
  // Anyone's personal access tokens for the MCP endpoint (PRD 46).
  "user.token_created": "Made an access token",
  "user.token_revoked": "Revoked an access token",
  // A member's profile, changed or reset by an admin (PRD 101, part A2).
  "user.profile_updated": "Changed a member's profile",
  "user.profile_reset": "Reset a member's profile",
  // Fields every profile asks for (PRD 124, part A).
  "profile_field.created": "Added a profile field",
  "profile_field.updated": "Changed a profile field",
  "profile_field.deleted": "Deleted a profile field",
  "profile_field.reordered": "Reordered the profile fields",
  // A copy of everything held about the person, which they asked for (PRD 71).
  "user.data_exported": "Asked for a copy of their data",
  // An organisation owner's single sign-on settings (PRD 64).
  "organization.sso_saved": "Saved single sign-on settings",
  "organization.sso_removed": "Removed single sign-on",
  "organization.sso_domain_verified": "Verified the single sign-on domain",
  "organization.sso_required_changed":
    "Turned required single sign-on on or off",
  // An organisation's members and settings, by its people (PRD 68).
  "organization.created": "Created the organisation",
  "organization.member_invited": "Invited a member",
  "organization.invitation_cancelled": "Cancelled an invitation",
  "organization.invitation_rejected": "Declined an invitation",
  "organization.member_joined": "Joined the organisation",
  "organization.member_removed": "Removed a member",
  "organization.member_role_changed": "Changed a member's role",
  "organization.member_left": "Left the organisation",
  "organization.updated": "Renamed or edited the organisation",
  "organization.deleted": "Deleted the organisation",
  // A copy of the organisation's records, which an owner asked for (PRD 71).
  "organization.data_exported": "Exported the organisation's data",
  // Recorded from Stripe's webhook, with Stripe as the actor (PRD 68).
  "organization.plan_changed": "Changed the plan",
  "organization.seats_changed": "Changed the number of seats",
  // The workspace's plan key (PRD 150, part B), freed of a device in
  // Account → Billing by an owner or admin.
  "organization.license_activation_removed":
    "Deactivated the workspace's license key on a device",
  "page.template_installed": "Installed the site template",
  "page.created": "Created a page",
  "page.updated": "Edited a page",
  "page.password_changed": "Changed a page's password",
  "page.published": "Published a page",
  "page.unpublished": "Unpublished a page",
  "page.deleted": "Deleted a page",
  "page.import_redirected": "Redirected an imported page's old address",
  // Folders and many pages at once (PRD 80, part G).
  "page.moved": "Moved pages to new addresses",
  "page.bulk_changed": "Changed several pages at once",
  "page.duplicated": "Duplicated a page",
  // Folder passwords and page templates (PRD 80, part H).
  "page.folder_password_changed": "Changed a folder's password",
  // Members-only content (PRD 94): a page's or a folder's access, by an
  // admin or an agent, and the site's default paywall.
  "page.access_changed": "Changed who can see a page",
  "paywall.default_changed": "Changed the site's default paywall",
  // Part B: the site's free reads a month.
  "paywall.meter_changed": "Changed the free reads a month",
  "page.template_saved": "Saved a page as a template",
  "page.template_updated": "Renamed a page template",
  "page.template_deleted": "Deleted a page template",
  // Page versions (PRD 81, part A).
  "page.version_restored": "Restored a page version to the draft",
  // Reusable components (PRD 78). Deleting one detaches its instances first.
  "component.created": "Created a component",
  "component.updated": "Edited a component",
  "component.published": "Published a component",
  "component.deleted": "Detached a component's instances and deleted it",
  "component.version_restored": "Restored a component version to the draft",
  // A deleted one nothing holds any more, gone for good with its versions.
  "component.purged": "Purged a deleted component and its versions",
  // Explore (PRD 109): an agent's variants saved as drafts, and one applied
  // to the main's draft (publishing it is component.published).
  "component.variants_saved": "Saved an agent's variants as drafts",
  "component.variant_applied": "Applied a variant to a component's main",
  // Design tasks an admin asks their agent for, and their status changes.
  "design_task.created": "Asked an agent for designs",
  "design_task.updated": "Changed a design task's status",
  // Notes pinned on components (PRD 111), and sending them to the agent.
  // An agent replies or says one is fixed; only a person resolves one.
  "annotation.added": "Pinned a note on a component",
  "annotation.replied": "Replied to a note",
  "annotation.edited": "Edited a note",
  "annotation.deleted": "Deleted a note",
  "annotation.resolved": "Resolved a note",
  "annotation.reopened": "Reopened a note",
  "annotation.fix_requested": "Sent notes to the agent to fix",
  "annotation.marked_fixed": "Marked a note fixed",
  // Clear resolved (part B): archived, never deleted.
  "annotation.cleared": "Cleared resolved notes",
  // Ship (PRD 112): review boards, reviewers' decisions on a version, and a
  // publish from Ship, beside each part's own published entry.
  "review_board.created": "Sent design changes for review",
  "review_board.updated": "Sent a new version of a review board",
  "review_board.screenshots_added": "Added screenshots to a review board",
  "review_board.approved": "Approved a review board",
  "review_board.changes_requested": "Asked for changes on a review board",
  "review_board.published": "Published design changes from Ship",
  // Part B: a pull request asked of the admin's agent, and the setting that
  // makes Ship publish only approved boards.
  "design_task.pull_request_requested": "Asked an agent to open a pull request",
  "ship.settings_updated": "Changed Ship's settings",
  // Preview links and scheduling (PRD 81, part B). A scheduled publish is
  // recorded as page.published, as the admin who scheduled it.
  "page.preview_link_created": "Made a preview link",
  "page.preview_link_revoked": "Revoked a preview link",
  // A share link to a compare of two sides (PRD 110, part B).
  "page.compare_link_created": "Made a compare share link",
  "page.schedule_set": "Scheduled a page to publish or unpublish",
  "page.schedule_cancelled": "Cancelled a scheduled publish or unpublish",
  // Comments in the page editor (PRD 83, part A).
  "page.comment_added": "Commented on a page",
  "page.comment_replied": "Replied to a comment",
  "page.comment_edited": "Edited a comment",
  "page.comment_deleted": "Deleted a comment",
  "page.comment_resolved": "Resolved a comment",
  "page.comment_reopened": "Reopened a comment",
  // Overlays (PRD 79, part C); edits and publishing are page changes.
  "overlay.created": "Created an overlay",
  // Overlay priority and quiet time (PRD 88, part B).
  "overlay.reordered": "Changed the overlays' priority",
  "overlay.rules_updated": "Changed the overlays' quiet time",
  // Managing overlays (PRD 88, part C).
  "overlay.paused": "Paused an overlay",
  "overlay.resumed": "Resumed an overlay",
  "overlay.duplicated": "Duplicated an overlay",
  "overlay.renamed": "Changed an overlay's link name",
  "overlay.test_created": "Made a split test of an overlay",
  "site.settings_updated": "Changed the site settings",
  "site.redirect_removed": "Stopped a redirect",
  // Custom code and redirects (PRD 80).
  "site.code_updated": "Changed the site's custom code",
  "site.redirect_added": "Added a redirect",
  "site.redirect_updated": "Changed a redirect",
  "site.redirect_deleted": "Deleted a redirect",
  // The cookie banner (PRD 80, part D).
  "site.consent_updated": "Changed the cookie banner",
  // Response headers and fixed-path files (PRD 80, part E).
  "site.headers_updated": "Changed the site's response headers",
  "site.file_saved": "Saved a site file",
  "site.file_deleted": "Deleted a site file",
  "site.redirects_deleted": "Deleted redirects",
  "site.redirects_imported": "Imported redirects",
  // Localised pages (PRD 54).
  "site.languages_updated": "Changed the site's languages",
  // Country targeting (PRD 61).
  "site.country_updated": "Changed the country header",
  // Members' home (PRD 101).
  "site.members_home_updated": "Changed members' home",
  // Coming soon and maintenance mode (PRD 92). A launch at its set time is
  // recorded as site.status_changed, as the admin who set it.
  "site.status_changed": "Changed the site's status",
  // Site styles (PRD 77, part B).
  "site.styles_saved": "Changed the site's draft styles",
  "site.styles_published": "Published the site's styles",
  "site.styles_discarded": "Discarded the site's draft styles",
  "site.font_added": "Added a Google font to the media library",
  // Everything the site owns as one zip (PRD 134, part B).
  "site.exported": "Asked for everything the site owns as a zip",
  "site.preview_link_created": "Made a whole-site preview link",
  "site.preview_link_revoked": "Revoked a whole-site preview link",
  "page.keep_open_changed": "Kept a page open, or stopped",
  "page.translation_created": "Started a translation",
  "page.translation_updated": "Edited a translation",
  "page.translation_published": "Published a translation",
  "page.translation_unpublished": "Unpublished a translation",
  "page.translation_deleted": "Deleted a translation",
  // Agents' page edits (PRD 58).
  "page.edit_accepted": "Accepted an agent's page edit",
  "page.edit_declined": "Declined an agent's page edit",
  "alerts.settings_updated": "Changed the admin alerts",
  "alerts.test_sent": "Sent a test alert",
  "alerts.delivery_retried": "Retried an alert",
  // Automations (PRD 82): part A, and part B's site audit Run now.
  "automation.updated": "Changed an automation",
  "automation.test_sent": "Sent a test automation",
  "automation.audit_run": "Ran the site audit",
  // Automations for people (PRD 123, part A).
  "automation.flow_created": "Made an automation",
  "automation.flow_updated": "Edited an automation",
  "automation.flow_turned": "Turned an automation on or off",
  "automation.flow_deleted": "Deleted an automation",
  "automation.flow_test_sent": "Sent a test of an automation's email",
  // Segments of people (PRD 123, part B).
  "automation.segment_created": "Made a segment",
  "automation.segment_updated": "Edited a segment",
  "automation.segment_deleted": "Deleted a segment",
  // Outbound webhooks (PRD 67). The secret is never recorded.
  "webhook.created": "Added a webhook",
  "webhook.updated": "Edited a webhook",
  "webhook.deleted": "Deleted a webhook",
  "webhook.secret_rolled": "Rolled a webhook's secret",
  "webhook.test_sent": "Sent a test webhook",
  "webhook.redelivered": "Redelivered a webhook",
  // Forms (PRD 73).
  "form.created": "Created a form",
  "form.updated": "Edited a form",
  "form.published": "Published a form",
  "form.closed": "Closed a form",
  "form.reopened": "Reopened a form",
  "form.duplicated": "Duplicated a form",
  "form.deleted": "Deleted a form",
  "form.submissions_updated": "Updated form submissions",
  "form.submission_added": "Added a form submission by hand",
  "form.submission_edited": "Edited a form submission",
  // The media library (PRD 75).
  "media.uploaded": "Uploaded a file",
  "media.updated": "Edited a file's details",
  "media.replaced": "Replaced a file",
  "media.deleted": "Deleted a file",
  "media.bulk_deleted": "Moved files to the bin",
  "media.bulk_restored": "Restored files from the bin",
  "media.purged": "Removed a binned file for good",
  "media.bin_emptied": "Emptied the media bin",
  "media.uses_replaced": "Replaced a file everywhere it's used",
  "media.restored": "Restored a binned file that's in use",
  "media.bulk_moved": "Moved several files to a folder",
  // Form destinations (PRD 74).
  "form.destination_added": "Added a form destination",
  "form.destination_updated": "Changed a form destination",
  "form.destination_removed": "Removed a form destination",
  "form.destination_tested": "Tested a form destination",
  "form.delivery_retried": "Sent a form answer again",
  "page_rule.created": "Showed a variant to an audience",
  "page_rule.removed": "Stopped showing a variant to an audience",
  "experiment.created": "Created an experiment",
  "experiment.updated": "Edited an experiment",
  "experiment.variant_updated": "Edited a variant",
  "experiment.variant_rebased": "Rebased a variant on the live page",
  "experiment.duplicated": "Duplicated an experiment",
  "experiment.deleted": "Deleted an experiment",
  "experiment.status_changed": "Changed an experiment's status",
  "experiment.winner_applied": "Applied a variant to its page",
  "affiliate.flag_reviewed": "Reviewed a flag",
  "affiliate.decided": "Decided an application",
  "affiliate.rate_changed": "Changed a commission rate",
  "affiliate.group_changed": "Moved to a group",
  "affiliate.payout_recorded": "Recorded a payout",
  "affiliate.link_created": "Created a referral link",
  "affiliate.link_updated": "Edited a referral link",
  "affiliate.link_deleted": "Deleted a referral link",
  "affiliate.coupon_created": "Created a coupon code",
  "affiliate.coupon_updated": "Turned a coupon code on or off",
  "affiliate_group.created": "Created a group",
  "affiliate_group.updated": "Edited a group",
  "affiliate_group.made_default": "Made a group the default",
  "affiliate_group.archived": "Archived a group",
  "affiliate_invite.created": "Created an invite",
  "affiliate_invite.revoked": "Revoked an invite",
  // Answers library (PRD 34).
  "answer.created": "Created an answer",
  "answer.updated": "Edited an answer",
  "answer.published": "Published an answer",
  "answer.unpublished": "Unpublished an answer",
  "answer.deleted": "Deleted an answer",
  // Members-only answers (PRD 94, part B).
  "answer.access_changed": "Changed who can read an answer",
  // Agents' revisions of live answers (PRD 59).
  "answer.revision_published": "Published an agent's revision",
  "answer.revision_discarded": "Discarded an agent's revision",
  // Translated answers (PRD 60).
  "answer.translation_created": "Started an answer translation",
  "answer.translation_updated": "Edited an answer translation",
  "answer.translation_published": "Published an answer translation",
  "answer.translation_unpublished": "Unpublished an answer translation",
  "answer.translation_deleted": "Deleted an answer translation",
  "author.created": "Added an author",
  "author.updated": "Edited an author",
  "author.deleted": "Deleted an author",
  "topic.created": "Added a topic",
  "topic.updated": "Edited a topic",
  "topic.deleted": "Deleted a topic",
  // The glossary (PRD 96).
  "glossary.created": "Added a glossary term",
  "glossary.updated": "Edited a glossary term",
  "glossary.renamed": "Moved a glossary term to a new address",
  "glossary.published": "Published a glossary term",
  "glossary.unpublished": "Unpublished a glossary term",
  "glossary.deleted": "Deleted a glossary term",
  "glossary.revision_published": "Published an agent's revision of a term",
  "glossary.revision_discarded": "Discarded an agent's revision of a term",
  "glossary.imported": "Imported glossary terms",
  "glossary.translation_created": "Started a glossary term's translation",
  "glossary.translation_updated": "Edited a glossary term's translation",
  "glossary.translation_published": "Published a glossary term's translation",
  "glossary.translation_unpublished":
    "Unpublished a glossary term's translation",
  "glossary.translation_deleted": "Deleted a glossary term's translation",
  "agent_tool.updated": "Changed an agent tool",
  "agent_tool.called": "Ran a write tool",
  "agent_proposal.approved": "Approved an agent's proposal",
  "agent_proposal.declined": "Declined an agent's proposal",
  // Jobs for your agent (PRD 152): schedules, and jobs an admin cancels.
  "agent_job.schedule_created": "Added a schedule for your agent",
  "agent_job.schedule_updated": "Changed a schedule for your agent",
  "agent_job.schedule_deleted": "Deleted a schedule for your agent",
  "agent_job.schedule_run": "Left a job for your agent now",
  "agent_job.cancelled": "Cancelled a job for your agent",
  "mcp_analytics.settings_updated": "Changed the MCP analytics settings",
  "mcp_analytics.capability_updated": "Marked a missing agent capability",
  // Sample agent activity (PRD 113, part A2): the site patch or the sample
  // data script adds it; an admin or the script removes it.
  "mcp_analytics.samples_added": "Added the sample agent activity",
  "mcp_analytics.samples_removed": "Removed the sample agent activity",
  "enquiry.status_changed": "Changed an enquiry's status",
  "subscriber.deleted": "Deleted a subscriber",
  "download.created": "Created a download",
  "download.updated": "Edited a download",
  "download.deleted": "Deleted a download",
  // The store (PRD 93, part A).
  "store.product_created": "Added a product",
  "store.product_updated": "Edited a product",
  "store.product_deleted": "Deleted a product",
  "store.category_created": "Added a category",
  "store.category_updated": "Edited a category",
  "store.category_deleted": "Deleted a category",
  "store.categories_reordered": "Reordered the categories",
  "store.settings_updated": "Changed the store settings",
  "store.pages_added": "Added the store's pages",
  // The template's sample products (PRD 98).
  "store.samples_added": "Added the sample products",
  "store.samples_removed": "Removed the sample products",
  // A sample given its payment plan or order bump by the site patch (PRD
  // 126).
  "store.sample_offers_added":
    "Gave a sample product its payment plan or order bump",
  // A course sold alone in the store (PRD 99, part C1).
  "store.course_sale_updated": "Changed a course's sale in the store",
  // Courses (PRD 99, part A).
  "course.created": "Added a course",
  "course.updated": "Edited a course",
  "course.deleted": "Deleted a course",
  "course.outline_updated": "Changed a course's outline",
  "course.lesson_added": "Added a lesson",
  "course.lesson_updated": "Edited a lesson",
  "course.lesson_deleted": "Deleted a lesson",
  "course.pages_added": "Added the course pages",
  // Events for anyone (PRD 147).
  "events.pages_added": "Added the event pages",
  "events.samples_added": "Added the sample events",
  "events.tickets_saved": "Changed an event's tickets",
  "events.ticket_request_answered": "Answered a ticket request",
  "events.tickets_refunded": "Refunded a cancelled event's tickets",
  "events.door_link_made": "Made an event's door staff link",
  "events.door_link_closed": "Turned an event's door staff link off",
  // Part C2: messages to an event's attendees.
  "events.message_created": "Started a message to an event's attendees",
  "events.message_saved": "Saved a message to an event's attendees",
  "events.message_deleted": "Deleted a draft message to an event's attendees",
  "events.message_tested": "Sent themselves a test of a message to attendees",
  "events.message_sent": "Sent a message to an event's attendees",
  // PRD 155, part C: event designs, and each event's.
  "events.design_created": "Added an event design",
  "events.design_duplicated": "Duplicated an event design",
  "events.design_renamed": "Renamed an event design",
  "events.design_default_set": "Made an event design the default",
  "events.design_deleted": "Deleted an event design",
  "events.design_chosen": "Chose an event's design",
  // PRD 156, part A2: product and category designs, and each one's.
  "store.product_design_created": "Added a product design",
  "store.product_design_duplicated": "Duplicated a product design",
  "store.product_design_renamed": "Renamed a product design",
  "store.product_design_default_set": "Made a product design the default",
  "store.product_design_deleted": "Deleted a product design",
  "store.product_design_chosen": "Chose a product's design",
  "store.category_design_created": "Added a category design",
  "store.category_design_duplicated": "Duplicated a category design",
  "store.category_design_renamed": "Renamed a category design",
  "store.category_design_default_set": "Made a category design the default",
  "store.category_design_deleted": "Deleted a category design",
  "store.category_design_chosen": "Chose a category's design",
  // PRD 156, part C2: course designs, and each course's.
  "course.design_created": "Added a course design",
  "course.design_duplicated": "Duplicated a course design",
  "course.design_renamed": "Renamed a course design",
  "course.design_default_set": "Made a course design the default",
  "course.design_deleted": "Deleted a course design",
  "course.design_chosen": "Chose a course's design",
  // Courses (PRD 99, part B1): cohorts and students.
  "course.cohort_created": "Added a cohort",
  "course.cohort_updated": "Edited a cohort",
  "course.cohort_deleted": "Deleted a cohort",
  "course.student_enrolled": "Enrolled a student",
  "course.student_updated": "Moved a student to a cohort",
  "course.student_removed": "Removed a student from a course",
  "course.students_moved": "Moved the students in no cohort to a cohort",
  // Courses (PRD 99, part C2): imports and translations.
  "course.imported": "Imported a course or its students",
  "course.translation_saved": "Saved a course's translation",
  "course.translation_published": "Published a course's translation",
  "course.translation_unpublished": "Unpublished a course's translation",
  "course.translation_deleted": "Deleted a course's translation",
  "course.words_saved": "Saved the course pages' words in a language",
  // The site patch giving the sample course's free lesson its worked
  // examples, in place of a tour of the course page.
  "course.sample_free_lesson_updated":
    "Gave the sample course's free lesson its worked examples",
  "store.discount_created": "Added a discount code",
  "store.discount_updated": "Switched a discount code on or off",
  // Running the orders (PRD 93, part C).
  "store.order_fulfilled": "Marked an order fulfilled",
  "store.order_cancelled": "Cancelled an order",
  "store.order_refund_requested": "Refunded an order",
  "store.order_note_added": "Added a note to an order",
  "store.order_downloads_sent": "Sent an order's download links again",
  // Invoices (PRD 147, part C3).
  "store.invoice_updated": "Corrected the buyer's details on an invoice",
  // License keys (PRD 150, part A).
  "store.license_setting_saved": "Changed a product's license keys",
  "license.disabled": "Disabled a license key",
  "license.enabled": "Turned a license key back on",
  "license.activation_removed": "Removed a license key's activation",
  // Part B: whether a plan gives a key, and its activations.
  "store.license_plan_saved": "Changed a plan's license keys",
  // Bookings (PRD 153, part A).
  "booking.type_created": "Added a booking type",
  "booking.type_saved": "Changed a booking type",
  "booking.type_deleted": "Removed a booking type",
  "booking.availability_saved": "Changed the hours for bookings",
  "booking.time_off_added": "Added time off from bookings",
  "booking.time_off_removed": "Removed time off from bookings",
  "booking.cancelled": "Cancelled a booking",
  "booking.calendar_saved": "Connected a calendar to bookings",
  "booking.calendar_synced": "Read the bookings calendar again",
  "booking.calendar_removed": "Removed the bookings calendar",
  // Packages of sessions (PRD 153, part B2).
  "booking.package_created": "Added a package of sessions",
  "booking.package_saved": "Changed a package of sessions",
  "booking.package_deleted": "Removed a package of sessions",
  "booking.credits_adjusted": "Changed a buyer's sessions left",
  "store.product_suggested": "Suggested a product description",
  "store.product_suggestion_dismissed":
    "Dismissed a suggested product description",
  // The newsletter (PRD 100, part A). Every send, schedule, cancel and
  // suppression change is recorded.
  "newsletter.post_created": "Started a newsletter post",
  // Campaigns (PRD 145, part C): saved, sent and scheduled as posts.
  "newsletter.campaign_created": "Started a campaign",
  // Account emails edited in the admin (PRD 116, part B).
  "email.template_saved": "Edited an email template",
  "email.template_reset": "Reset an email template to its default",
  "email.template_test_sent": "Sent a test of an email template",
  "email.design_saved": "Changed the email design",
  "email.design_reset": "Put the email design back to the site's styles",
  "email.test_sent": "Sent a test of an email",
  // Templates for posts and automation emails (PRD 145, part B).
  "email.saved_template_created": "Saved an email as a template",
  "email.saved_template_updated": "Changed a saved email template",
  "email.saved_template_deleted": "Deleted a saved email template",
  // Emails built on the canvas (PRD 146, part C): an account email's draft
  // and publish, and any email's history, comments and share links.
  "email.account_draft_saved": "Changed the draft of an account email",
  "email.account_published": "Published an account email",
  "email.account_draft_discarded": "Discarded the draft of an account email",
  "email.account_reset": "Put an account email back to its default",
  "email.account_test_sent": "Sent a test of an account email's draft",
  "email.version_restored": "Restored an earlier version of an email",
  "email.preview_link_created": "Shared a draft of an email",
  "email.preview_link_revoked": "Turned off a link to an email's draft",
  "email.comment_added": "Commented on an email",
  "email.comment_replied": "Replied to a comment on an email",
  "email.comment_edited": "Edited a comment on an email",
  "email.comment_deleted": "Deleted a comment on an email",
  "email.comment_resolved": "Resolved a comment on an email",
  "email.comment_reopened": "Reopened a comment on an email",
  "newsletter.post_updated": "Edited a newsletter post",
  "newsletter.post_deleted": "Deleted a newsletter post",
  "newsletter.post_published": "Published a newsletter post",
  "newsletter.post_scheduled": "Scheduled a newsletter post",
  "newsletter.schedule_requested":
    "An agent asked to schedule a newsletter post",
  "newsletter.post_unscheduled": "Took a newsletter post off the schedule",
  "newsletter.post_archived": "Archived a newsletter post",
  "newsletter.send_started": "Started a newsletter send",
  "newsletter.send_cancelled": "Cancelled a newsletter send",
  "newsletter.send_resumed": "Resumed a newsletter send",
  "newsletter.send_paused": "Paused newsletter sending",
  "newsletter.test_sent": "Sent a test of a newsletter post",
  "newsletter.settings_updated": "Changed the newsletter's sending settings",
  "newsletter.podcast_updated": "Changed the podcast's settings",
  "newsletter.dns_checked": "Checked the newsletter's sending domain",
  "newsletter.sending_resumed": "Resumed newsletter sending",
  "newsletter.suppression_added": "Suppressed an address",
  "newsletter.suppression_removed": "Removed an address's suppression",
  "newsletter.pages_added": "Added the newsletter's pages",
  // Growing it (PRD 100, part B).
  "newsletter.welcome_updated": "Changed a welcome email",
  "newsletter.welcome_test_sent": "Sent a test of a welcome email",
  "newsletter.referrals_updated": "Turned newsletter referrals on or off",
  "newsletter.reward_created": "Added a referral milestone",
  "newsletter.reward_updated": "Changed a referral milestone",
  "newsletter.reward_deleted": "Deleted a referral milestone",
  "newsletter.translation_saved": "Saved a newsletter post's translation",
  "newsletter.translation_published":
    "Published a newsletter post's translation",
  "newsletter.translation_unpublished":
    "Unpublished a newsletter post's translation",
  "newsletter.translation_deleted": "Deleted a newsletter post's translation",
  "newsletter.recommendation_created": "Added a recommended newsletter",
  "newsletter.recommendations_reordered":
    "Reordered the recommended newsletters",
  "newsletter.recommendation_updated": "Changed a recommended newsletter",
  "newsletter.recommendation_deleted": "Removed a recommended newsletter",
  "newsletter.reward_granted": "Granted a referral reward",
  "newsletter.reward_claimed": "Enrolled a subscriber in a referral course",
  "newsletter.subject_test_decided": "Picked a subject line test's winner",
  // Imports from Substack, beehiiv, Ghost and Kit (PRD 100, part C1).
  "newsletter.imported": "Imported newsletter posts or subscribers",
  // The template's sample issues (PRD 106, part B).
  "newsletter.samples_added": "Added the newsletter's sample issues",
  // Hooks and jobs (PRD 105): the code is the buyer's, so only running it
  // from the admin is an admin write.
  "hook.retried": "Retried a hook run",
  "hook.test_sent": "Sent a test event to hooks",
  "hook.replayed": "Replayed an event to its hooks and integrations",
  "job.run_now": "Ran a scheduled job now",
  // Product feeds and Meta's events (PRD 103, part A).
  "store.feed_created": "Added a product feed",
  "store.feed_updated": "Changed a product feed",
  "store.feed_deleted": "Deleted a product feed",
  "store.feed_token_rotated": "Changed a product feed's private address",
  "store.feed_product_updated": "Changed a product's feed details",
  "store.feed_categories_updated": "Changed the categories' Google categories",
  "store.feed_push_resumed":
    "Sent a product feed's changes to Meta or Google again after it stopped",
  "store.meta_settings_updated": "Changed Meta's event settings",
  "store.meta_resumed": "Sent Meta's waiting events again after a pause",
  "store.ad_platform_settings_updated":
    "Changed Pinterest's or TikTok's event settings",
  "store.ad_platform_resumed":
    "Sent Pinterest's or TikTok's waiting events again after a pause",
  // Ad spend (PRD 103, part B).
  "analytics.ad_spend_imported": "Imported Meta ad spend now",
  // The community (PRD 102, part A1): Admin → Community, and what
  // moderators do to posts and replies.
  "community.space_created": "Added a community space",
  "community.space_updated": "Changed a community space",
  "community.space_deleted": "Deleted a community space",
  "community.group_created": "Added a group of community spaces",
  "community.group_updated": "Renamed a group of community spaces",
  "community.group_deleted": "Deleted a group of community spaces",
  "community.layout_updated": "Reordered the community's spaces",
  "community.moderator_added": "Made someone a community moderator",
  "community.moderator_removed": "Removed a community moderator",
  "community.settings_updated": "Changed the community's settings",
  "community.page_added": "Added the community's page",
  "community.post_hidden": "Hid a community post",
  "community.post_unhidden": "Showed a hidden community post again",
  "community.post_deleted": "Deleted a community post",
  "community.post_restored": "Restored a deleted community post",
  "community.post_pinned": "Pinned a community post",
  "community.post_unpinned": "Unpinned a community post",
  "community.post_closed": "Closed a community post to replies",
  "community.post_reopened": "Reopened a community post to replies",
  "community.post_moved": "Moved a community post to another space",
  "community.moderation_refused":
    "Was refused a moderation action outside their spaces",
  // Part A2.
  "community.post_approved": "Approved a held community post",
  "community.post_declined": "Declined a held community post",
  "community.report_resolved": "Settled a reported community post",
  // PRD 124, part A.
  "community.join_approved": "Approved a request to join the community",
  "community.join_declined": "Declined a request to join the community",
  "community.member_muted": "Muted someone in the community",
  "community.member_unmuted": "Unmuted someone in the community",
  "community.member_banned": "Banned someone from the community",
  "community.member_unbanned": "Lifted a community ban",
  "community.draft_published": "Published an agent's community draft",
  "community.draft_discarded": "Discarded an agent's community draft",
  // The template's sample spaces and posts (PRD 102, part A1 follow-up).
  "community.samples_added": "Added the sample community spaces",
  "community.chat_sample_added": "Added the sample chat space",
  // Events (PRD 102, part B).
  "community.event_created": "Added an event",
  "community.event_updated": "Changed an event",
  "community.event_cancelled": "Cancelled an event",
  "community.event_deleted": "Deleted an event",
  "community.event_replayed":
    "Turned a community event's recording into a lesson",
  // Levels and points (PRD 102, part C).
  "community.levels_updated": "Changed the community's levels and points",
  "community.points_adjusted": "Corrected a member's community points",
  "community.point_flag_dismissed":
    "Dismissed a possible reaction ring in the community",
  // The status page's incidents (PRD 72).
  "status.incident_opened": "Posted an incident on the status page",
  "status.incident_updated": "Updated an incident on the status page",
  "status.incident_resolved": "Resolved an incident on the status page",
  // Comments on lessons and posts (PRD 101, part B): Admin → Comments.
  "comment.approved": "Approved a held comment",
  "comment.hidden": "Hid a comment",
  "comment.unhidden": "Showed a hidden comment again",
  "comment.deleted": "Deleted a comment",
  "comment.reports_dismissed": "Dismissed the reports on a comment",
  "comment.pinned": "Pinned a comment",
  "comment.unpinned": "Unpinned a comment",
  "comment.member_muted": "Muted someone from commenting",
  "comment.member_unmuted": "Unmuted someone from commenting",
  "comment.settings_updated": "Changed the comment settings",
  "review.hidden": "Hid a review",
  "review.unhidden": "Showed a hidden review again",
  "review.settings_updated": "Changed the review settings",
  // Markers on a video's timeline (PRD 132).
  "video.marker_added": "Added a marker to a video",
  "video.marker_updated": "Changed a video's marker",
  "video.marker_deleted": "Deleted a video's marker",
  // Support chat (PRD 140): Admin → Support.
  "support.message_sent": "Replied to or noted on a support conversation",
  "support.conversation_updated":
    "Changed a support conversation's status or assignee",
  "support.contact_blocked": "Blocked someone from support",
  "support.contact_unblocked": "Let someone write to support again",
  "support.settings_updated": "Changed where the support chat shows",
  // Your agent answers support (PRD 142).
  "support.agent_updated": "Changed support's agent mode or name",
  "support.draft_sent": "Sent a support reply the agent drafted",
  "support.draft_discarded": "Discarded a support reply the agent drafted",
  "support.answer_drafted": "Made a support conversation into a draft answer",
  "support.sample_added": "Added the sample support conversation",
  // Say hi from Admin → Live (PRD 141, part B).
  "support.hello_said": "Said hi to a visitor from Admin → Live",
  // Running support well (PRD 143): saved replies and who gets new ones.
  "support.saved_reply_created": "Saved a support reply",
  "support.saved_reply_updated": "Changed a saved support reply",
  "support.saved_reply_deleted": "Deleted a saved support reply",
  "support.team_updated": "Changed who gets new support conversations",
  // Leaving with it (PRD 143, part B2).
  "support.exported": "Asked for every support conversation as a zip",
  "support.imported": "Imported past support conversations from a CSV",
  // Short links and QR codes (PRD 148).
  "link.created": "Made a short link",
  "link.updated": "Changed a short link",
  "link.restored": "Sent a short link back to an earlier destination",
  "link.swap_scheduled": "Scheduled a short link's swap",
  "link.swap_removed": "Removed a short link's scheduled swap",
  "link.shared": "Made a short link with Share",
  "link.variant_links_made":
    "Made a short link for each variant of an A/B test",
  "link.winner_picked": "Sent everyone to a short link's winning destination",
  "link.imported": "Made short links from a CSV",
  // Part C: the short domain, and links read from another tool's API.
  "link.domain_set": "Set the short links' own domain",
  "link.domain_checked": "Checked the short links' own domain",
  "link.domain_removed": "Stopped using the short links' own domain",
  "link.import_fetched": "Read links from another link tool to import",
  // Runtime feature flags (PRD 166).
  "flag.created": "Created a feature flag",
  "flag.updated": "Updated a feature flag",
  "flag.deleted": "Deleted a feature flag",
  // Public roadmap & feature voting (PRD 167).
  "roadmap.created": "Created a roadmap item",
  "roadmap.updated": "Updated a roadmap item",
  "roadmap.deleted": "Deleted a roadmap item",
  // Credit / token wallet & prepaid top-up packs (PRD 169).
  "credits.adjusted": "Adjusted a workspace's credit balance",
  // Customer health radar & NPS (PRD 170).
  "health.refreshed": "Refreshed workspace health scores",
  // Scoped Admin API keys (PRD 172).
  "admin_api_key.created": "Created an admin API key",
  "admin_api_key.revoked": "Revoked an admin API key",
  "admin_api_key.revoked_all": "Revoked all active admin API keys",
  // MCP & API security guardrails (PRD 175).
  "api_security.policy_updated": "Updated API and MCP security policy",
  // A write under /api/admin with no mapping yet. The route test keeps this
  // from happening; it exists so nothing goes unrecorded.
  "admin.request": "Other admin change",
} as const;
export type AuditAction = keyof typeof auditActions;
export const auditActionIds = Object.keys(auditActions) as [
  AuditAction,
  ...AuditAction[],
];
export const auditActionSchema = z.enum(auditActionIds);

export const auditTargetTypes = [
  "user",
  "organization",
  // An organisation's members and invitations (PRD 68).
  "member",
  "invitation",
  "session",
  "page",
  // Reusable components (PRD 78).
  "component",
  // Explore's design tasks (PRD 109).
  "design_task",
  // Notes pinned on components (PRD 111).
  "annotation",
  // Ship's review boards (PRD 112).
  "review_board",
  "experiment",
  "affiliate",
  "affiliate_flag",
  "affiliate_group",
  "affiliate_invite",
  "agent_tool",
  "agent_proposal",
  // Jobs for your agent (PRD 152).
  "agent_job",
  "agent_job_schedule",
  // Answers library (PRD 34).
  "answer",
  "author",
  "topic",
  // The glossary (PRD 96).
  "glossary_term",
  "subscriber",
  "enquiry",
  "download",
  // Outbound webhooks (PRD 67).
  "webhook",
  // Forms (PRD 73).
  "form",
  // The media library (PRD 75).
  "media",
  // Automations (PRD 82, part A): the recipe.
  "automation",
  // Automations for people (PRD 123, part A), and segments (part B).
  "automation_flow",
  "people_segment",
  // The store (PRD 93).
  "product",
  "category",
  // Courses (PRD 99).
  "course",
  "lesson",
  "cohort",
  "enrolment",
  "course_import",
  "discount",
  // Orders (PRD 93, part C).
  "order",
  // The newsletter (PRD 100).
  "newsletter_post",
  // An account email's template (PRD 116, part B), by its kind.
  "email_template",
  // Any email in Admin → Emails (PRD 145): `account.<kind>`, `newsletter.post`…
  "email",
  // A template saved for posts and automation emails (PRD 145, part B).
  "email_saved_template",
  "newsletter_send",
  "suppression",
  // Part B: welcome emails and referral milestones.
  "welcome_email",
  "referral_reward",
  // Part C1: an import from another platform.
  "newsletter_import",
  // Part C2: a newsletter it recommends.
  "newsletter_recommendation",
  // Product feeds (PRD 103).
  "feed",
  // The community (PRD 102).
  "community_space",
  "community_group",
  "community_post",
  "community_moderator",
  // Comments on lessons and posts (PRD 101, part B).
  "comment",
  // Events in the community (PRD 102, part B).
  "community_event",
  "request",
  // Hooks (PRD 105): a run, an event by its name (or by its id in the
  // outbox, for a replay), and a scheduled job by its name.
  "hook_run",
  "app_event",
  "app_job",
  // The status page's incidents (PRD 72).
  "status_incident",
  // A field every profile asks for (PRD 124).
  "profile_field",
  // A marker on a video's timeline (PRD 132).
  "video_marker",
  // A verified review (PRD 129).
  "review",
  // Support chat (PRD 140): a conversation and who's asking.
  "support_conversation",
  "support_contact",
  // A saved reply (PRD 143).
  "support_saved_reply",
  // A short link (PRD 148).
  "short_link",
  // A license key (PRD 150).
  "license",
  // A booking type and a booking (PRD 153).
  "booking_type",
  "booking",
  // A package of sessions and one buyer's sessions from it (part B2).
  "booking_package",
  "booking_credit",
  // A runtime feature flag (PRD 166).
  "feature_flag",
  // A public roadmap item (PRD 167).
  "roadmap_item",
  // A scoped admin API key (PRD 172).
  "admin_api_key",
] as const;
export const auditTargetTypeSchema = z.enum(auditTargetTypes);
export type AuditTargetType = z.infer<typeof auditTargetTypeSchema>;

export const auditEntrySchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  actorId: z.string(),
  actorEmail: z.string(),
  impersonatedUserId: z.string().nullable(),
  action: z.string(),
  targetType: z.string().nullable(),
  targetId: z.string().nullable(),
  targetLabel: z.string().nullable(),
  details: z.record(z.string(), z.unknown()),
  // Null for read-only accounts: a shared demo login must not see where
  // admins sign in from.
  ipAddress: z.string().nullable(),
  userAgent: z.string().nullable(),
  requestId: z.string().nullable(),
  // The workspace whose own log shows the entry (PRD 68).
  organizationId: z.string().nullable().optional(),
});
export type AuditEntry = z.infer<typeof auditEntrySchema>;

// `q` matches the actor's email, the target's label or id, and the action.
export const auditListQuerySchema = adminListQuerySchema.extend({
  action: auditActionSchema.optional(),
  targetType: auditTargetTypeSchema.optional(),
  targetId: z.string().trim().max(200).optional(),
  actorId: z.string().trim().max(200).optional(),
});
export type AuditListQuery = z.infer<typeof auditListQuerySchema>;

export const auditListSchema = z.object({
  entries: z.array(auditEntrySchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
});
export type AuditList = z.infer<typeof auditListSchema>;

/** Readable label for an action, falling back to the raw name. */
export function auditActionLabel(action: string): string {
  return (auditActions as Record<string, string>)[action] ?? action;
}

/**
 * An organisation's own audit log (PRD 68), for its owners and admins on a
 * plan with the `auditLog` feature. These are the actions it shows, in the
 * order the upgrade prompt lists them.
 */
export const workspaceAuditActions = [
  "organization.member_invited",
  "organization.invitation_cancelled",
  "organization.invitation_rejected",
  "organization.member_joined",
  "organization.member_removed",
  "organization.member_role_changed",
  "organization.member_left",
  "organization.sso_saved",
  "organization.sso_removed",
  "organization.sso_domain_verified",
  "organization.sso_required_changed",
  "organization.plan_changed",
  "organization.seats_changed",
  "organization.created",
  "organization.updated",
  "organization.deleted",
  "organization.data_exported",
  "organization.license_activation_removed",
] as const satisfies readonly AuditAction[];
export type WorkspaceAuditAction = (typeof workspaceAuditActions)[number];
// How far back the log reads. Entries are never deleted (the table is
// append-only); older ones stay for platform admins.
export const workspaceAuditDays = 365;
export const workspaceAuditPageSize = 50;
// The API's answer to an organisation whose plan has no audit log.
export const upgradeRequiredCode = "UPGRADE_REQUIRED";
// Stripe changes plans and seats; its entries carry this actor.
export const stripeActorId = "stripe";

export const workspaceAuditQuerySchema = z.object({
  actor: z.string().trim().max(200).optional(),
  action: z.enum(workspaceAuditActions).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type WorkspaceAuditQuery = z.infer<typeof workspaceAuditQuerySchema>;

export const workspaceAuditEntrySchema = auditEntrySchema.pick({
  id: true,
  createdAt: true,
  actorId: true,
  actorEmail: true,
  action: true,
  targetType: true,
  targetId: true,
  targetLabel: true,
  details: true,
  ipAddress: true,
  userAgent: true,
});
export type WorkspaceAuditEntry = z.infer<typeof workspaceAuditEntrySchema>;

export const workspaceAuditListSchema = z.object({
  entries: z.array(workspaceAuditEntrySchema),
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
  // Everyone with an entry in the window, for the actor filter.
  actors: z.array(z.object({ id: z.string(), email: z.string() })),
});
export type WorkspaceAuditList = z.infer<typeof workspaceAuditListSchema>;
