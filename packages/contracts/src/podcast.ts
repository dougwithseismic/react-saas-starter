import { z } from "zod";
import { mediaIdPattern } from "./media.js";

/*
 * Podcasts (PRD 122, part A). An episode is a newsletter post with an audio
 * file from the media library, so it has the archive, the paywall and the
 * email already. Free episodes go in the public feed, with the tags Apple
 * Podcasts and Spotify read; each signed-in member gets a private feed of
 * their own, signed like the community's calendar feed, which carries the
 * paid episodes their plan opens and can be reset. Kept free of
 * newsletter.ts, which imports this file.
 */

export const podcastLimits = {
  title: 200,
  description: 4000,
  author: 200,
  ownerName: 200,
  copyright: 200,
  /** An episode's length, in seconds: a day. */
  duration: 24 * 60 * 60,
  episodeNumber: 100_000,
  season: 1000,
  /** Apple's smallest and largest artwork, square, in pixels. */
  artworkMin: 1400,
  artworkMax: 3000,
  /** Episodes a feed carries, newest first. */
  feedEpisodes: 1000,
} as const;

/* Episodes -------------------------------------------------------------- */

/** Apple's episode types: a full episode, a trailer or a bonus. */
export const episodeTypes = ["full", "trailer", "bonus"] as const;
export type EpisodeType = (typeof episodeTypes)[number];
export const episodeTypeLabels: Record<EpisodeType, string> = {
  full: "Full episode",
  trailer: "Trailer",
  bonus: "Bonus",
};

/**
 * What makes a post an episode: its audio (a library file of kind audio),
 * its length, Apple's numbering and type, and who hears it. A paid episode
 * opens to readers who pass the post's lock (its paywall break's rule),
 * and only private feeds whose member passes it carry it.
 */
export const episodeSchema = z.strictObject({
  audioId: z
    .string()
    .regex(mediaIdPattern, "Choose an audio file from the library"),
  /** Seconds, read from the file when it's chosen. */
  duration: z
    .number()
    .int()
    .min(1, "Give the episode's length")
    .max(podcastLimits.duration),
  number: z
    .number()
    .int()
    .min(1)
    .max(podcastLimits.episodeNumber)
    .nullable()
    .default(null),
  season: z
    .number()
    .int()
    .min(1)
    .max(podcastLimits.season)
    .nullable()
    .default(null),
  type: z.enum(episodeTypes).default("full"),
  explicit: z.boolean().default(false),
  /** Only readers who pass the post's lock hear it. */
  paid: z.boolean().default(false),
});
export type Episode = z.infer<typeof episodeSchema>;

/** Whether a stored episode is a paid one, without trusting its shape. */
export const isPaidEpisode = (value: unknown): boolean =>
  typeof value === "object" &&
  value !== null &&
  (value as { paid?: unknown }).paid === true;

/**
 * An episode's length as a person reads it: "45 min", "1 h 5 min". Under a
 * minute it's in seconds ("4 sec"), so a short clip doesn't read "1 min".
 */
