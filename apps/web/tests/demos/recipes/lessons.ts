// The sample course's lesson clips (PRD 99, part B2), apart from the
// feature catalogue's clips.
import {
  pagePath,
  sampleCourse,
  sampleLessonClip,
  sampleVideoLesson,
} from "@repo/contracts";
import type { Recipe } from "./recipe";

/** Long enough to read a caption at an easy pace. */
const readFor = (line: string) => Math.max(2400, line.length * 62);

/**
 * The sample course's lesson clips (PRD 99, part B2): one a lesson, its
 * narration read out as captions over the lesson as a student sees it, the
 * video's poster on the lesson's heading. Apart from `recipes`, which are
 * the feature catalogue's clips: `pnpm demos:record course-<lesson>`
 * records one (the demo site has the sample course), `pnpm demos:publish`
 * publishes it, and the lesson's Video block plays it from then on, its
 * poster until then. There's no voice yet: the recorder makes no sound, so
 * the narration is the captions. The video lesson (PRD 128) plays the
 * courses feature's clip instead, so it has none of its own.
 */
export const lessonRecipes: Recipe[] = sampleCourse.modules.flatMap(
  (module, m) =>
    module.lessons.flatMap((lesson, l): Recipe[] =>
      lesson.id === sampleVideoLesson.id
        ? []
        : [
            {
              feature: sampleLessonClip(lesson.name),
              title: lesson.title,
              alt: `Module ${m + 1}, lesson ${l + 1} of the sample course: ${lesson.description}`,
              docs: null,
              as: "admin",
              async run(d) {
                const { page } = d;
                const heading = page.getByRole("heading", {
                  level: 1,
                  name: lesson.title,
                });
                await d.open(pagePath(lesson.slug), heading);
                const [first = lesson.title, ...rest] = lesson.narration;
                await d.scrollTo(heading);
                d.caption(first);
                d.poster();
                await d.hold(readFor(first));
                // Each line after the first over the next part of the lesson.
                const parts = page.locator(".co-lesson .mk-article article h2");
                for (const [index, line] of rest.entries()) {
                  if ((await parts.count()) > index)
                    await d.scrollTo(parts.nth(index), "start");
                  else await d.scrollBy(420);
                  d.caption(line);
                  await d.hold(readFor(line));
                }
              },
            },
          ],
    ),
);
