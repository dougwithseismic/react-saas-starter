import { type AdminApiKeyScope, adminKeyHasScope } from "@repo/contracts";
import { adminReadPosts } from "../../middleware/admin.js";

const readMethods = new Set(["GET", "HEAD"]);

/**
 * Routes that can NEVER be invoked by an Admin API key — they require an
 * interactive admin browser session so a leaked key cannot mint new keys,
 * escalate scopes, or disable the kill switch.
 */
export function isSessionOnlyAdminRoute(path: string): boolean {
  return (
    path === "/api/admin/api-keys" || path.startsWith("/api/admin/api-keys/")
  );
}

/** Whether a request is an admin read (GET/HEAD or an explicit read-only POST). */
export function isAdminReadRequest(method: string, path: string): boolean {
  const upper = method.toUpperCase();
  if (readMethods.has(upper)) return true;
  return upper === "POST" && adminReadPosts.some((re) => re.test(path));
}

/**
 * High-risk destructive admin REST operations that ALWAYS require the explicit
 * `admin:destructive` scope on top of their domain write scope.
 */
const destructiveRoutePatterns: Array<{
  methods: readonly string[];
  pattern: RegExp;
}> = [
  { methods: ["DELETE"], pattern: /^\/api\/admin\/users\/[^/]+/ },
  {
    methods: ["POST", "PATCH"],
    pattern: /^\/api\/admin\/users\/[^/]+\/(ban|role|impersonate)/,
  },
  { methods: ["DELETE"], pattern: /^\/api\/admin\/organizations\/[^/]+/ },
  { methods: ["POST"], pattern: /^\/api\/admin\/store\/orders\/[^/]+\/refund/ },
  { methods: ["POST", "PATCH", "DELETE"], pattern: /^\/api\/admin\/sso(\/|$)/ },
  { methods: ["DELETE"], pattern: /^\/api\/admin\/webhooks\/[^/]+/ },
  {
    methods: ["POST", "DELETE"],
    pattern: /^\/api\/admin\/media\/(purge|trash\/empty)/,
  },
  { methods: ["DELETE"], pattern: /^\/api\/admin\/audit(\/|$)/ },
];

export function isDestructiveAdminRoute(method: string, path: string): boolean {
  const upper = method.toUpperCase();
  return destructiveRoutePatterns.some(
    (rule) => rule.methods.includes(upper) && rule.pattern.test(path),
  );
}

type DomainPair = {
  read: AdminApiKeyScope;
  write: AdminApiKeyScope;
};

const routeDomainRules: Array<{ pattern: RegExp; scopes: DomainPair }> = [
  // Content & site
  {
    pattern:
      /^\/api\/admin\/(pages|page-edits|media|forms|overlays|answers|glossary|docs|components|design|design-tasks|annotations|site-styles|videos|ship|handbook)(\/|$)/,
    scopes: { read: "content:read", write: "content:write" },
  },
  // Commerce
  {
    pattern:
      /^\/api\/admin\/(store|orders|discounts|licenses|courses|bookings|events|feeds|reviews)(\/|$)/,
    scopes: { read: "commerce:read", write: "commerce:write" },
  },
  // Growth
  {
    pattern:
      /^\/api\/admin\/(newsletter|email|campaigns|audience|automations|links|experiments|affiliates|paywalls|community|comments|roadmap|polls|personalisation|ads)(\/|$)/,
    scopes: { read: "growth:read", write: "growth:write" },
  },
  // Credits (explicit credits:write for manual adjustments)
  {
    pattern: /^\/api\/admin\/credits(\/|$)/,
    scopes: { read: "billing:read", write: "credits:write" },
  },
  // Billing & subscriptions (read-only domain — Stripe webhook writes state)
  {
    pattern: /^\/api\/admin\/(subscriptions|billing|revenue|gifts)(\/|$)/,
    scopes: { read: "billing:read", write: "admin:destructive" },
  },
  // Users, orgs, health & support
  {
    pattern:
      /^\/api\/admin\/(users|organizations|health|support|notifications|messages)(\/|$)/,
    scopes: { read: "users:read", write: "users:write" },
  },
  // Analytics & audit
  {
    pattern:
      /^\/api\/admin\/(analytics|live|mcp-analytics|audit|overview|search)(\/|$)/,
    scopes: { read: "analytics:read", write: "ops:write" },
  },
  // Operations & platform
  {
    pattern:
      /^\/api\/admin\/(flags|site|redirects|status|webhooks|integrations|developers|agent-tools|agent-jobs|alerts|data-export|sso|setup|tracking-proxy)(\/|$)/,
    scopes: { read: "ops:read", write: "ops:write" },
  },
];

