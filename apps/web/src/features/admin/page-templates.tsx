/*
 * Page templates (PRD 80, part H): a page's draft saved to start new pages
 * from. Saved from the page's actions or the editor, picked in New page,
 * renamed or deleted from there.
 */
import {
  type PageTemplate,
  pageTemplateCreateSchema,
  pageTemplateLimits,
  pageTemplateSchema,
  pageTemplateUpdateSchema,
  templateNameFor,
} from "@repo/contracts";
import {
  Button,
  ConfirmAction,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Feedback,
  Field,
  Input,
  RadioCards,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FilePlus, LayoutTemplate, Pencil } from "lucide-react";
import { useEffect, useState } from "react";
import { post, remove } from "../../lib/api";
import { formatDate } from "../billing/copy";
import { plural } from "../experiments/queries";
import { pageTemplatesOptions } from "./queries";

const templatePath = (id: string) =>
  `/api/admin/page-templates/${encodeURIComponent(id)}`;

/** A template's sections, as a line: "Hero · Features · Pricing". */
function TemplateOutline({ sections }: { sections: string[] }) {
  if (sections.length === 0) return <>No sections yet</>;
  return (
    <span className="line-clamp-2 break-words">{sections.join(" · ")}</span>
  );
}

/** A template's name and description, as typed. */
function TemplateFields({
  name,
  description,
  onName,
  onDescription,
}: {
  name: string;
  description: string;
  onName: (name: string) => void;
  onDescription: (description: string) => void;
}) {
  return (
    <>
      <Field label="Name">
        <Input
          autoFocus
          value={name}
          maxLength={pageTemplateLimits.name}
          onChange={(event) => onName(event.target.value)}
        />
      </Field>
      <Field label="Description" optional>
        <Textarea
          value={description}
          rows={2}
          maxLength={pageTemplateLimits.description}
          placeholder="What it's for, so others pick the right one"
          onChange={(event) => onDescription(event.target.value)}
        />
      </Field>
    </>
  );
}

/**
 * Saves a page's draft as a template: its sections and its head code,
 * noindex and site search, not its address or password. `beforeSave` lets
 * the editor save what's typed first.
 */
export function SaveTemplateDialog({
  page,
  beforeSave,
  onClose,
}: {
  page: { id: string; title: string };
  beforeSave?: () => Promise<unknown>;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(templateNameFor(page.title));
  const [description, setDescription] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: async (body: {
      pageId: string;
      name?: string;
      description?: string;
    }) => {
      await beforeSave?.();
      return post("/api/admin/page-templates", pageTemplateSchema, body);
    },
    onSuccess: (template) => {
      void queryClient.invalidateQueries({
        queryKey: pageTemplatesOptions.queryKey,
      });
      toast.success(`Saved "${template.name}" as a template`, {
        description: "Start a page from it with New page.",
      });
      onClose();
    },
    onError: (error) => setProblem(error.message),
  });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            event.stopPropagation();
            const parsed = pageTemplateCreateSchema.safeParse({
              pageId: page.id,
              name,
              description: description || undefined,
            });
            if (!parsed.success) {
              setProblem(
                parsed.error.issues[0]?.message ?? "Check the template",
              );
              return;
            }
            setProblem(null);
            save.mutate(parsed.data);
          }}
        >
          <div className="grid gap-1">
            <DialogTitle>Save as template</DialogTitle>
            <DialogDescription>
              New pages can start from this page's draft as it is now: its
              sections, head code and search settings. Not its address or
              password, and later edits to this page don't change the template.
            </DialogDescription>
          </div>
          <TemplateFields
            name={name}
            description={description}
            onName={(next) => {
              setName(next);
              setProblem(null);
            }}
            onDescription={setDescription}
          />
          <Feedback error={problem} />
          <DialogFooter>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              Save template
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export const blankTemplate = "blank";

/**
 * What a new page starts from: blank, or a saved template. Says how to get
 * templates while there are none.
 */
export function TemplatePicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const list = useQuery(pageTemplatesOptions);
  const [managing, setManaging] = useState(false);
  const templates = list.data?.templates ?? [];
  // A template deleted while chosen (here or elsewhere): back to blank.
  const chosen =
    value === blankTemplate || templates.some((item) => item.id === value)
      ? value
      : blankTemplate;
  // ...and tell the dialog, so it doesn't start from the deleted one.
  useEffect(() => {
    if (list.data && chosen !== value) onChange(blankTemplate);
  }, [list.data, chosen, value, onChange]);
  return (
    <div className="grid gap-2">
      <span className="flex items-center justify-between gap-2">
        <span id="start-from" className="text-foreground">
          Start from
        </span>
        {templates.length > 0 && (
          <Button
            size="sm"
            variant="ghost"
            type="button"
            onClick={() => setManaging(true)}
          >
            <Pencil />
            Manage templates
          </Button>
        )}
      </span>
      <div className="-m-1 max-h-64 overflow-y-auto p-1">
        <RadioCards
          aria-labelledby="start-from"
          value={chosen}
          onValueChange={onChange}
          options={[
            {
              value: blankTemplate,
              label: "Blank",
              description: "A heading section to build from",
              icon: <FilePlus />,
            },
            ...templates.map((template) => ({
              value: template.id,
              label: <span className="truncate">{template.name}</span>,
              description: (
                <>
                  {template.description && (
                    <span className="line-clamp-2 break-words text-foreground">
                      {template.description}
                    </span>
                  )}
                  <TemplateOutline sections={template.sections} />
                </>
              ),
              icon: <LayoutTemplate />,
            })),
          ]}
        />
      </div>
      {list.isError ? (
        <Feedback error={`Templates didn't load: ${list.error.message}`} />
      ) : (
        list.data &&
        templates.length === 0 && (
          <span className="text-[11px] text-muted-foreground leading-[1.5]">
            To start pages from one you've made, open it in Pages and choose
            Save as template.
          </span>
        )
      )}
      {managing && (
        <ManageTemplatesDialog
          templates={templates}
          onClose={() => setManaging(false)}
        />
      )}
    </div>
  );
}

