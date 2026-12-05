/*
 * A newsletter post's poll in the editor (PRD 120): the question, two to
 * ten answers, one or several each, a closing time and who sees the
 * counts. It comes at the end of what each reader gets (before a sealed
 * paywall), on the page and in the email. Once a post has gone out, an edit that takes an answer away (or
 * makes a poll of several answers one answer each) says what it costs.
 */
import {
  type Poll,
  type PollSettings,
  pollEditLosses,
  pollLimits,
  pollResultsChoices,
  pollResultsLabels,
  settlePoll,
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
} from "@repo/ui";
import { BarChart3, Plus, X } from "lucide-react";
import { useId } from "react";
import {
  canAddAnswer,
  canRemoveAnswer,
  isoOfLocalInput,
  localInputOf,
  withAnswer,
  withAnswerLabel,
  withoutAnswer,
} from "../../polls/draft";

/** What saving this poll costs the votes the saved one has, as the server settles it. */
function lossesOf(saved: Poll | null, draft: PollSettings) {
  const lost = pollEditLosses(saved, settlePoll(draft, saved));
  if (lost.all)
    return "Saving makes it one answer each, so every vote so far is cleared.";
  const gone = (saved?.answers ?? []).filter((answer) =>
    lost.answers.includes(answer.id),
  );
  if (!gone.length) return null;
  return `Saving deletes the votes for ${gone
    .map((answer) => `“${answer.label}”`)
    .join(", ")}.`;
}

export function PollFields({
  value,
  saved,
  error,
  onChange,
  onRemove,
}: {
  value: PollSettings;
  /** The poll as last saved, for what an edit costs its votes. */
  saved: Poll | null;
  error?: string | null;
  onChange: (poll: PollSettings) => void;
  onRemove: () => void;
}) {
  const id = useId();
  const losses = lossesOf(saved, value);
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className="grid gap-4 rounded-md border border-(--fr-card-border) px-4 py-4"
    >
      <div className="flex items-center gap-2">
        <BarChart3 className="size-4 text-muted-foreground" aria-hidden />
        <h2 id={`${id}-heading`} className="font-[550] text-foreground">
          Poll
        </h2>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="ml-auto"
          onClick={onRemove}
        >
          Remove the poll
        </Button>
      </div>
      <Field label="Question" htmlFor={`${id}-question`} error={error}>
        <Input
          id={`${id}-question`}
          value={value.question}
          maxLength={pollLimits.question}
          aria-invalid={!!error || undefined}
          onChange={(event) =>
            onChange({ ...value, question: event.target.value })
          }
        />
      </Field>
      <fieldset className="grid gap-2">
        <legend className="mb-2 text-foreground">Answers</legend>
        {value.answers.map((answer, index) => (
          <div
            // An answer's id is the server's, once saved; its place until then.
            key={answer.id ?? `new-${index}`}
            className="flex items-center gap-2"
          >
            <Input
              aria-label={`Answer ${index + 1}`}
              value={answer.label}
              maxLength={pollLimits.answer}
              onChange={(event) =>
                onChange(withAnswerLabel(value, index, event.target.value))
              }
            />
            {canRemoveAnswer(value) && (
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={`Remove answer ${index + 1}`}
                onClick={() => onChange(withoutAnswer(value, index))}
              >
                <X />
              </Button>
            )}
          </div>
        ))}
        {canAddAnswer(value) && (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="justify-self-start"
            onClick={() => onChange(withAnswer(value))}
          >
            <Plus />
            Add an answer
          </Button>
        )}
      </fieldset>
      <CheckboxField
        label="Readers can choose more than one"
        description="In the email, each answer they click is added to the others."
        checked={value.multiple}
        onCheckedChange={(checked) =>
          onChange({ ...value, multiple: checked === true })
        }
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Closes"
          htmlFor={`${id}-closes`}
          hint="Empty keeps it open."
        >
          <Input
            id={`${id}-closes`}
            type="datetime-local"
            value={localInputOf(value.closesAt)}
            onChange={(event) =>
              onChange({
                ...value,
                closesAt: isoOfLocalInput(event.target.value),
              })
            }
          />
        </Field>
        <Field label="Results show" htmlFor={`${id}-results`}>
          <Select
            value={value.results}
            onValueChange={(next) =>
              onChange({ ...value, results: next as PollSettings["results"] })
            }
          >
            <SelectTrigger id={`${id}-results`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {pollResultsChoices.map((choice) => (
                <SelectItem key={choice} value={choice}>
                  {pollResultsLabels[choice]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
      <p className="text-[12px] text-muted-foreground leading-[1.5]">
        Readers vote on the post's page when signed in, or with one click in the
        email. The counts are in Results.
      </p>
      {losses && (
        <p role="status" className="text-[13px] text-destructive">
          {losses}
        </p>
      )}
    </section>
  );
}
