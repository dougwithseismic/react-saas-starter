/*
 * Admin → Docs' tabs (PRD 117): the internal handbook, and the public docs'
 * coverage. Its own file so the handbook doesn't load the coverage page.
 */
import { tabTriggerClass } from "@repo/ui";
import { Link } from "@tanstack/react-router";

const tabs = [
  { to: "/admin/docs", label: "Handbook", page: "handbook" },
  { to: "/admin/docs/coverage", label: "Coverage", page: "coverage" },
] as const;

export function DocsTabs({ current }: { current: "handbook" | "coverage" }) {
  return (
    <nav aria-label="Docs" className="flex items-center gap-0.5">
      {tabs.map((tab) => (
        <Link
          key={tab.to}
          to={tab.to}
          // Exact, or the handbook would show as current on the coverage
          // tab, its child path; a handbook page says it's the handbook.
          activeOptions={{ exact: true, includeSearch: false }}
          aria-current={tab.page === current ? "page" : undefined}
          className={tabTriggerClass}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
