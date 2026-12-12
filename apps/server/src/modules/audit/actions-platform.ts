import type { AuditRule } from "./actions-shared.js";

export const platformAuditRules: AuditRule[] = [
  // Site settings and redirects (the redirect's old address is in the
  // request's query).
  {
    method: "PUT",
    path: "/api/admin/site/settings",
    action: "site.settings_updated",
  },
  {
    method: "DELETE",
    path: "/api/admin/site/redirects",
    action: "site.redirect_removed",
  },
  // Custom code and redirects (PRD 80). Code is recorded as changed, never
  // kept: it can hold a pixel's or a widget's key.
  {
    method: "PUT",
    path: "/api/admin/site/code",
    action: "site.code_updated",
  },
  {
    method: "POST",
    path: "/api/admin/site/redirect-rules",
    action: "site.redirect_added",
  },
  // The cookie banner (PRD 80, part D).
  {
    method: "PUT",
    path: "/api/admin/site/consent",
    action: "site.consent_updated",
  },
  // Response headers and fixed-path files (PRD 80, part E).
  {
    method: "PUT",
    path: "/api/admin/site/headers",
    action: "site.headers_updated",
  },
  {
    method: "PUT",
    path: "/api/admin/site/files",
    action: "site.file_saved",
  },
  {
    method: "DELETE",
    path: "/api/admin/site/files",
    action: "site.file_deleted",
  },
  {
    method: "POST",
    path: "/api/admin/site/redirect-rules/import",
    action: "site.redirects_imported",
  },
  {
    method: "POST",
    path: "/api/admin/site/redirect-rules/delete",
    action: "site.redirects_deleted",
  },
  {
    method: "PUT",
    path: "/api/admin/site/redirect-rules/{id}",
    action: "site.redirect_updated",
  },
  {
    method: "DELETE",
    path: "/api/admin/site/redirect-rules/{id}",
    action: "site.redirect_deleted",
  },
  // Localised pages (PRD 54). The language is in the path.
  {
    method: "PUT",
    path: "/api/admin/site/languages",
    action: "site.languages_updated",
  },
  // Country targeting (PRD 61): the header the proxy's country comes in.
  {
    method: "PUT",
    path: "/api/admin/site/country",
    action: "site.country_updated",
  },
  // Members' home (PRD 101): its address and where members land.
  {
    method: "PUT",
    path: "/api/admin/site/members-home",
    action: "site.members_home_updated",
  },
  // Member profiles (PRD 101, part A2): which fields an admin changed, or
  // the handle a reset replaced; never what the member wrote.
  {
    method: "PATCH",
    path: "/api/admin/members/profiles/{userId}",
    action: "user.profile_updated",
    target: { type: "user", param: "userId" },
    routeDetails: true,
  },
  {
    method: "POST",
    path: "/api/admin/members/profiles/{userId}/reset",
    action: "user.profile_reset",
    target: { type: "user", param: "userId" },
    routeDetails: true,
  },
  // Profile fields the owner chooses (PRD 124, part A): its kind and
  // whether it's private, never members' answers.
  {
    method: "POST",
    path: "/api/admin/members/profile-fields",
    action: "profile_field.created",
    target: { type: "profile_field", response: "id" },
    routeDetails: true,
  },
  {
    method: "PATCH",
    path: "/api/admin/members/profile-fields/{fieldId}",
    action: "profile_field.updated",
    target: { type: "profile_field", param: "fieldId" },
    routeDetails: true,
  },
  {
    method: "DELETE",
    path: "/api/admin/members/profile-fields/{fieldId}",
    action: "profile_field.deleted",
    target: { type: "profile_field", param: "fieldId" },
    routeDetails: true,
  },
  {
    method: "PUT",
    path: "/api/admin/members/profile-fields/order",
    action: "profile_field.reordered",
    routeDetails: true,
  },
  // Site styles (PRD 77, part B): the draft's counts, and the Google
  // family copied into the library.
  {
    method: "PUT",
    path: "/api/admin/site/styles",
    action: "site.styles_saved",
    routeDetails: true,
  },
  {
    method: "POST",
    path: "/api/admin/site/styles/publish",
    action: "site.styles_published",
  },
  {
    method: "POST",
    path: "/api/admin/site/styles/discard",
    action: "site.styles_discarded",
  },
  {
    method: "POST",
    path: "/api/admin/site/fonts/google",
    action: "site.font_added",
  },
  // Coming soon and maintenance mode (PRD 92). The status's details say
  // what it was and is; a preview link's token is never recorded. A launch
  // at its set time is recorded as it runs.
  {
    method: "PUT",
    path: "/api/admin/site/status",
    action: "site.status_changed",
  },
  {
    method: "POST",
    path: "/api/admin/site/preview-links",
    action: "site.preview_link_created",
  },
  {
    method: "DELETE",
    path: "/api/admin/site/preview-links/{linkId}",
    action: "site.preview_link_revoked",
  },
  {
    method: "PUT",
    path: "/api/admin/pages/{pageId}/keep-open",
    action: "page.keep_open_changed",
    target: { type: "page", param: "pageId" },
  },
  {
    method: "POST",
    path: "/api/admin/pages/{pageId}/translations",
    action: "page.translation_created",
    target: { type: "page", param: "pageId" },
  },
  {
    method: "PATCH",
    path: "/api/admin/pages/{pageId}/translations/{language}",
    action: "page.translation_updated",
    target: { type: "page", param: "pageId" },
  },
  {
    method: "POST",
    path: "/api/admin/pages/{pageId}/translations/{language}/publish",
    action: "page.translation_published",
    target: { type: "page", param: "pageId" },
  },
  {
    method: "POST",
    path: "/api/admin/pages/{pageId}/translations/{language}/unpublish",
    action: "page.translation_unpublished",
    target: { type: "page", param: "pageId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/pages/{pageId}/translations/{language}",
    action: "page.translation_deleted",
    target: { type: "page", param: "pageId" },
  },
  // Agents' page edits (PRD 58): accepting writes the page's draft.
  {
    method: "POST",
    path: "/api/admin/pages/{pageId}/edits/{editId}/accept",
    action: "page.edit_accepted",
    target: { type: "page", param: "pageId" },
  },
  {
    method: "POST",
    path: "/api/admin/pages/{pageId}/edits/{editId}/decline",
    action: "page.edit_declined",
    target: { type: "page", param: "pageId" },
  },
  // Admin alerts (PRD 48).
  {
    method: "PUT",
    path: "/api/admin/alerts",
    action: "alerts.settings_updated",
  },
  {
    method: "POST",
    path: "/api/admin/alerts/test",
    action: "alerts.test_sent",
  },
  {
    method: "POST",
    path: "/api/admin/alerts/deliveries/{id}/retry",
    action: "alerts.delivery_retried",
  },
  // The status page's incidents (PRD 72).
  {
    method: "POST",
    path: "/api/admin/status/incidents",
    action: "status.incident_opened",
    target: { type: "status_incident", response: "id" },
  },
  {
    method: "POST",
    path: "/api/admin/status/incidents/{incidentId}/updates",
    action: "status.incident_updated",
    target: { type: "status_incident", param: "incidentId" },
  },
  {
    method: "POST",
    path: "/api/admin/status/incidents/{incidentId}/resolve",
    action: "status.incident_resolved",
    target: { type: "status_incident", param: "incidentId" },
  },
  // Automations (PRD 82): a recipe's switch, schedule and channels, a test
  // send, and the site audit's Run now (part B).
  {
    method: "PATCH",
    path: "/api/admin/automations/{recipe}",
    action: "automation.updated",
    target: { type: "automation", param: "recipe" },
  },
  {
    method: "POST",
    path: "/api/admin/automations/{recipe}/test",
    action: "automation.test_sent",
    target: { type: "automation", param: "recipe" },
  },
  {
    method: "POST",
    path: "/api/admin/automations/site-audit/run",
    action: "automation.audit_run",
    target: { type: "automation", fixed: "site-audit" },
  },
  // Automations for people (PRD 123, part A): made, saved, turned on or
  // off, deleted, and an email step's test send.
  {
    method: "POST",
    path: "/api/admin/automations/flows",
    action: "automation.flow_created",
    target: { type: "automation_flow", response: "id" },
  },
  {
    method: "PUT",
    path: "/api/admin/automations/flows/{flowId}",
    action: "automation.flow_updated",
    target: { type: "automation_flow", param: "flowId" },
  },
  {
    method: "POST",
    path: "/api/admin/automations/flows/{flowId}/turn",
    action: "automation.flow_turned",
    target: { type: "automation_flow", param: "flowId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/automations/flows/{flowId}",
    action: "automation.flow_deleted",
    target: { type: "automation_flow", param: "flowId" },
  },
  {
    method: "POST",
    path: "/api/admin/automations/flows/{flowId}/test",
    action: "automation.flow_test_sent",
    target: { type: "automation_flow", param: "flowId" },
  },
  // Segments of people (PRD 123, part B).
  {
    method: "POST",
    path: "/api/admin/automations/segments",
    action: "automation.segment_created",
    target: { type: "people_segment", response: "id" },
  },
  {
    method: "PUT",
    path: "/api/admin/automations/segments/{segmentId}",
    action: "automation.segment_updated",
    target: { type: "people_segment", param: "segmentId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/automations/segments/{segmentId}",
    action: "automation.segment_deleted",
    target: { type: "people_segment", param: "segmentId" },
  },
  // Outbound webhooks (PRD 67). Created and rolled secrets are only in the
  // response, which is never recorded.
  {
    method: "POST",
    path: "/api/admin/webhooks",
    action: "webhook.created",
    target: { type: "webhook", response: "id" },
  },
  {
    method: "PATCH",
    path: "/api/admin/webhooks/{endpointId}",
    action: "webhook.updated",
    target: { type: "webhook", param: "endpointId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/webhooks/{endpointId}",
    action: "webhook.deleted",
    target: { type: "webhook", param: "endpointId" },
  },
  {
    method: "POST",
    path: "/api/admin/webhooks/{endpointId}/secret",
    action: "webhook.secret_rolled",
    target: { type: "webhook", param: "endpointId" },
  },
  {
    method: "POST",
    path: "/api/admin/webhooks/{endpointId}/test",
    action: "webhook.test_sent",
    target: { type: "webhook", param: "endpointId" },
  },
  {
    method: "POST",
    path: "/api/admin/webhooks/{endpointId}/deliveries/{deliveryId}/redeliver",
    action: "webhook.redelivered",
    target: { type: "webhook", param: "endpointId" },
  },
  // Hooks (PRD 105).
  {
    method: "POST",
    path: "/api/admin/developers/runs/{runId}/retry",
    action: "hook.retried",
    target: { type: "hook_run", param: "runId" },
  },
  {
    method: "POST",
    path: "/api/admin/developers/test",
    action: "hook.test_sent",
    target: { type: "app_event", body: "event" },
  },
  {
    method: "POST",
    path: "/api/admin/developers/events/{eventId}/replay",
    action: "hook.replayed",
    target: { type: "app_event", param: "eventId" },
    // The route records who got it: { hooks, endpoints: [{ id, host }],
    // deliveries }, never an integration's whole address.
    routeDetails: true,
  },
  {
    method: "POST",
    path: "/api/admin/developers/jobs/{job}/run",
    action: "job.run_now",
    target: { type: "app_job", param: "job" },
  },
  // Forms (PRD 73). Bulk changes to submissions name the form; deleting
  // submissions is one of the bulk actions.
  {
    method: "POST",
    path: "/api/admin/forms",
    action: "form.created",
    target: { type: "form", response: "id" },
  },
  {
    method: "PATCH",
    path: "/api/admin/forms/{formId}",
    action: "form.updated",
    target: { type: "form", param: "formId" },
  },
  {
    method: "POST",
    path: "/api/admin/forms/{formId}/publish",
    action: "form.published",
    target: { type: "form", param: "formId" },
  },
  {
    method: "POST",
    path: "/api/admin/forms/{formId}/close",
    action: "form.closed",
    target: { type: "form", param: "formId" },
  },
  {
    method: "POST",
    path: "/api/admin/forms/{formId}/reopen",
    action: "form.reopened",
    target: { type: "form", param: "formId" },
  },
  {
    method: "POST",
    path: "/api/admin/forms/{formId}/duplicate",
    action: "form.duplicated",
    target: { type: "form", response: "id" },
  },
  {
    method: "DELETE",
    path: "/api/admin/forms/{formId}",
    action: "form.deleted",
    target: { type: "form", param: "formId" },
  },
  {
    method: "POST",
    path: "/api/admin/forms/{formId}/submissions",
    action: "form.submission_added",
    target: { type: "form", param: "formId" },
  },
  {
    method: "PATCH",
    path: "/api/admin/forms/{formId}/submissions/{submissionId}",
    action: "form.submission_edited",
    target: { type: "form", param: "formId" },
  },
  {
    method: "POST",
    path: "/api/admin/forms/{formId}/submissions/bulk",
    action: "form.submissions_updated",
    target: { type: "form", param: "formId" },
  },
  // The media library (PRD 75). Uploads aren't JSON, so their details come
  // from the response (see middleware.ts).
  {
    method: "POST",
    path: "/api/admin/media",
    action: "media.uploaded",
    target: { type: "media", response: "id" },
  },
  {
    method: "PATCH",
    path: "/api/admin/media/{id}",
    action: "media.updated",
    target: { type: "media", param: "id" },
  },
  {
    method: "PUT",
    path: "/api/admin/media/{id}/file",
    action: "media.replaced",
    target: { type: "media", param: "id" },
  },
  {
    method: "DELETE",
    path: "/api/admin/media/{id}",
    action: "media.deleted",
    target: { type: "media", param: "id" },
  },
  // Several files at once (PRD 131): the routes say which went to the bin,
  // were kept, restored or moved.
  {
    method: "POST",
    path: "/api/admin/media/bulk/restore",
    action: "media.bulk_restored",
    routeDetails: true,
  },
  {
    method: "POST",
    path: "/api/admin/media/bulk/delete",
    action: "media.bulk_deleted",
    routeDetails: true,
  },
  // Part B: emptying the bin, and one file's uses given to another.
  {
    method: "POST",
    path: "/api/admin/media/bin/empty",
    action: "media.bin_emptied",
    routeDetails: true,
  },
  {
    method: "POST",
    path: "/api/admin/media/{id}/uses/replace",
    action: "media.uses_replaced",
    target: { type: "media", param: "id" },
    routeDetails: true,
  },
  // Asks what a bulk delete would do; the route records nothing.
  {
    method: "POST",
    path: "/api/admin/media/bulk/delete/check",
    action: "media.bulk_deleted",
    routeDetails: true,
  },
  {
    method: "POST",
    path: "/api/admin/media/bulk/move",
    action: "media.bulk_moved",
    routeDetails: true,
  },
  // Form destinations (PRD 74). A form's webhook is made here and its secret
  // is only in the response, which is never recorded.
  {
    method: "POST",
    path: "/api/admin/forms/{formId}/destinations",
    action: "form.destination_added",
    target: { type: "form", param: "formId" },
  },
  {
    method: "PATCH",
    path: "/api/admin/forms/{formId}/destinations/{destinationId}",
    action: "form.destination_updated",
    target: { type: "form", param: "formId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/forms/{formId}/destinations/{destinationId}",
    action: "form.destination_removed",
    target: { type: "form", param: "formId" },
  },
  {
    method: "POST",
    path: "/api/admin/forms/{formId}/destinations/{destinationId}/test",
    action: "form.destination_tested",
    target: { type: "form", param: "formId" },
  },
  {
    method: "POST",
    path: "/api/admin/forms/{formId}/webhooks",
    action: "webhook.created",
    target: { type: "webhook", response: "id" },
  },
  {
    method: "POST",
    path: "/api/admin/forms/{formId}/webhooks/{endpointId}/sample",
    action: "webhook.test_sent",
    target: { type: "webhook", param: "endpointId" },
  },
  {
    method: "POST",
    path: "/api/admin/forms/{formId}/submissions/{submissionId}/deliveries/{deliveryId}/retry",
    action: "form.delivery_retried",
    target: { type: "form", param: "formId" },
  },
  // Personalisation (PRD 49).
  {
    method: "POST",
    path: "/api/admin/page-rules",
    action: "page_rule.created",
    target: { type: "experiment", body: "experimentId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/page-rules/{ruleId}",
    action: "page_rule.removed",
  },
  // Experiments.
  {
    method: "POST",
    path: "/api/admin/experiments",
    action: "experiment.created",
    target: { type: "experiment", response: "id" },
  },
  {
    method: "PATCH",
    path: "/api/admin/experiments/{experimentId}",
    action: "experiment.updated",
    target: { type: "experiment", param: "experimentId" },
  },
  {
    method: "PUT",
    path: "/api/admin/experiments/{experimentId}/variants/{variantId}/content",
    action: "experiment.variant_updated",
    target: { type: "experiment", param: "experimentId" },
  },
  {
    method: "POST",
    path: "/api/admin/experiments/{experimentId}/variants/{variantId}/rebase",
    action: "experiment.variant_rebased",
    target: { type: "experiment", param: "experimentId" },
  },
  {
    method: "POST",
    path: "/api/admin/experiments/{experimentId}/duplicate",
    action: "experiment.duplicated",
    // The new copy; the original is in the details.
    target: { type: "experiment", response: "id" },
  },
  {
    method: "DELETE",
    path: "/api/admin/experiments/{experimentId}",
    action: "experiment.deleted",
    target: { type: "experiment", param: "experimentId" },
  },
  {
    method: "POST",
    path: "/api/admin/experiments/{experimentId}/action",
    action: "experiment.status_changed",
    target: { type: "experiment", param: "experimentId" },
  },
  {
    method: "POST",
    path: "/api/admin/experiments/{experimentId}/apply",
    action: "experiment.winner_applied",
    target: { type: "experiment", param: "experimentId" },
  },
  // Runtime feature flags (PRD 166).
  {
    method: "POST",
    path: "/api/admin/flags",
    action: "flag.created",
    target: { type: "feature_flag", response: "key" },
  },
  {
    method: "PATCH",
    path: "/api/admin/flags/{key}",
    action: "flag.updated",
    target: { type: "feature_flag", param: "key" },
  },
  {
    method: "DELETE",
    path: "/api/admin/flags/{key}",
    action: "flag.deleted",
    target: { type: "feature_flag", param: "key" },
  },
  // Public roadmap & feature voting (PRD 167).
  {
    method: "POST",
    path: "/api/admin/roadmap",
    action: "roadmap.created",
    target: { type: "roadmap_item", response: "id" },
  },
  {
    method: "PATCH",
    path: "/api/admin/roadmap/{id}",
    action: "roadmap.updated",
    target: { type: "roadmap_item", param: "id" },
  },
  {
    method: "DELETE",
    path: "/api/admin/roadmap/{id}",
    action: "roadmap.deleted",
    target: { type: "roadmap_item", param: "id" },
  },
  // Customer health radar (PRD 170).
  {
    method: "POST",
    path: "/api/admin/health/refresh",
    action: "health.refreshed",
  },
  // Scoped Admin API keys (PRD 172).
  {
    method: "POST",
    path: "/api/admin/api-keys",
    action: "admin_api_key.created",
    target: { type: "admin_api_key", response: "id" },
    routeDetails: true,
  },
  {
    method: "DELETE",
    path: "/api/admin/api-keys/{keyId}",
    action: "admin_api_key.revoked",
    target: { type: "admin_api_key", param: "keyId" },
    routeDetails: true,
  },
  {
    method: "POST",
    path: "/api/admin/api-keys/revoke-all",
    action: "admin_api_key.revoked_all",
    routeDetails: true,
  },
  // MCP & API security policy (PRD 175).
  {
    method: "PATCH",
    path: "/api/admin/developers/security/policy",
    action: "api_security.policy_updated",
    routeDetails: true,
  },
];
