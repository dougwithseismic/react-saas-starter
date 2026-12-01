// Build: the site (PRD 104). One recipe per feature, in catalogue order.
import { type Recipe, stub } from "./recipe";

export const buildRecipes: Recipe[] = [
  stub(
    "page-editor",
    "Page editor",
    "A page open in the editor: a heading changed in place, a section inserted and styled for phones, then published.",
    "edit-pages-in-place",
  ),
  stub(
    "forms",
    "Forms",
    "A form built on the canvas with a few questions and an image, placed on a page, then an answer arriving in Admin → Forms.",
    "forms",
  ),
  stub(
    "overlays",
    "Overlays",
    "A newsletter overlay made from its starter, edited at its own size, then opened from a button on the live page.",
    "overlays",
  ),
  stub(
    "media",
    "Media library",
    "Images and a video uploaded to Admin → Media, alt text written once, and the image placed on a page.",
    "the-media-library",
  ),
  stub(
    "embeds",
    "Videos, maps, tabs and slideshows",
    "A video, a map, tabs and a slideshow added to a page from the Insert tab.",
    "embeds-tabs-and-slideshows",
  ),
  stub(
    "effects",
    "Hover, press and scroll effects",
    "A button given a hover state, and a section made to move as the page scrolls.",
    "hover-press-and-scroll-effects",
  ),
  stub(
    "page-history",
    "Page history",
    "A page's history: versions by day, one compared with the draft, then restored.",
    "page-history",
  ),
  stub(
    "preview-and-schedule",
    "Preview links and scheduled publishing",
    "A preview link made for a draft and opened without signing in, then a publish scheduled for later.",
    "preview-links-and-scheduling",
  ),
  stub(
    "comments",
    "Comments and presence",
    "A comment pinned to a heading with a teammate mentioned, a reply, then the thread resolved.",
    "comments-and-presence",
  ),
  stub(
    "site-search",
    "Site search",
    "A visitor opens search with ⌘K and finds a page and an answer as they type.",
    "site-search",
  ),
  stub(
    "languages",
    "Languages",
    "French added in Site settings, a page translated beside the original, then read at /fr.",
    "languages-and-translations",
  ),
  stub(
    "redirects",
    "Redirects and custom code",
    "A redirect added for an old address and followed, then a tag added to every page.",
    "redirects-and-custom-code",
  ),
  stub(
    "cookie-banner",
    "Cookie banner",
    "The cookie banner set to ask first, then declined and accepted on the live site.",
    "cookie-banner",
  ),
  stub(
    "headers-and-files",
    "Response headers and files",
    "A response header and an ads.txt file added in Site settings, then checked at their addresses.",
    "headers-and-files",
  ),
  stub(
    "site-status",
    "Coming soon and maintenance mode",
    "Site status switched to coming soon with a launch time, then the coming soon page with its countdown and waitlist, as a visitor sees it.",
    "coming-soon-and-maintenance-mode",
  ),
  stub(
    "rich-text",
    "Formatted text",
    "An answer written in the formatted text editor: a heading from the slash menu, a list typed as Markdown, and a link found by searching the site.",
    "writing-formatted-text",
  ),
];
