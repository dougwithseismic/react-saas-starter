/*
 * Asking to join (PRD 124, part A). Where the community, or one space,
 * asks for approval first, a member who isn't in yet answers its
 * questions here and waits for a moderator. Once they've asked, the card
 * says how it stands: waiting, or declined and when they can ask again.
 */
import {
  type JoinQuestion,
  type JoinState,
  joinAnswersFor,
  joinLimits,
  joinLockText,
} from "@repo/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Lock } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { askToJoin, problemOf, refreshCommunity } from "./queries";

function Question({
  id,
  question,
  value,
  onChange,
}: {
  id: string;
  question: JoinQuestion;
  value: string;
  onChange: (value: string) => void;
}) {
  const label = `${question.label}${question.required ? "" : " (optional)"}`;
  if (question.kind === "choice")
    return (
      <fieldset className="cm-choices">
        <legend className="cm-strong">{label}</legend>
        {question.options.map((option) => (
          <label key={option} className="cm-check">
            <input
              type="radio"
              name={id}
              value={option}
              checked={value === option}
              onChange={() => onChange(option)}
            />
            {option}
          </label>
        ))}
      </fieldset>
    );
  return (
    <div className="cm-field">
      <label htmlFor={id}>{label}</label>
      <textarea
        id={id}
        className="cm-input cm-textarea"
        rows={3}
        value={value}
        maxLength={joinLimits.answer}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

/**
 * The community's or a space's questions, or how the member's request
 * stands. `space` is the space's address; null asks to join the community.
 */
export function JoinCard({
  join,
  space,
  readOnly,
}: {
  join: JoinState;
  space: string | null;
  readOnly: boolean;
}) {
  const id = useId();
  const client = useQueryClient();
  const where = space ? "space" : "community";
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const input = {
    answers: join.questions.map((question) => ({
      questionId: question.id,
      answer: (answers[question.id] ?? "").trim(),
    })),
  };
  const send = useMutation({
    mutationFn: () => askToJoin(space, input),
    onSuccess: () => void refreshCommunity(client),
  });
  if (join.status !== "none" || readOnly)
    return (
      <div
        className="cm-gate"
        role={join.status === "none" ? undefined : "status"}
      >
        <Lock size={18} aria-hidden="true" />
        <p>{joinLockText(join, where)}</p>
      </div>
    );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const checked = joinAnswersFor(join.questions, input);
    setProblem("problem" in checked ? checked.problem : null);
    if (!("problem" in checked)) send.mutate();
  };
  return (
    <form
      className="cm-gate cm-ask"
      onSubmit={submit}
      aria-label={space ? "Ask to join this space" : "Ask to join"}
    >
      <Lock size={18} aria-hidden="true" />
      <p>
        {join.questions.length
          ? joinLockText(join, where)
          : `Ask to join ${space ? "this space" : "the community"} and a moderator will let you in.`}
      </p>
      {join.questions.map((question) => (
        <Question
          key={question.id}
          id={`${id}-${question.id}`}
          question={question}
          value={answers[question.id] ?? ""}
          onChange={(value) =>
            setAnswers((current) => ({ ...current, [question.id]: value }))
          }
        />
      ))}
      {(problem || send.isError) && (
        <p role="alert" className="cm-problem">
          {problem ?? problemOf(send.error)}
        </p>
      )}
      <div className="cm-actions">
        <button
          type="submit"
          className="site-btn"
          data-variant="dark"
          disabled={send.isPending}
        >
          {send.isPending ? "Sending…" : "Ask to join"}
        </button>
      </div>
    </form>
  );
}
