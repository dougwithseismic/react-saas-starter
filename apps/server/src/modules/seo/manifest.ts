/*
 * The web app manifest (PRD 102, part D) at /manifest.webmanifest: what a
 * phone or desktop needs to install the site as an app. Its name is the
 * site's, it opens at members' home, and its colours are the site's
 * Primary and Page. Its icons are the site's App icon (Site settings →
 * Icons), at the size the media library measured, and the starter's own
 * (apps/web/public/icons) for the sizes it doesn't cover: Android wants
 * 192 and 512 pixels.
 */
import { defaultSiteStyles, mediaIdOf, type SiteStyles } from "@repo/contracts";
import { type Database, eq, schema } from "@repo/db";

export type ManifestIcon = {
  src: string;
  sizes: string;
  type: string;
  purpose?: "any" | "maskable";
};

export type WebManifest = {
  name: string;
  short_name: string;
  description?: string;
  id: string;
  start_url: string;
  scope: string;
  display: "standalone";
  theme_color: string;
  background_color: string;
  icons: ManifestIcon[];
};

/** The starter's own icons, served from apps/web/public/icons. */
export const defaultManifestIcons: ManifestIcon[] = [
  { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
  { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
  {
    src: "/icons/icon-maskable-512.png",
    sizes: "512x512",
    type: "image/png",
    purpose: "maskable",
  },
];

const lightOf = (styles: SiteStyles | null, id: string) =>
  styles?.colors.find((color) => color.id === id)?.light;

/** A colour's light value as the site has it, or the template's own. */
export function siteColor(styles: SiteStyles | null, id: string) {
  const value =
    lightOf(styles, id) ?? lightOf(defaultSiteStyles, id) ?? "#ffffff";
  // The manifest takes #rrggbb; an alpha channel is dropped.
  return value.length === 9 ? value.slice(0, 7) : value;
}

/** A home screen's label: the name, or its first word when it's long. */
export function shortName(name: string) {
  const trimmed = name.trim();
  if (trimmed.length <= 12) return trimmed;
  return trimmed.split(/\s+/)[0]?.slice(0, 12) ?? trimmed.slice(0, 12);
}

export function webManifest({
  name,
  summary,
  start,
  styles,
  icon,
}: {
  name: string;
  summary?: string;
  /** Where the app opens: members' home. */
  start: string;
  styles: SiteStyles | null;
  /** The site's App icon and its measured size, when it has one. */
  icon: { src: string; width: number; height: number; type: string } | null;
}): WebManifest {
  const sizes = icon ? `${icon.width}x${icon.height}` : null;
  return {
    name,
    short_name: shortName(name),
    ...(summary ? { description: summary } : {}),
    id: "/",
    start_url: start,
    scope: "/",
    display: "standalone",
    theme_color: siteColor(styles, "primary"),
    background_color: siteColor(styles, "page"),
    icons: [
      ...(icon && sizes ? [{ src: icon.src, sizes, type: icon.type }] : []),
      // Only the sizes the site's own icon doesn't reach.
      ...defaultManifestIcons.filter(
        (each) =>
          !icon ||
          each.purpose === "maskable" ||
          Number(each.sizes.split("x")[0]) > icon.width,
      ),
    ],
  };
}

/**
 * The App icon's size and type from the media library, when it's a square
 * image there. An icon from anywhere else isn't listed: its size is
 * unknown, and a phone given the wrong one won't install the site.
 */
export async function appIconOf(
  db: Database,
  origin: string,
  src: string | null | undefined,
) {
  if (!src) return null;
  let path: string;
  try {
    const url = new URL(src, origin);
    if (url.origin !== new URL(origin).origin) return null;
    path = url.pathname;
  } catch {
    return null;
  }
  const id = path.startsWith("/media/") ? mediaIdOf(path) : null;
  if (!id) return null;
  const [found] = await db
    .select({
      width: schema.mediaAssets.width,
      height: schema.mediaAssets.height,
      mime: schema.mediaAssets.mime,
      visibility: schema.mediaAssets.visibility,
    })
    .from(schema.mediaAssets)
    .where(eq(schema.mediaAssets.id, id))
    .limit(1);
  if (
    !found?.width ||
    found.width !== found.height ||
    found.visibility !== "public" ||
    !found.mime.startsWith("image/")
  )
    return null;
  return {
    src: path,
    width: found.width,
    height: found.width,
    type: found.mime,
  };
}
