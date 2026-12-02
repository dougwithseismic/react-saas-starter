// Video in the public docs (PRD 89): a line of its own in a doc's Markdown,
//
//   ::video{demo="affiliates"}
//   ::video{src="media:<id>" title="Refer and earn" clip}
//
// plays a media-library video with the site's own player: `demo` names a
// published feature clip (demos/published.json), `src` any library video by
// id. The video's poster and captions come with it from the library.
// `title` names it (the library's description otherwise) and `clip` plays
// it muted and looping while it's on screen. Lines inside code blocks are
// left alone, so the syntax can be shown in a doc.

import { mediaIdPattern } from "./media.js";

export const demoFeaturePattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const docVideoLimits = { title: 200, feature: 40 } as const;

export type DocVideo = {
  /** A library video's id (`src="media:<id>"`). */
  id?: string;
  /** A published feature clip's key (`demo="<feature>"`). */
  demo?: string;
  title?: string;
  clip: boolean;
};

const directive = /^::video(?:\{(.*)\})?[ \t]*$/;
const attribute = /[ \t]*([a-z]+)(?:="([^"]*)")?/y;
const known = new Set(["src", "demo", "title", "clip"]);

/** Whether a line is meant as a video directive (it may still be wrong). */
export const isDocVideoLine = (line: string) => line.startsWith("::video");

/**
 * One directive line as the video it plays, or what's wrong with it. A
 * line that isn't a directive at all is null.
 */
export function parseDocVideo(
  line: string,
): { video: DocVideo } | { problem: string } | null {
  if (!isDocVideoLine(line)) return null;
  const match = directive.exec(line.trimEnd());
  if (!match)
    return {
      problem:
        'Write a video as ::video{demo="<feature>"} or ::video{src="media:<id>"} on a line of its own.',
    };
  const body = match[1] ?? "";
  const seen = new Map<string, string | true>();
  attribute.lastIndex = 0;
  while (attribute.lastIndex < body.length) {
    const at = attribute.lastIndex;
    const part = attribute.exec(body);
    if (!part?.[1] || part.index !== at || attribute.lastIndex === at) {
      if (/^[ \t]*$/.test(body.slice(at))) break;
      return {
        problem: `Couldn't read "${body.slice(at).trim()}": attributes look like name="value", or clip on its own.`,
      };
    }
    const [, name, value] = part;
    if (!known.has(name))
      return {
        problem: `A video takes src, demo, title and clip, not ${name}.`,
      };
    if (seen.has(name)) return { problem: `${name} is given twice.` };
    if (name === "clip" ? value !== undefined : value === undefined)
      return {
        problem:
          name === "clip"
            ? "clip is written on its own, without a value."
            : `${name} needs a value in double quotes.`,
      };
    seen.set(name, value ?? true);
  }
  const src = seen.get("src");
  const demo = seen.get("demo");
  const title = seen.get("title");
  if (src === undefined && demo === undefined)
    return { problem: 'A video needs demo="<feature>" or src="media:<id>".' };
  if (src !== undefined && demo !== undefined)
    return { problem: "Give a video demo or src, not both." };
  const video: DocVideo = { clip: seen.has("clip") };
  if (typeof src === "string") {
    const id = /^media:(.*)$/.exec(src)?.[1] ?? "";
    if (!mediaIdPattern.test(id))
      return {
        problem: `src must be media: and a library file's 32-character id, not "${src}".`,
      };
    video.id = id;
  }
  if (typeof demo === "string") {
    if (!demoFeaturePattern.test(demo) || demo.length > docVideoLimits.feature)
      return {
        problem: `"${demo}" isn't a feature key (lower-case words joined by hyphens).`,
      };
    video.demo = demo;
  }
  if (typeof title === "string") {
    if (title.trim().length > docVideoLimits.title)
      return {
        problem: `A video's title can be up to ${docVideoLimits.title} characters.`,
      };
    if (title.trim()) video.title = title.trim();
  }
  return { video };
}

/**
 * A video's title from other words (a library video's description): one
 * line, cut to the limit, so the directive always reads and plays.
 */
export const docVideoTitle = (words: string) =>
  words.replace(/\s+/g, " ").trim().slice(0, docVideoLimits.title).trim();

/** A video as its directive line, in the order the docs write it. */
export function formatDocVideo(video: DocVideo) {
  const parts = [
    video.id ? `src="media:${video.id}"` : `demo="${video.demo ?? ""}"`,
    video.title ? `title="${video.title.replaceAll('"', "”")}"` : "",
    video.clip ? "clip" : "",
  ].filter(Boolean);
  return `::video{${parts.join(" ")}}`;
}

type Found = { line: number; text: string };

/**
 * Each line of Markdown outside fenced code, with its number from 1, so
 * directives shown in a code block aren't read as videos.
 */
function linesOutsideCode(markdown: string): Found[] {
  const lines = markdown.split(/\r\n|\r|\n/);
  const out: Found[] = [];
  let fence: { char: string; size: number } | null = null;
  lines.forEach((text, index) => {
    const open = /^ {0,3}(`{3,}|~{3,})/.exec(text);
    if (fence) {
      const close = open?.[1];
      if (
        close?.[0] === fence.char &&
        close.length >= fence.size &&
        /^ {0,3}[`~]+[ \t]*$/.test(text)
      )
        fence = null;
      return;
    }
    if (open?.[1]) {
      fence = { char: open[1][0] ?? "`", size: open[1].length };
      return;
    }
    out.push({ line: index + 1, text });
  });
  return out;
}

export type DocVideoAt = DocVideo & { line: number };

/** Every video directive in a doc, and the lines that try to be one but aren't. */
export function docVideosIn(markdown: string) {
  const videos: DocVideoAt[] = [];
  const problems: { line: number; problem: string }[] = [];
  for (const { line, text } of linesOutsideCode(markdown)) {
    const parsed = parseDocVideo(text);
    if (!parsed) continue;
    if ("problem" in parsed) problems.push({ line, problem: parsed.problem });
    else videos.push({ ...parsed.video, line });
  }
  return { videos, problems };
}

/**
 * The Markdown with each directive line passed through `replace` (by its
 * line number): a new line, or null to drop it. Code blocks are untouched.
 */
export function replaceDocVideos(
  markdown: string,
  replace: (video: DocVideoAt | null, line: number) => string | null,
) {
  const outside = new Set(linesOutsideCode(markdown).map((each) => each.line));
  return markdown
    .split(/\r\n|\r|\n/)
    .flatMap((text, index) => {
      const line = index + 1;
      if (!outside.has(line) || !isDocVideoLine(text)) return [text];
      const parsed = parseDocVideo(text);
      const next = replace(
        parsed && "video" in parsed ? { ...parsed.video, line } : null,
        line,
      );
      return next === null ? [] : [next];
    })
    .join("\n");
}

/** A doc's words without its video lines (for search and llms files). */
export const withoutDocVideos = (markdown: string) =>
  replaceDocVideos(markdown, (video) => video?.title ?? null);
