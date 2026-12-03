import type { Page } from "@playwright/test";
import {
  demoClipId,
  type MediaManifest,
  siteTemplate,
  templateContent,
} from "@repo/contracts";

// The site's template pages around a stubbed API, with the demo clips
// published or not: for the home page's bands, /features, the feature pages
// and /demos (PRD 91, PRD 104).
const now = "2026-11-30T10:00:00.000Z";

export const stored = (slug: string) => {
  const page = siteTemplate.find((entry) => entry.slug === slug);
  if (!page) throw new Error(`No template page ${slug}`);
  return {
    slug: page.slug,
    title: page.title,
    description: page.description,
    content: templateContent(page),
    publishedAt: now,
  };
};

/** Published clips in the page's manifest, as pnpm demos:publish leaves them. */
export function published(keys: string[]): MediaManifest {
  const media: MediaManifest = {};
  for (const key of keys) {
    const id = demoClipId(key);
    const poster = demoClipId(key, "poster");
    media[id] = {
      width: null,
      height: null,
      alt: `The ${key} clip.`,
      focus: null,
      placeholder: null,
      color: null,
      src: `/media/${id}/original.mp4`,
      srcset: "",
      video: {
        sources: [{ src: `/media/${id}/original.mp4`, type: "video/mp4" }],
        poster: `/media/${poster}/original.jpg`,
        captions: null,
        uploadedAt: now,
      },
    };
    media[poster] = {
      width: 1600,
      height: 1000,
      alt: "",
      focus: null,
      placeholder: null,
      color: null,
      src: `/media/${poster}/960.webp`,
      srcset: `/media/${poster}/960.webp 960w`,
    };
  }
  return media;
}

/** Serves each address its template page, signed out, with `media`. */
export async function stub(page: Page, media: MediaManifest = {}) {
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({ contentType: "application/json", body: "null" }),
  );
  // Uploaded files only: in dev, "**/media/**" would also catch source
  // modules under src/features/media/.
  await page.route(
    (url) => url.pathname.startsWith("/media/"),
    (route) => route.fulfill({ status: 404 }),
  );
  await page.route(
    (url) => url.pathname === "/api/pages",
    (route) => {
      const path = new URL(route.request().url()).searchParams.get("path");
      const slug = path === "/" ? "home" : (path ?? "/").slice(1);
      return route.fulfill({
        json: {
          page: stored(slug),
          header: stored("site-header"),
          footer: null,
          experiments: [],
          personalised: false,
          media,
        },
      });
    },
  );
}
