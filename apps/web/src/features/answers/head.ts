/*
 * What each public answers route puts in the document head through its
 * TanStack Router `head` option: title, description, canonical, Open Graph
 * and Twitter tags, the feed link and JSON-LD. Absolute addresses come from
 * the API's `origin`, so nothing here reads `window`.
 */
import { answersFeedPath } from "@repo/contracts";

type HeadInput = {
  origin: string;
  path: string;
  title: string;
  description: string;
  type?: "website" | "article" | "profile";
  image?: string;
  structuredData?: unknown[];
  /** Pages that shouldn't be indexed, such as a search's results. */
  noindex?: boolean;
};

const absolute = (origin: string, path: string) =>
  /^https?:\/\//i.test(path) ? path : `${origin.replace(/\/+$/, "")}${path}`;

/** JSON for a <script> tag: "<" escaped so text can't close the tag. */
export const scriptJson = (data: unknown) =>
  JSON.stringify(data).replace(/</g, "\\u003c");

export function answersHead({
  origin,
  path,
  title,
  description,
  type = "website",
  image,
  structuredData = [],
  noindex = false,
}: HeadInput) {
  const url = absolute(origin, path);
  const imageUrl = image ? absolute(origin, image) : undefined;
  return {
    meta: [
      { title },
      { name: "description", content: description },
      ...(noindex ? [{ name: "robots", content: "noindex, follow" }] : []),
      { property: "og:type", content: type },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:url", content: url },
      ...(imageUrl ? [{ property: "og:image", content: imageUrl }] : []),
      {
        name: "twitter:card",
        content: imageUrl ? "summary_large_image" : "summary",
      },
      { name: "twitter:title", content: title },
      { name: "twitter:description", content: description },
    ],
    links: [
      { rel: "canonical", href: url },
      {
        rel: "alternate",
        type: "application/rss+xml",
        title: "Answers",
        href: absolute(origin, answersFeedPath),
      },
    ],
    scripts: structuredData.map((data) => ({
      type: "application/ld+json",
      children: scriptJson(data),
    })),
  };
}
