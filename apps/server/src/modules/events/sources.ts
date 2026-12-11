/*
 * Events in the sitemap, llms files and the site's own search (PRD 147):
 * /events and every published event for anyone, only while the design page
 * that shows them is published (its own, else the default, else the Event
 * page, PRD 155 part C), carrying that page's noindex, password and
 * leave-out-of-search settings. Unlisted events and a space's events are
 * never here.
 */
import {
  eventPath,
  eventsPath,
  eventWhenWords,
  plainText,
} from "@repo/contracts";
import type { SeoEntry, SeoSource } from "../seo/files.js";
import type { Events } from "./service.js";

export function eventSources(
  events: Pick<Events, "catalogue" | "livePages">,
): SeoSource[] {
  return [
    {
      name: "events",
      async entries(): Promise<SeoEntry[]> {
        const [live, catalogue] = await Promise.all([
          events.livePages(),
          events.catalogue(),
        ]);
        const entries: SeoEntry[] = [];
        if (live.list)
          entries.push({
            path: eventsPath,
            title: "Events",
            description:
              "What's coming up: meetups, workshops and talks, online and in person.",
            lastmod: (catalogue[0]?.updatedAt ?? new Date(0)).toISOString(),
            hub: true,
            ...live.list,
          });
        for (const row of catalogue) {
          const flags = live.events.get(row.id);
          if (!flags || !row.slug) continue;
          const when = eventWhenWords(row);
          entries.push({
            path: eventPath(row.slug),
            title: row.title,
            description:
              row.summary ||
              plainText(row.description).slice(0, 160) ||
              `${row.title}, ${when}`,
            lastmod: row.updatedAt.toISOString(),
            text: [
              when,
              row.summary,
              plainText(row.description),
              [row.venueName, row.address].filter(Boolean).join(", "),
              row.category,
            ]
              .filter(Boolean)
              .join("\n"),
            ...flags,
          });
        }
        return entries;
      },
    },
  ];
}
