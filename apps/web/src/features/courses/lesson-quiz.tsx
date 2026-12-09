/*
 * A lesson completed by its quiz (PRD 99, part B1): the quiz form under
 * the lesson. The server scores each try and, on a pass, completes the
 * lesson; the player hears the mark and reads progress again. Someone who
 * passed before sees that, and someone out of tries is told so. The form
 * is named only in the progress of someone the lesson is open to, so
 * signed out there's nothing to load. Offline in a saved course (PRD 137),
 * a try is kept and marked once the connection is back; a quiz with a
 * robot check or a file to upload waits for a connection.
 */
import type { QuizResult } from "@repo/contracts";
import { toast } from "@repo/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleCheck } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useOnline } from "../../lib/online";
import { publicFormOptions, quizStandingOptions } from "../forms/api";
import { FormRenderer } from "../forms/renderer";
import { isNetworkFailure } from "../offline/queue";
import { useOffline } from "../offline/state";
import { enqueue } from "../offline/store";
import { visitorResolver } from "../site/visitor-resolver";

export function LessonQuiz({
  slug,
  lessonId,
  formId,
  signedIn,
  loading,
  onScored,
}: {
  /** The course's address and the lesson's id, for a try kept offline. */
  slug: string;
  lessonId: string;
  /** The quiz's form, from their progress; null until it's known. */
  formId: string | null;
  signedIn: boolean;
  /** Their progress is still on its way. */
  loading: boolean;
  onScored: (result: QuizResult) => void;
}) {
  if (loading)
    return (
      <section className="co-quiz" aria-label="Quiz" aria-busy="true">
        <p className="t-sm co-muted">Loading the quiz…</p>
      </section>
    );
  if (!signedIn)
    return (
      <section className="co-quiz" aria-label="Quiz">
        <h2 className="t-h5">Quiz</h2>
        <p className="t-body co-muted">
          Sign in to take the quiz. Passing it completes this lesson.
        </p>
      </section>
    );
  if (!formId)
    return (
      <section className="co-quiz" aria-label="Quiz">
        <p className="t-sm co-muted">This lesson's quiz isn't available yet.</p>
      </section>
    );
  return (
    <QuizBox
      slug={slug}
      lessonId={lessonId}
      formId={formId}
      onScored={onScored}
    />
  );
}

function QuizBox({
  slug,
  lessonId,
  formId,
  onScored,
}: {
  slug: string;
  lessonId: string;
  formId: string;
  onScored: (result: QuizResult) => void;
}) {
  const client = useQueryClient();
  const online = useOnline();
  const { saves, queue } = useOffline();
  const saved = saves.find((one) => one.course.slug === slug);
  const kept = queue.some(
    (entry) => entry.kind === "quiz" && entry.formId === formId,
  );
  const form = useQuery(publicFormOptions(formId));
  const standing = useQuery(quizStandingOptions(formId));
  // Once they've tried here, the form keeps showing its mark (and retake)
  // whatever their standing becomes.
  const [tried, setTried] = useState(false);
  const data = form.data;
  if (form.isPending || (standing.isPending && !tried))
    return (
      <section className="co-quiz" aria-label="Quiz" aria-busy="true">
        <p className="t-sm co-muted">Loading the quiz…</p>
      </section>
    );
  if (!data?.definition || !data.quiz)
    return (
      <section className="co-quiz" aria-label="Quiz">
        <p className="t-sm co-muted">This lesson's quiz isn't available yet.</p>
      </section>
    );
  const mine = standing.data;
  // A robot check, or a file to upload, can't wait for a connection.
  const needsConnection =
    Boolean(data.turnstileSiteKey) ||
    data.definition.steps.some((step) =>
      step.fields.some((field) => field.type === "file"),
    );
  if (kept)
    return (
      <QuizNote status>
        Your answers are saved on this phone. They're marked when you're back
        online.
      </QuizNote>
    );
  if (!online && needsConnection)
    return (
      <QuizNote>
        This quiz needs a connection. Take it when you're back online.
      </QuizNote>
    );
  return (
    <section className="co-quiz" aria-labelledby={`co-quiz-${formId}`}>
      <h2 id={`co-quiz-${formId}`} className="t-h5">
        Quiz
      </h2>
      {!tried && mine?.passed ? (
        <p className="co-quiz-passed t-body">
          <CircleCheck aria-hidden="true" />
          <span>
            You passed this quiz
            {mine.best !== null ? ` with ${mine.best}%` : ""}, so this lesson is
            complete.
          </span>
        </p>
      ) : !tried && mine?.attemptsLeft === 0 ? (
        <p className="t-body co-muted">
          You've used every try at this quiz
          {mine.best !== null ? `; your best was ${mine.best}%` : ""}.
        </p>
      ) : (
        <>
          <p className="t-sm co-muted">
            Pass it to complete this lesson
            {mine && mine.attempts > 0 && mine.best !== null
              ? ` (your best so far: ${mine.best}%)`
              : ""}
            .
          </p>
          <FormRenderer
            definition={data.definition}
            formId={data.id}
            mode="live"
            turnstileSiteKey={data.turnstileSiteKey}
            closed={data.status === "closed" || data.full}
            screens={data.screens}
            layout={data.layout}
            resolver={visitorResolver}
            quiz={data.quiz}
            onSendFailed={(error, input) => {
              if (!saved || needsConnection || !isNetworkFailure(error))
                return false;
              enqueue({
                kind: "quiz",
                userId: saved.userId,
                slug,
                lessonId,
                formId,
                at: Date.now(),
                input,
              }).catch(() =>
                toast.error(
                  "Your answers couldn't be kept on this phone. Take the quiz again when you're back online.",
                ),
              );
              return true;
            }}
            onQuizScored={(result) => {
              setTried(true);
              void client.invalidateQueries({
                queryKey: quizStandingOptions(formId).queryKey,
              });
              onScored(result);
            }}
          />
        </>
      )}
    </section>
  );
}

/** The quiz's place, saying why it isn't drawn (offline, PRD 137). */
function QuizNote({
  children,
  status = false,
}: {
  children: ReactNode;
  status?: boolean;
}) {
  return (
    <section className="co-quiz" aria-label="Quiz">
      <h2 className="t-h5">Quiz</h2>
      <p
        className={status ? "t-body" : "t-body co-muted"}
        role={status ? "status" : undefined}
      >
        {children}
      </p>
    </section>
  );
}
