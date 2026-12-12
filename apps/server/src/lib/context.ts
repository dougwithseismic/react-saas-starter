import type { AuditAction, AuditTargetType } from "@repo/contracts";
import type { AuthenticatedAdminApiKey } from "../modules/admin-api/service.js";
import type { Auth } from "../modules/auth/auth.js";
import type { AuthenticatedOrgApiKey } from "../modules/org-api/keys.js";
export type Session = Auth["$Infer"]["Session"];
export type AppEnv = {
  Variables: {
    requestId: string;
    session: Session;
    // The request's Better Auth session, looked up once by `requestSession`.
    requestSession: Session | null | undefined;
    // Set when an `/api/admin/*` request authenticates with a scoped Admin API
    // key (`adm_live_...` / `adm_test_...`, PRD 172).
    adminApiKey: AuthenticatedAdminApiKey | undefined;
    // Authenticated organisation API key on `/api/v1/*` routes (PRD 173).
    orgApiKey: AuthenticatedOrgApiKey | undefined;
    // Cookie consent (PRD 80, part D): set on the public tracking routes
    // when the visitor hasn't agreed, so no visitor id is handed out.
    untracked: boolean | undefined;
    // Whether marketing tags (Meta's pixel and events, PRD 103) may run:
    // only after a yes the opt-in banner asked for. Unset counts as no.
    marketing: boolean | undefined;
    // What a route adds to its own audit entry, beyond what the request
    // says: a scheduled publish a publish by hand replaced (PRD 81, part B).
    auditDetails: Record<string, unknown> | undefined;
    // More entries the same change makes, each with its own target, by the
    // same person: the forms an overlay's publish put live (PRD 88).
    auditAlso: AuditAlso[] | undefined;
    // Set by a route whose request changed nothing after all (the same
    // store refund asked for again, PRD 93): it gets no audit entry.
    auditSkip: boolean | undefined;
    // Set by the buyer's `requireAdmin` (PRD 105), so an admin's change
    // under /api/app is in the audit log like one under /api/admin.
    adminRoute: boolean | undefined;
  };
};

/**
 * Another audit entry a request makes besides its own. A site-wide change
 * (the free reads a month) has no target.
 */
export type AuditAlso = {
  action: AuditAction;
  targetType: AuditTargetType | null;
  targetId: string | null;
  targetLabel?: string | null;
  details?: Record<string, unknown>;
};
