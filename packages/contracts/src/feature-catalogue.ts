// Every feature the product ships that a visitor or an owner can see (PRD
// 91), grouped the way the site sells them: Build (the site), Grow (the
// tools that grow it), Sell (the shop and members-only content), Teach and
// community, and Run (the business underneath). Smaller improvements sit in
// the points of the feature they improve. The home page's bands, the
// /features page, each feature's own page at /features/<slug>, /demos and
// the hero's badges are built from this list. Each feature's name, group,
// addresses and clip are in feature-index.ts, which the header's Features
// menu and the editor's choice of clips read without this copy (PRD 104).
//
// Each feature has a public docs page and a demo clip of the same key
// (recorded from apps/web/tests/demos/recipes/). `pages` are the other
// template pages that sell it, each of which carries its clip; its own page,
// the home page and /features carry it too. Tests hold all of that true
// (apps/web/tests/feature-catalogue.test.ts). A feature still being built
// is marked `status: "building"`: it stays off the menu, the home page and
// /features, gets no page, and its clip isn't required, until it ships.
import { appEvents } from "./app-events.js";
import { communityHref, defaultCommunityPath } from "./community.js";
import type { FeatureGroup } from "./feature-index.js";
import { type FeatureSummary, featureIndex, isLive } from "./feature-index.js";
import { defaultMembersHome } from "./members-site.js";
import { freeLessonPath, membersGuideSlug } from "./site-template/showcases.js";
import { sitemap } from "./site-template/sitemap.js";

/** What a feature's page and its card on /features say about it. */
export type FeatureCopy = {
  /** What it does, in a line. */
  pitch: string;
  /** The other template pages that sell it, by slug; each carries its clip. */
  pages: string[];
  /** Three or four points for /features and its page. */
  points: string[];
  /** How it works, on its page: three steps, a heading and a line each. */
  steps: { title: string; text: string }[];
  /**
   * Where to try it: a page on this site, or (`demo`) a screen in the
   * read-only demo account, which signs the visitor in on the way.
   */
  tryIt?: { label: string; href: string; demo?: true };
  /**
   * A way to try it on the page itself (PRD 106): a second button beside
   * Try it, shown only when it's set.
   */
  tryHere?: { label: string; href: string };
  /** Three features that go with it, by key, at the foot of its page. */
  related: string[];
};

export type CatalogueFeature = FeatureSummary & FeatureCopy;

