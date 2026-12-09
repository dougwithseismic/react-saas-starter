/*
 * The traffic report the shared demo login sees (DEMO_EMAIL's account,
 * while read-only): made-up visitors, pages, referrers and events, marked
 * `sample`, so the demo shows how a busy site's report reads instead of the
 * starter site's own few visitors. Admins, and any other viewer, see the
 * real numbers.
 *
 * Each day's numbers come from a generator seeded by its date, so a day
 * reads the same in every window and on every load, and the days before it
 * never change. Pages are the template's own addresses.
 */
import {
  type AnalyticsOverview,
  type AnalyticsWindow,
  analyticsEvents,
  sitemap,
} from "@repo/contracts";
import { seeded } from "../experiments/stats.js";
import { windowDays } from "./metrics.js";

/** The pages, with each one's share of views and of first pages. */
const pages = [
  { path: "/", views: 30, entrances: 38 },
  { path: sitemap.pricing, views: 14, entrances: 6 },
  { path: sitemap.features, views: 9, entrances: 4 },
  { path: sitemap.post.affiliates, views: 8, entrances: 14 },
  { path: sitemap.guide.deploy, views: 7, entrances: 12 },
  { path: sitemap.blog, views: 6, entrances: 3 },
  { path: sitemap.feature.pageEditor, views: 5, entrances: 5 },
  { path: sitemap.useCase.pricingTests, views: 5, entrances: 7 },
  { path: sitemap.post.pages, views: 4, entrances: 6 },
  { path: sitemap.changelog, views: 4, entrances: 2 },
  { path: sitemap.guides, views: 3, entrances: 1 },
  { path: sitemap.partners, views: 2, entrances: 1 },
] as const;

/** Where sessions came from, by share; the rest came direct. */
const referrers = [
  { host: "google.com", share: 0.31 },
  { host: "news.ycombinator.com", share: 0.07 },
  { host: "linkedin.com", share: 0.05 },
  { host: "duckduckgo.com", share: 0.04 },
  { host: "x.com", share: 0.03 },
  { host: "bing.com", share: 0.02 },
  { host: "github.com", share: 0.02 },
] as const;

const viewWeight = pages.reduce((sum, page) => sum + page.views, 0);
const entranceWeight = pages.reduce((sum, page) => sum + page.entrances, 0);

/** A number from a date, so each day has its own seed. */
const hash = (text: string) =>
  [...text].reduce(
    (h, char) => Math.imul(h ^ char.charCodeAt(0), 16777619),
    2166136261,
  );

/** One day's traffic: quieter at weekends, rising and falling over months. */
function day(date: string) {
  const random = seeded(hash(date));
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  const weekend = weekday === 0 || weekday === 6 ? 0.62 : 1;
  const season = 1 + 0.12 * Math.sin(Date.parse(date) / 86_400_000 / 29);
  const visitors = Math.round((96 + random() * 44) * weekend * season);
  const sessions = Math.round(visitors * (1.18 + random() * 0.14));
  const pageViews = Math.round(sessions * (2.0 + random() * 0.5));
  const bounces = Math.round(sessions * (0.36 + random() * 0.1));
  return { day: date, visitors, sessions, pageViews, bounces };
}

/** The sample report over the last `days` UTC days up to `now`. */
export function sampleOverview(
  days: AnalyticsWindow,
  now: Date,
): AnalyticsOverview {
  const daily = windowDays(days, now).map(day);
  const sum = (key: "visitors" | "sessions" | "pageViews" | "bounces") =>
    daily.reduce((total, row) => total + row[key], 0);
  const sessions = sum("sessions");
  const pageViews = sum("pageViews");
  const bounces = sum("bounces");
  // A visitor comes back on other days: fewer people than daily visits.
  const visitors = Math.round(sum("visitors") * 0.78);
  const random = seeded(hash(`${daily.at(-1)?.day}:${days}`));
  // A few minutes ago, to the minute.
  const latest = new Date(
    Math.floor(now.getTime() / 60_000) * 60_000 - 4 * 60_000,
  ).toISOString();
  const events = Object.entries(analyticsEvents).map(([name, event]) => {
    const count =
      name === "page_viewed"
        ? pageViews
        : event.source === "client"
          ? Math.round(sessions * (0.02 + random() * 0.12))
          : Math.round(visitors * (0.005 + random() * 0.03));
    return {
      name,
      count,
      // Never more people than visited the site.
      visitors:
        name === "page_viewed"
          ? visitors
          : Math.min(visitors, Math.round(count * 0.82)),
      lastSeenAt: count ? latest : null,
    };
  });
  return {
    days,
    sample: true,
    totals: {
      visitors,
      sessions,
      pageViews,
      bounces,
      bounceRate: sessions ? bounces / sessions : 0,
      pagesPerSession: sessions ? pageViews / sessions : 0,
      events: events.reduce((total, event) => total + event.count, 0),
    },
    daily,
    pages: pages.map((page) => {
      const views = Math.round((pageViews * page.views) / viewWeight);
      const entrances = Math.round(
        (sessions * page.entrances) / entranceWeight,
      );
      return {
        path: page.path,
        views,
        visitors: Math.round(views * 0.71),
        entrances,
        bounceRate: sessions
          ? Math.min(0.9, (bounces / sessions) * (0.7 + random() * 0.6))
          : 0,
      };
    }),
    referrers: referrers.map((referrer) => ({
      host: referrer.host,
      sessions: Math.round(sessions * referrer.share),
    })),
    events,
  };
}
