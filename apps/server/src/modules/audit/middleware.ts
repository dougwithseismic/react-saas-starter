import {
  type AuditAction,
  type AuditTargetType,
  isContentEditor,
} from "@repo/contracts";
import { createMiddleware } from "hono/factory";
import { CLIENT_IP_HEADER } from "../../lib/client-ip.js";
import type { AppEnv } from "../../lib/context.js";
import { requestSession } from "../../lib/request-session.js";
import type { Auth } from "../auth/auth.js";
import {
  type AuditRule,
  matchRule,
  notChanges,
  summarizeBody,
} from "./actions.js";
import type { Audit, Snapshot } from "./service.js";

const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);
const adminPath = /^\/api\/(auth\/)?admin\//;
// The buyer's routes (PRD 105): an admin's change there is recorded when
// the route used `requireAdmin`, which says so on the context.
const buyerPath = /^\/api\/app\//;
const stopImpersonating = "/api/auth/admin/stop-impersonating";
const maxUserAgent = 500;

async function readJson(request: Request): Promise<unknown> {
  if (!request.headers.get("content-type")?.includes("application/json"))
    return null;
  try {
    // A clone, so the route still reads the body itself.
    return await request.clone().json();
  } catch {
    return null;
  }
}

// A string or number field, where dots reach into nested objects.
function pick(source: unknown, key: string): string | null {
  const value = key
    .split(".")
    .reduce<unknown>(
      (inner, part) =>
        inner && typeof inner === "object"
          ? (inner as Record<string, unknown>)[part]
          : undefined,
      source,
    );
  return typeof value === "string" || typeof value === "number"
    ? String(value)
    : null;
}

type Plan = {
  action: AuditAction;
  rule: AuditRule | null;
  params: Record<string, string>;
  actorId: string;
  impersonatedUserId: string | null;
  targetType: AuditTargetType | null;
  targetId: string | null;
  /** Recorded only if the route turns out to be an admin route. */
  ifAdminRoute?: boolean;
};

/**
 * Records every successful admin change in the audit log, every change an
 * admin makes while impersonating someone, and the organisation changes
 * anyone makes (PRD 68), with the organisation's id for its own log. Runs
 * around the route: the target is described before the change (so a
 * deletion keeps its label) and the entry is written only when the route
 * answers below 400.
 */