/** Each feature's copy, by key, in the index's order. */
const featureCopy: Record<string, FeatureCopy> = {
  // ---------------------------------------------------------------- Build
  "page-editor": {
    pitch:
      "Edit any page in place, from blocks and layers, and publish without a deploy.",
    pages: [
      "guides/add-a-page-block",
      "guides/write-an-article",
      "blog/pages-without-a-deploy",
    ],
    points: [
      "Double-click any text to change it, and style each layer for desktop, tablet and phone.",
      "Nothing goes live until you publish, and every save is checked first.",
      "Folders, page templates and pages behind a password.",
      "Long posts with the Article block, and a header with a mega menu.",
    ],
    steps: [
      {
        title: "Open a page",
        text: "Pick it in Admin → Pages, or click Edit page on the live site while you're signed in as an admin.",
      },
      {
        title: "Change it where it is",
        text: "Double-click text to rewrite it, insert sections and style each layer for desktop, tablet and phone.",
      },
      {
        title: "Publish",
        text: "Nothing goes live until you publish, and every save is checked first.",
      },
    ],
    tryIt: {
      label: "Open Admin → Pages",
      href: "/admin/pages",
      demo: true,
    },
    related: ["page-history", "preview-and-schedule", "comments"],
  },
  forms: {
    pitch:
      "Build forms like pages, put them anywhere and send the answers where you work.",
    pages: [],
    points: [
      "Questions, images, columns and text between them, laid out on the editor's canvas.",
      "Design your own Thank you, Error and Closed screens.",
      "Take files, like CVs and screenshots, with each answer.",
      "Send answers to email, Slack, your newsletter or any app with a webhook.",
    ],
    steps: [
      {
        title: "Build the form",
        text: "Add questions, steps and show or hide rules in Admin → Forms, laid out on the editor's canvas.",
      },
      {
        title: "Put it on a page",
        text: "Drop it into any page or overlay, and design its Thank you, Error and Closed screens.",
      },
      {
        title: "Work the answers",
        text: "Each answer arrives with the page, campaign and first visit it came from, and goes on to email, Slack or a webhook.",
      },
    ],
    tryIt: {
      label: "Open Admin → Forms",
      href: "/admin/forms",
      demo: true,
    },
    // A sandboxed form: its answers stay in its own inbox (PRD 106).
    tryHere: { label: "Fill one in here", href: "#overlay-try-a-form" },
    related: ["overlays", "audience", "webhooks"],
  },
  components: {
    pitch:
      "Make any layer a component with variants and props, use it on any page, and edit it once to change every copy.",
    pages: [],
    points: [
      "Make any layer or group a component from the canvas, with one shortcut.",
      "Give it variants, like Highlighted, and props each copy sets: its text, images, links and colours.",
      "Edit it once, publish it once, and every live page that uses it changes.",
      "Detach a copy to turn it back into plain layers, whenever one needs to differ.",
    ],
    steps: [
      {
        title: "Make it a component",
        text: "Select a layer in the editor, press ⌥⌘K or right-click → Create component, and name it.",
      },
      {
        title: "Add variants and props",
        text: "Edit it on its own canvas: add variants, and expose the settings each copy can change.",
      },
      {
        title: "Use it everywhere",
        text: "Add it to any page from the Insert panel, then publish it once to update every page.",
      },
    ],
    tryIt: {
      label: "Open Admin → Pages",
      href: "/admin/pages",
      demo: true,
    },
    related: ["page-editor", "page-history", "effects"],
  },
  overlays: {
    pitch:
      "Show sign-ups, surveys, offers and notices as a modal, slide-in, banner, full screen or corner.",
    pages: [],
    points: [
      "Over 40 starters, from NPS and a free guide to an exit offer and an announcement bar.",
      "Find one by what it's for, how it shows and where it fits, or search by name.",
      "Build each one in the page editor, from text, images, buttons and forms.",
      "Open one from any button's link, or let it show itself to the visitors you choose.",
    ],
    steps: [
      {
        title: "Start from the gallery",
        text: "Pick a starter by what it's for, like growing your list, asking visitors or announcing a launch, or begin with a blank one.",
      },
      {
        title: "Edit it at its own size",
        text: "Change it in the page editor, with text, images, buttons and forms.",
      },
      {
        title: "Choose when it shows",
        text: "Open it from any button's link, or let it show itself to the visitors you choose.",
      },
    ],
    tryIt: {
      label: "Open Admin → Overlays",
      href: "/admin/overlays",
      demo: true,
    },
    tryHere: { label: "Open one here", href: "#overlay-try-it" },
    related: ["forms", "audience", "paywalls"],
  },
  media: {
    pitch:
      "Upload images, PDFs and videos once, and every page shows the right size.",
    pages: [],
    points: [
      "Smaller copies of every image for phones and laptops, with a blurred preview while it loads.",
      "Alt text written once and used on every page, and a focal point that stays in view when a layout crops the image.",
      "Your own videos with posters and captions, played from your own storage.",
      "Replace a file and every page shows the new one.",
    ],
    steps: [
      {
        title: "Upload it once",
        text: "Add images, PDFs, videos and captions to Admin → Media.",
      },
      {
        title: "Describe it once",
        text: "Write its alt text and set a focal point, and every page that shows it uses both.",
      },
      {
        title: "Use it anywhere",
        text: "Pick it from any image or video field. Replace the file and every page shows the new one.",
      },
    ],
    tryIt: {
      label: "Open Admin → Media",
      href: "/admin/media",
      demo: true,
    },
    related: ["embeds", "page-editor", "effects"],
  },
  embeds: {
    pitch: "Add videos, maps, tabs, FAQ accordions and slideshows to any page.",
    pages: [],
    points: [
      "YouTube, Vimeo and Loom videos whose player loads only when they're played.",
      "Maps and your own HTML, which wait for cookie consent.",
      "Tabs, FAQ accordions and slideshows that work with the keyboard and a screen reader.",
    ],
    steps: [
      {
        title: "Insert a block",
        text: "Add a video, a map, tabs, an FAQ accordion or a slideshow from the editor's Insert panel.",
      },
      {
        title: "Point it at your content",
        text: "Paste a YouTube, Vimeo or Loom link, pick a video from the media library or add your own embed code.",
      },
      {
        title: "Publish",
        text: "Players load only when they're played, and maps and embed code wait for cookie consent.",
      },
    ],
    tryIt: {
      label: "Open Admin → Pages",
      href: "/admin/pages",
      demo: true,
    },
    related: ["media", "effects", "cookie-banner"],
  },
  effects: {
    pitch:
      "Give layers hover and press states, and make them move as visitors scroll.",
    pages: [],
    points: [
      "Change fill, colour, shadow, scale or rotation on hover and press.",
      "Make layers move, scale, turn, fade or drift as visitors scroll.",
      "No code on the page, so nothing slows it down.",
    ],
    steps: [
      {
        title: "Select a layer",
        text: "Open a page in the editor and pick the layer to bring to life.",
      },
      {
        title: "Give it states",
        text: "Set how it looks on hover and when pressed: fill, colour, shadow, scale or rotation, with a smooth transition.",
      },
      {
        title: "Add scroll motion",
        text: "Make it move, scale, turn, fade or drift as visitors scroll, with no code added to the page.",
      },
    ],
    tryIt: {
      label: "Open Admin → Pages",
      href: "/admin/pages",
      demo: true,
    },
    related: ["page-editor", "embeds", "media"],
  },
  "page-history": {
    pitch: "Look back through every publish and restore any version.",
    pages: [],
    points: [
      "A version for every publish, with who published it and what changed.",
      "Compare any version with your draft, side by side.",
      "Restore one into your draft, then publish when you're ready.",
    ],
    steps: [
      {
        title: "Publish as usual",
        text: "Each publish is kept as a version, with who published it and when.",
      },
      {
        title: "Compare",
        text: "Set any version beside your draft or the live page and see exactly what changed.",
      },
      {
        title: "Restore",
        text: "Bring a version back into your draft, then publish when you're ready.",
      },
    ],
    tryIt: {
      label: "Open Admin → Pages",
      href: "/admin/pages",
      demo: true,
    },
    related: ["page-editor", "preview-and-schedule", "comments"],
  },
  "preview-and-schedule": {
    pitch: "Share a draft with a link and schedule when a page goes live.",
    pages: [],
    points: [
      "A link to your draft for anyone, no account needed, lasting a day, a week or a month.",
      "Previews stay out of search, analytics and tests.",
      "Publish or unpublish a page at a time you choose.",
    ],
    steps: [
      {
        title: "Share a preview",
        text: "Make a link to a page's draft that anyone can open, no account needed, for a day, a week or a month.",
      },
      {
        title: "Pick a time",
        text: "Schedule the page to publish, or to come down, at the time you choose.",
      },
      {
        title: "Let it run",
        text: "It happens on time even when nobody's signed in, and previews stay out of search, analytics and tests.",
      },
    ],
    tryIt: {
      label: "Open Admin → Pages",
      href: "/admin/pages",
      demo: true,
    },
    related: ["page-editor", "page-history", "comments"],
  },
  comments: {
    pitch:
      "Comment on any block, mention a teammate and see who else is editing.",
    pages: [],
    points: [
      "Pin a comment to the block it's about, at the width you were looking at.",
      "Mention a teammate, reply and resolve the thread when it's done.",
      "See who else has the page open, so nobody overwrites anybody.",
    ],
    steps: [
      {
        title: "Pin a comment",
        text: "Click a block in the editor and comment on it, at the width you're looking at.",
      },
      {
        title: "Mention a teammate",
        text: "Type @ and their name, and they get an email with a link to the thread.",
      },
      {
        title: "Resolve it",
        text: "Reply, then resolve the thread when it's done, and see who else has the page open as you work.",
      },
    ],
    tryIt: {
      label: "Open Admin → Pages",
      href: "/admin/pages",
      demo: true,
    },
    related: ["page-editor", "page-history", "organisations"],
  },
  "site-search": {
    pitch: "Let visitors search every page, answer, guide and tool.",
    pages: [],
    points: [
      "Results as visitors type, with their words highlighted.",
      "A search button in the header, a search section, or both.",
      "Opens with ⌘K or /, and fills the screen on a phone.",
    ],
    steps: [
      {
        title: "Add it to the site",
        text: "Put a search button in the header, a search section on a page, or both.",
      },
      {
        title: "Visitors type",
        text: "Results show as they type, from your pages, answers, guides and tools, with their words highlighted.",
      },
      {
        title: "Or use the keyboard",
        text: "⌘K or / opens it from anywhere, and on a phone it fills the screen.",
      },
    ],
    related: ["answers", "glossary", "seo"],
  },
  languages: {
    pitch:
      "Serve pages, answers and docs in more languages, translated by you or your agent.",
    pages: [],
    points: [
      "Each language at its own address, like /fr/pricing.",
      "Translate by hand beside the original, or hand it to your agent as a draft.",
      "Language tags for search engines, and a switcher in the footer.",
    ],
    steps: [
      {
        title: "Add a language",
        text: "Turn it on in Site settings, and it gets its own addresses, like /fr/pricing.",
      },
      {
        title: "Translate",
        text: "Work beside the original by hand, or hand the page to your agent for a draft.",
      },
      {
        title: "Publish",
        text: "Search engines get language tags, and visitors get a switcher in the footer.",
      },
    ],
    tryIt: {
      label: "Open Site settings → Languages",
      href: "/admin/site/languages",
      demo: true,
    },
    related: ["answers", "seo", "agents"],
  },
  redirects: {
    pitch:
      "Carry old links over with redirects, and add your own code to every page.",
    pages: [],
    points: [
      "Permanent or temporary redirects, for one address or a whole section.",
      "See how often each redirect is followed.",
      "Analytics, chat widgets and verification tags on every page, or on one.",
    ],
    steps: [
      {
        title: "Add a redirect",
        text: "Send an old address to a new one, permanently or for now, or a whole section with a wildcard.",
      },
      {
        title: "Bring your list",
        text: "Import and export redirects as CSV, and see how often each one is followed.",
      },
      {
        title: "Add your code",
        text: "Put analytics, chat widgets and verification tags on every page, or on one.",
      },
    ],
    tryIt: {
      label: "Open Site settings → Redirects",
      href: "/admin/site/redirects",
      demo: true,
    },
    related: ["headers-and-files", "seo", "cookie-banner"],
  },
  "cookie-banner": {
    pitch: "Tell visitors about cookies, or ask before anything tracks them.",
    pages: [],
    points: [
      "Off, a notice, or ask first, with Accept and Decline the same size.",
      "Until a visitor accepts, nothing is tracked and no custom code runs.",
      "In your site's own type and buttons, in a corner of the page.",
    ],
    steps: [
      {
        title: "Choose a mode",
        text: "Off, a notice, or ask first, and only where the law expects it if you like.",
      },
      {
        title: "Match your site",
        text: "It uses your site's type and buttons, with Accept and Decline the same size.",
      },
      {
        title: "Nothing runs early",
        text: "With Ask first, analytics, A/B tests and your custom code wait for a yes.",
      },
    ],
    tryIt: {
      label: "Open Site settings → Cookie banner",
      href: "/admin/site/cookies",
      demo: true,
    },
    related: ["redirects", "analytics", "embeds"],
  },
  "headers-and-files": {
    pitch:
      "Add response headers, and put files like ads.txt where services look for them.",
    pages: [],
    points: [
      "Secure headers on every page from the start.",
      "Your own headers for the whole site or one section.",
      "Files like ads.txt and security.txt at their fixed addresses.",
    ],
    steps: [
      {
        title: "Start secure",
        text: "Every page is sent with secure headers from the start.",
      },
      {
        title: "Add your own",
        text: "Set a header for the whole site or one section, like a security policy or a search instruction.",
      },
      {
        title: "Place a file",
        text: "Put files like ads.txt and security.txt at the addresses services look for them.",
      },
    ],
    tryIt: {
      label: "Open Site settings → Headers",
      href: "/admin/site/headers",
      demo: true,
    },
    related: ["redirects", "seo", "deploy"],
  },
  "site-status": {
    pitch:
      "Show visitors a coming soon page with a waitlist, or a maintenance page, while you work on the real site.",
    pages: [],
    points: [
      "Both pages designed in the editor, like any other.",
      "A launch time that takes the site live by itself, with a countdown.",
      "You, and anyone with a preview link, still see the real site.",
      "Search engines told to come back later, not that the site has gone.",
    ],
    steps: [
      {
        title: "Choose a page",
        text: "Turn on Coming soon, with a waitlist, or Maintenance. You design both in the editor.",
      },
      {
        title: "Set a launch time",
        text: "Add one and the site goes live by itself, with a countdown until then.",
      },
      {
        title: "Keep working",
        text: "You, and anyone with a preview link, still see the real site, and search engines are told to come back later.",
      },
    ],
    tryIt: {
      label: "Open Site settings → Site status",
      href: "/admin/site/status",
      demo: true,
    },
    related: ["audience", "preview-and-schedule", "page-editor"],
  },
  "rich-text": {
    pitch:
      "Write answers, articles and product descriptions as they'll look, kept as Markdown underneath.",
    pages: [],
    points: [
      "A toolbar, a slash menu and Markdown shortcuts that format as you type.",
      "Headings, lists, tables, quotes and code, in your site's own type.",
      "Links from a search of your own site, and images from the media library.",
      "Kept as Markdown, so agents, translations and site search read it as before.",
    ],
    steps: [
      {
        title: "Open a long text field",
        text: "An answer, an Article block, a product's description or a glossary term's explanation.",
      },
      {
        title: "Write",
        text: "Format with the toolbar, the slash menu or Markdown shortcuts, and link to a page from a search of your site.",
      },
      {
        title: "Save",
        text: "It's kept as Markdown underneath, so agents, translations and site search read it as before.",
      },
    ],
    tryIt: {
      label: "Open Admin → Answers",
      href: "/admin/answers",
      demo: true,
    },
    related: ["answers", "glossary", "store"],
  },
  // ----------------------------------------------------------------- Grow
  "ab-tests": {
    pitch:
      "Test any part of a page against a goal, with no third-party script.",
    pages: ["use-cases/pricing-page-tests"],
    points: [
      "Build each variant in the page editor, and start from a template.",
      "Bandits that send more visitors to what's winning, or to what earns most.",
      "Results by device and source, by country where your host sends one, and a plain answer on the winner.",
      "Schedule a test, step through it on the live site and download the numbers.",
    ],
    steps: [
      {
        title: "Pick a page and a goal",
        text: "A goal is what counts, like a sign-up, a click on the pricing button or a new paid subscription.",
      },
      {
        title: "Build the variants",
        text: "Make each one in the page editor, or start from a template.",
      },
      {
        title: "Read the answer",
        text: "See each variant by device and source, with a plain answer on the winner, then apply it to the page.",
      },
    ],
    tryIt: {
      label: "Open Admin → Tests",
      href: "/admin/experiments",
      demo: true,
    },
    related: ["personalisation", "analytics", "agents"],
  },
  personalisation: {
    pitch:
      "Keep showing a test's winner to the devices or sources it won, and countries where your host sends one.",
    pages: [],
    points: [
      "One click shows a finished test's winner to just the audience it won.",
      "They get it on first load, with no flicker.",
      "Country targeting too, where your host sends a country header, with no IP lookup.",
    ],
    steps: [
      {
        title: "Finish a test",
        text: "Its results show where a variant won: on phones, from one source, or in one country.",
      },
      {
        title: "Show it to them",
        text: "One click keeps showing the winner to just that audience.",
      },
      {
        title: "No flicker",
        text: "They get it on first load, with no IP lookup.",
      },
    ],
    tryIt: {
      label: "Open Admin → Tests",
      href: "/admin/experiments",
      demo: true,
    },
    related: ["ab-tests", "analytics", "languages"],
  },
  analytics: {
    pitch:
      "First-party analytics in your own database, and how fast pages load for real visitors.",
    pages: [],
    points: [
      "Traffic, sources, bounces and conversions, with no third-party account.",
      "A content report and funnel that show which pages bring in customers.",
      "Core Web Vitals from real visitors' browsers, for the site and each page.",
      "Every video measured: how far people watch, what they skip and the parts they replay.",
    ],
    steps: [
      {
        title: "It counts from the start",
        text: "Visits, sources, bounces and conversions go into your own database, with no third-party account.",
      },
      {
        title: "Find what works",
        text: "The content report and funnel show which pages bring in customers.",
      },
      {
        title: "Watch the speed",
        text: "Core Web Vitals from real visitors' browsers, for the whole site and each page.",
      },
    ],
    tryIt: {
      label: "Open Admin → Analytics",
      href: "/admin/analytics",
      demo: true,
    },
    related: ["ab-tests", "audience", "automations"],
  },
  audience: {
    pitch:
      "Email sign-ups, enquiries and gated downloads, built in, no other tool needed.",
    pages: [],
    points: [
      "Email sign-ups with double opt-in.",
      "A contact form whose enquiries land in Admin → Audience.",
      "Gated downloads that email the file to whoever asks.",
    ],
    steps: [
      {
        title: "Collect",
        text: "Add an email sign-up, a contact form or a gated download to any page.",
      },
      {
        title: "Confirm",
        text: "Sign-ups confirm their address by email, and downloads are emailed to whoever asked.",
      },
      {
        title: "Follow up",
        text: "Each lands in Admin → Audience, with filters, a panel per person and a CSV export.",
      },
    ],
    tryIt: {
      label: "Open Admin → Audience",
      href: "/admin/audience",
      demo: true,
    },
    related: ["forms", "overlays", "email"],
  },
  seo: {
    pitch:
      "Every page is finished HTML that search engines and AI assistants can read.",
    pages: ["guides/get-found"],
    points: [
      "Server-rendered pages with titles, descriptions and structured data.",
      "A sitemap, robots and llms files built for you.",
      "A share card for every page, with its own title and description for search results.",
    ],
    steps: [
      {
        title: "Write the page",
        text: "Every page is rendered on the server as finished HTML.",
      },
      {
        title: "Set how it's found",
        text: "Give it a title, a description and a share card in Page settings.",
      },
      {
        title: "Let them find it",
        text: "Structured data, a sitemap, robots and llms files are built for you.",
      },
    ],
    tryIt: {
      label: "Read this site's llms.txt",
      href: "/llms.txt",
    },
    related: ["answers", "glossary", "languages"],
  },
  answers: {
    pitch: "Answer the questions buyers ask, one page each.",
    pages: [],
    points: [
      "A short answer first, the part search results and assistants quote.",
      "Topics, authors and search as visitors type.",
      "Answers that translate into your other languages.",
    ],
    steps: [
      {
        title: "Write the question",
        text: "Add it in Admin → Answers, with a short answer first and the full answer under it.",
      },
      {
        title: "File it",
        text: "Give it a topic and an author, and translate it into your other languages.",
      },
      {
        title: "Publish",
        text: "Visitors search the answers as they type, and the short answer is what search results and assistants quote.",
      },
    ],
    tryIt: {
      label: "Read the answers",
      href: "/answers",
    },
    related: ["glossary", "seo", "rich-text"],
  },
  glossary: {
    pitch:
      "Define the words you use, and link every mention to its definition.",
    pages: [],
    points: [
      "An A–Z glossary with search, and a page for every term, in every language you offer.",
      "Mentions across answers, docs and pages link to their term, with a definition card.",
      "Import terms from a CSV, Framer or Webflow, with a preview before anything is saved.",
      "A Term of the day block, and a definition card partners embed on their own sites.",
    ],
    steps: [
      {
        title: "Define a term",
        text: "Add it with a short definition first, then the longer explanation.",
      },
      {
        title: "Link it",
        text: "Mentions across answers, docs and pages link to it, with a card that shows the definition.",
      },
      {
        title: "Grow it",
        text: "An agent drafts terms, and you see the ones visitors searched for.",
      },
    ],
    tryIt: {
      label: "Open the glossary",
      href: "/glossary",
    },
    related: ["answers", "seo", "rich-text"],
  },
  comparisons: {
    pitch:
      "Compare yourself with the alternatives, and tell a customer's story.",
    pages: [],
    points: [
      "A comparison of you against them, row by row, that visitors can narrow to where you differ.",
      "A ranked list of alternatives, with your own row highlighted.",
      "Case studies that can't publish until you mark them client-approved.",
    ],
    steps: [
      {
        title: "Add the rows",
        text: "List what you and each alternative do, row by row.",
      },
      {
        title: "Let visitors narrow it",
        text: "They can hide the rows where you're the same and see only where you differ.",
      },
      {
        title: "Tell a customer's story",
        text: "Case studies wait until you mark them client-approved before they publish.",
      },
    ],
    tryIt: {
      label: "Read a comparison",
      href: "/compare/starter-vs-building-it-yourself",
    },
    related: ["answers", "free-tools", "seo"],
  },
  "free-tools": {
    pitch: "Calculators visitors can use, share and email to themselves.",
    pages: [],
    points: [
      "Calculators at their own addresses, with results in the link.",
      "Visitors can email a result to themselves.",
      "A Book a call section for when they're ready to talk.",
    ],
    steps: [
      {
        title: "Pick a calculator",
        text: "Each one lives at its own address on your site.",
      },
      {
        title: "Visitors work it out",
        text: "The result goes in the link, so they can share it or email it to themselves.",
      },
      {
        title: "Offer the next step",
        text: "A Book a call section is there for when they're ready to talk.",
      },
    ],
    tryIt: {
      label: "Try the free tools",
      href: "/tools",
    },
    related: ["comparisons", "audience", "answers"],
  },
  affiliates: {
    pitch:
      "Customers share a link and earn a commission on what their referrals pay.",
    pages: [
      "use-cases/affiliate-launch",
      "partners",
      "blog/affiliate-program-built-in",
    ],
    points: [
      "Commission from paid invoices, held until the refund window closes.",
      "Referral links, short links and coupon codes for places links don't work.",
      "Groups with their own rates, and monthly statements with recorded payouts.",
      "A commissions table with filters, totals and actions.",
    ],
    steps: [
      {
        title: "Approve affiliates",
        text: "Customers apply, and you approve each one into a group with its own rate.",
      },
      {
        title: "They share",
        text: "Each gets a referral link, short links and a coupon code for places links don't work.",
      },
      {
        title: "Pay them",
        text: "Commission comes from paid invoices, waits out the refund window and is paid on a monthly statement.",
      },
    ],
    tryIt: {
      label: "Open the affiliate page",
      href: "/affiliates",
      demo: true,
    },
    related: ["billing", "webhooks", "admin-panel"],
  },
  "short-links": {
    pitch:
      "Short links on your own domain, with QR codes, that you can send somewhere else after they're printed.",
    pages: [],
    points: [
      "Change where a link goes at any time, or on a schedule; every printed code keeps working.",
      "QR codes in your colours with your icon, as SVG, PNG or a print-ready PDF.",
      "Clicks, scans and the sign-ups, subscriptions and orders each link brought in.",
      "A daily check flags a link that goes somewhere broken.",
    ],
    steps: [
      {
        title: "Make a link",
        text: "Pick a page or paste an address, and get a short link and its QR code.",
      },
      {
        title: "Print it",
        text: "Design the code in your colours and download it for a poster, a table card or a box.",
      },
      {
        title: "Change it later",
        text: "Send it somewhere else whenever you like, and see what each link brings in.",
      },
    ],
    tryIt: {
      label: "Open Admin → Links",
      href: "/admin/links",
      demo: true,
    },
    related: ["affiliates", "analytics", "store"],
  },
  // ----------------------------------------------------------------- Sell
  store: {
    pitch:
      "Sell physical and digital products from your own pages, with Stripe's checkout and orders you run.",
    pages: [],
    points: [
      "Products with options and stock, and categories, each with its own page.",
      "A cart and Stripe's form on your own checkout page, marked paid only by Stripe.",
      "Fulfil with tracking, cancel or refund, with emails and expiring download links.",
      "Buyers follow their orders in their account, and a funnel shows where visitors drop off.",
    ],
    steps: [
      {
        title: "Add a product",
        text: "Give it images, a price, a description and up to three options, each combination with its own price and stock.",
      },
      {
        title: "Group them",
        text: "Put products into categories, one level deep, in the order you want.",
      },
      {
        title: "Sell and fulfil",
        text: "Buyers pay on your own checkout page through Stripe, and you fulfil, cancel or refund each order in Admin → Store → Orders.",
      },
    ],
    tryIt: {
      label: "Browse the shop",
      href: "/shop",
    },
    tryHere: {
      label: "See Fit for Business",
      href: "/products/fit-for-business",
    },
    related: ["product-feeds", "paywalls", "billing"],
  },
  "product-feeds": {
    pitch:
      "Put the store in Meta, Google, Pinterest and TikTok catalogues, with Meta events that match its rows.",
    pages: [],
    points: [
      "One row per size and colour at a private address, in each platform's own format, with its setup steps.",
      "Rules, title templates and custom labels, and rows a platform would refuse held back with the reason.",
      "The pixel only after a yes, and server events with the same ids, so Meta counts each once.",
      "Purchase sent only when Stripe says the order is paid, and price or stock changes sent within minutes.",
    ],
    steps: [
      {
        title: "Make a feed",
        text: "Pick the platform in Admin → Store → Feeds, choose what goes in by category, tag, price and stock, and preview the first rows as it reads them.",
      },
      {
        title: "Give the platform its address",
        text: "Paste the feed's private address into the platform, as the steps on its page show. The platform fetches it on a schedule.",
      },
      {
        title: "Connect Meta's events",
        text: "For Meta's ads, set its dataset, token and catalogue ids on the server, and check events arrive with a test event code.",
      },
    ],
    tryIt: {
      label: "Open Admin → Store → Feeds",
      href: "/admin/store/feeds",
      demo: true,
    },
    related: ["store", "cookie-banner", "analytics"],
  },
  paywalls: {
    pitch:
      "Lock a page, a folder or a section to a plan, and design its paywall like an overlay.",
    pages: [],
    points: [
      "Lock pages and folders from Page settings, and any section with the Locked block.",
      "Start a paywall from one of 4 designs, in place or over the page, with your plans and prices.",
      "Visitors sign up and pay without leaving the page, and it opens when they're back.",
      "Locked parts never reach the page, search or assistants, and search engines get the paywall markup.",
    ],
    steps: [
      {
        title: "Lock it",
        text: "Lock a page or a folder in Admin → Pages, or a section with the Locked block.",
      },
      {
        title: "Design the paywall",
        text: "Start from a paywall design in Admin → Overlays, in place or over the page, with your plans and prices.",
      },
      {
        title: "Let them in",
        text: "Visitors sign up and pay without leaving the page, and it opens when they're back.",
      },
    ],
    tryIt: {
      label: "Open Admin → Overlays",
      href: "/admin/overlays",
      demo: true,
    },
    // A chapter of Fit for Business, free with an email (PRD 106).
    tryHere: {
      label: "Read a members' guide",
      href: `/${membersGuideSlug}`,
    },
    related: ["billing", "courses", "overlays"],
  },
  bookings: {
    pitch:
      "Sell one-to-one sessions from your own hours: people pick a time in their time zone and pay to book it.",
    pages: [],
    points: [
      "Booking types with a length, a price or free, your meeting link and time kept clear after each.",
      "Weekly hours and days off in your time zone; bookers see the open times in theirs.",
      "Paid sessions go through your store's checkout, the time held while they pay, and never booked twice.",
      "A confirmation with the calendar file and meeting link, and a link to move or cancel it.",
    ],
    steps: [
      {
        title: "Set your hours",
        text: "Choose your time zone, the hours you take sessions each day and any days off in Admin → Bookings.",
      },
      {
        title: "Add a session",
        text: "Give it a title, a length, a price (or none) and your meeting link. It gets its own page under /book.",
      },
      {
        title: "Take bookings",
        text: "People pick a time and pay, and both of you get an email. They can move or cancel it by its link.",
      },
    ],
    tryIt: {
      label: "Open Admin → Bookings",
      href: "/admin/bookings",
      demo: true,
    },
    related: ["store", "events", "courses"],
  },
  // ---------------------------------------------------- Teach and community
  courses: {
    pitch:
      "Teach courses of lessons made in the page editor, with free previews, progress and access by plan.",
    pages: [],
    points: [
      "Modules of lessons, each a page made in the editor with every block.",
      "Free previews, and access for anyone signed in, your email list or the plans you pick.",
      "A player made for phones: speed, 15-second skips, chapters, and Listen, which keeps playing with the screen off.",
      "A sample course to start from: Zero to One Growth for Challenger Brands.",
    ],
    steps: [
      {
        title: "Outline the course",
        text: "Add modules and lessons in Admin → Courses. Each lesson is a page you make in the editor.",
      },
      {
        title: "Choose who opens it",
        text: "Mark lessons as free previews, and open the rest to anyone signed in, your email list or a plan.",
      },
      {
        title: "Teach",
        text: "Learners get a course page with the syllabus, and a player that keeps their progress and their place in each video, on whichever device they pick up.",
      },
    ],
    tryIt: {
      label: "Open the sample course",
      href: "/courses/zero-to-one-growth",
    },
    // The first module is a free preview.
    tryHere: {
      label: "Start the free lesson",
      href: freeLessonPath,
    },
    related: ["paywalls", "events", "page-editor"],
  },
  newsletter: {
    pitch:
      "Write posts once: they're published to your site and emailed to subscribers from your own domain.",
    pages: [],
    points: [
      "An archive, post pages and an RSS feed that search engines can read.",
      "Paid posts: free readers see the start, members read the rest.",
      "A poll at the end of a post, answered with one click from the email or on its page.",
      "One-click unsubscribe, sending held until your DNS checks pass, and opens and clicks counted with machine opens shown apart.",
    ],
    steps: [
      {
        title: "Set up sending",
        text: "Give your sending domain and postal address, and add the DNS records Admin → Newsletter lists.",
      },
      {
        title: "Write a post",
        text: "Write it in the same editor as the rest of the site, with a paywall break if part of it is for paying readers and a poll at the end if you want one.",
      },
      {
        title: "Publish and send",
        text: "It goes up at /newsletter and out to your confirmed subscribers, and you see its opens and clicks.",
      },
    ],
    tryIt: {
      label: "Read the newsletter",
      href: "/newsletter",
    },
    related: ["courses", "paywalls", "audience"],
  },
  community: {
    pitch:
      "A community on your own site, with spaces by plan, threads, a digest by email and calm moderation.",
    pages: [],
    points: [
      "Spaces for announcements, discussion, questions and live chat, each open to everyone signed in or the plans you pick.",
      "Replies, reactions, mentions, polls and answers on questions, with a bell, emails and a daily or weekly digest for what's new.",
      "Reports, slow mode, first posts held for approval, mutes and bans, all in the audit log.",
      "Events with going, maybe and a waitlist, reminders, calendar files, and the recording made a course lesson.",
    ],
    steps: [
      {
        title: "Open spaces",
        text: "Add spaces in Admin → Community and choose who reads each: everyone signed in, a paid plan or a feature.",
      },
      {
        title: "Choose moderators",
        text: "Give moderators one space or all of them. Members report posts, and a report nobody acts on goes to the admins.",
      },
      {
        title: "Let members talk",
        text: "Members post, reply, react and vote in polls at /community, see what's new in the bell and choose what they get by email.",
      },
    ],
    tryIt: {
      label: "Open the community",
      href: "/community",
    },
    related: ["events", "courses", "paywalls"],
  },
  events: {
    pitch:
      "Calls, workshops and meetups for your members, once or as a series, with RSVPs, a live room and replays.",
    pages: [],
    points: [
      "One-off events or weekly, fortnightly and monthly series, each date with its own answers and reminders.",
      "Going, Maybe or Can't go, with a limit on places and a waitlist that gives the next in line a place that opens.",
      "Reminders a day and an hour before, calendar files, Google and Outlook links, and a calendar feed of their own.",
      "Online, the event's page becomes a live room: your YouTube or Vimeo stream, a live chat and a Q&A members upvote.",
    ],
    steps: [
      {
        title: "Plan it",
        text: "Add it in Admin → Events: who it's for (anyone, by link or a space), when, online or in person, any limit on places, and whether it repeats.",
      },
      {
        title: "Members answer",
        text: "They see the calendar in their own time zone, answer for one date or a whole series, and get reminders in the bell and by email.",
      },
      {
        title: "Keep the replay",
        text: "After it ends, add the recording and notes, and make it a lesson in a course module with one click.",
      },
    ],
    tryIt: {
      label: "Make a free account",
      href: `${sitemap.signUp}?redirect=${encodeURIComponent(communityHref.events(defaultCommunityPath))}`,
    },
    related: ["community", "courses", "paywalls"],
  },
  "members-home": {
    pitch:
      "Each member's own page on your site: where they left off, their courses, downloads, orders and plan.",
    pages: [],
    points: [
      "Continue where they left off: their last unfinished course, at the lesson and the minute its video stopped.",
      "Their courses with progress, downloads with fresh links, orders with tracking, and their plan with Manage billing.",
      "Their newsletter choices and profile, with a page of their own at /members/ and their handle.",
      "Designed once in the page editor, drawn on the server for each member, and where a sign-in from your site lands.",
    ],
    steps: [
      {
        title: "Design it",
        text: "Edit Members' home in Admin → Pages like any page. Its blocks show sample content, so you see the whole design.",
      },
      {
        title: "Choose where sign-ins land",
        text: "In Admin → Site settings → Members' home, pick its address and whether members land there, in the app or back where they were.",
      },
      {
        title: "Members sign in",
        text: "Each member sees only their own things, and each section only once it has something in it.",
      },
    ],
    tryIt: {
      label: "Make a free account",
      href: `${sitemap.signUp}?redirect=${encodeURIComponent(defaultMembersHome.path)}`,
    },
    related: ["courses", "community", "store"],
  },
  // ------------------------------------------------------------------ Run
  "sign-in": {
    pitch:
      "Passwords, emailed links, passkeys, Google and GitHub, with two-factor.",
    pages: ["use-cases/self-serve-onboarding"],
    points: [
      "Each method turns on when you add its keys.",
      "Two-factor with backup codes, and passkeys people can name.",
      "Several accounts on one browser, and a list of sessions to sign out one by one.",
    ],
    steps: [
      {
        title: "Add the keys",
        text: "Passwords work from the start, and each other method turns on when you add its keys.",
      },
      {
        title: "People sign in",
        text: "With a password, an emailed link, a passkey, Google or GitHub, and two-factor if they choose.",
      },
      {
        title: "They stay in charge",
        text: "Each person sees their sessions and signs any of them out, and can keep several accounts on one browser.",
      },
    ],
    tryIt: {
      label: "See the sign-in page",
      href: "/sign-in",
    },
    related: ["organisations", "sso", "email"],
  },
  organisations: {
    pitch:
      "Teams with owners, admins and members, invitations and ownership transfers.",
    pages: [],
    points: [
      "Invite by email, or share the invitation's link.",
      "Owner, admin and member roles, checked on the server.",
      "An organisation never loses its last owner.",
    ],
    steps: [
      {
        title: "Create a team",
        text: "Anyone signed in can create an organisation, and becomes its owner.",
      },
      {
        title: "Invite people",
        text: "Send an invitation by email, or share its link, with the role they'll have.",
      },
      {
        title: "Work by role",
        text: "Owners, admins and members each do what their role allows, checked on the server, and the last owner can't leave.",
      },
    ],
    tryIt: {
      label: "Open Admin → Organisations",
      href: "/admin/organisations",
      demo: true,
    },
    related: ["organisation-settings", "sso", "billing"],
  },
  "organisation-settings": {
    pitch:
      "One place for the team: members, roles, invitations, seats, logo, single sign-on and the audit log.",
    pages: [],
    points: [
      "A tab for each part, each at its own address you can link to.",
      "Invite a list of addresses at once, and see why any couldn't go.",
      "Upload the team's logo; plain members see the team read-only.",
      "Hand over ownership, leave, or delete with the name typed to confirm.",
    ],
    steps: [
      {
        title: "Open the settings",
        text: "A tab for each part, members, billing, single sign-on and the audit log, each at its own address.",
      },
      {
        title: "Invite a list",
        text: "Paste many addresses at once and see why any couldn't go.",
      },
      {
        title: "Hand it over",
        text: "Transfer ownership, leave, or delete the team with its name typed to confirm.",
      },
    ],
    tryIt: {
      label: "Open the organisation settings",
      href: "/organisation",
      demo: true,
    },
    related: ["organisations", "sso", "billing"],
  },
  sso: {
    pitch:
      "Teams sign in through Okta, Google Workspace or Entra, and see who changed what.",
    pages: [],
    points: [
      "Any OpenID Connect provider, once the team proves it owns its domain.",
      "Require SSO for everyone at the domain, while owners keep every way in.",
      "A team audit log of who changed what, with a CSV export.",
    ],
    steps: [
      {
        title: "Prove the domain",
        text: "The team shows it owns its email domain with a DNS record.",
      },
      {
        title: "Connect the provider",
        text: "Okta, Google Workspace, Microsoft Entra or any OpenID Connect provider.",
      },
      {
        title: "Require it",
        text: "Make it the only way in for everyone at the domain, while owners keep every way in.",
      },
    ],
    related: ["organisation-settings", "sign-in", "admin-panel"],
  },
  billing: {
    pitch:
      "Plans defined once and paid through Stripe, and only Stripe can change a subscription.",
    pages: ["pricing", "guides/add-a-plan", "integrations/stripe"],
    points: [
      "Flat or per-seat plans, with limits the server checks.",
      "Checkout and the customer portal from Stripe, with a free trial, and plans to give as gifts.",
      "Only Stripe's webhook changes a subscription, and each event is applied once.",
      "Billing stays off, and says so, until you add the keys.",
    ],
    steps: [
      {
        title: "Define the plans",
        text: "Set each plan's price and limits once, flat or per seat.",
      },
      {
        title: "Take payment",
        text: "Customers subscribe through Stripe Checkout, with a free trial, and change plans in Stripe's portal.",
      },
      {
        title: "Stay in step",
        text: "Only Stripe's webhook changes a subscription, and each event is applied once.",
      },
    ],
    tryIt: {
      label: "Open Admin → Subscriptions",
      href: "/admin/subscriptions",
      demo: true,
    },
    related: ["paywalls", "organisations", "affiliates"],
  },
  "admin-panel": {
    pitch: "Users, teams, subscriptions, pages and tests, run from one panel.",
    pages: ["blog/one-admin-panel"],
    points: [
      "Search, filters and views you can link to.",
      "Act as a user, ban an account and sign out their sessions.",
      "An audit log of every admin change, and read-only viewers.",
      "A setup checklist of what's left before you can sell.",
    ],
    steps: [
      {
        title: "Find anyone",
        text: "Search and filter users, teams and subscriptions, and share a view by its link.",
      },
      {
        title: "Act on it",
        text: "Act as a user, ban an account or sign out their sessions.",
      },
      {
        title: "See what changed",
        text: "Every admin change goes in the audit log, and viewers can look without changing anything.",
      },
    ],
    tryIt: {
      label: "Open the admin panel",
      href: "/admin",
      demo: true,
    },
    related: ["organisations", "billing", "agents"],
  },
  agents: {
    pitch:
      "Connect Claude Code or Cursor, and let agents draft and test while you approve.",
    pages: ["use-cases/agent-run-growth", "integrations/mcp-clients"],
    points: [
      "Tools over MCP for tests, pages, answers, articles, forms and affiliates.",
      "Each tool that writes is off, waits for your approval, or runs.",
      "Bring an existing site over, page by page, as drafts.",
      "An access token per person, and an API reference.",
    ],
    steps: [
      {
        title: "Connect your agent",
        text: "Make an access token and add the MCP endpoint to Claude Code, Cursor or VS Code.",
      },
      {
        title: "Let it draft",
        text: "It drafts tests, pages, answers, articles and forms with the tools you allow.",
      },
      {
        title: "Approve",
        text: "Each tool that writes is off, waits for your approval, or runs. You choose which.",
      },
    ],
    tryIt: {
      label: "Open Admin → Agents",
      href: "/admin/agents",
      demo: true,
    },
    related: ["ab-tests", "automations", "webhooks"],
  },
  "mcp-analytics": {
    pitch:
      "See which agents call your MCP server, how each tool holds up, and what each session did.",
    pages: [],
    points: [
      "Calls, error rates, speed and sessions, from the last day to the last 90, against the period before.",
      "Each agent named, like Claude Code, Cursor or VS Code, and never guessed.",
      "Calls to tools that don't exist, or that the caller may not use, show what agents looked for.",
      "Ask for the same numbers over MCP, or send them to PostHog as well.",
    ],
    steps: [
      {
        title: "Agents call as usual",
        text: "Each call is logged with the agent behind it, how long it took and how it ended. Only the names of its inputs are kept.",
      },
      {
        title: "Read the numbers",
        text: "Admin → Agents → Analytics shows each tool and each agent, and every session's calls in order.",
      },
      {
        title: "Ask, or send them on",
        text: "An admin's agent can ask for the same numbers, and with PostHog set up the calls go there too.",
      },
    ],
    tryIt: {
      label: "Open Admin → Agents → Analytics",
      href: "/admin/agents/analytics",
      demo: true,
    },
    related: ["agents", "analytics", "hooks"],
  },
  automations: {
    pitch:
      "A weekly report, publish notices and a weekly audit of the whole site.",
    pages: [],
    points: [
      "Visitors, top pages, form answers, sign-ups and revenue each week, against the week before.",
      "A notice whenever someone publishes a page.",
      "Broken links, missing alt text and pages due a refresh, found each week.",
    ],
    steps: [
      {
        title: "Choose what runs",
        text: "A weekly report, a note whenever someone publishes and a weekly audit of the whole site.",
      },
      {
        title: "Choose where it goes",
        text: "By email, in Slack or to a webhook.",
      },
      {
        title: "Read the log",
        text: "See what every run found and sent.",
      },
    ],
    tryIt: {
      label: "Open Admin → Automations",
      href: "/admin/automations",
      demo: true,
    },
    related: ["analytics", "webhooks", "agents"],
  },
  webhooks: {
    pitch:
      "Send sign-ups, first payments and form answers to Zapier, Make or your server, with alerts in Slack.",
    pages: ["integrations/slack"],
    points: [
      "Signed webhooks for sign-ups, first payments, finished tests and more.",
      "Retries for about a day, and a log with Redeliver.",
      "A Slack message for a winning test, a new affiliate or a failed payment.",
    ],
    steps: [
      {
        title: "Add a webhook",
        text: "In Admin → Integrations, pick the events, like sign-ups, first payments and finished tests, and where they go.",
      },
      {
        title: "It's delivered",
        text: "Each delivery is signed, and retried for about a day if it fails.",
      },
      {
        title: "Check the log",
        text: "See every attempt and redeliver any one, and post the moments that need an admin to Slack.",
      },
    ],
    tryIt: {
      label: "Open Admin → Integrations",
      href: "/admin/integrations",
      demo: true,
    },
    related: ["automations", "forms", "agents"],
  },
  hooks: {
    pitch:
      "Run your own code when someone signs up or pays, on a schedule, or behind your own API routes.",
    pages: [],
    points: [
      `Typed functions for ${Object.keys(appEvents).length} events in one file you own, retried for about a day.`,
      "Guards that can turn away a sign-up or a new organisation.",
      "Scheduled jobs and your own API routes, checked by role or plan.",
      "Every run in the admin, with its error, Retry now and Replay.",
    ],
    steps: [
      {
        title: "Write a function",
        text: "Register a typed function for an event, such as user.signed_up, in the hooks file in your own folder.",
      },
      {
        title: "Try it locally",
        text: "Fire the event at your local database with pnpm hooks:fire, and watch your code run before you deploy.",
      },
      {
        title: "Watch it run",
        text: "Every run is in Admin → Developers, with its attempts, its error, Retry now and Replay.",
      },
    ],
    tryIt: {
      label: "Open Admin → Developers",
      href: "/admin/developers",
      demo: true,
    },
    related: ["webhooks", "automations", "agents"],
  },
  email: {
    pitch:
      "Verification, sign-in links, invitations, orders and form replies, sent through Resend from your own domain.",
    pages: [],
    points: [
      "Every email is a React Email template in the repo, with a plain-text part.",
      "Account emails never add anyone to a marketing list.",
      "Without the settings, the app still runs and leaves emailed links out.",
    ],
    steps: [
      {
        title: "Verify a domain",
        text: "Verify mail. on your domain in Resend, so the emails are signed as yours.",
      },
      {
        title: "Add the settings",
        text: "Set RESEND_API_KEY, RESEND_WEBHOOK_SECRET and EMAIL_FROM on the server.",
      },
      {
        title: "It sends",
        text: "Verification, sign-in links, invitations, order emails and form replies go out, and nobody is added to a marketing list.",
      },
    ],
    related: ["sign-in", "audience", "webhooks"],
  },
  support: {
    pitch:
      "A chat on your site and in your app, answered from Admin → Support, and by email when they've gone.",
    pages: [],
    points: [
      "Visitors write without an account; signed-in customers see their own conversations.",
      "Pictures and PDFs both ways, and help pages suggested before they send.",
      "Office hours, a reply-time promise, typing and Seen.",
      "A sound and a notification on their device when you reply.",
    ],
    steps: [
      {
        title: "Set it up",
        text: "Write the greeting, set your office hours and choose the pages that show the chat.",
      },
      {
        title: "They write",
        text: "A visitor or customer asks from the bubble or the app's Support page, with a screenshot if it helps.",
      },
      {
        title: "You answer",
        text: "Reply from Admin → Support, with notes and their account beside you. If they've left, the reply reaches them by email.",
      },
    ],
    tryIt: {
      label: "Open Admin → Support",
      href: "/admin/support",
      demo: true,
    },
    related: ["email", "agents", "admin-panel"],
  },
  deploy: {
    pitch:
      "Go live with one click on Railway, or with Docker Compose on any host.",
    pages: ["integrations/railway", "guides/deploy-to-railway"],
    points: [
      "Postgres, the API and the web service on one private network.",
      "Migrations run before each release.",
      "Your own domain, and the extras switched on as you need them.",
    ],
    steps: [
      {
        title: "Deploy",
        text: "The Railway template creates Postgres, the API and the web service on one private network.",
      },
      {
        title: "Release",
        text: "Migrations run before each release, so the database is ready before the code that needs it.",
      },
      {
        title: "Make it yours",
        text: "Add your own domain, and switch on the extras as you need them.",
      },
    ],
    related: ["headers-and-files", "email", "billing"],
  },
};

