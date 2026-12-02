/*
 * A quiz's mark (PRD 99, part B1), in place of the form once it's sent:
 * the score against the pass mark, each question right or wrong with its
 * explanation, and the right answers once the server sends them (passed,
 * or no tries left). A retake starts the form again while tries remain.
 */
import {
  type PublicQuiz,
  type QuizResult,
  quizScoreWords,
} from "@repo/contracts";
import { Check, RotateCcw, X } from "lucide-react";
import type { Ref } from "react";

export function QuizResultView({
  result,
  tone,
  onRetake,
  ref,
}: {
  result: QuizResult;
  tone: "light" | "dark";
  onRetake?: () => void;
  ref?: Ref<HTMLDivElement>;
}) {
  const left = result.attemptsLeft;
  return (
    <div
      ref={ref}
      className="fm fm-quiz"
      data-tone={tone}
      data-passed={result.passed || undefined}
    >
      <div className="fm-quiz-head" role="status">
        <span className="fm-quiz-mark" aria-hidden="true">
          {result.passed ? <Check /> : <X />}
        </span>
        <div className="fm-quiz-score">
          <p className="t-h4">
            {result.passed ? "Passed" : "Not passed yet"}: {result.score}%
          </p>
          <p className="t-sm" style={{ color: "var(--fm-muted)" }}>
            {quizScoreWords(result)}. The pass mark is {result.passMark}%.
            {!result.passed && left !== null
              ? left === 0
                ? " You've used every try."
                : ` ${left} ${left === 1 ? "try" : "tries"} left.`
              : ""}
          </p>
        </div>
      </div>
      {result.questions.length > 0 && (
        <ol className="fm-quiz-list">
          {result.questions.map((question) => (
            <li
              key={question.fieldId}
              data-correct={question.correct || undefined}
            >
              <span className="fm-quiz-tick">
                {question.correct ? (
                  <Check aria-label="Right" />
                ) : (
                  <X aria-label="Wrong" />
                )}
              </span>
              <div className="fm-quiz-q">
                <p className="t-body">{question.label}</p>
                {question.answer && !question.correct && (
                  <p className="t-sm" style={{ color: "var(--fm-muted)" }}>
                    The answer: {question.answer}
                  </p>
                )}
                {question.explanation && (
                  <p className="t-sm" style={{ color: "var(--fm-muted)" }}>
                    {question.explanation}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
      {onRetake && (
        <div className="fm-actions">
          <button
            type="button"
            className="site-btn t-btn justify-center rounded-[32px]"
            data-variant={tone === "dark" ? "light" : "dark"}
            onClick={onRetake}
          >
            <RotateCcw aria-hidden="true" className="size-4" />
            <span>Retake the quiz</span>
          </button>
        </div>
      )}
    </div>
  );
}

/** The line above a quiz: its pass mark and tries. */
export function QuizIntro({ quiz }: { quiz: PublicQuiz }) {
  return (
    <p className="t-sm fm-quiz-intro" style={{ color: "var(--fm-muted)" }}>
      Quiz · {quiz.questions} {quiz.questions === 1 ? "question" : "questions"}{" "}
      · Pass mark {quiz.passMark}%
      {quiz.attempts !== null
        ? ` · ${quiz.attempts} ${quiz.attempts === 1 ? "try" : "tries"}`
        : ""}
    </p>
  );
}
