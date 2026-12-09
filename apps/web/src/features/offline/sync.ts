/*
 * Sending progress made offline (PRD 137), in the order it was made, once
 * the connection is back: only for the member who made it, one tab at a
 * time (a Web Lock where the browser has one). A refusal drops the entry
 * and says so; no connection stops and tries later. Sending twice changes
 * nothing: the server counts a lesson's first completion once, and a quiz
 * try's `attempt` id returns the first try's mark.
 */
import { courseProgressSchema } from "@repo/contracts";
import { toast } from "@repo/ui";
import type { QueryClient } from "@tanstack/react-query";
import { post } from "../../lib/api";
import { courseProgressKey } from "../courses/queries";
import { quizStandingOptions, submitForm } from "../forms/api";
import { outcomeOf, type QueueEntry, withWaiting } from "./queue";
import { dequeue, load, rememberProgress, snapshot, waiting } from "./store";

const titleOf = (entry: QueueEntry) =>
  snapshot()
    .saves.flatMap((save) => save.lessons)
    .find((lesson) => lesson.id === entry.lessonId)?.title ?? "a lesson";

async function send(entry: QueueEntry, client: QueryClient) {
  if (entry.kind === "progress") {
    const progress = await post(
      `/api/courses/lessons/${encodeURIComponent(entry.lessonId)}/progress`,
      courseProgressSchema,
      entry.input,
      "PUT",
    );
    void rememberProgress(entry.slug, progress);
    return () =>
      client.setQueryData(
        courseProgressKey(entry.slug),
        withWaiting(progress, waiting(), entry.slug),
      );
  }
  const result = await submitForm(entry.formId, entry.input);
  return () => {
    void client.invalidateQueries({
      queryKey: quizStandingOptions(entry.formId).queryKey,
    });
    void client.invalidateQueries({ queryKey: courseProgressKey(entry.slug) });
    if (result.ok && result.quiz)
      toast(
        result.quiz.passed
          ? `Your quiz on "${titleOf(entry)}" was marked: you passed with ${result.quiz.score}%.`
          : `Your quiz on "${titleOf(entry)}" was marked: ${result.quiz.score}%, short of the ${result.quiz.passMark}% to pass.`,
      );
  };
}

async function sendAll(userId: string, client: QueryClient) {
  for (const entry of waiting()) {
    if (entry.key === undefined) continue;
    // Made by someone else on this device: never sent as this member.
    if (entry.userId !== userId) {
      await dequeue(entry.key);
      continue;
    }
    try {
      const after = await send(entry, client);
      await dequeue(entry.key);
      after();
    } catch (error) {
      const outcome = outcomeOf(error);
      if (outcome === "sent") {
        await dequeue(entry.key);
        continue;
      }
      if (outcome === "dropped") {
        await dequeue(entry.key);
        void client.invalidateQueries({
          queryKey: courseProgressKey(entry.slug),
        });
        toast.error(
          entry.kind === "quiz"
            ? `Your quiz answers on "${titleOf(entry)}" couldn't be sent: ${error instanceof Error ? error.message : "refused"}.`
            : `Your progress on "${titleOf(entry)}" couldn't be sent: ${error instanceof Error ? error.message : "refused"}.`,
        );
        continue;
      }
      // Signed out, or no connection yet: the rest wait.
      return;
    }
  }
}

let sending: Promise<void> | null = null;

/** Sends what's waiting for the member signed in; nothing when it's empty. */
export async function sendWaiting(userId: string, client: QueryClient) {
  await load();
  if (waiting().length === 0) return;
  sending ??= (
    navigator.locks
      ? navigator.locks.request(
          "offline-courses-queue",
          { ifAvailable: true },
          (lock) => (lock ? sendAll(userId, client) : undefined),
        )
      : sendAll(userId, client)
  ).finally(() => {
    sending = null;
  });
  return sending;
}
