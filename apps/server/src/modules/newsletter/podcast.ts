/*
 * Podcasts (PRD 122, part A). An episode is a newsletter post with an
 * audio file from the media library (`newsletter_posts.episode`), so the
 * archive, the paywall and the email come with it. This file is the show
 * (Admin → Newsletter → Podcast), the public feed of free episodes, each
 * member's private feed and the checks on who may hear an episode's audio.
 * The routes are in podcast-routes.ts.
 *
 * Audio is never served at /media (media.open refuses it): only here, per
 * request, so a cancelled member's private feed loses its paid episodes
 * and their enclosure addresses stop playing.
 */
import { randomBytes } from "node:crypto";
import {
  type AccessViewer,
  absoluteUrl,
  emptyPodcastShow,
  episodeAudioPath,
  isReadOnly,
  mediaLimits,
  newsletterPageSlugs,
  newsletterPath,
  type PodcastAdmin,
  type PodcastAudioMime,
  type PodcastPublic,
  type PodcastShow,
  type PostAccess,
  paidEpisode,
  passes,
  plainEmailMarkdown,
  plainText,
  podcastArtworkPath,
  podcastAudio,
  podcastChecks,
  podcastFeedPath,
  podcastLimits,
  podcastShowSchema,
  postAccessSchema,
  postPath,
  privateAudioPath,
  privateFeedPath,
} from "@repo/contracts";
import {
  and,
  count,
  type Database,
  desc,
  eq,
  isNotNull,
  ne,
  type SQL,
  schema,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import sharp from "sharp";
import { signatureMatches, signatureOf } from "../community/signature.js";
import { escapeXml as xml } from "../feeds/build.js";
import { queuedImageWork } from "../media/images.js";
import type { Media } from "../media/service.js";
import { sniff } from "../media/sniff.js";
import type { Viewers } from "../paywalls/access.js";
import {
  audioFiles,
  episodeOf,
  type NewsletterPosts,
  type PostRow,
  refused,
} from "./service.js";

const {
  newsletterPosts: posts,
  newsletterPodcast: podcastTable,
  newsletterPodcastFeeds: feeds,
  mediaAssets,
  user: users,
} = schema;

const showId = "podcast";

/** The post's columns a feed reads: not its paid part or email fields. */
const feedColumns = {
  id: posts.id,
  slug: posts.slug,
  title: posts.title,
  subtitle: posts.subtitle,
  body: posts.body,
  access: posts.access,
  episode: posts.episode,
  publishedAt: posts.publishedAt,
};
type FeedRow = Pick<PostRow, keyof typeof feedColumns>;

/** An episode as the feeds carry it: the post, its episode and its audio. */
export type FeedEpisode = {
  row: FeedRow;
  episode: NonNullable<ReturnType<typeof episodeOf>>;
  audio: { mime: PodcastAudioMime; bytes: number };
  /** Only readers past the post's lock (`access`) hear it. */
  paid: boolean;
  access: PostAccess | null;
};

/** Whether a viewer hears an episode: a free one, or a paid one they pass. */
const opens = (
  { paid, access }: Pick<FeedEpisode, "paid" | "access">,
  viewer: AccessViewer,
) => !paid || (!!access && passes(access.rule, viewer));

/** An episode's notes: its subtitle and the words above any break, as plain text. */
export function episodeNotes(row: Pick<PostRow, "subtitle" | "body">) {
  const text = [row.subtitle, plainText(plainEmailMarkdown(row.body))]
    .map((part) => part.trim())
    .filter(Boolean)
    .join("\n\n");
  return text.length > podcastLimits.description
    ? `${text.slice(0, podcastLimits.description - 1).trimEnd()}…`
    : text;
}

/**
 * RSS 2.0 with Apple's iTunes tags, which Spotify and the other apps read
 * too. `audioUrl` says where each episode's file is for this feed: the
 * public address, or a private feed's own for a paid one. A private feed
 * (`self` is its address) is blocked from directories.
 */
export function podcastFeed({
  show,
  title,
  origin,
  self,
  artworkUrl,
  episodes,
  audioUrl,
  blocked = false,
  now = new Date(),
}: {
  show: PodcastShow;
  title: string;
  origin: string;
  self: string;
  artworkUrl: string | null;
  episodes: FeedEpisode[];
  audioUrl: (episode: FeedEpisode) => string;
  blocked?: boolean;
  now?: Date;
}) {
  const link = absoluteUrl(origin, newsletterPath);
  const author = show.author || title;
  const items = episodes.map((each) => {
    const { row, episode, audio } = each;
    const url = absoluteUrl(origin, postPath(row.slug));
    const notes = episodeNotes(row);
    return [
      "    <item>",
      `      <title>${xml(row.title)}</title>`,
      `      <link>${xml(url)}</link>`,
      `      <guid isPermaLink="false">${xml(row.id)}</guid>`,
      ...(row.publishedAt
        ? [`      <pubDate>${row.publishedAt.toUTCString()}</pubDate>`]
        : []),
      ...(notes ? [`      <description>${xml(notes)}</description>`] : []),
      `      <enclosure url="${xml(audioUrl(each))}" length="${audio.bytes}" type="${podcastAudio[audio.mime].enclosure}"/>`,
      `      <itunes:duration>${episode.duration}</itunes:duration>`,
      `      <itunes:episodeType>${episode.type}</itunes:episodeType>`,
      ...(episode.season
        ? [`      <itunes:season>${episode.season}</itunes:season>`]
        : []),
      ...(episode.number
        ? [`      <itunes:episode>${episode.number}</itunes:episode>`]
        : []),
      `      <itunes:explicit>${episode.explicit}</itunes:explicit>`,
      "    </item>",
    ].join("\n");
  });
  const newest = episodes[0]?.row.publishedAt ?? now;
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:atom="http://www.w3.org/2005/Atom">',
    "  <channel>",
    `    <title>${xml(title)}</title>`,
    `    <link>${xml(link)}</link>`,
    `    <atom:link href="${xml(self)}" rel="self" type="application/rss+xml"/>`,
    `    <language>${xml(show.language)}</language>`,
    `    <description>${xml(show.description || title)}</description>`,
    ...(show.copyright
      ? [`    <copyright>${xml(show.copyright)}</copyright>`]
      : []),
    `    <itunes:author>${xml(author)}</itunes:author>`,
    ...(show.ownerEmail
      ? [
          "    <itunes:owner>",
          `      <itunes:name>${xml(show.ownerName || author)}</itunes:name>`,
          `      <itunes:email>${xml(show.ownerEmail)}</itunes:email>`,
          "    </itunes:owner>",
        ]
      : []),
    ...(artworkUrl
      ? [
          `    <itunes:image href="${xml(artworkUrl)}"/>`,
          "    <image>",
          `      <url>${xml(artworkUrl)}</url>`,
          `      <title>${xml(title)}</title>`,
          `      <link>${xml(link)}</link>`,
          "    </image>",
        ]
      : []),
    ...(show.category
      ? show.subcategory
        ? [
            `    <itunes:category text="${xml(show.category)}">`,
            `      <itunes:category text="${xml(show.subcategory)}"/>`,
            "    </itunes:category>",
          ]
        : [`    <itunes:category text="${xml(show.category)}"/>`]
      : []),
    `    <itunes:explicit>${show.explicit}</itunes:explicit>`,
    `    <itunes:type>${show.type}</itunes:type>`,
    ...(blocked ? ["    <itunes:block>Yes</itunes:block>"] : []),
    `    <lastBuildDate>${newest.toUTCString()}</lastBuildDate>`,
    ...items,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
}

/** A square crop around a focal point (0 to 1 on each axis). */
export function squareAround(
  width: number,
  height: number,
  focus: { x: number; y: number } | null,
) {
  const side = Math.min(width, height);
  const at = (size: number, point: number) =>
    Math.min(Math.max(Math.round(point * size - side / 2), 0), size - side);
  return {
    left: at(width, focus?.x ?? 0.5),
    top: at(height, focus?.y ?? 0.5),
    width: side,
    height: side,
  };
}

export type PodcastDeps = {
  posts: Pick<NewsletterPosts, "livePages">;
  media: Pick<Media, "get" | "original" | "read">;
  viewers: Pick<Viewers, "ofMember">;
  origin: string;
  /** The site's name, for a show without a title of its own. */
  siteName: () => Promise<string>;
  /** The server's secret, which signs private feed addresses. */
  secret: string;
  now?: () => Date;
};

/** How long artwork that didn't come out is answered 404 before it's tried again. */
const retryFailedArtwork = 10 * 60 * 1000;
/** The artwork types Apple takes, as `save` holds them: not SVG or GIF. */
const artworkTakes = (mime: string) =>
  mime !== "image/svg+xml" && mime !== "image/gif";

export function createPodcast(
  db: Database,
  {
    posts: newsletter,
    media,
    viewers,
    origin,
    siteName,
    secret,
    now = () => new Date(),
  }: PodcastDeps,
) {
  const feedMac = (userId: string, nonce: string) =>
    signatureOf(secret, "podcast-feed", userId, nonce);
  const tokenOf = (userId: string, nonce: string) =>
    `${nonce}.${feedMac(userId, nonce)}`;
  const url = (path: string) => absoluteUrl(origin, path);
  // The current artwork's square JPEG, made once per revision (once, too,
  // for the apps that ask together when it changes). One that didn't come
  // out is tried again only after `retryFailedArtwork`, not on every request.
  let square: {
    key: string;
    image: Promise<Uint8Array<ArrayBuffer> | null>;
    failedAt?: number;
  } | null = null;

  async function saved() {
    const [row] = await db
      .select()
      .from(podcastTable)
      .where(eq(podcastTable.id, showId));
    const parsed = podcastShowSchema.safeParse(row?.show ?? {});
    return {
      show: parsed.success ? parsed.data : emptyPodcastShow,
      updatedAt: row?.updatedAt ?? null,
    };
  }

  /** The show's artwork, when it's a library image. */
  async function artworkOf(show: PodcastShow) {
    if (!show.artworkId) return null;
    const [row] = await db
      .select({
        id: mediaAssets.id,
        kind: mediaAssets.kind,
        mime: mediaAssets.mime,
        filename: mediaAssets.filename,
        width: mediaAssets.width,
        height: mediaAssets.height,
        focus: mediaAssets.focus,
        revision: mediaAssets.revision,
      })
      .from(mediaAssets)
      .where(eq(mediaAssets.id, show.artworkId));
    return row?.kind === "image" ? row : null;
  }

  /** The show as saved, with the title and artwork both feeds give it. */
  async function current() {
    const { show, updatedAt } = await saved();
    const [title, artwork] = await Promise.all([
      show.title || siteName(),
      artworkOf(show),
    ]);
    return { show, updatedAt, title, artwork };
  }

  /** Whether the newsletter's post page is out: without it, no feed. */
  const live = async () =>
    (await newsletter.livePages()).has(newsletterPageSlugs.post);

  /**
   * Published web posts that are episodes (and match `where`), newest
   * first, with their audio.
   */
  async function episodes(where?: SQL): Promise<FeedEpisode[]> {
    const rows = await db
      .select(feedColumns)
      .from(posts)
      .where(
        and(
          eq(posts.status, "published"),
          ne(posts.delivery, "email"),
          isNotNull(posts.episode),
          where,
        ),
      )
      .orderBy(desc(posts.publishedAt))
      .limit(podcastLimits.feedEpisodes);
    const shaped = rows.flatMap((row) => {
      const episode = episodeOf(row);
      return episode ? [{ row, episode }] : [];
    });
    const audio = await audioFiles(
      db,
      shaped.map(({ episode }) => episode.audioId),
    );
    return shaped.flatMap(({ row, episode }) => {
      const file = audio.get(episode.audioId);
      if (!file) return [];
      const access = postAccessSchema.safeParse(row.access);
      return [
        {
          row,
          episode,
          audio: file,
          paid: paidEpisode(row),
          access: access.success ? access.data : null,
        },
      ];
    });
  }

  const publicAudioUrl = ({ row, audio }: FeedEpisode) =>
    url(episodeAudioPath(row.id, podcastAudio[audio.mime].extension));

  /** A feed of the show as it is now. */
  function feedOf(
    { show, title, artwork }: Awaited<ReturnType<typeof current>>,
    feed: Pick<
      Parameters<typeof podcastFeed>[0],
      "self" | "episodes" | "audioUrl" | "blocked"
    >,
  ) {
    return podcastFeed({
      show,
      title,
      origin,
      artworkUrl:
        artwork && url(podcastArtworkPath(artwork.id, artwork.revision)),
      now: now(),
      ...feed,
    });
  }

  /** Whose private feed a token is, checked against its signature. */
  async function owner(token: string) {
    const [nonce, given, extra] = token.split(".");
    if (!nonce || !given || extra !== undefined) return null;
    const [row] = await db
      .select({
        id: users.id,
        email: users.email,
        emailVerified: users.emailVerified,
        role: users.role,
        banned: users.banned,
      })
      .from(feeds)
      .innerJoin(users, eq(users.id, feeds.userId))
      .where(eq(feeds.token, nonce));
    if (!row || row.banned || isReadOnly(row.role)) return null;
    return signatureMatches(given, feedMac(row.id, nonce)) ? row : null;
  }

  /**
   * An episode's audio file, when its address names a published web
   * episode with that extension. `paid` says whether its listener must
   * pass the post's lock (`access`).
   */
  async function episodeAudio(postId: string, extension: string) {
    const [found] = await episodes(eq(posts.id, postId));
    if (!found || podcastAudio[found.audio.mime].extension !== extension)
      return null;
    const file = await media.original(found.episode.audioId).catch(() => null);
    if (!file) return null;
    return {
      key: file.key,
      mime: found.audio.mime,
      size: file.size,
      revision: file.row.revision,
      paid: found.paid,
      access: found.access,
    };
  }

  /**
   * The current artwork as a square JPEG of at most `artworkMax` pixels;
   * null when it can't be read, or when the library file was replaced since
   * the show was saved with one Apple doesn't take (a type or size `save`
   * refuses). Decoded once, in the media library's image queue, under its
   * pixel limit.
   */
  async function squareOf(
    artwork: Pick<
      NonNullable<Awaited<ReturnType<typeof artworkOf>>>,
      "id" | "focus"
    >,
  ) {
    const file = await media.original(artwork.id).catch(() => null);
    const stream = file ? await media.read(file.key) : null;
    if (!stream) return null;
    const source = new Uint8Array(await new Response(stream).arrayBuffer());
    const found = sniff(source);
    if (!found.ok || found.kind !== "image" || !artworkTakes(found.mime))
      return null;
    return queuedImageWork(async () => {
      // Turned upright as it's decoded (a phone photo's EXIF orientation),
      // so the crop is of the picture as people see it.
      const image = () =>
        sharp(source, {
          failOn: "none",
          limitInputPixels: mediaLimits.pixels,
          autoOrient: true,
          animated: false,
        });
      const { width, height } = (await image().metadata()).autoOrient;
      if (Math.min(width, height) < podcastLimits.artworkMin) return null;
      const crop = squareAround(width, height, artwork.focus ?? null);
      return new Uint8Array(
        await image()
          .extract(crop)
          .resize(Math.min(crop.width, podcastLimits.artworkMax))
          .flatten({ background: "#ffffff" })
          .toColorspace("srgb")
          .jpeg({ quality: 88, mozjpeg: true })
          .toBuffer(),
      );
    }).catch(() => null);
  }

  /** Admin → Newsletter → Podcast. */
  async function overview(): Promise<PodcastAdmin> {
    const [{ show, updatedAt, title, artwork }, all, [privateFeeds]] =
      await Promise.all([
        current(),
        episodes(),
        db.select({ value: count() }).from(feeds),
      ]);
    const asset = artwork
      ? await media.get(artwork.id).catch(() => null)
      : null;
    const free = all.filter((each) => !each.paid).length;
    const checks = podcastChecks(show, {
      artwork,
      freeEpisodes: free,
    });
    return {
      show,
      title,
      feedUrl: url(podcastFeedPath),
      artwork: artwork && {
        id: artwork.id,
        filename: artwork.filename,
        thumb: asset?.thumb ?? "",
        width: artwork.width,
        height: artwork.height,
        url: podcastArtworkPath(artwork.id, artwork.revision),
      },
      checks,
      ready: checks.every((check) => check.ok || !check.required),
      episodes: { free, paid: all.length - free },
      privateFeeds: privateFeeds?.value ?? 0,
      updatedAt: updatedAt?.toISOString() ?? null,
    };
  }

  return {
    /** The public feed: the free episodes. Null while the post page isn't out. */
    async publicFeed() {
      if (!(await live())) return null;
      const [show, all] = await Promise.all([current(), episodes()]);
      return feedOf(show, {
        self: url(podcastFeedPath),
        episodes: all.filter((each) => !each.paid),
        audioUrl: publicAudioUrl,
      });
    },

    /**
     * A member's private feed, by its address: the free episodes and the
     * paid ones their plan (or purchase, or subscription) opens now. Null
     * for an address that isn't one, was reset, or whose account can't.
     */
    async privateFeed(token: string) {
      const [person, out] = await Promise.all([owner(token), live()]);
      if (!person || !out) return null;
      const [show, all] = await Promise.all([current(), episodes()]);
      // Their plan is only looked up when there's a paid episode to open.
      const viewer = all.some((each) => each.paid)
        ? await viewers.ofMember(person)
        : null;
      return feedOf(show, {
        self: url(privateFeedPath(token)),
        episodes: viewer ? all.filter((each) => opens(each, viewer)) : all,
        // A free episode plays from its public address; a paid one from
        // this feed's, which checks its member again on every request.
        audioUrl: (each) =>
          each.paid
            ? url(
                privateAudioPath(
                  token,
                  each.row.id,
                  podcastAudio[each.audio.mime].extension,
                ),
              )
            : publicAudioUrl(each),
        blocked: true,
      });
    },

    episodeAudio,

    /**
     * An episode's audio through a private feed's address, checked on every
     * request: while the address works, a free episode, or a paid one whose
     * lock its member passes now. Null otherwise.
     */
    async privateAudio(token: string, postId: string, extension: string) {
      // The address first: a reset or forged one costs one lookup.
      const person = await owner(token);
      const found = person ? await episodeAudio(postId, extension) : null;
      if (!person || !found) return null;
      if (found.paid && !opens(found, await viewers.ofMember(person)))
        return null;
      return found;
    },

    /**
     * The show's artwork as Apple takes it: a square JPEG of at most 3000
     * pixels, cropped around the image's focal point. Only the current
     * artwork at its current revision; null otherwise.
     */
    async artwork(id: string, revision: string) {
      const { show } = await saved();
      const artwork = await artworkOf(show);
      if (!artwork || artwork.id !== id || artwork.revision !== revision)
        return null;
      const key = `${id}-${revision}`;
      const at = now().getTime();
      if (
        square?.key !== key ||
        (square.failedAt !== undefined &&
          at - square.failedAt >= retryFailedArtwork)
      ) {
        // A storage error counts as not coming out, like a bad image.
        const image = squareOf(artwork).catch(() => null);
        const made: NonNullable<typeof square> = { key, image };
        square = made;
        image.then((out) => {
          if (!out) made.failedAt = now().getTime();
        });
      }
      return square.image;
    },

    /**
     * A member's private feed address, made the first time (or new, which
     * stops the old one working, when `reset`).
     */
    async feed(
      person: { id: string; role?: string | null },
      { reset = false } = {},
    ) {
      if (isReadOnly(person.role))
        throw new HTTPException(403, {
          message: "This account can look around but not subscribe",
        });
      const [found] = await db
        .select({ token: feeds.token })
        .from(feeds)
        .where(eq(feeds.userId, person.id));
      if (found && !reset)
        return { url: url(privateFeedPath(tokenOf(person.id, found.token))) };
      const nonce = randomBytes(18).toString("base64url");
      const at = now();
      const row = {
        userId: person.id,
        token: nonce,
        createdAt: at,
        updatedAt: at,
      };
      if (reset) {
        await db
          .insert(feeds)
          .values(row)
          .onConflictDoUpdate({
            target: feeds.userId,
            set: { token: nonce, updatedAt: at },
          });
        return { url: url(privateFeedPath(tokenOf(person.id, nonce))) };
      }
      // Made the first time: when two tabs ask at once, the first address
      // made is the one both get, so neither shows a dead one.
      await db
        .insert(feeds)
        .values(row)
        .onConflictDoNothing({ target: feeds.userId });
      const [kept] = await db
        .select({ token: feeds.token })
        .from(feeds)
        .where(eq(feeds.userId, person.id));
      return {
        url: url(privateFeedPath(tokenOf(person.id, kept?.token ?? nonce))),
      };
    },

    /** What a visitor's "Listen in your podcast app" shows. */
    async publicInfo(): Promise<PodcastPublic> {
      const [{ show }, all] = await Promise.all([saved(), episodes()]);
      return {
        title: show.title || (await siteName()),
        feedUrl: url(podcastFeedPath),
        appleUrl: show.appleUrl,
        spotifyUrl: show.spotifyUrl,
        paidEpisodes: all.some((each) => each.paid),
      };
    },

    overview,

    /** Saves the show. Its artwork must be a raster image Apple takes. */
    async save(actorId: string, show: PodcastShow) {
      if (show.artworkId) {
        const artwork = await artworkOf(show);
        if (!artwork)
          throw refused("Choose an image from the library for the artwork.");
        if (artwork.mime === "image/svg+xml" || artwork.mime === "image/gif")
          throw refused(
            "Apple takes JPEG or PNG artwork: choose a photo or a PNG, not an SVG or GIF.",
          );
        const side = Math.min(artwork.width ?? 0, artwork.height ?? 0);
        if (side < podcastLimits.artworkMin)
          throw refused(
            `That image is ${artwork.width ?? 0} × ${artwork.height ?? 0}: Apple needs artwork of at least ${podcastLimits.artworkMin} pixels on each side.`,
          );
      }
      const at = now();
      await db
        .insert(podcastTable)
        .values({ id: showId, show, updatedBy: actorId, updatedAt: at })
        .onConflictDoUpdate({
          target: podcastTable.id,
          set: { show, updatedBy: actorId, updatedAt: at },
        });
      return overview();
    },
  };
}
export type Podcast = ReturnType<typeof createPodcast>;
