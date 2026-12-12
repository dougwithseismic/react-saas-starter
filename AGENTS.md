Use pnpm for dependency changes. Do not commit or push unless requested. Never add co-authors or marketing to commit messages. Preserve unrelated edits.

Keep server routes in modules, shared DTOs in packages/contracts, and database schema/migrations in packages/db. Better Auth owns authentication; never reimplement password or cookie handling. Authorize protected API access on the server. Billing lives in `apps/server/src/modules/billing`, with plans and entitlements in `packages/contracts/src/billing.ts`; Stripe's webhook is the only writer of subscription state, and tests never call Stripe (use the event fixtures and signed payloads). The affiliate program lives in `apps/server/src/modules/affiliates`, with its terms in `packages/contracts/src/affiliates.ts`; only billing's invoice listeners write commissions, and admin routes check the user's `role` on the server.

TanStack Query owns remote data. Zustand owns non-sensitive UI preferences only. Put navigable state in TanStack Router URLs. Keep theme tokens and UI primitives separate from feature behavior so visual references can be applied without replacing auth or data plumbing.

Before changing a part of the product, read its page in `docs/handbook/` (start with `00-start-here.md`); update the page when you change how that part works. Write `CHANGELOG.md` entries for non-technical founders and operators: lead with the feature and the concrete value it delivers, avoiding internal file names, table names, migration IDs, and raw API jargon.

Read installed Turborepo docs before changing its configuration. Run pnpm verify; use TEST_DATABASE_URL for database integration tests.

<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": false` in the root `turbo.json` or `turbo.jsonc` to opt out; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.
<!-- END:turborepo-agent-rules -->
