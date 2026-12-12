# PRD 170 — Activation Checklist, Customer Health Score, Churn Radar & In-App NPS

## Problem
The starter already captures logins, first-party events, seat utilisation, billing dunning, credits, and open support chats — but founders still lack the operator control plane that turns those signals into daily retention and expansion actions, plus an in-app activation checklist and pulse NPS loop.

## Scope

### Contracts (`packages/contracts/src/health.ts`)
- Declarative `activationSteps` registry (`verify_email`, `invite_teammate`, `choose_plan`, `create_api_key`, `vote_roadmap`) with labels, descriptions, and navigation paths.
- Pure deterministic `computeHealthScore(signals)` returning `{ score: 0..100, band: "healthy" | "at_risk" | "critical", expansionReady: boolean, factors: HealthFactor[] }`.
- Pure `computeNpsSummary(scores)` returning `{ nps: number | null, total, promoters, passives, detractors }`.
- Zod DTOs for activation checklist, NPS prompt/response, and Admin → Health dashboard.

### Database (`packages/db/src/schema/health.ts`, migration `0186_customer-health.sql`)
- `org_activation_state`: `organization_id` (PK, FK cascade), `completed_steps` (jsonb string array), `dismissed_at`, `updated_at`.
- `nps_responses`: `id`, `user_id` (FK cascade), `organization_id` (FK set null), `score` (0..10 nullable when dismissed), `category` (`promoter` | `passive` | `detractor` | `dismissed`), `comment`, `created_at`.
- `org_health_snapshots`: `organization_id` (PK, FK cascade), `score`, `band`, `expansion_ready`, `factors` (jsonb), `metrics` (jsonb), `computed_at`.
- Register non-media text/json columns in `apps/server/src/modules/media/usage-sources.ts`.

### Server (`apps/server/src/modules/health/`)
- Activation engine: merges explicit completions with live state (verified email, >1 member, paid subscription, ≥1 org API key, ≥1 roadmap vote/submission) and org-level dismissal.
- Health scoring engine: computes `org_health_snapshots` across organisations from live member/session activity, activation %, subscription/dunning status, seat & credit utilisation, open support chats, and recent NPS scores; registered on `TaskScheduler` (`health.refresh`, every 15m) plus on-demand `POST /api/admin/health/refresh`.
- In-app NPS engine: `GET /api/nps/prompt` (eligible after cooldown / not answered or dismissed within 90 days), `POST /api/nps/respond` (stores score + comment, notifies admins on detractors `score <= 6`), `POST /api/nps/dismiss`.
- Routes:
  - App: `GET /api/organizations/:id/activation`, `POST /api/organizations/:id/activation/:stepKey/complete`, `POST /api/organizations/:id/activation/dismiss`, `GET /api/nps/prompt`, `POST /api/nps/respond`, `POST /api/nps/dismiss`.
  - Admin: `GET /api/admin/health`, `POST /api/admin/health/refresh`.

### Web (`apps/web/src/features/health/`)
- `ActivationChecklist` card on `/dashboard`: completion progress bar, interactive checklist items with deep links and check-off, dismiss action.
- `NpsPrompt` subtle floating card in AppShell when eligible: 0–10 pill scale, optional comment, dismiss, and promoter thank-you link to `/roadmap`.
- **Admin → Health** (`/admin/health`, registered in `admin/nav.ts` and `admin-search/registry.ts`): 4 KPI cards (`Avg health`, `At-risk & critical`, `Expansion ready`, `NPS`), tabbed **Churn radar** `DataTable` (band filter, score bar, expansion badge, factor pills, Refresh now button) and **NPS feedback** `DataTable` (category filter, score badge, comment).

### Acceptance Criteria
- `computeHealthScore` and `computeNpsSummary` are pure, deterministic, and unit-tested across healthy, at-risk, critical, and expansion-ready scenarios.
- Activation checklist auto-detects live completion signals, persists manual steps & dismissal, and enforces org membership.
- NPS responses enforce 0–10 bounds, 90-day cooldown, and notify admins on detractor scores.
- Admin → Health requires admin/viewer role (401 signed out, 403 non-admin, read-only viewer cannot trigger refresh) and renders cleanly on desktop & mobile.
