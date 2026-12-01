/*
 * Answers an admin types in (a lead from a call or an email) or corrects in
 * the inbox: one control per answer field, every field shown whatever the
 * rules say and none required, checked with the contract's
 * `checkAdminAnswers` like the server checks them.
 */
import {
  checkAdminAnswers,
  type FormAnswers,
  type FormField,
  type FormValue,
  fileAnswers,
  formatFormValue,
  formOtherValue,
  isOtherAnswer,
  ratingPointLabel,
  ratingRange,
  type Submission,
} from "@repo/contracts";
import {
  Button,
  CheckboxField,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from "@repo/ui";
import { useEffect, useState } from "react";

const inputTypes: Partial<Record<FormField["type"], string>> = {
  email: "email",
  phone: "tel",
  number: "number",
  url: "url",
  date: "date",
};
// Radix Select can't hold an empty value, so "no answer" has its own.
const none = "__none";

/** A stored answer as the editor holds it. */
function editable(value: unknown): FormValue | undefined {
  if (typeof value === "number") return String(value);
  if (typeof value === "string" || typeof value === "boolean") return value;
  if (Array.isArray(value)) return value.map(String);
  return undefined;
}

export const editableAnswers = (
  fields: FormField[],
  submission?: Pick<Submission, "answers">,
): FormAnswers =>
  Object.fromEntries(
    fields.map((field) => [
      field.key,
      editable(submission?.answers[field.key]),
    ]),
  );

function AnswerField({
  field,
  value,
  error,
  onChange,
}: {
  field: FormField;
  value: FormValue | undefined;
  error?: string;
  onChange: (value: FormValue | undefined) => void;
}) {
  const id = `answer-${field.id}`;
  const label = field.label || field.key;
  const text = typeof value === "string" ? value : "";
  switch (field.type) {
    case "textarea":
      return (
        <Field label={label} htmlFor={id} error={error}>
          <Textarea
            id={id}
            rows={3}
            value={text}
            onChange={(event) => onChange(event.target.value)}
          />
        </Field>
      );
    case "select":
    case "radio":
    case "rating": {
      let choices =
        field.type === "rating"
          ? (() => {
              const { min, max } = ratingRange(field);
              return Array.from({ length: max - min + 1 }, (_, index) => ({
                value: String(min + index),
                label: ratingPointLabel(field, min + index),
              }));
            })()
          : [
              ...(field.options ?? []),
              // Other (PRD 95): what they typed stays with it.
              ...(field.type === "radio" && field.other
                ? [
                    isOtherAnswer(text)
                      ? { value: text, label: formatFormValue(field, text) }
                      : {
                          value: formOtherValue,
                          label: field.otherLabel || "Other",
                        },
                  ]
                : []),
            ];
      // An answer to an option since removed still shows, so the check's
      // message under it makes sense.
      if (text && !choices.some((choice) => choice.value === text))
        choices = [
          ...choices,
          { value: text, label: `${text} (no longer offered)` },
        ];
      return (
        <Field label={label} htmlFor={id} error={error}>
          <Select
            value={text || none}
            onValueChange={(next) => onChange(next === none ? "" : next)}
          >
            <SelectTrigger id={id}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={none}>No answer</SelectItem>
              {choices.map((choice) => (
                <SelectItem key={choice.value} value={choice.value}>
                  {choice.label || choice.value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      );
    }
    case "checkboxes": {
      const picked = Array.isArray(value) ? value : [];
      const options = field.options ?? [];
      const said = field.other ? picked.find(isOtherAnswer) : undefined;
      const gone = picked
        .filter(
          (item) =>
            item !== said && !options.some((option) => option.value === item),
        )
        .map((item) => ({ value: item, label: `${item} (no longer offered)` }));
      // Other (PRD 95): what they typed stays with it.
      const other = field.other
        ? [
            said
              ? { value: said, label: formatFormValue(field, [said]) }
              : { value: formOtherValue, label: field.otherLabel || "Other" },
          ]
        : [];
      return (
        <fieldset className="grid gap-2">
          <legend className="mb-2 text-foreground">{label}</legend>
          {[...options, ...other, ...gone].map((option) => (
            <CheckboxField
              key={option.value}
              label={option.label || option.value}
              checked={picked.includes(option.value)}
              onCheckedChange={(on) =>
                onChange(
                  on === true
                    ? [...picked, option.value]
                    : picked.filter((item) => item !== option.value),
                )
              }
            />
          ))}
          {error && (
            <span className="text-[11px] text-destructive" role="alert">
              {error}
            </span>
          )}
        </fieldset>
      );
    }
    case "file": {
      // Files come only from visitors; the editor keeps them as they are.
      const files = fileAnswers(value);
      return (
        <div className="grid gap-1">
          <span className="text-foreground">{label}</span>
          <span className="text-(--fr-text-muted) leading-[1.5]">
            {files.length
              ? `${files.map((file) => file.name).join(", ")}. `
              : "No files. "}
            Only visitors can add files.
          </span>
        </div>
      );
    }
    case "checkbox":
      return (
        <div className="grid gap-1">
          <CheckboxField
            label={label}
            checked={value === true}
            onCheckedChange={(on) => onChange(on === true)}
          />
          {error && (
            <span className="text-[11px] text-destructive" role="alert">
              {error}
            </span>
          )}
        </div>
      );
    default:
      return (
        <Field
          label={label}
          htmlFor={id}
          error={error}
          hint={field.type === "hidden" ? "Hidden from visitors" : undefined}
        >
          <Input
            id={id}
            type={inputTypes[field.type] ?? "text"}
            value={text}
            onChange={(event) => onChange(event.target.value)}
          />
        </Field>
      );
  }
}

/**
 * The answers as a form with Save and Cancel. Saving checks them first and
 * shows any problem under its field; the server's own refusal (a race with
 * a publish) shows above the buttons.
 */
export function AnswerEditor({
  fields,
  initial,
  saveLabel,
  saving,
  error,
  onSave,
  onCancel,
}: {
  fields: FormField[];
  initial: FormAnswers;
  saveLabel: string;
  saving: boolean;
  error?: string | null;
  onSave: (answers: Record<string, FormValue>) => void;
  onCancel: () => void;
}) {
  const [answers, setAnswers] = useState(initial);
  const [problems, setProblems] = useState<Record<string, string>>({});
  // Typing starts in the first answer.
  const first = fields[0]?.id;
  useEffect(() => {
    if (first) document.getElementById(`answer-${first}`)?.focus();
  }, [first]);
  return (
    <form
      noValidate
      data-answers-editor
      className="grid gap-3.5 px-2.5 py-3"
      onSubmit={(event) => {
        event.preventDefault();
        const check = checkAdminAnswers(fields, answers);
        if (!check.ok) {
          setProblems(check.errors);
          const first = fields.find((field) => check.errors[field.key]);
          if (first) document.getElementById(`answer-${first.id}`)?.focus();
          return;
        }
        setProblems({});
        onSave(check.values);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onCancel();
        }
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey))
          event.currentTarget.requestSubmit();
      }}
    >
      {fields.map((field) => (
        <AnswerField
          key={field.key}
          field={field}
          value={answers[field.key]}
          error={problems[field.key]}
          onChange={(value) => {
            setAnswers((current) => ({ ...current, [field.key]: value }));
            if (problems[field.key] || problems[""])
              setProblems(({ [field.key]: _, "": __, ...rest }) => rest);
          }}
        />
      ))}
      {(problems[""] || error) && (
        <p className="text-destructive" role="alert">
          {problems[""] ?? error}
        </p>
      )}
      <div className="flex justify-end gap-2 pt-1">
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          {saveLabel}
        </Button>
      </div>
    </form>
  );
}
