// The status page (PRD 72). Its components, uptime and incidents come from
// the server's checks through the StatusBoard block; the words are the
// page's own, so a person can change them in the editor.
import type { TemplatePage } from "../build.js";

export const statusPage: TemplatePage = {
  slug: "status",
  title: "Status",
  description:
    "Whether the WithSeismic Starter is up right now, 90 days of uptime, and any incidents.",
  nav: "transparent",
  sections: [
    {
      block: "PageHero",
      props: {
        title: "System\nstatus",
        text: "Checked every minute: the API, the database, the site, email and payments.",
      },
    },
    {
      block: "StatusBoard",
      props: {
        uptimeLabel: "uptime",
        startLabel: "90 days ago",
        todayLabel: "Today",
        openTitle: "Open incidents",
        recentTitle: "Recent incidents",
        none: "No incidents in the last 90 days.",
        feedLabel: "Follow incidents by RSS",
        error: "The status couldn't load. Refresh the page to try again.",
      },
    },
  ],
};
