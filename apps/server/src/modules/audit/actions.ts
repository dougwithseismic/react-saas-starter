import {
  type AuditAction,
  type AuditTargetType,
  designSources,
} from "@repo/contracts";

type Method = "POST" | "PUT" | "PATCH" | "DELETE";
// Where the changed record's id comes from: a path parameter, the JSON body,
// the JSON response (for records the request creates), or the admin making
// the request.
export type TargetSource =
  | { type: AuditTargetType; param: string }
  | { type: AuditTargetType; body: string }
  | { type: AuditTargetType; response: string }
  | { type: AuditTargetType; fixed: string }
  | { type: AuditTargetType; actor: true };

// Where the organisation a change belongs to comes from, for the workspace's
// own log (PRD 68): the JSON body or the JSON response
// (dots reach into it: "member.organizationId"). When none is found the
// session's active organisation is used. A rule whose target is an
// organisation needs none.
export type OrganizationSource = { body: string } | { response: string };

export type AuditRule = {
  method: Method;
  // OpenAPI-style, as the routes declare it: /api/admin/pages/{pageId}.
  path: string;
  action: AuditAction;
  target?: TargetSource;
  organization?: OrganizationSource;
  // Recorded for every user, not just admins (personal access tokens,
  // organisation changes).
  everyone?: true;
  // The route says what to record (`auditDetails`), not a summary of the
  // body: a whole document, like the site's styles.
  routeDetails?: true;
};

/**
 * A Designs tab's writes (PRD 156): `designs` is its routes' path, `action`
 * what its actions start with (`store.product_`, `course.`), and `chosen`
 * an item's own route for choosing its design.
 */
type DesignWrite =
  | "created"
  | "duplicated"
  | "renamed"
  | "default_set"
  | "deleted"
  | "chosen";
function designRules<P extends string>(
  designs: string,
  // The actions' prefix: each `${action}design_<write>` is an audit action.
  action: `${P}design_${DesignWrite}` extends AuditAction ? P : never,
  chosen: { path: string; type: AuditTargetType; param: string },
): AuditRule[] {
  const made = { type: "page", response: "id" } as const;
  const design = { type: "page", param: "designId" } as const;
  const named = (what: DesignWrite) =>
    `${action}design_${what}` as `${P}design_${DesignWrite}` & AuditAction;
  return [
    { method: "POST", path: designs, action: named("created"), target: made },
    {
      method: "POST",
      path: `${designs}/{designId}/duplicate`,
      action: named("duplicated"),
      target: made,
    },
    {
      method: "PATCH",
      path: `${designs}/{designId}`,
      action: named("renamed"),
      target: design,
    },
    {
      method: "PUT",
      path: `${designs}/{designId}/default`,
      action: named("default_set"),
      target: design,
    },
    {
      method: "DELETE",
      path: `${designs}/{designId}`,
      action: named("deleted"),
      target: design,
    },
    {
      method: "PUT",
      path: chosen.path,
      action: named("chosen"),
      target: { type: chosen.type, param: chosen.param },
    },
  ];
}

/**
 * Every admin write and the action it records. A route under /api/admin that
 * isn't here is still recorded, as "admin.request"; the route test in
 * tests/unit/audit.test.ts fails until it's added.
 */
