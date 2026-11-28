/*
 * What each public answers route puts in the document head through its
 * TanStack Router `head` option: the shared page head (title, description,
 * canonical, share tags, JSON-LD) plus the library's feed link. The server
 * writes it into the first response; the browser keeps it current.
 */
import { absoluteUrl, answersFeedPath, headFor } from "@repo/contracts";
import { routeHead } from "../../lib/head";

export function answersHead(input: Parameters<typeof headFor>[0]) {
  const { image } = input;
  const head = headFor({
    ...input,
    // An author's photo may be a site path or hosted elsewhere.
    image:
      image && !/^https?:\/\//i.test(image)
        ? absoluteUrl(input.origin, image)
        : image,
  });
  return routeHead({
    ...head,
    links: [
      ...head.links,
      {
        rel: "alternate",
        type: "application/rss+xml",
        title: "Answers",
        href: absoluteUrl(input.origin, answersFeedPath),
      },
    ],
  });
}