export const featureCatalogue: CatalogueFeature[] = (() => {
  const unknown = Object.keys(featureCopy).filter(
    (key) => !featureIndex.some((feature) => feature.key === key),
  );
  if (unknown.length)
    throw new Error(
      `Copy for features not in the index: ${unknown.join(", ")}`,
    );
  return featureIndex.map((feature) => {
    const copy = featureCopy[feature.key];
    if (!copy) throw new Error(`No copy for the feature "${feature.key}"`);
    return { ...feature, ...copy };
  });
})();

export const featureByKey = (key: string) =>
  featureCatalogue.find((feature) => feature.key === key);

/** Every shipped feature, in catalogue order. */
export const liveFeatures = featureCatalogue.filter(isLive);

/** A group's shipped features, in catalogue order. */
export const featuresIn = (group: FeatureGroup) =>
  liveFeatures.filter((feature) => feature.group === group);

/**
 * Where a feature's Try it link goes: the page itself, or for a screen in
 * the demo account, the sign-in page, which signs a visitor into the
 * read-only demo by itself (`demo=1`, PRD 106) and opens that screen.
 */
export const featureTryHref = (feature: CatalogueFeature) => {
  const tryIt = feature.tryIt;
  if (!tryIt) return undefined;
  return tryIt.demo
    ? `/sign-in?demo=1&redirect=${encodeURIComponent(tryIt.href)}`
    : tryIt.href;
};

/** The features shown at the foot of a feature's page: its related, shipped. */
export const relatedFeatures = (feature: CatalogueFeature) =>
  feature.related
    .map((key) => featureByKey(key))
    .filter(
      (related): related is CatalogueFeature =>
        related !== undefined && isLive(related),
    );
