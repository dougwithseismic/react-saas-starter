/*
 * Settings → Quiz (PRD 99, part B1): a form in quiz mode. Each choice,
 * text or number question can have its right answers and an explanation;
 * the form has a pass mark and a number of tries. The answers stay on the
 * server: visitors get the questions, and the server scores each try and
 * only then says what was right. Saved with the draft; Publish puts it
 * live with the fields.
 */
import {
  defaultFormQuiz,
  type FormDefinition,
  type FormDetail,
  type FormField,
  type FormQuiz,
  type FormUpdate,
  formFields,
  isQuizField,
  type QuizAnswer,
  quizLimits,
  quizQuestions,
} from "@repo/contracts";
import {
  Alert,
  CheckboxField,
  Field,
  Input,
  SettingsCard,
  Switch,
  Textarea,
} from "@repo/ui";
import { useId, useState } from "react";

const scoredHow: Record<string, string> = {
  radio: "Tick every answer that counts as right; any one of them scores.",
  select: "Tick every answer that counts as right; any one of them scores.",
  checkboxes:
    "Tick the right answers; they score only by picking exactly these.",
  text: "One accepted answer per line. Case and spacing are ignored.",
  number: "The number that's right.",
};

export function QuizSettingsCard({
  form,
  definition,
  onSave,
}: {
  form: FormDetail;
  definition: FormDefinition;
  onSave: (patch: FormUpdate, delay?: number) => void;
}) {
  const ids = { on: useId(), mark: useId(), tries: useId() };
  // Edited here and saved as it changes; the draft's copy started it.
  const [quiz, setQuiz] = useState<FormQuiz>(
    () => form.quiz ?? defaultFormQuiz,
  );
  const [mark, setMark] = useState(String(quiz.passMark));
  const [tries, setTries] = useState(quiz.attempts?.toString() ?? "");
  const change = (next: FormQuiz, delay = 600) => {
    setQuiz(next);
    onSave({ quiz: next }, delay);
  };
  const setAnswer = (field: FormField, answer: Partial<QuizAnswer>) => {
    const current = quiz.answers[field.id] ?? { correct: [], explanation: "" };
    change(
      {
        ...quiz,
        answers: { ...quiz.answers, [field.id]: { ...current, ...answer } },
      },
      900,
    );
  };
  const fields = formFields(definition).filter((field) =>
    isQuizField(field.type),
  );
  const scored = quizQuestions(formFields(definition), quiz).length;
  return (
    <SettingsCard
      title="Quiz"
      description="Score each answer, show a mark against a pass mark, and let people retake it. A lesson in a course can be completed by passing it."
    >
      <span className="flex items-center justify-between gap-3">
        <label htmlFor={ids.on} className="grid gap-0.5">
          <span className="text-foreground">Quiz mode</span>
          <span className="text-muted-foreground leading-[1.5]">
            People sign in to take it, so their tries count. The right answers
            never reach the page before they send.
          </span>
        </label>
        <Switch
          id={ids.on}
          checked={quiz.enabled}
          onCheckedChange={(enabled) => change({ ...quiz, enabled }, 0)}
        />
      </span>
      {quiz.enabled && (
        <>
          <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
            <Field
              label="Pass mark"
              htmlFor={ids.mark}
              hint="The share of scored questions to get right."
            >
              <span className="flex items-center gap-1.5">
                <Input
                  id={ids.mark}
                  inputMode="numeric"
                  className="w-20 tabular-nums"
                  value={mark}
                  onChange={(event) => {
                    const typed = event.target.value.replace(/[^0-9]/g, "");
                    setMark(typed);
                    const value = Number(typed);
                    if (typed && value >= 0 && value <= 100)
                      change({ ...quiz, passMark: value }, 900);
                  }}
                  onBlur={() => setMark(String(quiz.passMark))}
                />
                <span className="text-muted-foreground">%</span>
              </span>
            </Field>
            <Field
              label="Tries each"
              htmlFor={ids.tries}
              hint="Leave empty for as many as they like."
            >
              <Input
                id={ids.tries}
                inputMode="numeric"
                className="w-20 tabular-nums"
                placeholder="Any"
                value={tries}
                onChange={(event) => {
                  const typed = event.target.value.replace(/[^0-9]/g, "");
                  setTries(typed);
                  if (!typed) return change({ ...quiz, attempts: null }, 900);
                  const value = Number(typed);
                  if (value >= 1 && value <= quizLimits.attempts)
                    change({ ...quiz, attempts: value }, 900);
                }}
                onBlur={() => setTries(quiz.attempts?.toString() ?? "")}
              />
            </Field>
          </div>
          {fields.length === 0 ? (
            <Alert tone="warning" title="Nothing to score yet">
              Add a single or multiple choice, dropdown, short text or number
              question on Build, then set its right answer here.
            </Alert>
          ) : (
            <>
              {scored === 0 && (
                <Alert tone="warning" title="No right answers yet">
                  Set the right answer for at least one question. Questions
                  without one aren't scored.
                </Alert>
              )}
              <ol className="grid gap-3" aria-label="Right answers">
                {fields.map((field, index) => (
                  <QuestionAnswer
                    key={field.id}
                    number={index + 1}
                    field={field}
                    answer={quiz.answers[field.id]}
                    onChange={(answer) => setAnswer(field, answer)}
                  />
                ))}
              </ol>
              <p className="text-muted-foreground">
                {scored} of {fields.length}{" "}
                {fields.length === 1 ? "question is" : "questions are"} scored.
                Changes go live with the form's next Publish.
              </p>
            </>
          )}
        </>
      )}
    </SettingsCard>
  );
}

