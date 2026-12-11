/*
 * Fields from our own data in a page's layers (PRD 155). A design for an
 * event's page holds `{event.title}` in a Text's words, `{event.cover}` as an
 * Image's picture or `{event.register}` as a Button's link, and the page
 * fills each in from the event it's showing: on the server, on the site and
 * on the editor's canvas, which previews a chosen event.
 *
 * Sources are our typed data, defined here in code (no CMS collections,
 * 2026-11-29): an admin designs how an event looks, not what an event is.
 * This list is the one the editor's pickers, the renderers and the checks
 * all read.
 *
 * PRD 156 adds the store's: a product's page fills `{product.price}`,
 * `{product.image}` or `{product.buyNow}` from its product, and a
 * category's page `{category.title}` from its category, formatted as the
 * product page formats them. Then the newsletter's (part B): a post's page
 * fills `{post.title}` or `{post.readingTime}` from its post, and
 * `{author.name}` or `{author.photo}` from its first author. A course's
 * page (part C1) fills `{course.price}`, `{course.lessons}` or
 * `{course.instructor}` from its course, its published outline only: no
 * lesson's content is a field.
 * And booking types (part D): /book/<slug> fills `{booking.title}`,
 * `{booking.price}` or `{booking.host}` from the type it's showing.
 *
 * The functions read the event's helpers only when called, so this file can
 * sit anywhere in the contracts' import graph.
 */
import { answerPath, authorPath, markdownText, topicPath } from "./answers.js";
import {
  glossarySiteIndexPath,
  glossarySiteTermPath,
  type SiteAnswer,
  type SiteTerm,
} from "./answers-site.js";
import {
  bookingLengthWords,
  bookTypePath,
  type SiteBooking,
} from "./bookings.js";
import { eventPlaceLabels } from "./community-events.js";
import {
  countWord,
  courseFacts,
  courseWords,
  previewWord,
  teacherNames,
} from "./course-words.js";
import {
  courseAccessSentence,
  courseLessons,
  coursePath,
  formatMinutes,
  type PublicCourse,
  type SiteCourse,
} from "./courses.js";
import {
  eventClock,
  eventDay,
  eventFormat,
  eventWhenWords,
  eventZoneName,
  type PublicEvent,
} from "./events.js";
import { escapeInlineMarkdown } from "./inline-markdown.js";
import {
  newsletterTopicPath,
  type PostAuthor,
  type PublicPost,
  postDay,
  postPath,
  postReadingTime,
  type SiteNewsletter,
} from "./newsletter-site.js";
import { type PageReviews, ratingText, reviewCountText } from "./reviews.js";
import { shortTextPlain } from "./short-text.js";
import {
  categoryPath,
  formatPrice,
  type InstalmentPlan,
  instalmentTotal,
  type PublicCategory,
  type PublicProduct,
  productPath,
  productSummary,
  type SiteStore,
  shipsNothing,
  shopPath,
} from "./store.js";

/** What a field holds, which says where it can go. */
export type DataFieldKind =
  /** Words: a Text's, a Heading's, a Button's label, an alt text. */
  | "text"
  /** Formatted words (Markdown): best in an Article; plain words elsewhere. */
  | "rich"
  /** A picture's address: an Image, a box's background. */
  | "image"
  /** An address: a Button's or a box's link. */
  | "link";

export type DataField = {
  key: string;
  label: string;
  group: string;
  kind: DataFieldKind;
  /** Said under the field in the pickers. */
  hint?: string;
  /** How an item without it reads: "has no doors time" (default "has no <label>"). */
  empty?: string;
  /** A picture's: the field that describes it, set as its alt text. */
  alt?: string;
};

export const dataSourceIds = [
  "event",
  "product",
  "category",
  "post",
  "author",
  "course",
  "booking",
  "answer",
  "term",
] as const;
export type DataSourceId = (typeof dataSourceIds)[number];

/**
 * A product as its page shows it (PRD 156): with the shop's currency, how
 * tax is shown, whether it can be bought and, when the page shows them, its
 * reviews. A product page's `SiteStore` is one.
 */
export type PageProduct = Pick<
  SiteStore,
  "currency" | "checkout" | "checkoutPreview"
> & {
  product: PublicProduct;
  /** Unknown off its page: no tax line. */
  pricesIncludeTax?: boolean;
  reviews?: PageReviews;
};

/** A category as its page shows it: none on /shop, every product's page. */
export type PageCategory = { category?: PublicCategory | null };

/**
 * A post's first author, as its page shows them (PRD 156, part B): none
 * when the post has no byline.
 */
export type PageAuthor = { author: PostAuthor | null };

/**
 * A course as its page shows it (PRD 156, part C1): its published outline,
 * its sale when the store sells it alone, and the page language's words.
 */
export type PageCourse = Pick<SiteCourse, "sale" | "words"> & {
  course: PublicCourse;
};

/** The items a page is showing, by source. */
export type PageData = {
  event?: PublicEvent | null;
  product?: PageProduct | null;
  category?: PageCategory | null;
  post?: PublicPost | null;
  author?: PageAuthor | null;
  course?: PageCourse | null;
  /** A booking type's page's type (PRD 156, part D). */
  booking?: SiteBooking | null;
  /** An answer's page's answer (PRD 159, part A). */
  answer?: SiteAnswer | null;
  /** A glossary term's page's term (PRD 159, part A). */
  term?: SiteTerm | null;
};

/** What a store page's data fills fields from: its product or category. */
export function storePageData(
  store: SiteStore | undefined,
): Pick<PageData, "product" | "category"> {
  if (store?.kind === "category") return { category: store };
  return store?.product ? { product: store as PageProduct } : {};
}

/** What a post's page fills fields from: its post and its first author. */
export function newsletterPageData(
  newsletter: SiteNewsletter | undefined,
): Pick<PageData, "post" | "author"> {
  if (newsletter?.kind !== "post") return {};
  const { post } = newsletter;
  return { post, author: { author: post.authors[0] ?? null } };
}

/** What a course's page fills fields from: its course, never a lesson's. */
export function coursePageData(
  site: SiteCourse | undefined,
): Pick<PageData, "course"> {
  if (site?.kind !== "course" || !site.course) return {};
  const { course, sale, words } = site;
  return { course: { course, sale, words } };
}

const field = (
  key: string,
  label: string,
  group: string,
  kind: DataFieldKind = "text",
  hint?: string,
  empty?: string,
): DataField => ({
  key,
  label,
  group,
  kind,
  ...(hint ? { hint } : {}),
  ...(empty ? { empty } : {}),
});

