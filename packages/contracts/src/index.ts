import { z } from "zod";

export const userSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.email(),
  emailVerified: z.boolean(),
  image: z.string().nullable().optional(),
});
export const accountResponseSchema = z.object({ user: userSchema });
// A shared read-only login the sign-in page offers, for a public demo.
export const demoAccountResponseSchema = z.object({
  account: z.object({ email: z.email(), password: z.string() }).nullable(),
});
export type DemoAccountResponse = z.infer<typeof demoAccountResponseSchema>;
export const healthResponseSchema = z.object({
  status: z.enum(["ok", "ready", "unavailable"]),
});
export const errorResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string().optional(),
  }),
});
export const profileInputSchema = z.object({
  name: z.string().trim().min(1, "Enter your name").max(100),
});
export const organizationInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  slug: z
    .string()
    .min(1)
    .max(120)
    .regex(
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
      "Use lowercase words separated by hyphens",
    ),
});
export type User = z.infer<typeof userSchema>;

export * from "./admin.js";
export * from "./admin-api.js";
export * from "./admin-search.js";
export * from "./ads.js";
export * from "./affiliates.js";
export * from "./agent-drafts.js";
export * from "./agent-job-templates.js";
export * from "./agent-jobs.js";
export * from "./agent-tools.js";
export * from "./ai-crawlers.js";
export * from "./alerts.js";
export * from "./analytics.js";
export * from "./annotations.js";
export * from "./answer-translations.js";
export * from "./answers.js";
export * from "./answers-site.js";
export * from "./api-security.js";
export * from "./app/modules.js";
export * from "./app-block-define.js";
export * from "./app-blocks.js";
export * from "./app-events.js";
export * from "./audience.js";
export * from "./audit.js";
export * from "./auth.js";
export * from "./automation-flows.js";
export * from "./automations.js";
export * from "./billing.js";
export * from "./bookings.js";
export * from "./campaigns.js";
export * from "./captions.js";
export * from "./changelog.js";
export * from "./comments.js";
export * from "./community.js";
export * from "./community-events.js";
export * from "./community-join.js";
export * from "./community-levels.js";
export * from "./community-room.js";
export * from "./compare.js";
export * from "./components.js";
export * from "./consent.js";
export * from "./content-editor.js";
export * from "./content-fields.generated.js";
export * from "./countdown.js";
export * from "./countries.js";
export * from "./course-import.js";
export * from "./course-release.js";
export * from "./course-results.js";
export * from "./course-translations.js";
export * from "./courses.js";
export * from "./credits.js";
export * from "./csv.js";
export * from "./customer-api.js";
export * from "./data-export.js";
export * from "./data-fields.js";
export * from "./delivery-log.js";
export * from "./demo-clip.js";
export * from "./demos.js";
export * from "./design.js";
export * from "./design-tasks.js";
export * from "./designs.js";
export * from "./doc-video.js";
export * from "./docs.js";
export * from "./docs-coverage.js";
export * from "./door.js";
export * from "./email-account-design.js";
export * from "./email-blocks.js";
export * from "./email-builder.js";
export * from "./email-cards.js";
export * from "./email-design.js";
export * from "./email-history.js";
export * from "./email-list.js";
export * from "./email-starters.js";
export * from "./emails.js";
export * from "./embeds.js";
export * from "./event-designs.js";
export * from "./event-email-fields.js";
export * from "./event-messages.js";
export * from "./event-reports.js";
export * from "./events.js";
export * from "./experiment-templates.js";
export * from "./experiments.js";
export * from "./feature-catalogue.js";
export * from "./feature-index.js";
export * from "./feeds.js";
export * from "./flags.js";
export * from "./form-destinations.js";
export * from "./form-layout.js";
export * from "./form-quiz.js";
export * from "./form-scores.js";
export * from "./form-screens.js";
export * from "./forms.js";
export * from "./gifts.js";
export * from "./glossary.js";
export * from "./glossary-import.js";
export * from "./glossary-today.js";
export * from "./glossary-translations.js";
export * from "./handbook.js";
export * from "./health.js";
export * from "./inline-markdown.js";
export * from "./languages.js";
export * from "./layout.js";
export * from "./licenses.js";
export * from "./link-csv.js";
export * from "./link-domains.js";
export * from "./link-switch.js";
export * from "./links.js";
export * from "./live.js";
export * from "./markdown.js";
export * from "./mcp-analytics.js";
export * from "./media.js";
export * from "./member-profiles.js";
export * from "./members-home.js";
export * from "./members-site.js";
export * from "./messages.js";
export * from "./modules.js";
export * from "./money.js";
export * from "./newsletter.js";
export * from "./newsletter-email.js";
export * from "./newsletter-grow.js";
export * from "./newsletter-import.js";
export * from "./newsletter-recommendations.js";
export * from "./newsletter-site.js";
export * from "./newsletter-translations.js";
export * from "./notifications.js";
export * from "./offline-courses.js";
export * from "./opportunities.js";
export * from "./org-api.js";
export * from "./organizations.js";
export * from "./overlay-rules.js";
export * from "./overlay-starters.js";
export * from "./overlay-verdict.js";
export * from "./overlays.js";
export * from "./page-comments.js";
export * from "./page-edits.js";
export * from "./page-preview.js";
export * from "./page-rules.js";
export * from "./page-versions.js";
export * from "./pages.js";
export * from "./payment-providers.js";
export * from "./paywalls.js";
export * from "./plan-facts.js";
export * from "./plan-quiz.js";
export * from "./podcast.js";
export * from "./polls.js";
export * from "./realtime.js";
export * from "./redirects.js";
export * from "./revenue.js";
export * from "./reviews.js";
export * from "./roadmap.js";
export * from "./sample-data.js";
export * from "./section-tests.js";
export * from "./segments.js";
export * from "./seo.js";
export * from "./setup.js";
export * from "./ship.js";
export * from "./short-text.js";
export * from "./site.js";
export * from "./site-code.js";
export * from "./site-export.js";
export * from "./site-files.js";
export * from "./site-import.js";
export * from "./site-search.js";
export * from "./site-status.js";
export * from "./site-styles.js";
export * from "./site-template/index.js";
export * from "./social-proof.js";
export * from "./sso.js";
export * from "./starter-demo.js";
export * from "./status.js";
export * from "./store.js";
export * from "./store-checkout.js";
export * from "./store-orders.js";
export * from "./store-promos.js";
export * from "./store-recovery.js";
export * from "./support.js";
export * from "./support-agent.js";
export * from "./support-files.js";
export * from "./support-hours.js";
export * from "./support-import.js";
export * from "./support-reports.js";
export * from "./support-team.js";
export * from "./text-fields.js";
export * from "./tickets.js";
export * from "./tools.js";
export * from "./tracking.js";
export * from "./tree-diff.js";
export * from "./versus.js";
export * from "./video-analytics.js";
export * from "./vitals.js";
export * from "./webhooks.js";
