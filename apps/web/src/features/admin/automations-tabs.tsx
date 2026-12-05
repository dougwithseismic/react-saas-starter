/*
 * Admin → Automations' tabs: automations for people (PRD 123), each a
 * trigger and steps run person by person; the segments of people they and
 * newsletter sends check (part B); and the reports and notices to the team
 * (PRD 82's recipes). Its own file so no page loads the others.
 */
import { tabTriggerClass } from "@repo/ui";
import { Link } from "@tanstack/react-router";

const tabs = [
  { to: "/admin/automations/people", label: "For people", page: "people" },
  { to: "/admin/automations/segments", label: "Segments", page: "segments" },
  { to: "/admin/automations", label: "Reports and notices", page: "recipes" },
] as const;

export function AutomationsTabs({
  current,
}: {
  current: (typeof tabs)[number]["page"];
}) {
  return (
    // Above the page's title, in its column.
    <div className="mx-auto w-full max-w-180 px-5 pt-6">
      <nav aria-label="Automations" className="flex items-center gap-0.5">
        {tabs.map((tab) => (
          <Link
            key={tab.to}
            to={tab.to}
            // Exact, or Reports and notices would show as current under
            // /admin/automations/people; an open automation says it's one
            // of the people's.
            activeOptions={{ exact: true, includeSearch: false }}
            aria-current={tab.page === current ? "page" : undefined}
            className={tabTriggerClass}
          >
            {tab.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