/** An event's fields, in the pickers' order. */
export const eventFields: readonly DataField[] = [
  field("title", "Title", "Event"),
  field("summary", "Summary", "Event"),
  field("description", "Description", "Event", "rich"),
  field("category", "Category", "Event"),
  field("tags", "Tags", "Event", "text", "Joined with commas"),
  field("format", "Online or in person", "Event"),
  field(
    "cancelled",
    "Cancelled",
    "Event",
    "text",
    "Shows only on a cancelled event",
    "isn't cancelled",
  ),
  field(
    "status",
    "On now or ended",
    "Event",
    "text",
    "On now while it's on, Ended once it's over",
    "isn't on now or over",
  ),
  field(
    "soldOut",
    "Sold out",
    "Event",
    "text",
    "Shows only when no places are left",
    "isn't sold out",
  ),
  field(
    "repeats",
    "Repeats",
    "Event",
    "text",
    "Every week on Thursday",
    "doesn't repeat",
  ),
  field("when", "When", "When", "text", "Thu 14 Jan 2027, 18:30 – 21:00 GMT"),
  field("date", "Date", "When", "text", "Thu 14 Jan 2027"),
  field("weekday", "Weekday", "When", "text", "Thursday"),
  field("day", "Day", "When", "text", "14"),
  field("month", "Month", "When", "text", "Jan"),
  field("year", "Year", "When"),
  field("starts", "Start time", "When", "text", "18:30"),
  field("ends", "End time", "When", "text", "21:00"),
  field("timeZone", "Time zone", "When", "text", "GMT"),
  field("doors", "Doors open", "When", "text", "18:00", "has no doors time"),
  field("where", "Where", "Where", "text", "The venue's name, or Online"),
  field("venue", "Venue", "Where"),
  field("address", "Address", "Where"),
  field(
    "directions",
    "Getting there",
    "Where",
    "text",
    undefined,
    "has no directions",
  ),
  field(
    "accessibility",
    "Accessibility",
    "Where",
    "text",
    undefined,
    "has no accessibility notes",
  ),
  field(
    "price",
    "Price",
    "Places and price",
    "text",
    "Free, £20 or From £10",
    "has no tickets on show",
  ),
  field(
    "placesLeft",
    "Places left",
    "Places and price",
    "text",
    undefined,
    "has no limit on places",
  ),
  field("going", "Going", "Places and price"),
  field(
    "capacity",
    "Places",
    "Places and price",
    "text",
    undefined,
    "has no limit on places",
  ),
  field("refundPolicy", "Refund policy", "Places and price"),
  field(
    "action",
    "Register button's words",
    "Places and price",
    "text",
    "Register, Join the waitlist, Get tickets or Sold out",
    "takes no registrations now",
  ),
  field(
    "host",
    "First host's name",
    "Hosts",
    "text",
    undefined,
    "has no hosts",
  ),
  field(
    "hostLine",
    "First host's line",
    "Hosts",
    "text",
    undefined,
    "has no line for its first host",
  ),
  {
    ...field(
      "hostPhoto",
      "First host's photo",
      "Hosts",
      "image",
      undefined,
      "has no photo of its first host",
    ),
    alt: "host",
  },
  { ...field("cover", "Cover", "Pictures", "image"), alt: "coverAlt" },
  field(
    "coverAlt",
    "Cover's description",
    "Pictures",
    "text",
    undefined,
    "has no cover description",
  ),
  field(
    "register",
    "Register or tickets",
    "Links",
    "link",
    "Jumps to the form or the tickets",
  ),
  field("url", "The event's page", "Links", "link"),
  field("googleCalendar", "Add to Google Calendar", "Links", "link"),
  field("calendarFile", "Calendar file (Apple, Outlook)", "Links", "link"),
  field("map", "Map", "Links", "link", undefined, "has no map link"),
  field("replay", "Replay", "Links", "link", undefined, "has no replay yet"),
];

/** A product's fields (PRD 156, part A1), in the pickers' order. */
export const productFields: readonly DataField[] = [
  field("title", "Name", "Product"),
  field(
    "summary",
    "Summary",
    "Product",
    "text",
    "Its search description, else its description's first lines",
    "has no summary",
  ),
  field(
    "description",
    "Description",
    "Product",
    "rich",
    undefined,
    "has no description",
  ),
  field(
    "category",
    "Category",
    "Product",
    "text",
    "Its first category",
    "isn't in a category",
  ),
  field("tags", "Tags", "Product", "text", "Joined with commas", "has no tags"),
  field(
    "price",
    "Price",
    "Price",
    "text",
    "£20, or From £20 when its options cost different amounts",
    "has no price",
  ),
  field(
    "compareAt",
    "Was price",
    "Price",
    "text",
    "The price before the sale, only while it's on sale",
    "isn't on sale",
  ),
  field("saving", "Saving", "Price", "text", "Save £8", "isn't on sale"),
  field(
    "onSale",
    "On sale",
    "Price",
    "text",
    "Shows Sale only while it's on sale",
    "isn't on sale",
  ),
  field(
    "tax",
    "Tax",
    "Price",
    "text",
    "Tax included., or Tax is added at checkout.",
  ),
  field(
    "instalments",
    "Instalments",
    "Price",
    "text",
    "or 3 monthly payments of £10",
    "can't be paid in instalments",
  ),
  field(
    "stock",
    "Stock",
    "Stock",
    "text",
    "In stock, 3 left or Sold out",
    "is a download, with no stock to show",
  ),
  field(
    "soldOut",
    "Sold out",
    "Stock",
    "text",
    "Shows only when none are left",
    "isn't sold out",
  ),
  field(
    "rating",
    "Rating",
    "Reviews",
    "text",
    "4.6 from 12 reviews",
    "has no reviews",
  ),
  field("stars", "Average rating", "Reviews", "text", "4.6", "has no reviews"),
  field(
    "reviewCount",
    "Number of reviews",
    "Reviews",
    "text",
    "12 reviews",
    "has no reviews",
  ),
  {
    ...field(
      "image",
      "First picture",
      "Pictures",
      "image",
      undefined,
      "has no pictures",
    ),
    alt: "imageAlt",
  },
  field(
    "imageAlt",
    "First picture's description",
    "Pictures",
    "text",
    undefined,
    "has no picture description",
  ),
  {
    ...field(
      "image2",
      "Second picture",
      "Pictures",
      "image",
      undefined,
      "has no second picture",
    ),
    alt: "image2Alt",
  },
  field(
    "image2Alt",
    "Second picture's description",
    "Pictures",
    "text",
    undefined,
    "has no second picture description",
  ),
  field("url", "The product's page", "Links", "link"),
  field(
    "categoryUrl",
    "Its category's page",
    "Links",
    "link",
    undefined,
    "isn't in a category",
  ),
  field(
    "buy",
    "To the Buy box",
    "Links",
    "link",
    "Jumps to its options and buttons",
    "can't be bought now",
  ),
  field(
    "addToCart",
    "Add to cart",
    "Links",
    "link",
    "Puts what's picked in the Buy box in the cart",
    "can't be bought now",
  ),
  field(
    "buyNow",
    "Buy now",
    "Links",
    "link",
    "Puts it in the cart and goes to checkout",
    "can't be bought now",
  ),
];