/** Every template, to rename or delete. Pages started from one keep what they have. */
function ManageTemplatesDialog({
  templates,
  onClose,
}: {
  templates: PageTemplate[];
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <div className="grid gap-1">
          <DialogTitle>Page templates</DialogTitle>
          <DialogDescription>
            {plural(templates.length, "template")} of at most{" "}
            {pageTemplateLimits.count}. Deleting one leaves the pages started
            from it as they are.
          </DialogDescription>
        </div>
        {templates.length === 0 ? (
          <p className="py-6 text-center text-(--fr-text-muted)">
            No templates left. Save a page as a template from its actions in
            Pages.
          </p>
        ) : (
          <ul className="-mx-1 grid max-h-[60vh] gap-1 overflow-y-auto px-1">
            {templates.map((template) => (
              <TemplateRow key={template.id} template={template} />
            ))}
          </ul>
        )}
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TemplateRow({ template }: { template: PageTemplate }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(template.name);
  const [description, setDescription] = useState(template.description);
  const [problem, setProblem] = useState<string | null>(null);
  const refresh = () =>
    void queryClient.invalidateQueries({
      queryKey: pageTemplatesOptions.queryKey,
    });
  const rename = useMutation({
    mutationFn: (change: { name?: string; description?: string }) =>
      post(templatePath(template.id), pageTemplateSchema, change, "PATCH"),
    onSuccess: (saved) => {
      refresh();
      setEditing(false);
      toast.success(`Saved "${saved.name}"`);
    },
    onError: (error) => setProblem(error.message),
  });
  const destroy = useMutation({
    mutationFn: () => remove(templatePath(template.id)),
    onSuccess: () => {
      refresh();
      toast.success(`Deleted "${template.name}"`);
    },
    onError: (error) => toast.error(error.message),
  });
  if (editing)
    return (
      <li className="rounded-[10px] border border-(--fr-card-border) p-3">
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            // Opened from New page's form: React passes a submit up through
            // the portal, which would create the page.
            event.stopPropagation();
            const change = {
              ...(name !== template.name && { name }),
              ...(description !== template.description && { description }),
            };
            if (Object.keys(change).length === 0) {
              setEditing(false);
              return;
            }
            const parsed = pageTemplateUpdateSchema.safeParse(change);
            if (!parsed.success) {
              setProblem(parsed.error.issues[0]?.message ?? "Check the name");
              return;
            }
            setProblem(null);
            rename.mutate(parsed.data);
          }}
        >
          <TemplateFields
            name={name}
            description={description}
            onName={(next) => {
              setName(next);
              setProblem(null);
            }}
            onDescription={setDescription}
          />
          <Feedback error={problem} />
          <span className="flex justify-end gap-1.5">
            <Button
              size="sm"
              variant="ghost"
              type="button"
              onClick={() => {
                setEditing(false);
                setName(template.name);
                setDescription(template.description);
                setProblem(null);
              }}
            >
              Cancel
            </Button>
            <Button size="sm" type="submit" loading={rename.isPending}>
              Save
            </Button>
          </span>
        </form>
      </li>
    );
  return (
    <li className="flex items-start gap-3 rounded-[10px] px-3 py-2.5 hover:bg-(--fr-input)">
      <LayoutTemplate
        aria-hidden="true"
        className="mt-0.5 size-3.5 shrink-0 text-(--fr-text-muted)"
      />
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="truncate font-[550]">{template.name}</span>
        {template.description && (
          <span className="line-clamp-2 break-words">
            {template.description}
          </span>
        )}
        <span className="text-(--fr-text-muted)">
          <TemplateOutline sections={template.sections} />
        </span>
        <span className="text-[11px] text-(--fr-text-muted)">
          Saved {formatDate(template.createdAt)}
        </span>
      </span>
      <span className="flex shrink-0 gap-1">
        <Button
          size="sm"
          variant="ghost"
          aria-label={`Rename ${template.name}`}
          onClick={() => {
            setName(template.name);
            setDescription(template.description);
            setEditing(true);
          }}
        >
          <Pencil />
          <span className="max-sm:sr-only">Rename</span>
        </Button>
        <ConfirmAction
          size="sm"
          title={`Delete "${template.name}"?`}
          description="New pages can't start from it any more. Pages already started from it stay as they are."
          confirmLabel="Delete template"
          disabled={destroy.isPending}
          onConfirm={() => destroy.mutate()}
        >
          Delete
        </ConfirmAction>
      </span>
    </li>
  );
}
