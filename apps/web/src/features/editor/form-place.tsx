/*
 * A Form block's form, chosen and made where it's used (PRD 88, part A):
 * the site's forms to search, each with its status and how many questions
 * it asks; a new draft named after the page or overlay, with an email
 * field; its fields in a sheet over the editor; and which screen the
 * canvas shows, the form or its Thank you, Error or Closed screen.
 */
import { useNode } from "@craftjs/core";
import {
  type FormSummary,
  formScreenKinds,
  formScreenLabels,
  formStatusLabels,
  isOverlaySlug,
  isReadOnly,
} from "@repo/contracts";
import {
  Button,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  Popover,
  PopoverContent,
  PopoverTrigger,
  PropertyRow,
  Segmented,
  SegmentedItem,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { Check, ChevronDown, PencilLine, Plus, X } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { pageOptions } from "../admin/queries";
import { sessionOptions } from "../auth/queries";
import {
  createForm,
  formOptions,
  formsOptions,
  formsQueryKey,
} from "../forms/api";
import { type ShownFormScreen, useFormScreen } from "../site/kit/form-screen";

// The builder is big: it loads when the sheet first opens.
const preloadSheet = () => import("../forms/admin/fields-sheet");
const FieldsSheet = lazy(preloadSheet);

const questions = (count: number) =>
  count === 1 ? "1 question" : `${count} questions`;

/** A new form's name: the overlay's own, or the page's with "form". */
export function newFormName(page: { title: string; slug: string } | undefined) {
  const title = page?.title.trim();
  if (!title) return "New form";
  return (isOverlaySlug(page?.slug ?? "") ? title : `${title} form`).slice(
    0,
    120,
  );
}

function Status({ status }: { status: FormSummary["status"] }) {
  return (
    <span
      className={
        status === "live"
          ? "text-(--fr-text-muted)"
          : status === "closed"
            ? "text-warning"
            : "text-(--fr-text-muted) italic"
      }
    >
      {formStatusLabels[status]}
    </span>
  );
}

export function FormPlace({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string | undefined;
  onChange: (formId: string | undefined) => void;
}) {
  const { id: nodeId } = useNode();
  const queryClient = useQueryClient();
  const forms = useQuery(formsOptions);
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const { pageId } = useParams({ strict: false }) as { pageId?: string };
  const page = useQuery({
    ...pageOptions(pageId ?? ""),
    enabled: Boolean(pageId),
  });
  const [shown, show] = useFormScreen(nodeId);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const list = forms.data?.forms ?? [];
  const current = list.find((form) => form.id === value);
  const pick = (formId: string | undefined) => {
    setOpen(false);
    if (formId !== value) show("form");
    onChange(formId);
  };
  const make = useMutation({
    mutationFn: () =>
      createForm({ name: newFormName(page.data), template: "email" }),
    onSuccess: (form) => {
      queryClient.setQueryData(formOptions(form.id).queryKey, form);
      void queryClient.invalidateQueries({
        queryKey: formsQueryKey,
        exact: true,
      });
      pick(form.id);
      toast.success(`Made the draft form “${form.name}”`, {
        description: `Add questions with Edit fields. Publish offers to publish it with the ${isOverlaySlug(page.data?.slug ?? "") ? "overlay" : "page"}.`,
      });
    },
    onError: (failure) => toast.error(failure.message),
  });
  const name = current
    ? current.name
    : value && !forms.isPending
      ? "Deleted form"
      : forms.isPending
        ? "Loading…"
        : "Choose a form";
  return (
    <div className="grid gap-1.5 pb-1.5">
      <PropertyRow label={label}>
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={`${label}: ${name}`}
              disabled={forms.isPending}
              className="flex h-7.5 w-full min-w-0 items-center gap-1.5 rounded-md bg-input pr-2 pl-[7px] text-left text-(--fr-input-text) outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              <span
                className={`min-w-0 flex-1 truncate ${current ? "" : "text-(--fr-input-placeholder)"}`}
              >
                {name}
              </span>
              {current && current.status !== "live" && (
                <span className="shrink-0 text-[11px]">
                  <Status status={current.status} />
                </span>
              )}
              <ChevronDown className="size-2 shrink-0 text-muted-foreground" />
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-72 overflow-hidden p-0">
            <Command>
              <CommandInput
                placeholder="Search forms"
                aria-label="Search forms"
                className="text-[13px]!"
              />
              <CommandList className="max-h-[min(320px,50vh)]">
                <CommandEmpty>No form matches.</CommandEmpty>
                <CommandGroup heading="Forms">
                  {list.map((form) => (
                    <CommandItem
                      key={form.id}
                      value={`${form.name} ${form.id}`}
                      onSelect={() => pick(form.id)}
                    >
                      <span className="grid min-w-0 flex-1">
                        <span className="truncate">{form.name}</span>
                        <span className="flex gap-1.5 text-[11px] text-(--fr-text-muted)">
                          <Status status={form.status} />
                          <span aria-hidden="true">·</span>
                          {questions(form.fields)}
                        </span>
                      </span>
                      {form.id === value && <Check className="size-3" />}
                    </CommandItem>
                  ))}
                </CommandGroup>
                {value && (
                  <>
                    <CommandSeparator />
                    <CommandGroup>
                      <CommandItem
                        value="No form"
                        onSelect={() => pick(undefined)}
                      >
                        <X />
                        No form
                      </CommandItem>
                    </CommandGroup>
                  </>
                )}
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      </PropertyRow>
      {!readOnly && (
        <div className="flex gap-1.5 px-2.5">
          {current && (
            <Button
              size="sm"
              variant="secondary"
              className="flex-1"
              // Fetch the builder as the pointer or keyboard heads for it.
              onPointerEnter={preloadSheet}
              onFocus={preloadSheet}
              onClick={() => setEditing(true)}
            >
              <PencilLine />
              Edit fields
            </Button>
          )}
          <Button
            size="sm"
            variant="secondary"
            className="flex-1"
            loading={make.isPending}
            onClick={() => make.mutate()}
          >
            <Plus />
            New form
          </Button>
        </div>
      )}
      {current && (
        <div className="grid gap-1.5 px-2.5 pt-1.5">
          <span className="text-label" id={`${nodeId}-screen`}>
            On the canvas
          </span>
          <Segmented
            type="single"
            aria-labelledby={`${nodeId}-screen`}
            value={shown}
            onValueChange={(next) => next && show(next as ShownFormScreen)}
          >
            <SegmentedItem
              value="form"
              className="flex-auto px-1.5 text-[11px]"
            >
              Form
            </SegmentedItem>
            {formScreenKinds.map((kind) => (
              <SegmentedItem
                key={kind}
                value={kind}
                className="flex-auto whitespace-nowrap px-1.5 text-[11px]"
              >
                {formScreenLabels[kind]}
              </SegmentedItem>
            ))}
          </Segmented>
        </div>
      )}
      {editing && current && (
        <Suspense fallback={null}>
          <FieldsSheet formId={current.id} onClose={() => setEditing(false)} />
        </Suspense>
      )}
    </div>
  );
}