/** A category's fields (PRD 156, part A1). /shop is called Shop. */
export const categoryFields: readonly DataField[] = [
  field("title", "Name", "Category", "text", "Shop on /shop"),
  field(
    "description",
    "Description",
    "Category",
    "rich",
    undefined,
    "has no description",
  ),
  field(
    "count",
    "Products",
    "Category",
    "text",
    "12 products",
    "has no products to count",
  ),
  field(
    "parent",
    "Parent category",
    "Category",
    "text",
    undefined,
    "isn't under another category",
  ),
  {
    ...field(
      "image",
      "Picture",
      "Category",
      "image",
      undefined,
      "has no picture",
    ),
    alt: "title",
  },
  field("url", "The category's page", "Links", "link"),
  field(
    "parentUrl",
    "Parent category's page",
    "Links",
    "link",
    undefined,
    "isn't under another category",
  ),
];

/** A post's fields (PRD 156, part B), in the pickers' order. */
export const postFields: readonly DataField[] = [
  field("title", "Title", "Post"),
  field("subtitle", "Subtitle", "Post", "text", undefined, "has no subtitle"),
  field(
    "excerpt",
    "Excerpt",
    "Post",
    "text",
    "Its search description, else its first lines (never the paid part)",
    "has no excerpt",
  ),
  field(
    "authors",
    "Authors",
    "Post",
    "text",
    "Robin Hale and Maya Osei",
    "has no authors",
  ),
  field(
    "paid",
    "Paid",
    "Post",
    "text",
    "Shows Paid only on a post with a paid part",
    "is free to read",
  ),
  field("access", "Paid or free", "Post", "text", "Paid, or Free"),
  field("date", "Date", "When", "text", "24 Nov 2026"),
  field(
    "readingTime",
    "Reading time",
    "When",
    "text",
    "4 min read, or an episode's length",
  ),
  field(
    "topics",
    "Topics",
    "Topics",
    "text",
    "Joined with commas",
    "has no topics",
  ),
  field("topic", "First topic", "Topics", "text", undefined, "has no topics"),
  {
    ...field("cover", "Cover", "Pictures", "image", undefined, "has no cover"),
    alt: "coverAlt",
  },
  field(
    "coverAlt",
    "Cover's description",
    "Pictures",
    "text",
    undefined,
    "has no cover description",
  ),
  field("url", "The post's page", "Links", "link"),
  field(
    "topicUrl",
    "First topic's posts",
    "Links",
    "link",
    "The archive, showing that topic",
    "has no topics",
  ),
];

/** The post's first author's fields (PRD 156, part B). */
export const authorFields: readonly DataField[] = [
  field(
    "name",
    "Name",
    "Author",
    "text",
    "The post's first author",
    "is missing (the post has no authors)",
  ),
  field("role", "Role", "Author", "text", "Founder", "has no role"),
  field("bio", "Bio", "Author", "text", undefined, "has no bio"),
  {
    ...field("photo", "Photo", "Author", "image", undefined, "has no photo"),
    alt: "name",
  },
  field(
    "url",
    "Their page",
    "Links",
    "link",
    "Their author page, with everything they wrote",
    "is missing (the post has no authors)",
  ),
];

/**
 * A course's fields (PRD 156, part C1), and its instructor's: its first
 * teacher, as an event's first host.
 */
export const courseFields: readonly DataField[] = [
  field("title", "Title", "Course"),
  field("summary", "Summary", "Course", "text", undefined, "has no summary"),
  field(
    "about",
    "About",
    "Course",
    "text",
    "What it's about, from Details",
    "has nothing about it",
  ),
  field(
    "facts",
    "Facts",
    "Course",
    "text",
    "3 modules · 11 lessons · 1 h 25 min",
    "has no published lessons",
  ),
  field(
    "lessons",
    "Lessons",
    "Course",
    "text",
    "11 lessons, counted from the published ones",
    "has no published lessons",
  ),
  field(
    "modules",
    "Modules",
    "Course",
    "text",
    "3 modules",
    "has no published lessons",
  ),
  field(
    "length",
    "Length",
    "Course",
    "text",
    "1 h 25 min: its lessons' minutes added up",
    "has no lesson lengths",
  ),
  field(
    "previews",
    "Free previews",
    "Course",
    "text",
    "2 free preview lessons, open to anyone",
    "has no free previews",
  ),
  field(
    "access",
    "Who it opens for",
    "Course",
    "text",
    "Free with an account., or Included with Pro.",
  ),
  field(
    "certificate",
    "Certificate",
    "Course",
    "text",
    "Shows Certificate of completion only on a course that gives one",
    "gives no certificate",
  ),
  field(
    "price",
    "Price",
    "Price",
    "text",
    "£49.00 as checkout charges it, or Free",
    "isn't sold on its own",
  ),
  field(
    "compareAt",
    "Was price",
    "Price",
    "text",
    "Its price before the reduction, only while it's reduced",
    "isn't reduced",
  ),
  field("saving", "Saving", "Price", "text", "Save £20", "isn't reduced"),
  field(
    "instalments",
    "Instalments",
    "Price",
    "text",
    "or 3 monthly payments of £20",
    "can't be paid in instalments",
  ),
  field(
    "instructor",
    "Instructor's name",
    "Instructor",
    "text",
    "Its first teacher",
    "names no instructor",
  ),
  field(
    "instructorRole",
    "Instructor's role",
    "Instructor",
    "text",
    undefined,
    "has no role for its instructor",
  ),
  field(
    "instructorBio",
    "Instructor's bio",
    "Instructor",
    "text",
    undefined,
    "has no bio for its instructor",
  ),
  {
    ...field(
      "instructorPhoto",
      "Instructor's photo",
      "Instructor",
      "image",
      undefined,
      "has no photo of its instructor",
    ),
    alt: "instructor",
  },
  field(
    "teachers",
    "Every teacher",
    "Instructor",
    "text",
    "Ada Lovelace and Grace Hopper",
    "names no instructor",
  ),
  {
    ...field("cover", "Cover", "Pictures", "image", undefined, "has no cover"),
    alt: "coverAlt",
  },
  field(
    "coverAlt",
    "Cover's description",
    "Pictures",
    "text",
    undefined,
    "has no cover description",
  ),
  field("url", "The course's page", "Links", "link"),
  field(
    "enrol",
    "To the Enrol box",
    "Links",
    "link",
    "Jumps to its ways in: Buy, Enrol, Join or Continue",
    "has no lessons to take yet",
  ),
  field(
    "buy",
    "To Buy",
    "Links",
    "link",
    "Jumps to the Enrol box, only while it's sold on its own",
    "isn't sold on its own",
  ),
  field(
    "preview",
    "First free preview",
    "Links",
    "link",
    undefined,
    "has no free previews",
  ),
  field(
    "instructorUrl",
    "Instructor's page",
    "Links",
    "link",
    undefined,
    "names no instructor",
  ),
];

