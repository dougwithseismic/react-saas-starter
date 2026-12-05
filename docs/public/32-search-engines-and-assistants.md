---
title: Search engines and assistants
summary: How your pages reach search engines and assistants via server-rendered HTML, structured data, sitemap, robots, llms files, share cards and Search Console.
section: Your site
covers-features: seo
covers-screens: /admin/site
covers-settings: site
covers-api: Site settings
sources: apps/server/src/modules/seo/files.ts, apps/server/src/modules/seo/og.ts, apps/server/src/modules/seo/renderer.ts, apps/server/src/modules/seo/settings.ts, packages/contracts/src/seo.ts, apps/web/src/features/admin/site-settings.tsx
---

Every public page answers with finished HTML in the first response: its words, styles, title, description, canonical address, Open Graph and Twitter tags, and structured data. Crawlers that don't run JavaScript, such as GPTBot, OAI-SearchBot, ClaudeBot and PerplexityBot, read the same page a visitor sees. Around the pages, the server builds a sitemap, robots and llms files from published content only.

::video{demo="seo" title="Search engines and assistants"}

## Server-rendered pages

Site pages, answers, topics, authors, the free tools and these docs all render on the server. Visitors see the page painted before the JavaScript arrives.

- An address with no page answers 404 with the not-found page and `noindex`.
- The app's own screens (`/admin`, `/account`, sign-in and the rest) answer the plain app shell with `noindex`, and robots.txt disallows them. So do the gift pages: buying a gift (`/gift`), your gifts (`/gifts`) and a gift's link, which is a secret.
- Pages in a running A/B test render the control on the server; the visitor's variant is drawn before the page shows.
- If rendering ever fails, the web server falls back to the app shell, so the site never depends on it.

## The files

| File | What it holds |
| --- | --- |
| `/robots.txt` | Allows every crawler, names the search and assistant bots it welcomes, disallows the app's paths and points at the sitemap. |
| `/sitemap.xml` | Every published page with the day it was last published. |
| `/llms.txt` | The site's name and summary, then each page as a linked line with its description, following llmstxt.org. |
| `/llms-full.txt` | Every published page's words in reading order, for assistants that read a site in one go. |

They update when you publish. Answers, topics, authors, the free tools and these docs are included alongside site pages. The answers library and the changelog also have RSS feeds, at `/answers/rss.xml` and `/changelog/rss.xml`.

## Structured data

| Page | JSON-LD |
| --- | --- |
| Home page | `Organization` and `WebSite` |
| Every other site page | `BreadcrumbList` |
| A page with an FAQ block | `FAQPage` with its questions and answers |
| A page with the pricing block | `SoftwareApplication` with an `Offer` per plan |
| An answer | `Article`, `FAQPage` and `BreadcrumbList` |
| A topic or the answers library | `CollectionPage` |
| An author | `ProfilePage` with a `Person` |
| A free tool | `WebApplication` and `BreadcrumbList` |
| A course lesson with a video | `VideoObject`, with the lesson's chapters as its parts (`hasPart` clips), each linking to the lesson at that second (`?t=135`). A YouTube or Vimeo video is included when it has a poster (or YouTube's own frame) and the page has a publish date |

## Share cards

Every page has a share card. Its `og:image` points at `/og/<path>.png` (`/og/home.png` for the home page): a 1200×630 image drawn from the page's title and description and your site's name, in the marketing site's colours and type. Links pasted into Slack, LinkedIn, X or iMessage show it. An edit to the title or description changes the card. An address with no published page gets the site's own card, so a shared link never shows a broken image.

## Site settings

Admin → Site settings holds what the site says about itself:

| Setting | Where it shows | Empty means |
| --- | --- | --- |
| Site name | `og:site_name`, structured data, share cards, the top of `llms.txt` | The home page's title |
| Summary | `llms.txt` and the site's own share card | The home page's description |
| Share image | `og:image` and `twitter:image` on every page that hasn't set its own | Each page gets its own drawn card |
| Favicon and App icon | The icon in browser tabs and bookmarks, and the one phones use on the home screen, on your site and in the app | No icon |
| Google Search Console | A verification meta tag on every page; paste the whole tag or the token | No tag |
| Extra robots.txt lines | Added after the standard rules | The standard rules only |

The screen shows a live link preview as you type, and saving applies everywhere at once. Pick an image from the media library with "Choose from library", or paste an address.

In the API reference (see [Agents and the API](/docs/agents-and-the-api#the-api-reference)), these settings are the **Site settings** area: `GET` and `PUT /api/admin/site/settings` read and save this screen, beside the routes under `/api/admin/site/` for the other Site settings pages: languages, countries, custom code, the cookie banner, redirects and redirect rules, response headers and files. Admins read and change them; viewers can only read them.

## A page's own settings

Select nothing in the editor and the page's settings show "Search and sharing":

- **Share image**: the image links to this page show, in place of the site's. Choose it from the media library or paste an address; 1200×630 works best. Remove it to go back to the site's.
- **Show in search engines**: turn it off for a thank-you page, a campaign landing page or anything you don't want found by search. The page asks search engines not to list it and is left out of the sitemap and `llms.txt`. It still works for anyone with the link.

Both go live when you publish the page, and its translations follow them. The same screen manages redirects, including the ones renamed pages leave behind, and custom code for analytics and verification tags: see [Redirects and custom code](/docs/redirects-and-custom-code).

## Search Console

Verify your domain once, by either route:

- **Meta tag** (the site only). In Search Console, add a URL-prefix property for your site's address, choose "HTML tag", copy the tag and paste it into Admin → Site settings → Google Search Console. Every page then carries it. Click Verify.
- **DNS** (the whole domain, every subdomain and protocol). Add a Domain property and copy the `google-site-verification=…` value. Add a TXT record with that value on your domain's root (`@`) at your DNS host. Click Verify; it can take up to an hour. Leave the record in place, because removing it unverifies the property.

Then submit `https://<your domain>/sitemap.xml` under Sitemaps.

Each month, read Performance → Search results by page and compare it with Admin → Analytics → Content. A page with impressions but few clicks needs a better title and description. A page with clicks but no sign-ups needs a better next step. See [Analytics and the audience](/docs/analytics-and-the-audience).
