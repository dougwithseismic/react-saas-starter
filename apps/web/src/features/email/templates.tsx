/*
 * Templates for posts and automation emails (PRD 145, part B), as the
 * screens that start from one or save one show them: each drawn live in the
 * brand, the six starting ones first, then the ones admins saved.
 */
import {
  type EmailSavedTemplateInput,
  type EmailStarterContent,
  emailSavedTemplateSchema,
  emailTemplateLimits,
} from "@repo/contracts";
import {
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Input,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { FilePlus2 } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import { ApiError } from "../../lib/auth-client";
import { queryClient } from "../../lib/query-client";
import { EmailThumbnail } from "./admin/shared";
import {
  emailLibraryApi,
  emailLibraryKey,
  emailLibraryOptions,
  emailLibraryPreviewOptions,
} from "./queries";

/** A template chosen to start from: its name and words. */
export type ChosenTemplate = EmailStarterContent & { id: string; name: string };

/** A template drawn small once it scrolls near, as it arrives. */
export function TemplateThumbnail({
  id,
  name,
  updatedAt,
  className,
}: {
  id: string;
  name: string;
  updatedAt?: string;
  className?: string;
}) {
  return (
    <EmailThumbnail
      query={emailLibraryPreviewOptions(id, updatedAt)}
      title={`${name}, drawn in your email design`}
      failed="It couldn't be drawn"
      className={cn("h-40", className)}
    />
  );
}

/**
 * The templates to start from, as a list of choices: "Blank" first, then
 * the starting templates and the saved ones, each drawn.
 */
export function TemplateChooser({
  value,
  onChange,
  fits,
  blank = true,
}: {
  /** The chosen template's id; null for a blank start. */
  value: string | null;
  onChange: (template: ChosenTemplate | null) => void;
  /** Why a template can't be used here, or null when it can. */
  fits?: (template: ChosenTemplate) => string | null;
  /** Whether "Blank" is a choice. */
  blank?: boolean;
}) {
  const library = useQuery(emailLibraryOptions);
  if (library.isError)
    return <QueryError error={library.error} retry={() => library.refetch()} />;
  if (!library.data) return <Loading />;
  const choices: (ChosenTemplate & {
    description: string;
    updatedAt?: string;
  })[] = [
    ...library.data.starters.map((starter) => ({
      ...starter,
      id: starter.key,
    })),
    ...library.data.saved.map((saved) => ({
      ...saved,
      description: saved.updatedBy
        ? `Saved by ${saved.updatedBy}`
        : "Saved as a template",
    })),
  ];
  return (
    <div
      role="radiogroup"
      aria-label="Start from"
      className="grid max-h-[min(460px,55vh)] gap-2.5 overflow-y-auto p-0.5 sm:grid-cols-3"
    >
      {blank && (
        <Choice
          selected={value === null}
          name="Blank"
          description="Start with nothing."
          onSelect={() => onChange(null)}
        >
          <div className="flex h-40 items-center justify-center border-(--fr-card-border) border-b bg-muted text-muted-foreground">
            <FilePlus2 aria-hidden className="size-6" />
          </div>
        </Choice>
      )}
      {choices.map((choice) => {
        const problem = fits?.(choice) ?? null;
        return (
          <Choice
            key={choice.id}
            selected={value === choice.id}
            name={choice.name}
            description={problem ?? choice.description}
            disabled={problem !== null}
            onSelect={() =>
              onChange({
                id: choice.id,
                name: choice.name,
                subject: choice.subject,
                preheader: choice.preheader,
                body: choice.body,
                // Built in Design (PRD 146): its design comes with it.
                design: choice.design ?? null,
              })
            }
          >
            <TemplateThumbnail
              id={choice.id}
              name={choice.name}
              updatedAt={choice.updatedAt}
            />
          </Choice>
        );
      })}
    </div>
  );
}

function Choice({
  selected,
  name,
  description,
  disabled,
  onSelect,
  children,
}: {
  selected: boolean;
  name: string;
  description: string;
  disabled?: boolean;
  onSelect: () => void;
  children: ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a card with a drawing in it, chosen like a radio
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={name}
      disabled={disabled}
      onClick={onSelect}
      className={cn(
        "flex min-w-0 flex-col overflow-hidden rounded-lg border bg-card text-left outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
        selected
          ? "border-(--fr-tint) ring-(--fr-tint) ring-1"
          : "border-(--fr-card-border) hover:border-(--fr-text-muted)",
      )}
    >
      {children}
      <span className="grid gap-0.5 p-2.5">
        <span className="font-[550] text-foreground">{name}</span>
        <span className="text-[12px] text-muted-foreground leading-[1.4]">
          {description}
        </span>
      </span>
    </button>
  );
}

/**
 * Puts a template's subject, preview line and words in an email being
 * written, in place of what it has: an automation's email step.
 */
export function UseTemplateDialog({
  open,
  onOpenChange,
  onUse,
  fits,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUse: (template: ChosenTemplate) => void;
  fits?: (template: ChosenTemplate) => string | null;
}) {
  const [chosen, setChosen] = useState<ChosenTemplate | null>(null);
  const close = (next: boolean) => {
    if (!next) setChosen(null);
    onOpenChange(next);
  };
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="w-[min(760px,calc(100%-32px))]">
        <div className="grid gap-1 pr-8">
          <DialogTitle>Start from a template</DialogTitle>
          <DialogDescription>
            Its subject, preview line and words take the place of this email's.
            Discard changes puts back what it had, before you save.
          </DialogDescription>
        </div>
        {open && (
          <TemplateChooser
            value={chosen?.id ?? null}
            onChange={setChosen}
            fits={fits}
            blank={false}
          />
        )}
        <DialogFooter>
          <Button
            variant="secondary"
            type="button"
            onClick={() => close(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!chosen}
            onClick={() => {
              if (!chosen) return;
              onUse(chosen);
              close(false);
            }}
          >
            Use this template
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Saves an email's words as a template, under a name. */
export function SaveTemplateDialog({
  open,
  onOpenChange,
  content,
  suggestedName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  content: EmailStarterContent;
  suggestedName: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {open && (
          <SaveTemplateForm
            content={content}
            suggestedName={suggestedName}
            onDone={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function SaveTemplateForm({
  content,
  suggestedName,
  onDone,
}: {
  content: EmailStarterContent;
  suggestedName: string;
  onDone: () => void;
}) {
  return (
    <TemplateNameForm
      title="Save as a template"
      description="Its subject, preview line and words, for new newsletter posts and automation emails to start from. Changing it later doesn't change what started from it."
      submitLabel="Save template"
      initialName={suggestedName}
      save={(name) => {
        const input: EmailSavedTemplateInput = {
          name,
          subject: content.subject.slice(0, emailTemplateLimits.subject),
          preheader: content.preheader.slice(0, emailTemplateLimits.preheader),
          body: content.body,
          // Built in Design (PRD 146), the design is kept with the words.
          design: content.design ?? null,
        };
        return post(emailLibraryApi, emailSavedTemplateSchema, input);
      }}
      onSaved={(saved) =>
        toast.success(
          `Saved as "${saved.name}": new posts and automation emails can start from it`,
        )
      }
      onDone={onDone}
    />
  );
}

/**
 * A template's name, asked for in a dialog: saving one, or renaming one.
 * The list is refreshed once it's saved.
 */
export function TemplateNameForm<T>({
  title,
  description,
  submitLabel,
  initialName,
  save,
  onSaved,
  onDone,
}: {
  title: string;
  description: string;
  submitLabel: string;
  initialName: string;
  save: (name: string) => Promise<T>;
  onSaved?: (saved: T) => void;
  onDone: () => void;
}) {
  const id = useId();
  const [name, setName] = useState(
    initialName.slice(0, emailTemplateLimits.name),
  );
  const [error, setError] = useState<string | null>(null);
  const saving = useMutation({
    mutationFn: () => save(name.trim()),
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: emailLibraryKey });
      onSaved?.(saved);
      onDone();
    },
    onError: (failure) => {
      if (failure instanceof ApiError && failure.status < 500)
        setError(failure.message);
      else toast.error(failure.message);
    },
  });
  return (
    <form
      className="grid gap-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!name.trim()) return setError("Name the template");
        saving.mutate();
      }}
    >
      <div className="grid gap-1">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </div>
      <Field label="Template name" htmlFor={id} error={error}>
        <Input
          id={id}
          autoFocus
          maxLength={emailTemplateLimits.name}
          value={name}
          aria-invalid={!!error || undefined}
          onChange={(event) => {
            setName(event.target.value);
            setError(null);
          }}
        />
      </Field>
      <DialogFooter>
        <Button variant="secondary" type="button" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" loading={saving.isPending}>
          {submitLabel}
        </Button>
      </DialogFooter>
    </form>
  );
}
