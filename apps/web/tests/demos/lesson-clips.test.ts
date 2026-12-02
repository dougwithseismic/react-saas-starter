// @vitest-environment node
/*
 * The sample course's lesson clips (PRD 99, part B2): every lesson names a
 * clip of its own, with its poster to show until the clip is published,
 * and has a recipe that records it, its narration as the captions. They're
 * apart from the feature catalogue's clips and use none of their keys.
 */
import {
  demoFeatureSchema,
  demoKeysIn,
  featureClipKeys,
  pageContentSchema,
  sampleCourse,
  sampleLessonClip,
} from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { lessonRecipes, recipes } from "./recipes";

const lessons = sampleCourse.modules.flatMap((module) => module.lessons);

describe("the sample course's lesson clips", () => {
  it("puts a clip at the top of every lesson, its poster until it's out", () => {
    expect(lessons.length).toBeGreaterThan(0);
    for (const lesson of lessons) {
      const content = pageContentSchema.parse(lesson.content);
      const key = sampleLessonClip(lesson.name);
      expect(demoFeatureSchema.safeParse(key).success, key).toBe(true);
      expect(demoKeysIn(content)).toEqual([key]);
      const nodes = Object.values(content) as {
        type: { resolvedName: string };
        props: Record<string, unknown>;
      }[];
      const video = nodes.find(
        (node) => node.type.resolvedName === "VideoEmbed",
      );
      expect(video?.props).toMatchObject({
        demo: key,
        title: lesson.title,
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
