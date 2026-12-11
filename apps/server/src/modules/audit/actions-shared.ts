import type { AuditAction, AuditTargetType } from "@repo/contracts";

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
export function designRules<P extends string>(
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
