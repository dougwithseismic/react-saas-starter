/*
 * A site page's head: title, description, canonical, share tags and the
 * structured data for what the page holds. The router's `head` option calls
 * this, so the server writes it into the first response and the browser keeps
 * it current on navigation.
 */
import {
  absoluteUrl,
  answerStructuredData,
  answersFeedPath,
  bookingPageHead,
  changelogFeedPath,
  courseHead,
  courseSiteStructuredData,
  eventsHead,
  eventsSiteStructuredData,
  glossaryDescription,
  glossaryTermStructuredData,
  headFor,
  hreflangLinks,
  newsletterFeedPath,
  newsletterHead,
  newsletterStructuredData,
  ogLocale,
  pagePath,
  siteDefaults,
  sitePageStructuredData,
  snippetOf,
  statusFeedPath,
  storeHead,
  storeStructuredData,
} from "@repo/contracts";
import { routeHead } from "../../lib/head";
import { siteOrigin } from "../../lib/ssr";
import { glossaryCopy } from "../glossary/copy";
import type { SiteResult } from "./queries";

export function siteHead(data: SiteResult | undefined, pathname: string) {
  if (!data) return routeHead({ meta: [], links: [] });
  const origin = siteOrigin();
  const { page, site } = data;
  // The coming soon, maintenance or password-locked page shown instead of
  // the real one stays at the address asked for and describes nothing behind it.
  const stand = data.missing || !!data.siteStatus || !!data.locked;
  // Every language the page is published in (PRD 54).
  const alternates = stand ? [] : hreflangLinks(data.alternates ?? []);
  // A product or category (PRD 93) describes itself, not its system page;
  // a draft an admin previews is never indexed.
  const store = stand ? undefined : data.store;
  // A course or the course list (PRD 99) likewise; a lesson is a page.
  const course =
    stand || data.course?.kind === "lesson" ? undefined : data.course;
  // So does a newsletter post or the archive (PRD 100), at its own address.
  const newsletter = stand ? undefined : data.newsletter;
  // An event or /events (PRD 147) too.
  const events = stand ? undefined : data.events;
  // And a booking type's page (PRD 156, part D), never indexed.
  const booking = stand ? undefined : data.booking;
  // An answer's or glossary term's page (PRD 159, part A).
  const answer = stand ? undefined : data.answer;
  const term = stand ? undefined : data.term;
  const shown = store
    ? storeHead(store)
    : course
      ? courseHead(course)
      : newsletter
        ? newsletterHead(newsletter)
        : events
          ? eventsHead(events)
          : booking
            ? bookingPageHead(booking)
            : answer
              ? {
                  title: answer.answer.question,
                  description: snippetOf(answer.answer.shortAnswer),
                }
              : term
                ? {
                    title: term.term.name,
                    description: glossaryDescription(term.term),
                  }
                : null;
  const post = newsletter?.kind === "post" ? newsletter : null;
  const head = headFor({
    origin,
    path: stand ? pathname : (data.path ?? pagePath(page.slug)),
    locale: ogLocale(data.language),
    alternates,
    title: shown?.title ?? page.title,
    description: shown?.description ?? page.description,
    type: post || answer || term ? "article" : undefined,
    // A page can ask search engines to leave it out (PRD 80).
    noindex:
      data.missing ||
      page.noindex ||
      !!store?.preview ||
      !!data.course?.preview ||
      !!post?.preview ||
      !!answer?.preview ||
      !!term?.preview ||
      // A draft, and an unlisted event (by its link only, PRD 147).
      (events?.kind === "event" &&
        (events.preview || events.event.audience === "unlisted")) ||
      // The community is members' own (PRD 102), and profiles are kept
      // out of search engines (PRD 101, part A2).
      !!data.community ||
      !!data.memberProfile ||
      // /book is in robots.txt's Disallow, as it always was.
      !!booking,
    siteName: site?.name,
    // The page's own share image, else the site's, else a generated card.
    image: shown?.image || page.shareImage || site?.shareImage || undefined,
    googleVerification: site?.googleVerification || undefined,
    structuredData:
      stand || booking
        ? []
        : store
          ? storeStructuredData({ origin, store })
          : course
            ? courseSiteStructuredData({
                origin,
                siteName: site?.name || "",
                site: course,
              })
            : newsletter
              ? newsletterStructuredData({
                  origin,
                  siteName: site?.name || siteDefaults.name,
                  site: newsletter,
                })
              : events
                ? eventsSiteStructuredData({
                    origin,
                    siteName: site?.name || siteDefaults.name,
                    site: events,
                  })
                : answer
                  ? answerStructuredData(origin, {
                      ...answer,
                      alternates: data.alternates,
                    })
                  : term
                    ? glossaryTermStructuredData(
                        origin,
                        { ...term, alternates: data.alternates },
                        glossaryCopy.title,
                      )
                    : sitePageStructuredData({
                        origin,
                        slug: page.slug,
                        siteName: site?.name,
                        title: page.title,
                        description: page.description,
                        content: page.content,
                        media: data.media,
                        paywalled: data.paywalled,
                        path: data.path,
                        publishedAt: page.publishedAt,
                        // A lesson's video carries its chapters (PRD 128).
                        lesson:
                          data.course?.kind === "lesson"
                            ? { chapters: data.course.lesson?.chapters ?? [] }
                            : undefined,
                      }),
  });
  // The changelog page points feed readers at its RSS (PRD 41).
  if (!data.missing && page.slug === "changelog")
    head.links.push({
      rel: "alternate",
      type: "application/rss+xml",
      title: "Changelog",
      href: absoluteUrl(origin, changelogFeedPath),
    });
  // The status page points feed readers at its incidents (PRD 72).
  if (!data.missing && page.slug === "status")
    head.links.push({
      rel: "alternate",
      type: "application/rss+xml",
      title: "Incidents",
      href: absoluteUrl(origin, statusFeedPath),
    });
  // The newsletter's pages point feed readers at its RSS (PRD 100).
  if (newsletter)
    head.links.push({
      rel: "alternate",
      type: "application/rss+xml",
      title: "Newsletter",
      href: absoluteUrl(origin, newsletterFeedPath),
    });
  // Answer pages point feed readers at the Answers RSS feed (PRD 34).
  if (answer)
    head.links.push({
      rel: "alternate",
      type: "application/rss+xml",
      title: "Answers",
      href: absoluteUrl(origin, answersFeedPath),
    });
  return routeHead(head);
}