/** A booking type's fields (PRD 156, part D), in the pickers' order. */
export const bookingFields: readonly DataField[] = [
  field("title", "Name", "Session"),
  field(
    "description",
    "Description",
    "Session",
    "text",
    undefined,
    "has no description",
  ),
  field("length", "Length", "Session", "text", "30 minutes, 1 hour"),
  field(
    "price",
    "Price",
    "Session",
    "text",
    "Free, or £50 as booking charges it",
  ),
  field(
    "meeting",
    "Where it happens",
    "Session",
    "text",
    "Zoom, Google Meet or Video call, from its meeting link",
    "has no meeting link",
  ),
  field("host", "Host's name", "Host", "text", undefined, "has no host"),
  {
    ...field(
      "hostPhoto",
      "Host's photo",
      "Host",
      "image",
      undefined,
      "has no photo of its host",
    ),
    alt: "host",
  },
  field(
    "hostUrl",
    "Host's profile",
    "Links",
    "link",
    undefined,
    "has no host's profile to link to",
  ),
  field(
    "book",
    "To the times",
    "Links",
    "link",
    "Jumps to the open times and the form",
  ),
  field("url", "The session's page", "Links", "link"),
];

/** An answer's fields (PRD 159, part A), in the pickers' order. */
export const answerFields: readonly DataField[] = [
  field("question", "Question", "Answer"),
  field(
    "shortAnswer",
    "Short answer",
    "Answer",
    "text",
    "The 40 to 60 word direct answer",
  ),
  field("slug", "Slug", "Answer"),
  field("readingTime", "Reading time", "Answer", "text", "3 min read"),
  field("updatedAt", "Updated", "Answer", "text", "14 Jan 2027"),
  field("publishedAt", "Published", "Answer", "text", "14 Jan 2027"),
  field(
    "topics",
    "Topics",
    "Topics",
    "text",
    "Joined with commas",
    "has no topics",
  ),
  field("topic", "First topic", "Topics", "text", undefined, "has no topics"),
  field(
    "author",
    "Author's name",
    "Author",
    "text",
    undefined,
    "has no author",
  ),
  field(
    "authorRole",
    "Author's role",
    "Author",
    "text",
    undefined,
    "has no role for its author",
  ),
  field(
    "authorBio",
    "Author's bio",
    "Author",
    "text",
    undefined,
    "has no bio for its author",
  ),
  {
    ...field(
      "authorPhoto",
      "Author's photo",
      "Author",
      "image",
      undefined,
      "has no photo of its author",
    ),
    alt: "author",
  },
  field("nextStepLabel", "Next step button", "Next step"),
  field(
    "nextStepText",
    "Next step text",
    "Next step",
    "text",
    undefined,
    "has no next step text",
  ),
  field("url", "The answer's page", "Links", "link"),
  field(
    "topicUrl",
    "First topic's page",
    "Links",
    "link",
    undefined,
    "has no topics",
  ),
  field(
    "authorUrl",
    "Author's page",
    "Links",
    "link",
    undefined,
    "has no author",
  ),
  field("nextStepUrl", "Next step link", "Links", "link"),
];

/** A glossary term's fields (PRD 159, part A), in the pickers' order. */
export const termFields: readonly DataField[] = [
  field("name", "Name", "Term"),
  field(
    "shortDefinition",
    "Short definition",
    "Term",
    "text",
    "The 15 to 45 word direct definition",
  ),
  field(
    "aliases",
    "Also called",
    "Term",
    "text",
    "Joined with commas",
    "has no aliases",
  ),
  field("slug", "Slug", "Term"),
  field("updatedAt", "Updated", "Term", "text", "14 Jan 2027"),
  field("publishedAt", "Published", "Term", "text", "14 Jan 2027"),
  field(
    "topics",
    "Topics",
    "Topics",
    "text",
    "Joined with commas",
    "has no topics",
  ),
  field("topic", "First topic", "Topics", "text", undefined, "has no topics"),
  field(
    "author",
    "Author's name",
    "Author",
    "text",
    undefined,
    "has no author",
  ),
  field(
    "authorRole",
    "Author's role",
    "Author",
    "text",
    undefined,
    "has no role for its author",
  ),
  field(
    "authorBio",
    "Author's bio",
    "Author",
    "text",
    undefined,
    "has no bio for its author",
  ),
  {
    ...field(
      "authorPhoto",
      "Author's photo",
      "Author",
      "image",
      undefined,
      "has no photo of its author",
    ),
    alt: "author",
  },
  field("nextStepLabel", "Next step button", "Next step"),
  field(
    "nextStepText",
    "Next step text",
    "Next step",
    "text",
    undefined,
    "has no next step text",
  ),
  field("url", "The term's page", "Links", "link"),
  field(
    "topicUrl",
    "First topic's page",
    "Links",
    "link",
    undefined,
    "has no topics",
  ),
  field(
    "authorUrl",
    "Author's page",
    "Links",
    "link",
    undefined,
    "has no author",
  ),
  field("nextStepUrl", "Next step link", "Links", "link"),
];

export const dataSources: Record<
  DataSourceId,
  {
    label: string;
    fields: readonly DataField[];
    /** One of them, in a sentence: "an event". */
    item: string;
  }
> = {
  event: { label: "Event", fields: eventFields, item: "an event" },
  product: { label: "Product", fields: productFields, item: "a product" },
  category: { label: "Category", fields: categoryFields, item: "a category" },
  post: { label: "Post", fields: postFields, item: "a post" },
  author: { label: "Author", fields: authorFields, item: "an author" },
  course: { label: "Course", fields: courseFields, item: "a course" },
  booking: {
    label: "Booking type",
    fields: bookingFields,
    item: "a booking type",
  },
  answer: { label: "Answer", fields: answerFields, item: "an answer" },
  term: { label: "Glossary term", fields: termFields, item: "a glossary term" },
};

/** The token a field is written as: `{event.title}`. */
export const fieldToken = (source: DataSourceId, key: string) =>
  `{${source}.${key}}`;

const tokenPattern = new RegExp(
  String.raw`\{(${dataSourceIds.join("|")})\.([A-Za-z][A-Za-z0-9]*)\}`,
  "g",
);

/** Whether some words may hold a field: a source's name after a brace. */
const mayHoldField = (text: string) =>
  dataSourceIds.some((source) => text.includes(`{${source}.`));

const fieldsByToken = new Map(
  dataSourceIds.flatMap((source) =>
    dataSources[source].fields.map((item) => [`${source}.${item.key}`, item]),
  ),
);

export const dataField = (source: string, key: string) =>
  fieldsByToken.get(`${source}.${key}`);