function QuestionAnswer({
  number,
  field,
  answer,
  onChange,
}: {
  number: number;
  field: FormField;
  answer: QuizAnswer | undefined;
  onChange: (answer: Partial<QuizAnswer>) => void;
}) {
  const ids = { answer: useId(), why: useId() };
  const correct = answer?.correct ?? [];
  const [text, setText] = useState(correct.join("\n"));
  const [why, setWhy] = useState(answer?.explanation ?? "");
  const choices =
    field.type === "radio" ||
    field.type === "select" ||
    field.type === "checkboxes";
  return (
    <li
      className="grid gap-2 rounded-[10px] border border-(--fr-card-border) p-3"
      data-question={field.key}
    >
      <span className="flex min-w-0 items-baseline gap-1.5">
        <span className="text-(--fr-text-muted) tabular-nums">{number}.</span>
        <span className="min-w-0 flex-1 font-[550] text-foreground">
          {field.label || field.key}
        </span>
        {correct.length === 0 && (
          <span className="whitespace-nowrap text-(--fr-text-muted) text-[11px]">
            Not scored
          </span>
        )}
      </span>
      <span className="text-muted-foreground leading-[1.5]">
        {scoredHow[field.type]}
      </span>
      {choices ? (
        (field.options ?? []).length === 0 ? (
          <span className="text-muted-foreground">
            This question has no options yet.
          </span>
        ) : (
          <fieldset
            className="m-0 grid gap-1.5 border-0 p-0"
            aria-label={`Right answers to ${field.label || field.key}`}
          >
            {(field.options ?? []).map((option) => (
              <CheckboxField
                key={option.value}
                label={option.label || option.value}
                checked={correct.includes(option.value)}
                onCheckedChange={(checked) =>
                  onChange({
                    correct:
                      checked === true
                        ? [...correct, option.value]
                        : correct.filter((value) => value !== option.value),
                  })
                }
              />
            ))}
          </fieldset>
        )
      ) : (
        <Field
          label={field.type === "number" ? "Right number" : "Accepted answers"}
          htmlFor={ids.answer}
        >
          {field.type === "number" ? (
            <Input
              id={ids.answer}
              inputMode="decimal"
              className="w-32 tabular-nums"
              value={text}
              onChange={(event) => {
                const typed = event.target.value.replace(/[^0-9.-]/g, "");
                setText(typed);
                if (typed === "") onChange({ correct: [] });
                else if (Number.isFinite(Number(typed)))
                  onChange({ correct: [typed] });
              }}
            />
          ) : (
            <Textarea
              id={ids.answer}
              rows={2}
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                onChange({
                  correct: event.target.value
                    .split("\n")
                    .map((line) => line.trim())
                    .filter(Boolean)
                    .slice(0, quizLimits.accepted)
                    .map((line) => line.slice(0, quizLimits.answer)),
                });
              }}
            />
          )}
        </Field>
      )}
      <Field
        label="Explanation"
        htmlFor={ids.why}
        optional
        hint="Shown with their mark after they send."
      >
        <Textarea
          id={ids.why}
          rows={2}
          maxLength={quizLimits.explanation}
          value={why}
          onChange={(event) => {
            setWhy(event.target.value);
            onChange({ explanation: event.target.value });
          }}
        />
      </Field>
    </li>
  );
}