export const auditRules: AuditRule[] = [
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
  // The store (PRD 93, part A): products, categories, the settings, and
  // adding the system pages (details.added lists the slugs it added).
  {
    method: "POST",
    path: "/api/admin/store/products",
    action: "store.product_created",
    target: { type: "product", response: "id" },
  },
  {
    method: "PUT",
    path: "/api/admin/store/products/{productId}",
    action: "store.product_updated",
    target: { type: "product", param: "productId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/store/products/{productId}",
    action: "store.product_deleted",
    target: { type: "product", param: "productId" },
  },
  {
    method: "POST",
    path: "/api/admin/store/categories",
    action: "store.category_created",
    target: { type: "category", response: "id" },
  },
  {
    method: "PUT",
    path: "/api/admin/store/categories/{categoryId}",
    action: "store.category_updated",
    target: { type: "category", param: "categoryId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/store/categories/{categoryId}",
    action: "store.category_deleted",
    target: { type: "category", param: "categoryId" },
  },
  {
    method: "PUT",
    path: "/api/admin/store/category-order",
    action: "store.categories_reordered",
  },
  {
    method: "PUT",
    path: "/api/admin/store/settings",
    action: "store.settings_updated",
  },
  {
    method: "POST",
    path: "/api/admin/store/pages",
    action: "store.pages_added",
  },
  // Removing the template's unedited sample products (PRD 98); details
  // hold the counts removed and kept.
  {
    method: "DELETE",
    path: "/api/admin/store/samples",
    action: "store.samples_removed",
  },
  // Putting a course on sale alone, or taking it off (PRD 99, part C1);
  // details hold the price, whether it's on sale and its product.
  {
    method: "PUT",
    path: "/api/admin/store/courses/{courseId}/sale",
    action: "store.course_sale_updated",
    target: { type: "course", param: "courseId" },
  },
  // Courses (PRD 99, part A): a course, its outline and lessons (a lesson's
  // page is recorded as the page's own changes are), and adding the course
  // pages.
  {
    method: "POST",
    path: "/api/admin/courses",
    action: "course.created",
    target: { type: "course", response: "id" },
  },
  {
    method: "PUT",
    path: "/api/admin/courses/{courseId}",
    action: "course.updated",
    target: { type: "course", param: "courseId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/courses/{courseId}",
    action: "course.deleted",
    target: { type: "course", param: "courseId" },
  },
  {
    method: "PUT",
    path: "/api/admin/courses/{courseId}/outline",
    action: "course.outline_updated",
    target: { type: "course", param: "courseId" },
  },
  {
    method: "POST",
    path: "/api/admin/courses/{courseId}/lessons",
    action: "course.lesson_added",
    target: { type: "lesson", response: "lesson.id" },
  },
  {
    method: "PUT",
    path: "/api/admin/courses/{courseId}/lessons/{lessonId}",
    action: "course.lesson_updated",
    target: { type: "lesson", param: "lessonId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/courses/{courseId}/lessons/{lessonId}",
    action: "course.lesson_deleted",
    target: { type: "lesson", param: "lessonId" },
  },
  {
    method: "POST",
    path: "/api/admin/course-pages",
    action: "course.pages_added",
  },
  // Courses (PRD 99, part B1): a course's cohorts and its students.
  {
    method: "POST",
    path: "/api/admin/courses/{courseId}/cohorts",
    action: "course.cohort_created",
    target: { type: "cohort", response: "id" },
  },
  {
    method: "PUT",
    path: "/api/admin/courses/{courseId}/cohorts/{cohortId}",
    action: "course.cohort_updated",
    target: { type: "cohort", param: "cohortId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/courses/{courseId}/cohorts/{cohortId}",
    action: "course.cohort_deleted",
    target: { type: "cohort", param: "cohortId" },
  },
  {
    method: "POST",
    path: "/api/admin/courses/{courseId}/students",
    action: "course.student_enrolled",
    target: { type: "enrolment", response: "enrolmentId" },
  },
  {
    method: "PUT",
    path: "/api/admin/courses/{courseId}/students/{enrolmentId}",
    action: "course.student_updated",
    target: { type: "enrolment", param: "enrolmentId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/courses/{courseId}/students/{enrolmentId}",
    action: "course.student_removed",
    target: { type: "enrolment", param: "enrolmentId" },
  },
  {
    method: "POST",
    path: "/api/admin/courses/{courseId}/cohorts/{cohortId}/cohortless",
    action: "course.students_moved",
    target: { type: "cohort", param: "cohortId" },
  },
  // Courses (PRD 99, part C2). An import records its counts, never the
  // file: a student file holds names and addresses.
  {
    method: "POST",
    path: "/api/admin/course-imports",
    action: "course.imported",
    target: { type: "course_import", response: "id" },
    routeDetails: true,
  },
  {
    method: "PUT",
    path: "/api/admin/courses/{courseId}/translations/{language}",
    action: "course.translation_saved",
    target: { type: "course", param: "courseId" },
    routeDetails: true,
  },
  {
    method: "POST",
    path: "/api/admin/courses/{courseId}/translations/{language}/publish",
    action: "course.translation_published",
    target: { type: "course", param: "courseId" },
  },
  {
    method: "POST",
    path: "/api/admin/courses/{courseId}/translations/{language}/unpublish",
    action: "course.translation_unpublished",
    target: { type: "course", param: "courseId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/courses/{courseId}/translations/{language}",
    action: "course.translation_deleted",
    target: { type: "course", param: "courseId" },
  },
  {
    method: "PUT",
    path: "/api/admin/course-words/{language}",
    action: "course.words_saved",
    routeDetails: true,
  },
  // Checkout (PRD 93, part B): discount codes.
  {
    method: "POST",
    path: "/api/admin/store/discounts",
    action: "store.discount_created",
    target: { type: "discount", response: "id" },
  },
  {
    method: "PATCH",
    path: "/api/admin/store/discounts/{discountId}",
    action: "store.discount_updated",
    target: { type: "discount", param: "discountId" },
  },
  // Running the orders (PRD 93, part C). A refund here is the request to
  // Stripe; the webhook marks the order refunded.
  {
    method: "POST",
    path: "/api/admin/store/orders/{orderId}/fulfil",
    action: "store.order_fulfilled",
    target: { type: "order", param: "orderId" },
  },
  {
    method: "POST",
    path: "/api/admin/store/orders/{orderId}/cancel",
    action: "store.order_cancelled",
    target: { type: "order", param: "orderId" },
  },
  {
    method: "POST",
    path: "/api/admin/store/orders/{orderId}/refund",
    action: "store.order_refund_requested",
    target: { type: "order", param: "orderId" },
  },
  {
    method: "POST",
    path: "/api/admin/store/orders/{orderId}/notes",
    action: "store.order_note_added",
    target: { type: "order", param: "orderId" },
  },
  {
    method: "POST",
    path: "/api/admin/store/orders/{orderId}/downloads",
    action: "store.order_downloads_sent",
    target: { type: "order", param: "orderId" },
  },
  // An invoice's buyer details corrected (PRD 147, part C3).
  {
    method: "PUT",
    path: "/api/admin/store/orders/{orderId}/invoice",
    action: "store.invoice_updated",
    target: { type: "order", param: "orderId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/store/products/{productId}/suggestion",
    action: "store.product_suggestion_dismissed",
    target: { type: "product", param: "productId" },
  },
  // License keys (PRD 150, part A): a product's setting, and a key turned
  // off, on, or freed of one activation.
  {
    method: "PUT",
    path: "/api/admin/store/products/{productId}/license",
    action: "store.license_setting_saved",
    target: { type: "product", param: "productId" },
  },
  {
    method: "POST",
    path: "/api/admin/store/licenses/{licenseId}/disable",
    action: "license.disabled",
    target: { type: "license", param: "licenseId" },
  },
  {
    method: "POST",
    path: "/api/admin/store/licenses/{licenseId}/enable",
    action: "license.enabled",
    target: { type: "license", param: "licenseId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/store/licenses/{licenseId}/activations/{activationId}",
    action: "license.activation_removed",
    target: { type: "license", param: "licenseId" },
  },
  // Part B: a plan's setting (the route names the plan and how many keys
  // it made or stopped), and a workspace's owner freeing a device from its
  // plan key in Account → Billing.
  {
    method: "PUT",
    path: "/api/admin/store/license-plans/{planId}",
    action: "store.license_plan_saved",
    routeDetails: true,
  },
  {
    method: "DELETE",
    path: "/api/organizations/{organizationId}/billing/license/activations/{activationId}",
    action: "organization.license_activation_removed",
    target: { type: "organization", param: "organizationId" },
    everyone: true,
  },
  // Bookings (PRD 153, part A): booking types, the host's hours and time
  // off, and a booking the host cancelled.
  {
    method: "POST",
    path: "/api/admin/bookings/types",
    action: "booking.type_created",
    target: { type: "booking_type", response: "id" },
  },
  {
    method: "PATCH",
    path: "/api/admin/bookings/types/{typeId}",
    action: "booking.type_saved",
    target: { type: "booking_type", param: "typeId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/bookings/types/{typeId}",
    action: "booking.type_deleted",
    target: { type: "booking_type", param: "typeId" },
  },
  {
    method: "PUT",
    path: "/api/admin/bookings/availability",
    action: "booking.availability_saved",
  },
  {
    method: "POST",
    path: "/api/admin/bookings/time-off",
    action: "booking.time_off_added",
  },
  {
    method: "DELETE",
    path: "/api/admin/bookings/time-off/{timeOffId}",
    action: "booking.time_off_removed",
  },
  {
    method: "POST",
    path: "/api/admin/bookings/{bookingId}/cancel",
    action: "booking.cancelled",
    target: { type: "booking", param: "bookingId" },
  },
  // The host's calendar (PRD 153, part B). Its address is a secret, so
  // these record only what the route sets: the calendar's host and how
  // many busy times it read, never the body.
  {
    method: "PUT",
    path: "/api/admin/bookings/calendar",
    action: "booking.calendar_saved",
    routeDetails: true,
  },
  {
    method: "POST",
    path: "/api/admin/bookings/calendar/sync",
    action: "booking.calendar_synced",
    routeDetails: true,
  },
  {
    method: "DELETE",
    path: "/api/admin/bookings/calendar",
    action: "booking.calendar_removed",
    routeDetails: true,
  },
  // Packages of sessions (PRD 153, part B2), and a session added to or
  // taken off one buyer's package: the route records the change and what
  // was left, never the buyer.
  {
    method: "POST",
    path: "/api/admin/bookings/packages",
    action: "booking.package_created",
    target: { type: "booking_package", response: "id" },
  },
  {
    method: "PATCH",
    path: "/api/admin/bookings/packages/{packageId}",
    action: "booking.package_saved",
    target: { type: "booking_package", param: "packageId" },
  },
  {
    method: "DELETE",
    path: "/api/admin/bookings/packages/{packageId}",
    action: "booking.package_deleted",
    target: { type: "booking_package", param: "packageId" },
  },
  {
    method: "POST",
    path: "/api/admin/bookings/credits/{creditId}/adjust",
    action: "booking.credits_adjusted",
    target: { type: "booking_credit", param: "creditId" },
    routeDetails: true,
  },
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

// Writes that change nothing worth recording, even while impersonating:
// signing in and out, switching session or organisation, analytics and
// experiment bookkeeping, and the conversion query (a read sent as POST).
export const notChanges = [
  /^\/api\/auth\/sign-in\//,
  /^\/api\/auth\/sign-out$/,
  /^\/api\/auth\/multi-session\//,
  /^\/api\/auth\/organization\/set-active$/,
  /^\/api\/auth\/passkey\/verify-authentication$/,
  /^\/api\/auth\/two-factor\/verify-/,
  /^\/api\/auth\/admin\/has-permission$/,
  /^\/api\/events$/,
  /^\/api\/experiments\/(assign|convert)$/,
  /^\/api\/affiliates\/visits$/,
  /^\/api\/admin\/analytics\/conversion$/,
  // A course import's dry run (PRD 99, part C2) writes nothing.
  /^\/api\/admin\/course-imports\/check$/,
  // An email template draft's preview (PRD 116, part B) writes nothing.
  /^\/api\/admin\/email\/templates\/[^/]+\/preview$/,
  // The email design's preview and the post editor's email (PRD 145).
  /^\/api\/admin\/email\/design\/preview$/,
  /^\/api\/admin\/newsletter\/email-preview$/,
  // An automation email's preview in Design (PRD 146).
  /^\/api\/admin\/automations\/email-preview$/,
  // The email editor's cards (PRD 146), looked up to draw them.
  /^\/api\/admin\/email\/cards$/,
  // An account email's draft drawn, and unread marks on an email's
  // comments (PRD 146, part C).
  /^\/api\/admin\/email\/templates\/[^/]+\/design\/preview$/,
  /^\/api\/admin\/emails\/[^/]+\/comments\/read$/,
  // A message to an event's attendees (PRD 147, part C2): who it would
  // reach, and its design drawn. Neither writes.
  /^\/api\/admin\/events\/[^/]+\/messages\/(reach|preview)$/,
  // A newsletter import's dry run (PRD 100, part C1) writes nothing.
  /^\/api\/admin\/newsletter\/imports\/check$/,
  // A glossary import's preview (PRD 96, part B) writes nothing.
  /^\/api\/admin\/glossary\/import\/preview$/,
  // The page editor's heartbeat and unread marks (PRD 83).
  /^\/api\/admin\/pages\/[^/]+\/presence(\/[^/]+)?$/,
  /^\/api\/admin\/pages\/[^/]+\/comments\/read$/,
  // Unread marks on notes (PRD 111), as on page comments.
  /^\/api\/admin\/design\/annotations\/read$/,
  // The team's read mark and typing signals on a support conversation
  // (PRD 140), and a file waiting to go with a reply (part B2): the reply
  // is recorded, with how many files it sent.
  /^\/api\/admin\/support\/conversations\/[^/]+\/(read|typing)$/,
  /^\/api\/admin\/support\/attachments$/,
  // An admin's open admin saying so, for the bubble's "We're here" (PRD
  // 141, part B).
  /^\/api\/admin\/support\/here$/,
  // A component's soft lock (PRD 78), as a page's.
  /^\/api\/admin\/components\/[^/]+\/presence(\/[^/]+)?$/,
  // An event's live room's heartbeat (PRD 118, part C), which writes
  // nothing while an admin acts as someone.
  /^\/api\/community\/events\/[^/]+\/room\/presence$/,
  // Agent tool calls: write tools are recorded by the agent tools service.
  /^\/api\/agent\/tools\//,
  /^\/api\/mcp$/,
];

type Compiled = AuditRule & { pattern: RegExp; params: string[] };
const compiled: Compiled[] = auditRules.map((rule) => {
  const params: string[] = [];
  const source = rule.path.replace(/\{([^}]+)\}/g, (_, name: string) => {
    params.push(name);
    return "([^/]+)";
  });
  return { ...rule, pattern: new RegExp(`^${source}$`), params };
});

/** The rule for a request, with its path parameters, or null. */
export function matchRule(
  method: string,
  path: string,
): { rule: AuditRule; params: Record<string, string> } | null {
  for (const rule of compiled) {
    if (rule.method !== method) continue;
    const found = rule.pattern.exec(path);
    if (!found) continue;
    const params: Record<string, string> = {};
    rule.params.forEach((name, index) => {
      params[name] = decodeURIComponent(found[index + 1] ?? "");
    });
    return { rule, params };
  }
  return null;
}

// A webhook address carries its own credential (Slack's does), so it goes too.
const secret = /password|token|secret|payout_?details|webhook_?url/i;
// Custom code (PRD 80) can carry a pixel's or a widget's key: noted only.
const noted = /^(headCode|bodyEndCode)$/;
const maxString = 200;
const maxJson = 500;

/**
 * The request body as the audit log keeps it: scalar values (long strings
 * cut), small objects as they are, large ones (page content) only noted, and
 * anything that looks like a credential dropped.
 */
export function summarizeBody(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== "object" || Array.isArray(body)) return {};
  const summary: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body)) {
    if (secret.test(key)) continue;
    if (noted.test(key)) summary[key] = "(changed)";
    else if (typeof value === "string")
      summary[key] =
        value.length > maxString ? `${value.slice(0, maxString)}…` : value;
    else if (
      value === null ||
      typeof value === "number" ||
      typeof value === "boolean"
    )
      summary[key] = value;
    else if (typeof value === "object") {
      // Credentials nested in an object are dropped too.
      const json = JSON.stringify(value, (name, inner) =>
        name && secret.test(name) ? undefined : inner,
      );
      summary[key] = json.length > maxJson ? "(changed)" : JSON.parse(json);
    }
  }
  return summary;
}
