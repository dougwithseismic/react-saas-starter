// @vitest-environment node
/*
 * The sample course's lesson clips (PRD 99, part B2): every lesson names a
 * clip of its own, with its poster to show until the clip is published,
 * and has a recipe that records it, its narration as the captions. They're
 * apart from the feature catalogue's clips and use none of their keys. The
 * video lesson (PRD 128) plays the courses feature's published clip
 * instead, with chapters at its scenes.
 */
import {
  demoFeatureSchema,
  demoKeysIn,
  featureClipKeys,
  lessonChaptersSchema,
  pageContentSchema,
  sampleCourse,
  sampleLessonClip,
  sampleVideoLesson,
} from "@repo/contracts";
import { describe, expect, it } from "vitest";
import published from "../../../../demos/published.json" with { type: "json" };
import { lessonRecipes, recipes } from "./recipes";

const lessons = sampleCourse.modules.flatMap((module) => module.lessons);
const own = lessons.filter((lesson) => lesson.id !== sampleVideoLesson.id);

describe("the sample course's lesson clips", () => {
  it("puts a clip at the top of every lesson, its poster until it's out", () => {
    expect(lessons.length).toBeGreaterThan(0);
    for (const lesson of lessons) {
      const content = pageContentSchema.parse(lesson.content);
      const video = lesson.id === sampleVideoLesson.id;
      const key = video
        ? sampleVideoLesson.demo
        : sampleLessonClip(lesson.name);
      expect(demoFeatureSchema.safeParse(key).success, key).toBe(true);
      expect(demoKeysIn(content)).toEqual([key]);
      const nodes = Object.values(content) as {
        type: { resolvedName: string };
        props: Record<string, unknown>;
      }[];
      const block = nodes.find(
        (node) => node.type.resolvedName === "VideoEmbed",
      );
      expect(block?.props).toMatchObject({
        demo: key,
        title: video ? sampleVideoLesson.title : lesson.title,
        poster: { src: expect.stringMatching(/^\//), alt: expect.any(String) },
      });
      // The article no longer opens with the poster as an image.
      const article = nodes.find(
        (node) => node.type.resolvedName === "Article",
      );
      expect(String(article?.props.markdown)).not.toMatch(/^!\[/);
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

  it("gives the first free lesson the courses clip, a chapter at each of its scenes", () => {
    const lesson = lessons.find((each) => each.id === sampleVideoLesson.id);
    expect(lesson?.preview).toBe(true);
    expect(lesson?.chapters).toEqual(sampleVideoLesson.chapters);
    expect(lessonChaptersSchema.parse(lesson?.chapters)).toEqual(
      sampleVideoLesson.chapters,
    );
    // A published clip, so production plays it; every chapter inside it.
    const clip = (
      published as Record<string, { duration: number } | undefined>
    )[sampleVideoLesson.demo];
    expect(clip).toBeDefined();
    for (const chapter of sampleVideoLesson.chapters)
      expect(chapter.at).toBeLessThan(clip?.duration ?? 0);
    expect(featureClipKeys).toContain(sampleVideoLesson.demo);
    // The other lessons have none.
    for (const each of own) expect(each.chapters).toEqual([]);
  });

  it("has a recipe for every lesson with a clip of its own, apart from the feature clips", () => {
    expect(lessonRecipes.map((recipe) => recipe.feature)).toEqual(
      own.map((lesson) => sampleLessonClip(lesson.name)),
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
