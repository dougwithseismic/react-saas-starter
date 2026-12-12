---
title: MCP & API Security
summary: How scoped Admin MCP, isolated Customer MCP, IP CIDR allowlists, destructive action guards, untrusted-UGC prompt-injection framing, and emergency kill switches protect your app.
section: Operate
covers-features: agents, api
covers-screens: /admin/developers, /organisation/api
covers-api: Agent tools, Admin API keys, API security
sources: apps/server/src/modules/admin-api/**, apps/server/src/modules/agent-tools/safety.ts, apps/server/src/modules/api-security/**
---

Connecting AI agents and external integrations to live production data requires defense in depth. Both the **Admin** and **Customer** API/MCP surfaces enforce least privilege, strict tenant boundaries, and instant kill switches by default.

## Defense-in-depth layers

1. **SHA-256 hashed tokens only.** Plaintext keys (`adm_live_...`, `org_live_...`) are shown once at creation time and never stored in Postgres.
2. **Hard surface separation.**
   - **Customer MCP (`POST /api/v1/mcp`)** loads an isolated customer tool registry only — admin tools are never registered or callable there.
   - **Admin MCP (`POST /api/mcp`)** filters `tools/list` and `tools/call` dynamically to the calling key's granted domain scopes and requires `mcp:invoke`.
3. **Explicit destructive-action gating.** High-risk admin routes (deleting users/organisations, refunds, SSO/role edits) and MCP tools marked `destructiveHint: true` require `admin:destructive`. With **Require approval for destructive MCP** enabled in **Admin → Developers → Security**, destructive calls route into the human approval queue first.
4. **Fail-closed IP CIDR allowlists.** Both Admin and Customer keys accept IPv4/IPv6 addresses and CIDRs (such as `203.0.113.10` or `10.0.0.0/24`). When set, requests from any other IP receive `403 IP_NOT_ALLOWED`.
5. **Session-only key & policy management.** API keys can never create, list, or revoke admin API keys, and can never modify security policies or kill switches.
6. **Untrusted-UGC prompt-injection framing.** MCP tools that return user-submitted text (support tickets, form submissions, comments, community posts, reviews, roadmap items) automatically strip invisible Unicode bidi/zero-width spoofing characters and wrap outputs with `_security: { untrustedContent: true, notice: "..." }` metadata so agents treat customer prose strictly as data.

## Connecting a scoped Admin MCP agent

Create a key in **Admin → Developers → API Keys** using the **MCP agent (read-only)** preset (`admin:read` + `mcp:invoke`):

```bash
claude mcp add --transport http admin-app \
  https://starter.withseismic.com/api/mcp \
  --header "Authorization: Bearer adm_live_your_key_here"
```

## Connecting a Customer MCP agent

Organisation owners with an entitled plan create a key in **Organisation → API & Webhooks** with `mcp:invoke` and the exact resource scopes they want to expose (such as `org:read`, `credits:read`, `flags:read`, `roadmap:read`):

```bash
claude mcp add --transport http my-workspace \
  https://starter.withseismic.com/api/v1/mcp \
  --header "Authorization: Bearer org_live_your_key_here"
```

## Emergency response & kill switches

Open **Admin → Developers → Security** (`/admin/developers?tab=security`) to:

- Inspect blocked auth attempts, scope denials, IP rejections, rate-limit hits, and flagged UGC patterns over the last 24 hours.
- Pause **Customer API v1**, **Customer MCP**, **Admin API keys**, or **Admin MCP keys** independently with a single toggle (`503 SURFACE_DISABLED` immediately).
- Trigger **Revoke all** under **Admin → Developers → API Keys** to invalidate every active admin API key in one click while keeping interactive browser sessions active.
