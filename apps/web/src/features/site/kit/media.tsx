/*
 * Images from the media library (PRD 75). Pages keep an asset's canonical
 * address; the page response carries its sizes, alt text, focal point and
 * placeholder by id (`media`), and this turns those into `srcset`, `sizes`,
 * width and height (so the box is reserved before the file arrives), the
 * placeholder as a background and the focal point as object-position.
 * Addresses from anywhere else render as they are.
 */
import { type MediaManifest, mediaIdOf } from "@repo/contracts";
import {
  type CSSProperties,
  createContext,
  type ImgHTMLAttributes,
  useContext,
  useEffect,
} from "react";
import { useFieldUrl } from "./page-data";

export const MediaContext = createContext<{
  entries: MediaManifest;
  /** The editor fetches entries it doesn't have yet; visitors never need to. */
  want?: (id: string) => void;
}>({ entries: {} });

/**
 * The attributes for an `<img>` showing `src`, with the library's sizes when
 * it's one of its assets. Alt text set on the block wins over the library's.
 */
export function useMediaImage(
  raw: string,
  alt: string,
  {
    eager,
    fit = "cover",
    style,
    sizes = "100vw",
  }: {
    eager?: boolean;
    fit?: "cover" | "contain";
    style?: CSSProperties;
    /** How wide the image shows, for picking a size; the full viewport unless told. */
    sizes?: string;
  } = {},
): ImgHTMLAttributes<HTMLImageElement> {
  // A picture from the page's event (PRD 155), as any block may have.
  const src = useFieldUrl(raw);
  const { entries, want } = useContext(MediaContext);
  const id = mediaIdOf(src);
  const entry = id ? entries[id] : undefined;
  useEffect(() => {
    if (id && !entry) want?.(id);
  }, [id, entry, want]);
  const base: ImgHTMLAttributes<HTMLImageElement> = {
    alt,
    loading: eager ? "eager" : "lazy",
    decoding: "async",
    // "Load first" images are the ones that decide the first paint.
    fetchPriority: eager ? "high" : undefined,
    style: { objectFit: fit, ...style },
  };
  if (!entry) return { ...base, src };
  const placeholder =
    fit === "cover" && entry.placeholder
      ? {
          backgroundImage: `url(${entry.placeholder})`,
          backgroundSize: "cover",
          backgroundPosition: "center",
        }
      : {};
  return {
    ...base,
    alt: alt || entry.alt,
    sizes: entry.srcset ? sizes : undefined,
    srcSet: entry.srcset || undefined,
    src: entry.src,
    width: entry.width ?? undefined,
    height: entry.height ?? undefined,
    style: {
      ...base.style,
      ...placeholder,
      objectPosition: entry.focus
        ? `${Math.round(entry.focus.x * 100)}% ${Math.round(entry.focus.y * 100)}%`
        : undefined,
    },
  };
}

/** An `<img>` through `useMediaImage`, for images rendered in a list. */
export function MediaImg({
  src,
  alt,
  sizes,
  className,
}: {
  src: string;
  alt: string;
  sizes?: string;
  className?: string;
}) {
  const attributes = useMediaImage(src, alt, { sizes });
  return <img {...attributes} alt={attributes.alt} className={className} />;
}
