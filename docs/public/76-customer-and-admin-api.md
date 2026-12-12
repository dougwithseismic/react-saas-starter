---
title: Customer & Admin REST API
summary: Programmatic REST access for both customer organisations (/api/v1/*) and site admins (/api/admin/*) with scoped keys, IP CIDR allowlists, idempotency keys, and OpenAPI docs.
section: Operate
covers-features: api, org-api
covers-screens: /organisation/api, /admin/developers
covers-api: Admin API keys, Customer API v1, API security
sources: packages/contracts/src/admin-api.ts, packages/contracts/src/org-api.ts, apps/server/src/modules/admin-api/**, apps/server/src/modules/org-api/**
---

Your app exposes two strictly separated programmatic REST surfaces so both **customers** and **admins** can automate workflows safely without ever crossing trust boundaries.

## Two isolated surfaces

| Surface | Base path | Token prefix | OpenAPI spec | Managed at |
| --- | --- | --- | --- | --- |
| **Customer REST API v1** | `/api/v1/*` | `org_live_...` / `org_test_...` | `/api/v1/openapi.json` (Scalar at `/docs/api-v1`) | **Organisation → API & Webhooks** (`/organisation/api`) |
| **Admin REST API** | `/api/admin/*` | `adm_live_...` / `adm_test_...` | `/openapi.json` (Scalar at `/docs/api`) | **Admin → Developers → API Keys** (`/admin/developers?tab=api-keys`) |

Customer keys are pinned to a single organisation and can never invoke `/api/admin/*` routes. Admin keys are domain-scoped, enforce explicit `admin:destructive` grants for high-risk mutations, and can never mint or revoke other admin keys.

## Calling the Customer API v1

Create a key in **Organisation → API & Webhooks** with only the scopes your integration needs (for example `org:read`, `credits:read`, `credits:write`, `flags:read`, `webhooks:write`, or `mcp:invoke`):

```bash
curl -sS https://starter.withseismic.com/api/v1/me \
  -H "Authorization: Bearer org_live_your_key_here"
```

### Safe retries with `Idempotency-Key`

Mutating customer endpoints such as `POST /api/v1/credits/spend` accept an `Idempotency-Key` header. Retrying the same key with the same payload replays the original response cleanly without double-spending; reusing a key with a different payload returns `409 IDEMPOTENCY_CONFLICT`:

```typescript
const response = await fetch("https://starter.withseismic.com/api/v1/credits/spend", {
  method: "POST",
  headers: {
    Authorization: `Bearer ${process.env.ORG_API_KEY}`,
    "Content-Type": "application/json",
    "Idempotency-Key": `job_${jobId}`,
  },
  body: JSON.stringify({
    amount: 5,
    reason: "document_analysis",
    referenceId: jobId,
  }),
});
```

## Calling the Admin REST API

Mint a scoped key in **Admin → Developers → API Keys**. Start with a read-only preset (`admin:read`) or a narrow domain scope (`content:read`, `content:write`, `analytics:read`, `users:read`, `ops:read`):

```bash
curl -sS https://starter.withseismic.com/api/admin/overview \
  -H "Authorization: Bearer adm_live_your_key_here"
```

Every response carries standard rate-limit headers (`X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`), and every write is recorded in **Admin → Audit** with `actorType: "admin_api_key"`, the key's prefix, and its name.

## Extending customer API routes in code

Your own product endpoints live in `apps/server/src/app/index.ts` under `/api/app/*`, using `ctx.authenticateApiKey(c, "read" | "write")` together with `ctx.credits` and `ctx.flags`:

```typescript
routes.post("/generate", async (c) => {
  const key = await ctx.authenticateApiKey(c, "write");
  await ctx.credits.requireCredits(key.organizationId, {
    amount: 10,
    reason: "ai.generate",
    idempotencyKey: c.req.header("idempotency-key") ?? undefined,
  });
  return c.json({ ok: true });
});
```
