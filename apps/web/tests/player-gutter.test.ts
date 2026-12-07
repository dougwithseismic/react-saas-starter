/*
 * Room on a phone, and nothing over a page's first links. The lesson
 * player sits outside any page container, so the site's gutter steps
 * (container queries) never reached it: a lesson kept 80px a side, 230px
 * of a 390px phone. The cookie banner sat in the bottom left corner, over
 * the hero's Get started and See the features.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

describe("the lesson player on a phone", () => {
  const css = read("../src/features/courses/courses.css");

  it("steps its gutter as the site does: 40 from 1120 down, 24 from 700", () => {
    expect(css).toMatch(
      /@media \(max-width: 1120px\) \{\s*\.site\.co-player > \* \{\s*--gutter: 40px;/,
    );
    expect(css).toMatch(
      /@media \(max-width: 700px\) \{\s*\.site\.co-player > \* \{\s*--gutter: 24px;/,
    );
  });
});

describe("the cookie banner", () => {
  it("sits in the bottom right corner, clear of the hero's links", () => {
    const css = read("../src/features/site/consent/banner.css");
    expect(css).toMatch(
      /\.site-consent-root \{[^}]*justify-content: flex-end;/,
    );
  });
});