/** Other words a field is found by, when typing one or mistyping it. */
const fieldAliases: Record<string, readonly string[]> = {
  title: ["name", "heading"],
  summary: ["subtitle", "tagline", "intro"],
  description: ["about", "body", "details"],
  starts: ["start", "time", "begins"],
  ends: ["end", "finish"],
  where: ["location", "place"],
  venue: ["location", "place"],
  price: ["cost", "fee", "tickets"],
  placesLeft: ["spots", "seats", "remaining"],
  host: ["speaker", "organiser", "organizer"],
  cover: ["image", "photo", "picture"],
  register: ["signup", "rsvp", "book"],
  action: ["button", "cta"],
  url: ["link", "page"],
  // A product's and a category's (PRD 156).
  image: ["photo", "picture", "cover"],
  compareAt: ["was", "rrp", "original"],
  saving: ["save", "discount", "off"],
  onSale: ["sale", "offer"],
  stock: ["inventory", "left", "available"],
  reviewCount: ["reviews"],
  addToCart: ["cart", "basket", "add"],
  buyNow: ["checkout", "purchase", "order"],
  count: ["products", "number", "total"],
  // A post's and its author's (PRD 156, part B).
  excerpt: ["summary", "intro", "description"],
  authors: ["byline", "writers"],
  access: ["free"],
  readingTime: ["read", "minutes", "length"],
  topics: ["tags", "categories"],
  topic: ["tag", "category"],
  topicUrl: ["archive"],
  name: ["author", "writer"],
  role: ["job", "position", "line"],
  bio: ["about", "description"],
  photo: ["image", "picture", "avatar", "headshot"],
  // A course's (PRD 156, part C1).
  lessons: ["syllabus", "outline", "curriculum"],
  length: ["duration", "hours", "minutes", "long"],
  instructor: ["teacher", "tutor", "author"],
  enrol: ["enroll", "join", "start"],
  // A booking type's (PRD 156, part D).
  meeting: ["location", "where", "call", "video"],
  book: ["times", "slots", "schedule"],
};
export const fieldKeywords = (item: DataField): readonly string[] =>
  fieldAliases[item.key] ?? [];

