/*
 * A lesson completed by its quiz (PRD 99, part B1): the quiz form under
 * the lesson. The server scores each try and, on a pass, completes the
 * lesson; the player hears the mark and reads progress again. Someone who
 * passed before sees that, and someone out of tries is told so. The form
 * is named only in the progress of someone the lesson is open to, so
 * signed out there's nothing to load.
 */
import type { QuizResult } from "@repo/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleCheck } from "lucide-react";
import { useState } from "react";
import { publicFormOptions, quizStandingOptions } from "../forms/api";
import { FormRenderer } from "../forms/renderer";
import { visitorResolver } from "../site/visitor-resolver";

export function LessonQuiz({
  formId,
  signedIn,
  loading,
  onScored,
}: {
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
  return <QuizBox formId={formId} onScored={onScored} />;
}

function QuizBox({
  formId,
  onScored,
}: {
  formId: string;
  onScored: (result: QuizResult) => void;
}) {
  const client = useQueryClient();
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