export function auditChanges(auth: Auth, audit: Audit) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const { method, path } = c.req;
    if (safeMethods.has(method) || !c.req.header("cookie")) return next();
    if (notChanges.some((pattern) => pattern.test(path))) return next();
    const session = await requestSession(c, auth);
    if (!session) return next();

    const impersonator = session.session.impersonatedBy ?? null;
    const matched = matchRule(method, path);
    let plan: Plan;
    if (impersonator) {
      // The admin is acting as session.user. Stopping ends it; anything
      // else is a change made in that person's name.
      plan = {
        action:
          path === stopImpersonating
            ? "user.impersonation_stopped"
            : "impersonation.write",
        rule: null,
        params: {},
        actorId: impersonator,
        impersonatedUserId: session.user.id,
        targetType: "user",
        targetId: session.user.id,
      };
    } else if (
      matched &&
      (session.user.role === "admin" ||
        // A content editor's page saves and publishes (PRD 83, part B).
        isContentEditor(session.user.role) ||
        matched.rule.everyone)
    ) {
      plan = {
        action: matched.rule.action,
        rule: matched.rule,
        params: matched.params,
        actorId: session.user.id,
        impersonatedUserId: null,
        targetType: matched.rule.target?.type ?? null,
        targetId: null,
      };
    } else if (
      session.user.role === "admin" &&
      (adminPath.test(path) || buyerPath.test(path))
    ) {
      plan = {
        action: "admin.request",
        rule: null,
        params: {},
        actorId: session.user.id,
        impersonatedUserId: null,
        targetType: "request",
        targetId: null,
        ifAdminRoute: !adminPath.test(path),
      };
    } else return next();

    const body = await readJson(c.req.raw);
    const target = plan.rule?.target;
    if (target && "param" in target)
      plan.targetId = plan.params[target.param] ?? null;
    else if (target && "body" in target)
      plan.targetId = pick(body, target.body);
    else if (target && "fixed" in target) plan.targetId = target.fixed;
    else if (target && "actor" in target) plan.targetId = session.user.id;

    const before: Snapshot | null =
      plan.targetType && plan.targetId
        ? await audit.snapshot(plan.targetType, plan.targetId)
        : null;
    // The impersonation's start, for how long it ran.
    const startedAt = impersonator ? session.session.createdAt : null;

    await next();
    if (c.res.status >= 400 || c.get("auditSkip")) return;
    if (plan.ifAdminRoute && !c.get("adminRoute")) return;

    let response: Promise<unknown> | undefined;
    const readResponse = () =>
      (response ??= c.res
        .clone()
        .json()
        .catch(() => null));
    if (target && "response" in target)
      plan.targetId = pick(await readResponse(), target.response);
    // The workspace whose own log shows the change (PRD 68).
    const from = plan.rule?.organization;
    let organizationId: string | null = null;
    if (from)
      organizationId =
        ("body" in from
          ? pick(body, from.body)
          : pick(await readResponse(), from.response)) ??
        session.session.activeOrganizationId ??
        null;
    else if (plan.targetType === "organization") organizationId = plan.targetId;
    const after =
      !before && plan.targetType && plan.targetId
        ? await audit.snapshot(plan.targetType, plan.targetId)
        : null;

    let details: Record<string, unknown> = plan.rule?.routeDetails
      ? {}
      : summarizeBody(body);
    if (plan.action === "user.role_changed") {
      const role = pick(body, "role");
      details = { from: before?.state.role ?? null, to: role };
      // A content editor's publish switch (PRD 83, part B), when it was
      // sent or the new role turned it off. Any role but content editor
      // turns it off; left out, it stays.
      const sent = (body as { canPublish?: unknown } | null)?.canPublish;
      const was = before?.state.canPublish;
      const now = !isContentEditor(role)
        ? false
        : typeof sent === "boolean"
          ? sent
          : was;
      if (
        typeof sent === "boolean" ||
        (typeof was === "boolean" && now !== was)
      )
        details = {
          ...details,
          canPublishFrom: was ?? null,
          canPublishTo: now ?? null,
        };
    }
    // Better Auth takes one role or several.
    else if (plan.action === "organization.member_role_changed") {
      const role = (body as { role?: unknown } | null)?.role;
      details = {
        from: before?.state.role ?? null,
        to: Array.isArray(role) ? role.join(",") : pick(body, "role"),
      };
    }
    // The WebAuthn response is the browser's, not something to keep.
    else if (plan.action === "user.passkey_added")
      details = { name: pick(body, "name") };
    else if (plan.action === "user.passkey_removed")
      details = { passkeyId: pick(body, "id") };
    // The token itself is in the response and is never kept: only its id.
    else if (plan.action === "user.token_created") {
      const created = await readResponse();
      details = {
        name: pick(body, "name"),
        expiresIn: pick(body, "expiresIn") ?? null,
        tokenId: pick(created, "id"),
      };
    } else if (plan.action === "user.token_revoked")
      details = { tokenId: pick(body, "keyId") };
    else if (plan.action === "experiment.variant_rebased")
      details = { variantId: plan.params.variantId, ...details };
    else if (plan.action === "experiment.duplicated")
      details = { from: plan.params.experimentId };
    // Which version went into the draft (PRD 81, part A).
    else if (plan.action === "page.version_restored")
      details = { versionId: plan.params.versionId, ...details };
    // A preview link's id and expiry, never its token (PRD 81, part B).
    else if (plan.action === "page.preview_link_created") {
      const made = await readResponse();
      details = {
        linkId: pick(made, "link.id"),
        expiresAt: pick(made, "link.expiresAt"),
      };
    } else if (plan.action === "page.preview_link_revoked")
      details = { linkId: plan.params.linkId };
    // A compare link's id, expiry and the two sides it shows (PRD 110).
    else if (plan.action === "page.compare_link_created") {
      const made = await readResponse();
      details = {
        linkId: pick(made, "link.id"),
        expiresAt: pick(made, "link.expiresAt"),
        before: pick(body, "before"),
        after: pick(body, "after"),
      };
    }
    // A whole-site preview link's id and expiry, never its address (PRD 92).
    else if (plan.action === "site.preview_link_created") {
      const made = await readResponse();
      details = {
        linkId: pick(made, "id"),
        expiresAt: pick(made, "expiresAt"),
      };
    } else if (plan.action === "site.preview_link_revoked")
      details = { linkId: plan.params.linkId };
    else if (plan.action === "page.schedule_cancelled")
      details = { action: plan.params.action };
    // Which file went: its address is in the query, not a body.
    else if (plan.action === "site.file_deleted")
      details = { path: c.req.query("path") ?? null };
    else if (plan.action === "user.impersonation_stopped")
      details = {
        startedAt: startedAt ? new Date(startedAt).toISOString() : null,
      };
    // A webhook's address can carry its own credential (a Zapier catch
    // hook's path does), so only its host is kept.
    else if (
      (plan.action === "webhook.created" ||
        plan.action === "webhook.updated") &&
      typeof details.url === "string"
    ) {
      const { url, ...rest } = details;
      details = { ...rest, host: URL.parse(url)?.host ?? null };
    }
    // An upload's body is the file: record its name, type and size.
    else if (
      plan.action === "media.uploaded" ||
      plan.action === "media.replaced"
    ) {
      const asset = await readResponse();
      details = {
        filename: pick(asset, "filename"),
        mime: pick(asset, "mime"),
        bytes: Number(pick(asset, "bytes") ?? 0),
      };
    } else if (
      plan.action === "impersonation.write" ||
      plan.action === "admin.request"
    )
      details = { method, path, ...details };
    // What the route itself added (PRD 81, part B).
    const added = c.get("auditDetails");
    if (added) details = { ...details, ...added };
    // Attribute scoped Admin API key writes immutably in the audit log (PRD 172).
    const adminApiKey = c.get("adminApiKey");
    if (adminApiKey) {
      details = {
        ...details,
        actorType: "admin_api_key",
        apiKeyId: adminApiKey.id,
        apiKeyPrefix: adminApiKey.prefix,
        apiKeyName: adminApiKey.name,
      };
    }
    delete details.userId;
    delete details.organizationId;

    const actor =
      plan.actorId === session.user.id
        ? { email: session.user.email }
        : { email: (await audit.snapshot("user", plan.actorId))?.label ?? "" };
    const userAgent = c.req.header("user-agent") ?? null;
    const by = {
      actorId: plan.actorId,
      actorEmail: actor.email,
      impersonatedUserId: plan.impersonatedUserId,
      ipAddress: c.req.header(CLIENT_IP_HEADER) ?? null,
      userAgent: userAgent?.slice(0, maxUserAgent) ?? null,
      requestId: c.get("requestId") ?? null,
    };
    await audit.record({
      ...by,
      action: plan.action,
      targetType: plan.targetType,
      targetId: plan.targetId,
      targetLabel: (before ?? after)?.label ?? null,
      details,
      organizationId,
    });
    // The same change's other entries (PRD 88): a form made or published
    // with an overlay is in the form's own history too.
    for (const also of c.get("auditAlso") ?? [])
      await audit.record({
        ...by,
        action: also.action,
        targetType: also.targetType,
        targetId: also.targetId,
        targetLabel: also.targetLabel ?? null,
        details: also.details ?? {},
        organizationId: null,
      });
  });
}