/**
 * Returns the exact scopes required for an Admin API key to invoke a given
 * `/api/admin/*` route. Unknown write routes fail-closed requiring both
 * `ops:write` and `admin:destructive`.
 */
export function requiredAdminRouteScopes(
  method: string,
  path: string,
): AdminApiKeyScope[] {
  const isRead = isAdminReadRequest(method, path);
  const matched = routeDomainRules.find((rule) => rule.pattern.test(path));

  if (isRead) {
    return [matched ? matched.scopes.read : "admin:read"];
  }

  const scopes: AdminApiKeyScope[] = [
    matched ? matched.scopes.write : "ops:write",
  ];
  if (!matched || isDestructiveAdminRoute(method, path)) {
    if (!scopes.includes("admin:destructive")) {
      scopes.push("admin:destructive");
    }
  }
  return scopes;
}

export type ScopeCheckResult =
  | { ok: true }
  | { ok: false; missing: AdminApiKeyScope; required: AdminApiKeyScope[] };

export function checkAdminRouteScope(
  method: string,
  path: string,
  grantedScopes: readonly string[],
): ScopeCheckResult {
  const required = requiredAdminRouteScopes(method, path);
  for (const scope of required) {
    if (!adminKeyHasScope(grantedScopes, scope)) {
      return { ok: false, missing: scope, required };
    }
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Scoped Admin MCP tool authorization
// ---------------------------------------------------------------------------

const toolDomainRules: Array<{ pattern: RegExp; scopes: DomainPair }> = [
  {
    pattern:
      /(page|media|form|overlay|answer|glossary|doc|handbook|component|design|annotation|video|ship|site_style|translation|variant|email_design|item_design)/i,
    scopes: { read: "content:read", write: "content:write" },
  },
  {
    pattern:
      /(store|product|order|discount|license|course|lesson|booking|event|ticket|feed|review)/i,
    scopes: { read: "commerce:read", write: "commerce:write" },
  },
  {
    pattern:
      /(newsletter|campaign|audience|automation|link|experiment|affiliate|commission|paywall|community|comment|roadmap|ad_|ads_)/i,
    scopes: { read: "growth:read", write: "growth:write" },
  },
  {
    pattern: /(credit)/i,
    scopes: { read: "billing:read", write: "credits:write" },
  },
  {
    pattern: /(billing|subscription|revenue|gift|pricing|mrr)/i,
    scopes: { read: "billing:read", write: "admin:destructive" },
  },
  {
    pattern: /(user|member|org|account|support|conversation|message|health)/i,
    scopes: { read: "users:read", write: "users:write" },
  },
  {
    pattern: /(analytics|metric|audit|report|live|mcp_)/i,
    scopes: { read: "analytics:read", write: "ops:write" },
  },
  {
    pattern: /(flag|status|incident|webhook|job|schedule|proposal|tool)/i,
    scopes: { read: "ops:read", write: "ops:write" },
  },
];

export function requiredAdminToolScopes(tool: {
  name: string;
  annotations: { readOnlyHint: boolean; destructiveHint: boolean };
}): AdminApiKeyScope[] {
  const required: AdminApiKeyScope[] = ["mcp:invoke"];
  const matched = toolDomainRules.find((rule) => rule.pattern.test(tool.name));
  if (tool.annotations.readOnlyHint) {
    required.push(matched ? matched.scopes.read : "admin:read");
  } else {
    required.push(matched ? matched.scopes.write : "ops:write");
  }
  if (tool.annotations.destructiveHint) {
    if (!required.includes("admin:destructive")) {
      required.push("admin:destructive");
    }
  }
  return required;
}

export function adminKeyCanUseTool(
  grantedScopes: readonly string[],
  tool: {
    name: string;
    annotations: { readOnlyHint: boolean; destructiveHint: boolean };
  },
): ScopeCheckResult {
  const required = requiredAdminToolScopes(tool);
  for (const scope of required) {
    if (!adminKeyHasScope(grantedScopes, scope)) {
      return { ok: false, missing: scope, required };
    }
  }
  return { ok: true };
}
