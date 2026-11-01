Use pnpm for dependency changes. Do not commit or push unless requested. Never add co-authors or marketing to commit messages. Preserve unrelated edits.

Keep server routes in modules, shared DTOs in packages/contracts, and database schema/migrations in packages/db. Better Auth owns authentication; never reimplement password or cookie handling. Authorize protected API access on the server. Billing lives in `apps/server/src/modules/billing`, with plans and entitlements in `packages/contracts/src/billing.ts`; Stripe's webhook is the only writer of subscription state, and tests never call Stripe (use the event fixtures and signed payloads). The affiliate program lives in `apps/server/src/modules/affiliates`, with its terms in `packages/contracts/src/affiliates.ts`; only billing's invoice listeners write commissions, and admin routes check the user's `role` on the server.

TanStack Query owns remote data. Zustand owns non-sensitive UI preferences only. Put navigable state in TanStack Router URLs. Keep theme tokens and UI primitives separate from feature behavior so visual references can be applied without replacing auth or data plumbing.

Read installed Turborepo docs before changing its configuration. Run pnpm verify; use TEST_DATABASE_URL for database integration tests.
