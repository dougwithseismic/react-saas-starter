/**
 * Static regression guard for PRD 171 (Unified Admin Tables & Select polish):
 * flags any legacy raw `<Table>` or native HTML `<select>` re-introduced into
 * migrated admin screens so regressions cannot creep back in.
 *
 * Once Parts B, C, D1 and D2 are merged together, the coordinator can flip
 * `ADMIN_GUARD_ALL` to scan every `.tsx` file under `apps/web/src/features/admin/`
 * and the feature admin subdirectories.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const src = join(dirname(fileURLToPath(import.meta.url)), "../src");

/** Full admin guard active across every migrated admin folder (PRD 171 complete). */
const ADMIN_GUARD_ALL = true;

/** Full set of admin directories guarded when `ADMIN_GUARD_ALL` is enabled. */
const ADMIN_GUARD_DIRS = [
  "features/admin",
  "features/answers/admin",
  "features/audience",
  "features/automations",
  "features/bookings/admin",
  "features/comments",
  "features/community/admin",
  "features/courses/admin",
  "features/credits/admin",
  "features/email/admin",
  "features/email/campaigns",
  "features/events/admin",
  "features/feeds/admin",
  "features/flags/admin",
  "features/forms/admin",
  "features/glossary/admin",
  "features/health/admin",
  "features/licenses",
  "features/links",
  "features/media",
  "features/newsletter/admin",
  "features/paywalls",
  "features/reviews",
  "features/roadmap/admin",
  "features/store/admin",
] as const;

/** Non-admin public site forms inside mixed feature folders. */
const PUBLIC_EXCLUSIONS = new Set(["features/audience/contact-form.tsx"]);

/** All 34 admin files owned and cleaned in PRD 171 Part D2. */
const PART_D2_ADMIN_FILES = [
  // Legacy <Table> -> DataTable migrations
  "features/events/admin/list.tsx",
  "features/events/admin/report.tsx",
  "features/newsletter/admin/posts.tsx",
  "features/newsletter/admin/results.tsx",
  "features/newsletter/admin/sending.tsx",
  "features/newsletter/admin/grow.tsx",
  "features/newsletter/admin/recommendations.tsx",
  "features/newsletter/admin/import.tsx",
  "features/audience/admin.tsx",
  "features/admin/affiliate-commissions.tsx",
  "features/links/list.tsx",
  "features/links/stats.tsx",
  "features/links/rotation.tsx",
  "features/paywalls/overview.tsx",
  "features/paywalls/results.tsx",
  "features/admin/agents.tsx",
  "features/admin/support/import.tsx",
  // Raw HTML <select> -> @repo/ui Select migrations
  "features/admin/affiliates.tsx",
  "features/admin/affiliate-groups.tsx",
  "features/admin/agents-intents.tsx",
  "features/admin/group-select.tsx",
  "features/admin/agent-jobs.tsx",
  "features/admin/automations.tsx",
  "features/admin/docs.tsx",
  "features/automations/conditions.tsx",
  "features/automations/people.tsx",
  "features/community/admin/page.tsx",
  "features/community/admin/join.tsx",
  "features/community/admin/profile-fields.tsx",
  "features/comments/admin.tsx",
  "features/reviews/admin.tsx",
  "features/events/admin/editor.tsx",
  "features/events/admin/shared.tsx",
  "features/newsletter/admin/fields.tsx",
] as const;

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:\\])\/\/[^\n]*/g, "$1");
}

function collectTsx(relDir: string): string[] {
  const out: string[] = [];
  const root = join(src, relDir);
  const walk = (dir: string, prefix: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const nextRel = `${prefix}/${entry.name}`;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full, nextRel);
      else if (entry.name.endsWith(".tsx")) out.push(nextRel);
    }
  };
  walk(root, relDir);
  return out;
}

function guardedFiles(): string[] {
  if (!ADMIN_GUARD_ALL) return [...PART_D2_ADMIN_FILES];
  return [...new Set(ADMIN_GUARD_DIRS.flatMap((dir) => collectTsx(dir)))]
    .filter((file) => !PUBLIC_EXCLUSIONS.has(file))
    .sort();
}

describe("PRD 171 admin table and select regression guard", () => {
  const files = guardedFiles();

  it("uses DataTable instead of raw <Table> across guarded admin files", () => {
    const offenders: string[] = [];
    for (const relPath of files) {
      const source = stripComments(readFileSync(join(src, relPath), "utf8"));
      if (/<Table[\s/>]/.test(source)) offenders.push(relPath);
    }
    expect(offenders).toEqual([]);
  });

  it("uses @repo/ui Select instead of native <select> across guarded admin files", () => {
    const offenders: string[] = [];
    for (const relPath of files) {
      const source = stripComments(readFileSync(join(src, relPath), "utf8"));
      if (/<select[\s/>]/.test(source)) offenders.push(relPath);
    }
    expect(offenders).toEqual([]);
  });
});
