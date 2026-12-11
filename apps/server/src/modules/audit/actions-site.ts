import type { AuditRule } from "./actions-shared.js";

export const siteAuditRules: AuditRule[] = [
  // Users (the app's routes and Better Auth's admin plugin).
  {
    method: "PATCH",
    path: "/api/admin/users/{userId}",
    action: "user.role_changed",
    target: { type: "user", param: "userId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/users/{userId}/sessions/{sessionId}",
    action: "user.session_revoked",
    target: { type: "user", param: "userId" },
  },
  {
    method: "POST",
    path: "/api/auth/admin/ban-user",
    action: "user.banned",
    target: { type: "user", body: "userId" },
  },
  {
    method: "POST",
    path: "/api/auth/admin/unban-user",
    action: "user.unbanned",
    target: { type: "user", body: "userId" },
  },
  {
    method: "POST",
    path: "/api/auth/admin/revoke-user-sessions",
    action: "user.sessions_revoked",
    target: { type: "user", body: "userId" },
  },
  {
    // Better Auth's own route takes the token, which is never recorded.
    method: "POST",
    path: "/api/auth/admin/revoke-user-session",
    action: "user.session_revoked",
  },
  {
    method: "POST",
    path: "/api/auth/admin/impersonate-user",
    action: "user.impersonation_started",
    target: { type: "user", body: "userId" },
  },
  // Stopping is recorded from the impersonation session itself, in the
  // middleware, because the target is the session's user.
  // An admin's own passkeys, since they confirm every admin change.
  {
    method: "POST",
    path: "/api/auth/passkey/verify-registration",
    action: "user.passkey_added",
    target: { type: "user", actor: true },
  },
  {
    method: "POST",
    path: "/api/auth/passkey/delete-passkey",
    action: "user.passkey_removed",
    target: { type: "user", actor: true },
  },
  {
    method: "POST",
    path: "/api/auth/api-key/create",
    action: "user.token_created",
    target: { type: "user", actor: true },
    everyone: true,
  },
  {
    method: "POST",
    path: "/api/auth/api-key/delete",
    action: "user.token_revoked",
    target: { type: "user", actor: true },
    everyone: true,
  },
  // An organisation's single sign-on (PRD 64), by its owners. The client
  // secret is dropped from the details like any credential.
  {
    method: "PUT",
    path: "/api/organizations/{organizationId}/sso",
    action: "organization.sso_saved",
    target: { type: "organization", param: "organizationId" },
    everyone: true,
  },
  {
    method: "DELETE",
    path: "/api/organizations/{organizationId}/sso",
    action: "organization.sso_removed",
    target: { type: "organization", param: "organizationId" },
    everyone: true,
  },
  {
    method: "POST",
    path: "/api/organizations/{organizationId}/sso/verify-domain",
    action: "organization.sso_domain_verified",
    target: { type: "organization", param: "organizationId" },
    everyone: true,
  },
  {
    method: "PUT",
    path: "/api/organizations/{organizationId}/sso/require",
    action: "organization.sso_required_changed",
    target: { type: "organization", param: "organizationId" },
    everyone: true,
  },
  // An organisation's members and settings (PRD 68), through Better Auth's
  // organization plugin, which decides who may make each change.
  // Creating one and declining an invitation are a click in the switcher
  // (PRD 90).
  {
    method: "POST",
    path: "/api/auth/organization/create",
    action: "organization.created",
    target: { type: "organization", response: "id" },
    everyone: true,
  },
  {
    method: "POST",
    path: "/api/auth/organization/reject-invitation",
    action: "organization.invitation_rejected",
    target: { type: "invitation", body: "invitationId" },
    organization: { response: "invitation.organizationId" },
    everyone: true,
  },
  {
    method: "POST",
    path: "/api/auth/organization/invite-member",
    action: "organization.member_invited",
    target: { type: "invitation", response: "id" },
    organization: { response: "organizationId" },
    everyone: true,
  },
  {
    method: "POST",
    path: "/api/auth/organization/cancel-invitation",
    action: "organization.invitation_cancelled",
    target: { type: "invitation", body: "invitationId" },
    organization: { response: "organizationId" },
    everyone: true,
  },
  {
    method: "POST",
    path: "/api/auth/organization/accept-invitation",
    action: "organization.member_joined",
    target: { type: "invitation", body: "invitationId" },
    organization: { response: "member.organizationId" },
    everyone: true,
  },
  {
    method: "POST",
    path: "/api/auth/organization/remove-member",
    action: "organization.member_removed",
    target: { type: "member", body: "memberIdOrEmail" },
    organization: { response: "member.organizationId" },
    everyone: true,
  },
  {
    method: "POST",
    path: "/api/auth/organization/update-member-role",
    action: "organization.member_role_changed",
    target: { type: "member", body: "memberId" },
    organization: { response: "organizationId" },
    everyone: true,
  },
  {
    method: "POST",
    path: "/api/auth/organization/leave",
    action: "organization.member_left",
    target: { type: "user", actor: true },
    organization: { body: "organizationId" },
    everyone: true,
  },
  {
    method: "POST",
    path: "/api/auth/organization/update",
    action: "organization.updated",
    target: { type: "organization", response: "id" },
    everyone: true,
  },
  {
    method: "POST",
    path: "/api/auth/organization/delete",
    action: "organization.deleted",
    target: { type: "organization", body: "organizationId" },
    everyone: true,
  },
  // Its logo (PRD 90), set and removed by owners and admins.
  {
    method: "PUT",
    path: "/api/organizations/{organizationId}/logo",
    action: "organization.updated",
    target: { type: "organization", param: "organizationId" },
    everyone: true,
  },
  {
    method: "DELETE",
    path: "/api/organizations/{organizationId}/logo",
    action: "organization.updated",
    target: { type: "organization", param: "organizationId" },
    everyone: true,
  },
  // A copy of the person's data, or an owner's of the organisation's
  // records (PRD 71); the route names the export.
  {
    method: "POST",
    path: "/api/account/data-export",
    action: "user.data_exported",
    target: { type: "user", actor: true },
    everyone: true,
    routeDetails: true,
  },
  {
    method: "POST",
    path: "/api/organizations/{organizationId}/data-export",
    action: "organization.data_exported",
    target: { type: "organization", param: "organizationId" },
    everyone: true,
    routeDetails: true,
  },
  // Pages.
  {
    method: "POST",
    path: "/api/admin/pages/template",
    action: "page.template_installed",
  },
  {
    method: "POST",
    path: "/api/admin/pages",
    action: "page.created",
    target: { type: "page", response: "id" },
  },
  {
    method: "PATCH",
    path: "/api/admin/pages/{pageId}",
    action: "page.updated",
    target: { type: "page", param: "pageId" },
  },
  {
    method: "PUT",
    path: "/api/admin/pages/{pageId}/password",
    action: "page.password_changed",
    target: { type: "page", param: "pageId" },
  },
  {
    method: "POST",
    path: "/api/admin/pages/{pageId}/publish",
    action: "page.published",
    target: { type: "page", param: "pageId" },
  },
  {
    method: "POST",
    path: "/api/admin/pages/{pageId}/unpublish",
    action: "page.unpublished",
    target: { type: "page", param: "pageId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/pages/{pageId}",
    action: "page.deleted",
    target: { type: "page", param: "pageId" },
  },
  // Imported pages (PRD 66): the old site's address redirects to the page.
  {
    method: "POST",
    path: "/api/admin/pages/{pageId}/import-redirect",
    action: "page.import_redirected",
    target: { type: "page", param: "pageId" },
  },
  // Folders and many pages at once (PRD 80, part G): the pages are in the
  // details, from the request.
  {
    method: "POST",
    path: "/api/admin/pages/move",
    action: "page.moved",
  },
  {
    method: "POST",
    path: "/api/admin/pages/bulk",
    action: "page.bulk_changed",
  },
  {
    method: "POST",
    path: "/api/admin/pages/{pageId}/duplicate",
    action: "page.duplicated",
    target: { type: "page", response: "id" },
  },
  // Folder passwords and page templates (PRD 80, part H). The folder is in
  // the details, the password never; a template names the page it came from.
  {
    method: "PUT",
    path: "/api/admin/page-folders/password",
    action: "page.folder_password_changed",
  },
  // Members-only content (PRD 94): who gets into a page or a folder, and
  // the site's default paywall. The setting before and after is in the
  // details.
  {
    method: "PUT",
    path: "/api/admin/pages/{pageId}/access",
    action: "page.access_changed",
    target: { type: "page", param: "pageId" },
  },
  // Part C: "Unlock this page" sells the page and locks it to buyers, so
  // it's the same change, with the product and its price in the details.
  {
    method: "PUT",
    path: "/api/admin/pages/{pageId}/unlock",
    action: "page.access_changed",
    target: { type: "page", param: "pageId" },
  },
  {
    method: "PUT",
    path: "/api/admin/page-folders/access",
    action: "page.access_changed",
  },
  {
    method: "PUT",
    path: "/api/admin/paywalls/default",
    action: "paywall.default_changed",
    target: { type: "page", body: "paywall" },
  },
  // Part B: the free reads a month, and who can read an answer (its
  // setting before and after in the details).
  {
    method: "PUT",
    path: "/api/admin/paywalls/meter",
    action: "paywall.meter_changed",
  },
  {
    method: "PUT",
    path: "/api/admin/answers/{answerId}/access",
    action: "answer.access_changed",
    target: { type: "answer", param: "answerId" },
  },
  {
    method: "POST",
    path: "/api/admin/page-templates",
    action: "page.template_saved",
    target: { type: "page", body: "pageId" },
  },
  {
    method: "PATCH",
    path: "/api/admin/page-templates/{templateId}",
    action: "page.template_updated",
  },
  {
    method: "DELETE",
    path: "/api/admin/page-templates/{templateId}",
    action: "page.template_deleted",
  },
  // Page versions (PRD 81, part A): a restore writes the page's draft.
  {
    method: "POST",
    path: "/api/admin/pages/{pageId}/versions/{versionId}/restore",
    action: "page.version_restored",
    target: { type: "page", param: "pageId" },
  },
  // Reusable components (PRD 78): a publish names the draft variants that
  // went live with it; Detach all and delete, the pages it touched.
  {
    method: "POST",
    path: "/api/admin/components",
    action: "component.created",
    target: { type: "component", response: "id" },
  },
  {
    method: "PATCH",
    path: "/api/admin/components/{componentId}",
    action: "component.updated",
    target: { type: "component", param: "componentId" },
  },
  {
    method: "POST",
    path: "/api/admin/components/{componentId}/publish",
    action: "component.published",
    target: { type: "component", param: "componentId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/components/{componentId}",
    action: "component.deleted",
    target: { type: "component", param: "componentId" },
  },
  {
    method: "POST",
    path: "/api/admin/components/{componentId}/versions/{versionId}/restore",
    action: "component.version_restored",
    target: { type: "component", param: "componentId" },
  },
  // Explore (PRD 109): Apply makes a variant the main's draft, and a design
  // task is asked for or closed. An agent's writes are agent_tool.called,
  // with component.variants_saved or design_task.updated beside them.
  {
    method: "POST",
    path: "/api/admin/components/{componentId}/variants/{variantId}/apply",
    action: "component.variant_applied",
    target: { type: "component", param: "componentId" },
    routeDetails: true,
  },
  {
    method: "POST",
    path: "/api/admin/design/tasks",
    action: "design_task.created",
    target: { type: "design_task", response: "id" },
    routeDetails: true,
  },
  {
    method: "PATCH",
    path: "/api/admin/design/tasks/{taskId}",
    action: "design_task.updated",
    target: { type: "design_task", param: "taskId" },
  },
  // Part B: Apply on a code variant asks the agent in a task of its own,
  // and Discard or Keep changes the task's files.
  {
    method: "POST",
    path: "/api/admin/design/tasks/apply",
    action: "design_task.created",
    target: { type: "design_task", response: "id" },
    routeDetails: true,
  },
  {
    method: "PATCH",
    path: "/api/admin/design/tasks/{taskId}/files",
    action: "design_task.updated",
    target: { type: "design_task", param: "taskId" },
    routeDetails: true,
  },
  // Notes on components (PRD 111), each on its note. Fix with agent sends
  // several at once; the tasks it makes are design tasks. An agent's reply
  // and "fixed" are agent_tool.called, with annotation.* beside them.
  {
    method: "POST",
    path: "/api/admin/design/annotations",
    action: "annotation.added",
    target: { type: "annotation", response: "id" },
  },
  {
    method: "POST",
    path: "/api/admin/design/annotations/fix",
    action: "annotation.fix_requested",
  },
  {
    method: "POST",
    path: "/api/admin/design/annotations/{noteId}/replies",
    action: "annotation.replied",
    target: { type: "annotation", param: "noteId" },
  },
  {
    method: "PATCH",
    path: "/api/admin/design/annotations/{noteId}/comments/{commentId}",
    action: "annotation.edited",
    target: { type: "annotation", param: "noteId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/design/annotations/{noteId}/comments/{commentId}",
    action: "annotation.deleted",
    target: { type: "annotation", param: "noteId" },
  },
  {
    method: "POST",
    path: "/api/admin/design/annotations/{noteId}/resolve",
    action: "annotation.resolved",
    target: { type: "annotation", param: "noteId" },
  },
  {
    method: "POST",
    path: "/api/admin/design/annotations/{noteId}/reopen",
    action: "annotation.reopened",
    target: { type: "annotation", param: "noteId" },
  },
  // Clear resolved (part B): which component's (or every one) and how many.
  {
    method: "POST",
    path: "/api/admin/design/annotations/clear-resolved",
    action: "annotation.cleared",
    routeDetails: true,
  },
  // Ship (PRD 112): review boards and Publish. Each records what the route
  // says (versions, changes), never a brief or a comment. A publish also
  // records each part's own entry (component.published, page.published,
  // site.styles_published), as its Publish would have.
  {
    method: "POST",
    path: "/api/admin/design/boards",
    action: "review_board.created",
    target: { type: "review_board", response: "id" },
    routeDetails: true,
  },
  {
    method: "PATCH",
    path: "/api/admin/design/boards/{boardId}",
    action: "review_board.updated",
    target: { type: "review_board", param: "boardId" },
    routeDetails: true,
  },
  {
    method: "POST",
    path: "/api/admin/design/boards/{boardId}/changes/{index}/shots",
    action: "review_board.screenshots_added",
    target: { type: "review_board", param: "boardId" },
    routeDetails: true,
  },
  {
    method: "POST",
    path: "/api/admin/design/boards/{boardId}/approve",
    action: "review_board.approved",
    target: { type: "review_board", param: "boardId" },
    routeDetails: true,
  },
  {
    method: "POST",
    path: "/api/admin/design/boards/{boardId}/request-changes",
    action: "review_board.changes_requested",
    target: { type: "review_board", param: "boardId" },
    routeDetails: true,
  },
  {
    method: "POST",
    path: "/api/admin/design/ship/publish",
    action: "review_board.published",
    target: { type: "review_board", response: "board.id" },
    routeDetails: true,
  },
  // Part B: Open a pull request makes (or finds) a ship task for the agent;
  // the agent's reply is agent_tool.called with design_task.updated.
  {
    method: "POST",
    path: "/api/admin/design/ship/pull-request",
    action: "design_task.pull_request_requested",
    target: { type: "design_task", response: "task.id" },
    routeDetails: true,
  },
  {
    method: "PUT",
    path: "/api/admin/design/ship/settings",
    action: "ship.settings_updated",
    routeDetails: true,
  },
  // Preview links and scheduling (PRD 81, part B). The token is never
  // recorded; a scheduled publish is recorded as it runs.
  {
    method: "POST",
    path: "/api/admin/pages/{pageId}/preview-links",
    action: "page.preview_link_created",
    target: { type: "page", param: "pageId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/pages/{pageId}/preview-links/{linkId}",
    action: "page.preview_link_revoked",
    target: { type: "page", param: "pageId" },
  },
  // A compare share link (PRD 110, part B) is a preview link naming two
  // sides; it's revoked through the preview link route above.
  {
    method: "POST",
    path: "/api/admin/compare/pages/{pageId}/links",
    action: "page.compare_link_created",
    target: { type: "page", param: "pageId" },
  },
  {
    method: "PUT",
    path: "/api/admin/pages/{pageId}/schedule",
    action: "page.schedule_set",
    target: { type: "page", param: "pageId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/pages/{pageId}/schedule/{action}",
    action: "page.schedule_cancelled",
    target: { type: "page", param: "pageId" },
  },
  // Comments in the page editor (PRD 83, part A), each on its page.
  {
    method: "POST",
    path: "/api/admin/pages/{pageId}/comments",
    action: "page.comment_added",
    target: { type: "page", param: "pageId" },
  },
  {
    method: "POST",
    path: "/api/admin/pages/{pageId}/comments/{threadId}/replies",
    action: "page.comment_replied",
    target: { type: "page", param: "pageId" },
  },
  {
    method: "PATCH",
    path: "/api/admin/pages/{pageId}/comments/{threadId}/comments/{commentId}",
    action: "page.comment_edited",
    target: { type: "page", param: "pageId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/pages/{pageId}/comments/{threadId}/comments/{commentId}",
    action: "page.comment_deleted",
    target: { type: "page", param: "pageId" },
  },
  {
    method: "POST",
    path: "/api/admin/pages/{pageId}/comments/{threadId}/resolve",
    action: "page.comment_resolved",
    target: { type: "page", param: "pageId" },
  },
  {
    method: "POST",
    path: "/api/admin/pages/{pageId}/comments/{threadId}/reopen",
    action: "page.comment_reopened",
    target: { type: "page", param: "pageId" },
  },
  // Overlays (PRD 79, part C; PRD 88): a new one from a starter, with the
  // draft form it may make. Editing, publishing and deleting one are the
  // page routes above; its form's are the forms routes.
  {
    method: "POST",
    path: "/api/admin/overlays",
    action: "overlay.created",
    target: { type: "page", response: "id" },
  },
  // Overlay priority and quiet time (PRD 88, part B).
  {
    method: "PUT",
    path: "/api/admin/overlays/order",
    action: "overlay.reordered",
  },
  {
    method: "PUT",
    path: "/api/admin/overlays/rules",
    action: "overlay.rules_updated",
  },
  // Managing overlays (PRD 88, part C). Test it's split test is in the
  // experiment's history too.
  {
    method: "POST",
    path: "/api/admin/overlays/{pageId}/pause",
    action: "overlay.paused",
    target: { type: "page", param: "pageId" },
  },
  {
    method: "POST",
    path: "/api/admin/overlays/{pageId}/resume",
    action: "overlay.resumed",
    target: { type: "page", param: "pageId" },
  },
  {
    method: "POST",
    path: "/api/admin/overlays/{pageId}/duplicate",
    action: "overlay.duplicated",
    target: { type: "page", response: "id" },
  },
  {
    method: "PUT",
    path: "/api/admin/overlays/{pageId}/name",
    action: "overlay.renamed",
    target: { type: "page", param: "pageId" },
  },
  {
    method: "POST",
    path: "/api/admin/overlays/{pageId}/test",
    action: "overlay.test_created",
    target: { type: "page", param: "pageId" },
  },
];
