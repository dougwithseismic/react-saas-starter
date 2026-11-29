/*
 * New form (PRD 73): a gallery of templates, each previewed as visitors
 * would see it. One click makes the draft and opens the builder.
 */
import { type FormTemplate, formFields, formTemplates } from "@repo/contracts";
import { Button, cn, Spinner, toast } from "@repo/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { useMemo } from "react";
import { createForm, formOptions, formsQueryKey } from "../api";
import { FormRenderer } from "../renderer";
import { SiteFrame } from "./frame";

function TemplateCard({
  template,
  highlighted,
  pending,
  disabled,
  onPick,
}: {
  template: FormTemplate;
  highlighted: boolean;
  pending: boolean;
  disabled: boolean;
  onPick: () => void;
}) {
  const definition = useMemo(() => template.definition(), [template]);
  const questions = formFields(definition).filter(
    (field) =>
      field.type !== "heading" &&
      field.type !== "paragraph" &&
      field.type !== "hidden",
  ).length;
  const steps = definition.steps.length;
  return (
    // The preview holds a real form (and its button), so the card is a div
    // with one button stretched over it rather than a button around it.
    <div
      className={cn(
        "group relative grid overflow-hidden rounded-(--fr-radius-lg,12px) border border-(--fr-card-border) bg-panel text-left shadow-card transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:border-tint/60 has-focus-visible:border-tint has-focus-visible:ring-2 has-focus-visible:ring-ring has-disabled:cursor-wait",
        highlighted && "border-tint ring-2 ring-ring",
      )}
    >
      <div
        aria-hidden="true"
        inert
        className="pointer-events-none relative h-52 overflow-hidden border-(--fr-card-border) border-b"
      >
        {template.id === "blank" ? (
          <div className="grid h-full place-items-center bg-(--fr-input) text-(--fr-text-muted)">
            Start from nothing
          </div>
        ) : (
          <SiteFrame className="h-full">
            <div className="w-[560px] origin-top-left scale-50 p-10">
              <FormRenderer definition={definition} mode="editing" />
            </div>
          </SiteFrame>
        )}
        <div className="absolute inset-x-0 bottom-0 h-12 bg-linear-to-t from-panel to-transparent" />
        {pending && (
          <div className="absolute inset-0 grid place-items-center bg-panel/70">
            <Spinner />
          </div>
        )}
      </div>
      <div className="grid gap-1 px-3 pt-2.5 pb-3">
        <button
          type="button"
          onClick={onPick}
          disabled={disabled}
          aria-busy={pending || undefined}
          className="text-left font-[550] text-foreground outline-none after:absolute after:inset-0 after:content-[''] disabled:cursor-wait"
        >
          {template.name}
        </button>
        <span className="line-clamp-2 text-muted-foreground leading-[1.5]">
          {template.description}
        </span>
        {template.id !== "blank" && (
          <span className="text-(--fr-text-muted)">
            {questions} {questions === 1 ? "question" : "questions"}
            {steps > 1 ? ` · ${steps} steps` : ""}
          </span>
        )}
      </div>
    </div>
  );
}

export default function NewFormPage() {
  const search = useSearch({ from: "/admin/forms/new" });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const create = useMutation({
    mutationFn: (template: FormTemplate) =>
      createForm({
        name: template.id === "blank" ? "Untitled form" : template.name,
        template: template.id,
      }),
    onSuccess: (form) => {
      queryClient.setQueryData(formOptions(form.id).queryKey, form);
      void queryClient.invalidateQueries({ queryKey: formsQueryKey });
      void navigate({
        to: "/admin/forms/$formId",
        params: { formId: form.id },
      });
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-12.75 shrink-0 items-center gap-2 border-border border-b px-2.5">
        <Button asChild variant="ghost" size="icon" aria-label="All forms">
          <Link to="/admin/forms">
            <ArrowLeft />
          </Link>
        </Button>
        <h1 className="font-[550] text-[12px] text-foreground">New form</h1>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="mx-auto grid max-w-[1100px] gap-5 p-5">
          <div className="grid gap-1">
            <h2 className="font-[550] text-[14px] text-foreground">
              Pick a starting point
            </h2>
            <p className="text-muted-foreground">
              Every template is yours to change: add steps, rules and fields,
              and rename anything. Nothing is live until you publish.
            </p>
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4">
            {formTemplates.map((template) => (
              <TemplateCard
                key={template.id}
                template={template}
                highlighted={search.template === template.id}
                pending={
                  create.isPending && create.variables?.id === template.id
                }
                disabled={create.isPending}
                onPick={() => create.mutate(template)}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