export function episodeLength(seconds: number) {
  const whole = Math.round(seconds);
  if (whole < 60) return `${Math.max(1, whole)} sec`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

/** A player's clock: "4:05", "1:02:09". */
export function playerTime(seconds: number) {
  const whole = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = String(whole % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** An episode as a post's page shows it. */
export const siteEpisodeSchema = z.object({
  duration: z.number().int(),
  number: z.number().int().nullable(),
  season: z.number().int().nullable(),
  type: z.enum(episodeTypes),
  explicit: z.boolean(),
  paid: z.boolean(),
  /**
   * The audio for this reader: its address and type. Null while the post's
   * lock keeps it shut (the page shows the paywall instead).
   */
  audio: z.object({ src: z.string(), mime: z.string() }).nullable(),
});
export type SiteEpisode = z.infer<typeof siteEpisodeSchema>;

/* Addresses ------------------------------------------------------------- */

/**
 * Outside /api, so podcast apps find them at the site's address; Caddy
 * sends them to the server. A private feed's token (`<nonce>.<signature>`)
 * is its whole secret, and the request log leaves it out.
 */
export const podcastFeedPath = "/newsletter/podcast.xml";
export const podcastPrefix = "/newsletter/podcast";
/** The audio types an episode can be, and the type its feed names. */
export const podcastAudio = {
  "audio/mpeg": { extension: "mp3", enclosure: "audio/mpeg" },
  "audio/mp4": { extension: "m4a", enclosure: "audio/x-m4a" },
} as const;
export type PodcastAudioMime = keyof typeof podcastAudio;
export const isPodcastAudio = (mime: string): mime is PodcastAudioMime =>
  mime in podcastAudio;
/** A free episode's audio, or a paid one's for a signed-in reader who passes. */
export const episodeAudioPath = (postId: string, extension: string) =>
  `${podcastPrefix}/audio/${postId}.${extension}`;
export const privateFeedPath = (token: string) =>
  `${podcastPrefix}/${token}.xml`;
/** A paid episode's audio in a private feed: the token opens it. */
export const privateAudioPath = (
  token: string,
  postId: string,
  extension: string,
) => `${podcastPrefix}/${token}/${postId}.${extension}`;
/** The show's artwork as Apple takes it: a square JPEG. */
export const podcastArtworkPath = (id: string, revision: string) =>
  `${podcastPrefix}/artwork/${id}-${revision}.jpg`;

/** Links that open a feed in the common podcast apps. */
export function podcastAppLinks(feedUrl: string) {
  const bare = feedUrl.replace(/^https?:\/\//, "");
  return [
    { app: "Apple Podcasts", href: `podcast://${bare}` },
    {
      app: "Overcast",
      href: `overcast://x-callback-url/add?url=${encodeURIComponent(feedUrl)}`,
    },
    { app: "Pocket Casts", href: `pktc://subscribe/${bare}` },
  ];
}

/* The show -------------------------------------------------------------- */

/** Apple Podcasts' categories and their subcategories, as Apple names them. */
export const podcastCategories: Record<string, readonly string[]> = {
  Arts: [
    "Books",
    "Design",
    "Fashion & Beauty",
    "Food",
    "Performing Arts",
    "Visual Arts",
  ],
  Business: [
    "Careers",
    "Entrepreneurship",
    "Investing",
    "Management",
    "Marketing",
    "Non-Profit",
  ],
  Comedy: ["Comedy Interviews", "Improv", "Stand-Up"],
  Education: ["Courses", "How To", "Language Learning", "Self-Improvement"],
  Fiction: ["Comedy Fiction", "Drama", "Science Fiction"],
  Government: [],
  History: [],
  "Health & Fitness": [
    "Alternative Health",
    "Fitness",
    "Medicine",
    "Mental Health",
    "Nutrition",
    "Sexuality",
  ],
  "Kids & Family": [
    "Education for Kids",
    "Parenting",
    "Pets & Animals",
    "Stories for Kids",
  ],
  Leisure: [
    "Animation & Manga",
    "Automotive",
    "Aviation",
    "Crafts",
    "Games",
    "Hobbies",
    "Home & Garden",
    "Video Games",
  ],
  Music: ["Music Commentary", "Music History", "Music Interviews"],
  News: [
    "Business News",
    "Daily News",
    "Entertainment News",
    "News Commentary",
    "Politics",
    "Sports News",
    "Tech News",
  ],
  "Religion & Spirituality": [
    "Buddhism",
    "Christianity",
    "Hinduism",
    "Islam",
    "Judaism",
    "Religion",
    "Spirituality",
  ],
  Science: [
    "Astronomy",
    "Chemistry",
    "Earth Sciences",
    "Life Sciences",
    "Mathematics",
    "Natural Sciences",
    "Nature",
    "Physics",
    "Social Sciences",
  ],
  "Society & Culture": [
    "Documentary",
    "Personal Journals",
    "Philosophy",
    "Places & Travel",
    "Relationships",
  ],
  Sports: [
    "Baseball",
    "Basketball",
    "Cricket",
    "Fantasy Sports",
    "Football",
    "Golf",
    "Hockey",
    "Rugby",
    "Running",
    "Soccer",
    "Swimming",
    "Tennis",
    "Volleyball",
    "Wilderness",
    "Wrestling",
  ],
  Technology: [],
  "True Crime": [],
  "TV & Film": [
    "After Shows",
    "Film History",
    "Film Interviews",
    "Film Reviews",
    "TV Reviews",
  ],
};

export const podcastShowTypes = ["episodic", "serial"] as const;
export type PodcastShowType = (typeof podcastShowTypes)[number];
export const podcastShowTypeLabels: Record<PodcastShowType, string> = {
  episodic: "Episodic: newest first",
  serial: "Serial: in order, from the first",
};

const httpsOrBlank = z
  .string()
  .trim()
  .max(500)
  .refine(
    (value) => !value || /^https:\/\/[^\s]+$/.test(value),
    "Use an https address",
  );

/**
 * The show, as both feeds describe it. A blank title uses the site's
 * name. Apple refuses a show without a description, artwork or category;
 * Spotify sends its check to the owner's email.
 */
export const podcastShowSchema = z
  .strictObject({
    title: z.string().trim().max(podcastLimits.title).default(""),
    description: z.string().trim().max(podcastLimits.description).default(""),
    author: z.string().trim().max(podcastLimits.author).default(""),
    /** A library image, at least 1400 pixels on its shorter side. */
    artworkId: z.string().regex(mediaIdPattern).nullable().default(null),
    category: z.string().max(60).default(""),
    subcategory: z.string().max(60).default(""),
    explicit: z.boolean().default(false),
    language: z
      .string()
      .regex(/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/, "Use a language code like en")
      .default("en"),
    type: z.enum(podcastShowTypes).default("episodic"),
    ownerName: z.string().trim().max(podcastLimits.ownerName).default(""),
    ownerEmail: z.union([z.literal(""), z.email().max(200)]).default(""),
    copyright: z.string().trim().max(podcastLimits.copyright).default(""),
    /** The show's pages once it's listed, for visitors' Listen on links. */
    appleUrl: httpsOrBlank.default(""),
    spotifyUrl: httpsOrBlank.default(""),
  })
  .superRefine((show, ctx) => {
    if (show.category && !(show.category in podcastCategories))
      ctx.addIssue({
        code: "custom",
        path: ["category"],
        message: "Choose one of Apple's categories",
      });
    if (
      show.subcategory &&
      !podcastCategories[show.category]?.includes(show.subcategory)
    )
      ctx.addIssue({
        code: "custom",
        path: ["subcategory"],
        message: `Choose a subcategory of ${show.category || "the category"}`,
      });
  });
export type PodcastShow = z.infer<typeof podcastShowSchema>;
export const emptyPodcastShow: PodcastShow = podcastShowSchema.parse({});

/** One thing Apple or Spotify needs, met or not. */
export const podcastCheckSchema = z.object({
  id: z.enum(["description", "artwork", "category", "episode", "owner"]),
  label: z.string(),
  ok: z.boolean(),
  detail: z.string(),
  /** Apple refuses the feed without it; the rest are recommended. */
  required: z.boolean(),
});
export type PodcastCheck = z.infer<typeof podcastCheckSchema>;

/** What a show still needs before Apple and Spotify take it. */
export function podcastChecks(
  show: PodcastShow,
  {
    artwork,
    freeEpisodes,
  }: {
    artwork: { width: number | null; height: number | null } | null;
    freeEpisodes: number;
  },
): PodcastCheck[] {
  const side = artwork ? Math.min(artwork.width ?? 0, artwork.height ?? 0) : 0;
  return [
    {
      id: "description",
      label: "Description",
      ok: !!show.description,
      detail: show.description
        ? "Apple and Spotify show it on the show's page."
        : "Describe the show: Apple refuses a feed without one.",
      required: true,
    },
    {
      id: "artwork",
      label: "Artwork",
      ok: !!artwork && side >= podcastLimits.artworkMin,
      detail: !artwork
        ? `Choose a square image of at least ${podcastLimits.artworkMin} × ${podcastLimits.artworkMin} pixels.`
        : side < podcastLimits.artworkMin
          ? `It's ${artwork.width} × ${artwork.height}: Apple needs at least ${podcastLimits.artworkMin} pixels on each side.`
          : `Sent as a square JPEG of up to ${podcastLimits.artworkMax} pixels, cropped around its focal point.`,
      required: true,
    },
    {
      id: "category",
      label: "Category",
      ok: !!show.category,
      detail: show.category
        ? [show.category, show.subcategory].filter(Boolean).join(" › ")
        : "Choose one of Apple's categories.",
      required: true,
    },
    {
      id: "episode",
      label: "A free episode",
      ok: freeEpisodes > 0,
      detail: freeEpisodes
        ? `${freeEpisodes} free ${freeEpisodes === 1 ? "episode is" : "episodes are"} in the public feed.`
        : "Publish a free episode: the public feed needs at least one.",
      required: true,
    },
    {
      id: "owner",
      label: "Owner's email",
      ok: !!show.ownerEmail,
      detail: show.ownerEmail
        ? "Spotify sends its check to it. It's in the feed, so anyone can read it."
        : "Add one before submitting to Spotify: it sends a code there to prove the show is yours.",
      required: false,
    },
  ];
}

/** Admin → Newsletter → Podcast. */
export const podcastAdminSchema = z.object({
  show: podcastShowSchema,
  /** The title the feeds use: the show's, or the site's name. */
  title: z.string(),
  feedUrl: z.string(),
  artwork: z
    .object({
      id: z.string(),
      filename: z.string(),
      thumb: z.string(),
      width: z.number().nullable(),
      height: z.number().nullable(),
      /** The square JPEG the feeds point at. */
      url: z.string(),
    })
    .nullable(),
  checks: z.array(podcastCheckSchema),
  /** Every required check passes: Apple would take the feed. */
  ready: z.boolean(),
  episodes: z.object({
    free: z.number().int(),
    paid: z.number().int(),
  }),
  /** Members with a private feed address. A count, never who. */
  privateFeeds: z.number().int(),
  updatedAt: z.string().nullable(),
});
export type PodcastAdmin = z.infer<typeof podcastAdminSchema>;

/** What a visitor's "Listen in your podcast app" shows before signing in. */
export const podcastPublicSchema = z.object({
  title: z.string(),
  feedUrl: z.string(),
  appleUrl: z.string(),
  spotifyUrl: z.string(),
  /** Paid episodes are published: a private feed would carry more. */
  paidEpisodes: z.boolean(),
});
export type PodcastPublic = z.infer<typeof podcastPublicSchema>;

export const podcastFeedInputSchema = z.strictObject({
  /** A new address; the old one stops working. */
  reset: z.boolean().default(false),
});
export const podcastPrivateFeedSchema = z.object({ url: z.string() });
export type PodcastPrivateFeed = z.infer<typeof podcastPrivateFeedSchema>;
