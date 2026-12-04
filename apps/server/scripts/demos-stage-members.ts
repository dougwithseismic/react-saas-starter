/*
 * What the members' home clip (PRD 106, part B) needs: the admin part way
 * through the sample course, with its first lesson done and the second
 * open, so Continue and Your courses have something to show. demos-stage.ts
 * runs it after the sample course. Dated relative to now, so the clip reads
 * the same whenever it's recorded.
 */
import { randomUUID } from "node:crypto";
import { sampleCourse } from "@repo/contracts";
import { type Database, schema } from "@repo/db";
import { ago, day } from "./demos-stage-site.js";

const minute = 60 * 1000;

export async function stageMembersHome(db: Database, adminId: string) {
  const [done, open] = sampleCourse.modules.flatMap((module) => module.lessons);
  if (!done || !open) return;
  const courseId = sampleCourse.id;
  await db.insert(schema.courseEnrolments).values({
    id: randomUUID(),
    courseId,
    userId: adminId,
    source: "admin",
    lastLessonId: open.id,
    createdAt: ago(3 * day),
    lastActiveAt: ago(20 * minute),
  });
  await db.insert(schema.courseProgress).values([
    {
      userId: adminId,
      lessonId: done.id,
      courseId,
      completedAt: ago(2 * day),
      firstCompletedAt: ago(2 * day),
      updatedAt: ago(2 * day),
    },
    {
      userId: adminId,
      lessonId: open.id,
      courseId,
      positionSeconds: 252,
      updatedAt: ago(20 * minute),
    },
  ]);
}
