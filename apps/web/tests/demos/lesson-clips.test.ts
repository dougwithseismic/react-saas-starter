// @vitest-environment node
/*
 * The sample course's lesson clips (PRD 99, part B2): every lesson names a
 * clip of its own, with its poster to show until the clip is published,
 * and has a recipe that records it, its narration as the captions. They're
 * apart from the feature catalogue's clips and use none of their keys. The
 * free lesson, the first, is a lesson like the others, no longer PRD 128's
 * tour of the course page: its own clip and no chapters, and its exercise
 * worked through for two made-up businesses, each total adding up, with a
 * picture from the site's images.
 */
import { statSync } from "node:fs";
import {
  demoFeatureSchema,
  demoKeysIn,
  featureClipKeys,
  freeLessonPath,
  pageContentSchema,
  pagePath,
  sampleCourse,
  sampleLessonClip,
} from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { lessonRecipes, recipes } from "./recipes";

const lessons = sampleCourse.modules.flatMap((module) => module.lessons);
const free = lessons[0];

type Node = { type: { resolvedName: string }; props: Record<string, unknown> };
const nodesOf = (content: unknown) =>
  Object.values(pageContentSchema.parse(content)) as Node[];
const markdownOf = (content: unknown) =>
  String(
    nodesOf(content).find((node) => node.type.resolvedName === "Article")?.props
      .markdown ?? "",
  );

describe("the sample course's lesson clips", () => {
  it("puts a clip at the top of every lesson, its poster until it's out", () => {
    expect(lessons.length).toBeGreaterThan(0);
    for (const lesson of lessons) {
      const content = pageContentSchema.parse(lesson.content);
      const key = sampleLessonClip(lesson.name);
      expect(demoFeatureSchema.safeParse(key).success, key).toBe(true);
      expect(demoKeysIn(content)).toEqual([key]);
      const nodes = nodesOf(content);
      const block = nodes.find(
        (node) => node.type.resolvedName === "VideoEmbed",
      );
      expect(block?.props).toMatchObject({
        demo: key,
        title: lesson.title,
        poster: { src: expect.stringMatching(/^\//), alt: expect.any(String) },
      });
      // The article no longer opens with the poster as an image.
      expect(markdownOf(content)).not.toMatch(/^!\[/);
    }
  });

  it("has narration for every lesson: a few short lines", () => {
    for (const lesson of lessons) {
      expect(lesson.narration.length, lesson.name).toBeGreaterThanOrEqual(3);
      expect(lesson.narration.length, lesson.name).toBeLessThanOrEqual(5);
      for (const line of lesson.narration) {
        expect(line.trim(), lesson.name).toBe(line);
        expect(line.length, line).toBeLessThanOrEqual(160);
      }
    }
  });

  it("makes the free lesson a lesson like the others, with no feature's clip or chapters", () => {
    expect(free?.preview).toBe(true);
    expect(freeLessonPath).toBe(pagePath(free?.slug ?? ""));
    for (const lesson of lessons) {
      expect(lesson.chapters, lesson.name).toEqual([]);
      for (const key of demoKeysIn(lesson.content))
        expect(featureClipKeys, lesson.name).not.toContain(key);
    }
  });

  it("has a recipe for every lesson, apart from the feature clips", () => {
    expect(lessonRecipes.map((recipe) => recipe.feature)).toEqual(
      lessons.map((lesson) => sampleLessonClip(lesson.name)),
    );
    const features = new Set<string>([
      ...featureClipKeys,
      ...recipes.map((recipe) => recipe.feature),
    ]);
    for (const recipe of lessonRecipes) {
      expect(features.has(recipe.feature), recipe.feature).toBe(false);
      expect(recipe.docs).toBeNull();
      expect(recipe.stub).toBeUndefined();
    }
  });
});

describe("the free lesson's worked examples", () => {
  const markdown = markdownOf(free?.content);
  // Each filled-in scoring table: a row with a number in every score.
  const rows = markdown
    .split("\n")
    .filter((line) => /^\| [^|]+ \|( \d+ \|){6}$/.test(line))
    .map((line) =>
      line
        .slice(1, -1)
        .split("|")
        .map((cell) => cell.trim()),
    );

  it("scores both made-up businesses, each total the sum of its row", () => {
    const segments = rows.map(([segment]) => segment);
    expect(segments).toEqual(
      expect.arrayContaining([
        "Chains",
        "Independent coffee shops",
        "Offices",
        "Bakeries",
        "Delis",
        "Physiotherapy clinics",
      ]),
    );
    for (const [segment, ...cells] of rows) {
      const scores = cells.slice(0, -1).map(Number);
      for (const score of scores) expect(score, segment).toBeGreaterThan(0);
      for (const score of scores) expect(score, segment).toBeLessThan(6);
      expect(Number(cells.at(-1)), segment).toBe(
        scores.reduce((sum, score) => sum + score, 0),
      );
    }
  });

  it("shows pictures from the site's own images", () => {
    const pictures = lessons.flatMap((lesson) =>
      [...markdownOf(lesson.content).matchAll(/!\[([^\]]*)\]\(([^)]+)\)/g)].map(
        ([, alt, src]) => ({ alt: alt ?? "", src: src ?? "" }),
      ),
    );
    expect(pictures.map((picture) => picture.src)).toEqual([
      "/site/course-scoring-sheet.webp",
    ]);
    for (const { alt, src } of pictures) {
      expect(alt.length, src).toBeGreaterThan(20);
      const file = new URL(`../../public${src}`, import.meta.url);
      expect(statSync(file).size, src).toBeGreaterThan(1000);
    }
  });

  it("keeps every lesson's minutes within the course's 4 to 12", () => {
    for (const lesson of lessons) {
      expect(lesson.minutes, lesson.name).toBeGreaterThanOrEqual(4);
      expect(lesson.minutes, lesson.name).toBeLessThanOrEqual(12);
    }
  });
});
