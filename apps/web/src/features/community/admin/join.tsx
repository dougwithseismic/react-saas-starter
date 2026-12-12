/*
 * Admin → Community, PRD 124 part A: asking people a few questions before
 * they join the community, or one space, and approving each request from
 * the moderation queue. The questions editor is shared with the space
 * dialog, where a space asks its own.
 */
import {
  type AdminCommunity,
  communityHref,
  type JoinQuestion,
  type JoinSettings,
  joinLimits,
  joinQuestionKindLabels,
  joinQuestionKinds,
  joinSettingsSchema,
} from "@repo/contracts";
import {
  Badge,
  Button,
  CheckboxField,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsCard,
  Switch,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useId, useState } from "react";
import { adminCommunity, adminCommunityOptions } from "../queries";

/** A list's answers as the editor shows them: one a line. */
export const linesOf = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

/** The first thing wrong with the settings, or null. */
export function joinProblem(join: JoinSettings): string | null {
  const parsed = joinSettingsSchema.safeParse(join);
  if (parsed.success) return null;
  const issue = parsed.error.issues[0];
  const index = issue?.path[1];
  const where = typeof index === "number" ? `Question ${index + 1}: ` : "";
  return `${where}${issue?.message ?? "Check the questions"}`;
}

function QuestionRow({
  question,
  index,
  disabled,
  onChange,
  onRemove,
}: {
  question: JoinQuestion;
  index: number;
  disabled: boolean;
  onChange: (question: JoinQuestion) => void;
  onRemove: () => void;
}) {
  const ids = { label: useId(), kind: useId(), options: useId() };
  // Kept as typed, so a blank line can be added before it's filled in.
  const [options, setOptions] = useState(question.options.join("\n"));
  return (
    <li className="grid gap-2 py-2.5">
      <div className="grid gap-2 sm:grid-cols-[1fr_160px_auto] sm:items-end">
        <Field label={`Question ${index + 1}`} htmlFor={ids.label}>
          <Input
            id={ids.label}
            value={question.label}
            maxLength={joinLimits.label}
            disabled={disabled}
            placeholder="What brings you here?"
            onChange={(event) =>
              onChange({ ...question, label: event.target.value })
            }
          />
        </Field>
        <Field label="Answer" htmlFor={ids.kind}>
          <Select
            value={question.kind}
            disabled={disabled}
            onValueChange={(value) => {
              const kind = value as JoinQuestion["kind"];
              onChange({
                ...question,
                kind,
                options: kind === "choice" ? linesOf(options) : [],
              });
            }}
          >
            <SelectTrigger id={ids.kind} className="w-full min-w-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {joinQuestionKinds.map((kind) => (
                <SelectItem key={kind} value={kind}>
                  {joinQuestionKindLabels[kind]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {!disabled && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Remove question ${index + 1}`}
            onClick={onRemove}
          >
            <Trash2 aria-hidden />
          </Button>
        )}
      </div>
      {question.kind === "choice" && (
        <Field
          label="Answers to choose from"
          htmlFor={ids.options}
          hint={`One a line, from 2 to ${joinLimits.options}`}
        >
          <Textarea
            id={ids.options}
            rows={3}
            value={options}
            disabled={disabled}
            onChange={(event) => {
              setOptions(event.target.value);
              onChange({ ...question, options: linesOf(event.target.value) });
            }}
          />
        </Field>
      )}
      <CheckboxField
        label="Needs an answer"
        checked={question.required}
        disabled={disabled}
        onCheckedChange={(checked) =>
          onChange({ ...question, required: checked === true })
        }
      />
    </li>
  );
}

/** The questions, to change, add to and remove. */
export function JoinQuestionsEditor({
  questions,
  disabled,
  onChange,
}: {
  questions: JoinQuestion[];
  disabled: boolean;
  onChange: (questions: JoinQuestion[]) => void;
}) {
  return (
    <div className="grid gap-1">
      {questions.length === 0 ? (
        <p className="text-muted-foreground">
          No questions: people ask to join with one click, and a moderator lets
          them in.
        </p>
      ) : (
        <ol className="grid divide-y divide-(--fr-panel-divider)">
          {questions.map((question, index) => (
            <QuestionRow
              key={question.id}
              question={question}
              index={index}
              disabled={disabled}
              onChange={(next) =>
                onChange(
                  questions.map((each) => (each.id === next.id ? next : each)),
                )
              }
              onRemove={() =>
                onChange(questions.filter((each) => each.id !== question.id))
              }
            />
          ))}
        </ol>
      )}
      {!disabled && questions.length < joinLimits.questions && (
        <Button
          type="button"
          variant="secondary"
          className="justify-self-start"
          onClick={() =>
            onChange([
              ...questions,
              {
                id: `q-${crypto.randomUUID().slice(0, 8)}`,
                label: "",
                kind: "text",
                options: [],
                required: true,
              },
            ])
          }
        >
          <Plus aria-hidden /> Add a question
        </Button>
      )}
    </div>
  );
}

/**
 * The switch that asks for approval, and its questions while it's on (or
 * while one is wrong, so it can be put right before saving).
 */
export function JoinSettingsFields({
  join,
  onChange,
  disabled = false,
  label,
  hint,
}: {
  join: JoinSettings;
  onChange: (join: JoinSettings) => void;
  disabled?: boolean;
  label: string;
  hint: string;
}) {
  const id = useId();
  return (
    <>
      <div className="flex items-start gap-3">
        <Switch
          id={id}
          checked={join.on}
          disabled={disabled}
          onCheckedChange={(on) => onChange({ ...join, on })}
          className="mt-0.5"
        />
        <label htmlFor={id} className="grid gap-0.5">
          <span className="font-[550] text-foreground">{label}</span>
          <span className="text-muted-foreground">{hint}</span>
        </label>
      </div>
      {(join.on || joinProblem(join)) && (
        <JoinQuestionsEditor
          questions={join.questions}
          disabled={disabled}
          onChange={(questions) => onChange({ ...join, questions })}
        />
      )}
    </>
  );
}

/** Whether the community asks before letting people in, and what. */
export function JoiningCard({
  data,
  readOnly,
}: {
  data: AdminCommunity;
  readOnly: boolean;
}) {
  const client = useQueryClient();
  const saved = data.settings.join;
  const [join, setJoin] = useState<JoinSettings>(saved);
  // What's wrong shows once Save is pressed, not while a question that was
  // just added waits to be written; once it's put right, the next one
  // added waits again (`edit`).
  const [tried, setTried] = useState(false);
  const problem = joinProblem(join);
  const changed = JSON.stringify(join) !== JSON.stringify(saved);
  const save = useMutation({
    mutationFn: (next: JoinSettings) =>
      adminCommunity.saveSettings({ join: next }),
    onSuccess: (settings) => {
      setJoin(settings.join);
      setTried(false);
      void client.invalidateQueries({
        queryKey: adminCommunityOptions.queryKey,
      });
      toast.success("Saved");
    },
    onError: (failure) => toast.error(failure.message),
  });
  const edit = (next: JoinSettings) => {
    setJoin(next);
    if (!joinProblem(next)) setTried(false);
  };
  const waiting = data.reports.joins;
  return (
    <section id="joining">
      <SettingsCard
        find="join"
        title="Joining"
        description="Ask people a few questions before they join, and let each one in from the moderation queue. Turning it on lets in everyone who's already taken part; turning it off lets in everyone waiting. A space can ask its own questions too, in its settings."
      >
        <p className="flex flex-wrap items-center gap-2">
          {waiting > 0 && (
            <Badge variant="warning">
              {waiting === 1
                ? "1 request waiting"
                : `${waiting} requests waiting`}
            </Badge>
          )}
          <a
            href={communityHref.moderation(data.settings.path)}
            target="_blank"
            rel="noreferrer"
            className="text-tint hover:underline"
          >
            Open the moderation queue
          </a>
        </p>
        <JoinSettingsFields
          join={join}
          onChange={edit}
          disabled={readOnly}
          label="Approve new members first"
          hint="Until they're approved, every space is locked to them. Admins, moderators and the team aren't asked."
        />
        {tried && changed && problem && (
          <p role="alert" className="text-destructive">
            {problem}
          </p>
        )}
        {!readOnly && (
          <Button
            type="button"
            className="justify-self-start"
            disabled={!changed}
            loading={save.isPending}
            onClick={() => {
              setTried(true);
              if (!problem) save.mutate(join);
            }}
          >
            Save
          </Button>
        )}
      </SettingsCard>
    </section>
  );
}