/** How many letters to add, drop or change to turn one word into another. */
function editDistance(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(
        (row[j] ?? 0) + 1,
        (next[j - 1] ?? 0) + 1,
        (row[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    row = next;
  }
  return row[b.length] ?? 0;
}

/**
 * The field someone most likely meant by a key the source hasn't got: one
 * it's also called (`name` for Title), one that starts the same, or one a
 * typo or two away. Undefined when none is close.
 */
export function closestField(
  source: DataSourceId,
  key: string,
): DataField | undefined {
  const typed = key.toLowerCase();
  if (!typed) return undefined;
  const fields = dataSources[source].fields;
  const near = fields
    .map((item) => ({
      item,
      distance: editDistance(typed, item.key.toLowerCase()),
    }))
    .filter((entry) => entry.distance <= Math.min(2, typed.length - 1))
    .sort((a, b) => a.distance - b.distance)[0]?.item;
  return (
    fields.find((item) => fieldKeywords(item).includes(typed)) ??
    fields.find((item) => item.key.toLowerCase().startsWith(typed)) ??
    near
  );
}

export type FieldUse = {
  source: DataSourceId;
  key: string;
  token: string;
  /** Undefined when the source has no such field. */
  field: DataField | undefined;
};

/** Every field token in some words, in order, known or not. */
export function fieldTokensIn(text: string): FieldUse[] {
  if (!mayHoldField(text)) return [];
  return [...text.matchAll(tokenPattern)].map((match) => ({
    source: match[1] as DataSourceId,
    key: match[2] ?? "",
    token: match[0],
    field: dataField(match[1] ?? "", match[2] ?? ""),
  }));
}

/** The field a prop is bound to: its whole value is one token. */
export function boundField(value: unknown): FieldUse | undefined {
  if (typeof value !== "string") return undefined;
  const whole = value.trim();
  const [use] = fieldTokensIn(whole);
  return use?.token === whole ? use : undefined;
}

/**
 * What the button to the registration or tickets box says: Register, Join
 * the waitlist, Get tickets or Sold out, and nothing once none is open (a
 * cancelled or ended event, registration closed).
 */
export function eventActionWords(event: PublicEvent) {
  if (event.tickets)
    return event.status === "cancelled" || event.status === "ended"
      ? ""
      : event.tickets.soldOut
        ? "Sold out"
        : "Get tickets";
  if (!event.registration.open) return "";
  return event.placesLeft === 0 ? "Join the waitlist" : "Register";
}

function priceWords(event: PublicEvent) {
  const tickets = event.tickets;
  if (!tickets) return "Free";
  const { from, to, currency } = tickets;
  if (from === null || to === null) return "";
  if (from === to) return from === 0 ? "Free" : formatPrice(from, currency);
  if (from === 0) return `Free to ${formatPrice(to, currency)}`;
  return `From ${formatPrice(from, currency)}`;
}

const part = (
  at: string,
  timeZone: string,
  options: Intl.DateTimeFormatOptions,
) => eventFormat(timeZone, options).format(new Date(at));

/**
 * An event's value for a field, as words or an address: "" when the event
 * has none (no doors time, no cover), undefined when there's no such field.
 */
export function eventFieldValue(
  event: PublicEvent,
  key: string,
): string | undefined {
  const zone = event.timeZone;
  const host = event.hosts[0];
  switch (key) {
    case "title":
      return event.title;
    case "summary":
      return event.summary;
    case "description":
      return event.description;
    case "category":
      return event.category;
    case "tags":
      return event.tags.join(", ");
    case "format":
      return eventPlaceLabels[event.place];
    case "cancelled":
      return event.status === "cancelled" ? "Cancelled" : "";
    case "status":
      return event.status === "live"
        ? "On now"
        : event.status === "ended"
          ? "Ended"
          : "";
    case "soldOut":
      return event.full || event.tickets?.soldOut ? "Sold out" : "";
    case "repeats":
      return event.repeats ?? "";
    case "when":
      return eventWhenWords(event);
    case "date":
      return eventDay(event.startsAt, zone);
    case "weekday":
      return part(event.startsAt, zone, { weekday: "long" });
    case "day":
      return part(event.startsAt, zone, { day: "numeric" });
    case "month":
      return part(event.startsAt, zone, { month: "short" });
    case "year":
      return part(event.startsAt, zone, { year: "numeric" });
    case "starts":
      return eventClock(event.startsAt, zone);
    case "ends":
      return eventClock(event.endsAt, zone);
    case "timeZone":
      return eventZoneName(event.startsAt, zone);
    case "doors":
      return event.doorsOpenAt ? eventClock(event.doorsOpenAt, zone) : "";
    case "where":
      return event.place === "online" ? "Online" : event.where;
    case "venue":
      return event.venue?.name ?? "";
    case "address":
      return event.venue?.address ?? "";
    case "directions":
      return event.venue?.directions ?? "";
    case "accessibility":
      return event.venue?.accessibility ?? "";
    case "price":
      return priceWords(event);
    case "placesLeft":
      return event.placesLeft === null ? "" : String(event.placesLeft);
    case "going":
      return String(event.going);
    case "capacity":
      return event.capacity === null ? "" : String(event.capacity);
    case "refundPolicy":
      return event.refundPolicy;
    case "host":
      return host?.name ?? "";
    case "hostLine":
      return host?.line ?? "";
    case "hostPhoto":
      return host?.photo?.src ?? "";
    case "cover":
      return event.cover?.src ?? "";
    case "coverAlt":
      return event.cover?.alt ?? "";
    case "action":
      return eventActionWords(event);
    case "register":
      return "#register";
    case "url":
      return event.href;
    case "googleCalendar":
      return event.calendar.google;
    case "calendarFile":
      return event.calendar.ics;
    case "map":
      return event.venue?.mapUrl ?? "";
    case "replay":
      return event.replay?.href ?? "";
    default:
      return undefined;
  }
}

/**
 * An item's first lines: its search description, else the first paragraph
 * of its Markdown with words in it.
 */
function summaryWords(seoDescription: string, markdown: string) {
  if (seoDescription.trim()) return seoDescription.trim();
  for (const paragraph of markdown.split(/\n\s*\n/)) {
    const words = markdownText(paragraph);
    if (words) return words;
  }
  return "";
}

/** "In stock", "3 left" or "Sold out", across the options on sale. */
function stockWords(product: PublicProduct) {
  const offered = product.variants.filter((variant) => variant.available);
  const inStock = offered.filter((variant) => variant.inStock);
  if (!inStock.length) return "Sold out";
  if (inStock.some((variant) => variant.left === null))
    return shipsNothing(product) ? "" : "In stock";
  const left = inStock.reduce((sum, variant) => sum + (variant.left ?? 0), 0);
  return left > 0 ? `${left} left` : "Available to order";
}

/** Whether it can be bought from its page now: buying's on and some's left. */
function buyable(item: PageProduct) {
  if (item.checkout === false && !item.checkoutPreview) return false;
  return item.product.variants.some(
    (variant) => variant.available && variant.inStock,
  );
}

/** "or 3 monthly payments of £10 (£30 in all)": a payment plan, in words. */
const instalmentWords = (
  plan: InstalmentPlan,
  money: (amount: number) => string,
) =>
  `or ${plan.payments} monthly payments of ${money(plan.price)} (${money(instalmentTotal(plan))} in all)`;

/**
 * A product's value for a field, formatted as its page shows it: "" when
 * it has none (no sale, no second picture), undefined with no such field.
 */
export function productFieldValue(
  item: PageProduct,
  key: string,
): string | undefined {
  const { product, currency } = item;
  const summary = () => productSummary(product, product.variants);
  const money = (amount: number) => formatPrice(amount, currency);
  const reviews = item.reviews?.summary;
  const rated = reviews && reviews.count > 0 && reviews.average !== null;
  const category = product.categories[0];
  switch (key) {
    case "title":
      return product.title;
    case "summary":
      return summaryWords(product.seoDescription, product.description);
    case "description":
      return product.description;
    case "category":
      return category?.title ?? "";
    case "tags":
      return product.tags.join(", ");
    case "price": {
      const { price, maxPrice } = summary();
      if (price === null) return "";
      return maxPrice !== null ? `From ${money(price)}` : money(price);
    }
    case "compareAt": {
      const { compareAtPrice } = summary();
      return compareAtPrice === null ? "" : money(compareAtPrice);
    }
    case "saving": {
      const { price, compareAtPrice } = summary();
      return price === null || compareAtPrice === null
        ? ""
        : `Save ${money(compareAtPrice - price)}`;
    }
    case "onSale":
      return summary().compareAtPrice === null ? "" : "Sale";
    case "tax":
      return item.pricesIncludeTax === undefined
        ? ""
        : item.pricesIncludeTax
          ? "Tax included."
          : "Tax is added at checkout.";
    case "instalments":
      return product.instalments
        ? instalmentWords(product.instalments, money)
        : "";
    case "stock":
      return stockWords(product);
    case "soldOut":
      return summary().soldOut ? "Sold out" : "";
    case "rating":
      return rated
        ? `${ratingText(reviews.average ?? 0)} from ${reviewCountText(reviews.count)}`
        : "";
    case "stars":
      return rated ? ratingText(reviews.average ?? 0) : "";
    case "reviewCount":
      return rated ? reviewCountText(reviews.count) : "";
    case "image":
      return product.media[0]?.src ?? "";
    case "imageAlt":
      return product.media[0]?.alt ?? "";
    case "image2":
      return product.media[1]?.src ?? "";
    case "image2Alt":
      return product.media[1]?.alt ?? "";
    case "url":
      return productPath(product.slug);
    case "categoryUrl":
      return category ? categoryPath(category.slug) : "";
    case "buy":
    case "addToCart":
    case "buyNow":
      return buyable(item) ? productBuyLinks[key] : "";
    default:
      return undefined;
  }
}

/**
 * The links a product page's buttons act through: to the Buy box, and its
 * two buttons, which the Buy box (or Product details) on the page answers.
 */
export const productBuyLinks = {
  buy: "#buy",
  addToCart: "#add-to-cart",
  buyNow: "#buy-now",
} as const;

/** "1 product", "12 products". */
const productCount = (count: number) =>
  `${count.toLocaleString("en-GB")} ${count === 1 ? "product" : "products"}`;

/**
 * A category's value for a field: /shop, which has none, is called Shop
 * and has nothing else to say.
 */
export function categoryFieldValue(
  item: PageCategory,
  key: string,
): string | undefined {
  const category = item.category ?? null;
  switch (key) {
    case "title":
      return category?.title ?? "Shop";
    case "description":
      return category?.description ?? "";
    case "count":
      return category ? productCount(category.count) : "";
    case "parent":
      return category?.parent?.title ?? "";
    case "image":
      return category?.image ?? "";
    case "url":
      return category ? categoryPath(category.slug) : shopPath;
    case "parentUrl":
      return category?.parent ? categoryPath(category.parent.slug) : "";
    default:
      return undefined;
  }
}

/** "A", "A and B", "A, B and C". */
const joinedNames = (names: readonly string[]) =>
  names.length > 1
    ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
    : (names[0] ?? "");

/**
 * A post's value for a field, as its page shows it. The excerpt is from
 * the part everyone reads: no field ever carries the paid part.
 */
export function postFieldValue(
  post: PublicPost,
  key: string,
): string | undefined {
  const topic = post.topics[0];
  switch (key) {
    case "title":
      return post.title;
    case "subtitle":
      return post.subtitle;
    case "excerpt":
      return summaryWords(post.seoDescription, post.body);
    case "authors":
      return joinedNames(post.authors.map((author) => author.name));
    case "paid":
      return post.paid ? "Paid" : "";
    case "access":
      return post.paid ? "Paid" : "Free";
    case "date":
      return postDay(post.publishedAt);
    case "readingTime":
      return postReadingTime(post);
    case "topics":
      return post.topics.map((each) => each.name).join(", ");
    case "topic":
      return topic?.name ?? "";
    case "cover":
      return post.cover?.src ?? "";
    case "coverAlt":
      return post.cover?.alt ?? "";
    case "url":
      return post.path ?? postPath(post.slug);
    case "topicUrl":
      // In the post's language: its address less the slug.
      return topic
        ? newsletterTopicPath(topic.slug, post.path?.replace(/\/[^/]*$/, ""))
        : "";
    default:
      return undefined;
  }
}

/** The post's first author's value for a field: "" with no author. */
export function authorFieldValue(
  item: PageAuthor,
  key: string,
): string | undefined {
  const { author } = item;
  switch (key) {
    case "name":
      return author?.name ?? "";
    case "role":
      return author?.role ?? "";
    case "bio":
      return author?.bio ?? "";
    case "photo":
      return author?.photoUrl ?? "";
    case "url":
      return author ? authorPath(author.slug) : "";
    default:
      return undefined;
  }
}

/**
 * The course page's anchor for its Enrol box: `{course.enrol}` and
 * `{course.buy}` jump there, and so does a sealed lesson's "Enrol".
 */
export const courseEnrolAnchor = "enrol";

/**
 * A course's value for a field, as its page shows it: "" when it has none
 * (no sale, no teacher), undefined with no such field. Only what its page
 * shows visitors: the published outline, never a lesson's content.
 */
export function courseFieldValue(
  item: PageCourse,
  key: string,
): string | undefined {
  const { course } = item;
  const words = courseWords(item.words);
  const { totals, access } = course;
  // Sold alone in the store (never a free course), as checkout charges it:
  // none while checkout is off, as the Enrol box then has no Buy.
  const sold = item.sale?.checkout || item.sale?.checkoutPreview;
  const sale = access.free || !sold ? null : (item.sale ?? null);
  const money = (amount: number) => formatPrice(amount, sale?.currency ?? "");
  const reduced =
    sale?.compareAtPrice != null && sale.compareAtPrice > sale.price
      ? sale.compareAtPrice
      : null;
  const teacher = course.teachers[0];
  const preview = () => courseLessons(course).find((lesson) => lesson.preview);
  switch (key) {
    case "title":
      return course.title;
    case "summary":
      return course.summary;
    case "about":
      return course.about;
    case "facts":
      return totals.lessons ? courseFacts(course, words).join(" · ") : "";
    case "lessons":
      return totals.lessons ? countWord(words, totals.lessons, "lesson") : "";
    case "modules":
      return totals.lessons ? countWord(words, totals.modules, "module") : "";
    case "length":
      return formatMinutes(totals.minutes);
    case "previews":
      return totals.previews ? previewWord(words, totals.previews) : "";
    case "access":
      return courseAccessSentence(access);
    case "certificate":
      return course.certificates ? "Certificate of completion" : "";
    case "price":
      if (access.free) return words.free;
      return sale ? money(sale.price) : access.email ? words.free : "";
    case "compareAt":
      return reduced === null ? "" : money(reduced);
    case "saving":
      return reduced === null || !sale
        ? ""
        : `Save ${money(reduced - sale.price)}`;
    case "instalments":
      return sale?.instalments ? instalmentWords(sale.instalments, money) : "";
    case "instructor":
      return teacher?.name ?? "";
    case "instructorRole":
      return teacher?.role ?? "";
    case "instructorBio":
      return teacher?.bio ?? "";
    case "instructorPhoto":
      return teacher?.photoUrl ?? "";
    case "teachers":
      return teacherNames(course);
    case "cover":
      return course.cover?.src ?? "";
    case "coverAlt":
      return course.cover?.alt ?? "";
    case "url":
      return coursePath(course.slug);
    case "enrol":
      return totals.lessons ? `#${courseEnrolAnchor}` : "";
    case "buy":
      return sale && totals.lessons ? `#${courseEnrolAnchor}` : "";
    case "preview":
      return preview()?.path ?? "";
    case "instructorUrl":
      return teacher ? authorPath(teacher.slug) : "";
    default:
      return undefined;
  }
}

/**
 * The link to a type's page's open times and form, which the Times block
 * on the page answers, as `{event.register}` jumps to Register.
 */
export const bookingTimesAnchor = "times";

/**
 * A booking type's value for a field, as its page shows it: "" when it
 * has none (no description, no host), undefined with no such field.
 */
export function bookingFieldValue(
  item: SiteBooking,
  key: string,
): string | undefined {
  const { type, host } = item;
  switch (key) {
    case "title":
      return type.title;
    case "description":
      return type.description;
    case "length":
      return bookingLengthWords(type.minutes);
    case "price":
      return type.price > 0 ? formatPrice(type.price, item.currency) : "Free";
    case "meeting":
      return item.meeting;
    case "host":
      return host?.name ?? "";
    case "hostPhoto":
      return host?.photo ?? "";
    case "hostUrl":
      return host?.href ?? "";
    case "book":
      return `#${bookingTimesAnchor}`;
    case "url":
      return bookTypePath(type.slug);
    default:
      return undefined;
  }
}

/**
 * An answer's value for a field (PRD 159, part A): "" when it has none
 * (no author, no topics), undefined with no such field. The body and
 * sources are never fields, so a locked answer stays sealed.
 */
export function answerFieldValue(
  item: SiteAnswer,
  key: string,
): string | undefined {
  const { answer } = item;
  const topic = answer.topics[0];
  const author = answer.author;
  switch (key) {
    case "question":
      return answer.question;
    case "shortAnswer":
      return answer.shortAnswer;
    case "slug":
      return answer.slug;
    case "readingTime":
      return `${answer.readingMinutes} min read`;
    case "updatedAt":
      return postDay(answer.updatedAt);
    case "publishedAt":
      return postDay(answer.publishedAt);
    case "topics":
      return answer.topics.map((each) => each.name).join(", ");
    case "topic":
      return topic?.name ?? "";
    case "author":
      return author?.name ?? "";
    case "authorRole":
      return author?.role ?? "";
    case "authorBio":
      return author ? shortTextPlain(author.bio, author.bioFormat) : "";
    case "authorPhoto":
      return author?.photoUrl ?? "";
    case "nextStepLabel":
      return answer.nextStep.label;
    case "nextStepText":
      return answer.nextStep.text;
    case "url":
      return item.path ?? answerPath(answer.slug);
    case "topicUrl":
      return topic ? topicPath(topic.slug) : "";
    case "authorUrl":
      return author ? authorPath(author.slug) : "";
    case "nextStepUrl":
      return answer.nextStep.href;
    default:
      return undefined;
  }
}

/**
 * A glossary term's value for a field (PRD 159, part A): "" when it has
 * none (no aliases, no author, no topics), undefined with no such field.
 */
export function termFieldValue(
  item: SiteTerm,
  key: string,
): string | undefined {
  const { term } = item;
  const topic = term.topics[0];
  const author = term.author;
  const language = item.language ?? null;
  switch (key) {
    case "name":
      return term.name;
    case "shortDefinition":
      return term.shortDefinition;
    case "aliases":
      return term.aliases.join(", ");
    case "slug":
      return term.slug;
    case "updatedAt":
      return postDay(term.updatedAt);
    case "publishedAt":
      return postDay(term.publishedAt);
    case "topics":
      return term.topics.map((each) => each.name).join(", ");
    case "topic":
      return topic?.name ?? "";
    case "author":
      return author?.name ?? "";
    case "authorRole":
      return author?.role ?? "";
    case "authorBio":
      return author ? shortTextPlain(author.bio, author.bioFormat) : "";
    case "authorPhoto":
      return author?.photoUrl ?? "";
    case "nextStepLabel":
      return term.nextStep.label;
    case "nextStepText":
      return term.nextStep.text;
    case "url":
      return glossarySiteTermPath(term.slug, language);
    case "topicUrl":
      return topic
        ? `${glossarySiteIndexPath(language)}?topic=${encodeURIComponent(topic.slug)}`
        : "";
    case "authorUrl":
      return author ? authorPath(author.slug) : "";
    case "nextStepUrl":
      return term.nextStep.href;
    default:
      return undefined;
  }
}

/**
 * The product fields its reviews fill: a page using one carries the
 * product's reviews, as a page with a Reviews block does.
 */
const productReviewFields = productFields
  .filter((item) => item.group === "Reviews")
  .map((item) => item.key);

/** Whether some content (a page's, as JSON or parsed) uses a review field. */
export function usesProductReviewFields(content: unknown) {
  const text =
    typeof content === "string" ? content : JSON.stringify(content ?? "");
  return productReviewFields.some((key) =>
    text.includes(fieldToken("product", key)),
  );
}

/**
 * A field's value on the page, or undefined when the page has nothing to
 * fill it from (no event here, or no such field): it then shows as typed.
 */
export function fieldValue(
  use: Pick<FieldUse, "source" | "key">,
  data: PageData | undefined,
): string | undefined {
  const item = data?.[use.source];
  if (!item) return undefined;
  // Every layer on the page reads the same item's fields, each render.
  let values = valuesOf.get(item);
  if (!values) {
    values = new Map();
    valuesOf.set(item, values);
  }
  if (!values.has(use.key))
    values.set(use.key, sourceValue(use.source, item, use.key));
  return values.get(use.key);
}

function sourceValue(
  source: DataSourceId,
  item: NonNullable<PageData[DataSourceId]>,
  key: string,
) {
  if (source === "product") return productFieldValue(item as PageProduct, key);
  if (source === "category")
    return categoryFieldValue(item as PageCategory, key);
  if (source === "post") return postFieldValue(item as PublicPost, key);
  if (source === "author") return authorFieldValue(item as PageAuthor, key);
  if (source === "course") return courseFieldValue(item as PageCourse, key);
  if (source === "booking") return bookingFieldValue(item as SiteBooking, key);
  if (source === "answer") return answerFieldValue(item as SiteAnswer, key);
  if (source === "term") return termFieldValue(item as SiteTerm, key);
  return eventFieldValue(item as PublicEvent, key);
}

const valuesOf = new WeakMap<object, Map<string, string | undefined>>();

/**
 * How the words around a field are read: plain text, inline Markdown (a
 * formatted Text), or whole Markdown (an Article).
 */
export type FieldWordsMode = "plain" | "inline" | "markdown";

/**
 * Words with their fields filled in from the page's data. A formatted field
 * (an event's description) keeps its Markdown only in whole Markdown, and is
 * its plain words elsewhere; other values are escaped in Markdown, so an
 * event called "*Launch*" doesn't turn italic. Fields the page can't fill
 * stay as typed, as unknown plan tokens do.
 */
export function resolveFieldTokens(
  text: string,
  data: PageData | undefined,
  mode: FieldWordsMode = "plain",
): string {
  if (!data || !mayHoldField(text)) return text;
  return text.replace(tokenPattern, (token, source: string, key: string) => {
    const known = dataField(source, key);
    const value = known
      ? fieldValue({ source: source as DataSourceId, key }, data)
      : undefined;
    if (value === undefined || !known) return token;
    if (known.kind === "rich") {
      if (mode === "markdown") return value;
      const words = markdownText(value);
      return mode === "inline" ? escapeInlineMarkdown(words) : words;
    }
    if (mode === "plain") return value;
    return mode === "inline"
      ? escapeInlineMarkdown(value)
      : escapeMarkdownWords(value);
  });
}

/**
 * A value set into whole Markdown as the words they are: no HTML, no
 * strike-through or table, no heading, quote or list where a line starts.
 */
const escapeMarkdownWords = (value: string) =>
  escapeInlineMarkdown(value)
    .replace(/[<>~|#]/g, "\\$&")
    .replace(/^(\s*)([-+])(?=\s)/gm, "$1\\$2")
    .replace(/^(\s*\d+)([.)])(?=\s)/gm, "$1\\$2");

/**
 * The fields in some words that the page's item leaves empty: a layer that
 * uses one isn't drawn on the site (a "Doors open {event.doors}" line on an
 * event with no doors time). Empty when the page has nothing to fill from.
 */
export function emptyFieldsIn(
  text: string,
  data: PageData | undefined,
): DataField[] {
  if (!data) return [];
  const empty: DataField[] = [];
  for (const use of fieldTokensIn(text)) {
    if (!use.field) continue;
    if (fieldValue(use, data) === "" && !empty.includes(use.field))
      empty.push(use.field);
  }
  return empty;
}

/**
 * "Hidden on the site: this event has no doors time.", from the empty
 * fields, or what a block says the item lacks ("has no hosts"). The item
 * is the fields' source's ("this product"), else `source`'s.
 */
export function hiddenNote(
  lacks: readonly (DataField | string)[],
  source: DataSourceId = "event",
) {
  const field = lacks.find((item) => typeof item !== "string");
  const of = (field && sourceOfField.get(field)) ?? source;
  const said = lacks.map((item) =>
    typeof item === "string"
      ? item
      : (item.empty ?? `has no ${item.label.toLowerCase()}`),
  );
  const unique = [...new Set(said)];
  const list =
    unique.length > 1
      ? `${unique.slice(0, -1).join(", ")} or ${unique.at(-1)}`
      : (unique[0] ?? "");
  return `Hidden on the site: this ${dataSources[of].label.toLowerCase()} ${list}.`;
}

const sourceOfField = new Map(
  dataSourceIds.flatMap((source) =>
    dataSources[source].fields.map((item) => [item, source] as const),
  ),
);
