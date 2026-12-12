/*
 * The authors and topics tabs of Admin → Answers: a table each, a form in
 * the inspector to edit the selected one, and a dialog to add one. Topics
 * can also be created from the answer editor by typing a new name.
 */
import {
  type AdminAuthor,
  type AdminTopic,
  type AuthorLink,
  adminAuthorSchema,
  adminTopicSchema,
  answerLimits,
  authorInputSchema,
  authorPath,
  slugFrom,
  type TextFormat,
  topicInputSchema,
  topicPath,
} from "@repo/contracts";
import {
  Button,
  ConfirmAction,
  createDataTableColumnHelper,
  DataTable,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
  EmptyState,
  Feedback,
  Field,
  Input,
  PanelSection,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { Plus, Tag, Trash2, Users } from "lucide-react";
import {
  type FormEvent,
  type ReactNode,
  useId,
  useMemo,
  useState,
} from "react";
import { QueryError } from "../../../components/query-state";
import { post, remove } from "../../../lib/api";
import { Inspector } from "../../admin/list";
import { ShortTextField } from "../../markdown/short-text-field";
import {
  adminAuthorsOptions,
  adminTopicsOptions,
  answersAdminKey,
} from "./queries";

type AuthorDraft = {
  name: string;
  slug: string;
  role: string;
  bio: string;
  /** "markdown" once the bio is formatted (PRD 97 part B). */
  bioFormat?: TextFormat;
  photoUrl: string;
  links: AuthorLink[];
};
type TopicDraft = {
  name: string;
  slug: string;
  description: string;
  descriptionFormat?: TextFormat;
};

/** The first problem with a form, in words. */
const firstIssue = (error: { issues: { message: string }[] }) =>
  error.issues[0]?.message ?? "Check the form";

/** Name and address together: the address follows the name until edited. */
function NameAndSlug({
  name,
  slug,
  pathFor,
  onChange,
  autoFocus,
}: {
  name: string;
  slug: string;
  pathFor: (slug: string) => string;
  onChange: (next: { name: string; slug: string }) => void;
  autoFocus?: boolean;
}) {
  const [follow, setFollow] = useState(slug === slugFrom(name));
  return (
    <>
      <Field label="Name">
        <Input
          autoFocus={autoFocus}
          value={name}
          onChange={(event) =>
            onChange({
              name: event.target.value,
              slug: follow ? slugFrom(event.target.value) : slug,
            })
          }
        />
      </Field>
      <Field label="Address" hint={pathFor(slug || "address")}>
        <Input
          value={slug}
          onChange={(event) => {
            setFollow(false);
            onChange({ name, slug: event.target.value });
          }}
        />
      </Field>
    </>
  );
}

function AuthorFields({
  draft,
  onChange,
  autoFocus,
}: {
  draft: AuthorDraft;
  onChange: (next: AuthorDraft) => void;
  autoFocus?: boolean;
}) {
  const bioId = useId();
  const set = (patch: Partial<AuthorDraft>) => onChange({ ...draft, ...patch });
  const setLink = (index: number, patch: Partial<AuthorLink>) =>
    set({
      links: draft.links.map((link, i) =>
        i === index ? { ...link, ...patch } : link,
      ),
    });
  return (
    <>
      <NameAndSlug
        name={draft.name}
        slug={draft.slug}
        pathFor={authorPath}
        onChange={set}
        autoFocus={autoFocus}
      />
      <Field label="Role" optional hint="Shown in the byline, such as Founder.">
        <Input
          value={draft.role}
          onChange={(event) => set({ role: event.target.value })}
        />
      </Field>
      {/* Pointed at, not wrapped: a label around the editor would click its
          Bold button with every click in the text. */}
      <Field
        label="Bio"
        htmlFor={bioId}
        optional
        hint="Two or three sentences on why they know this."
      >
        <ShortTextField
          id={bioId}
          kind="author-bio"
          label="Bio"
          value={draft.bio}
          format={draft.bioFormat}
          limit={answerLimits.bio}
          onChange={(bio, bioFormat) => set({ bio, bioFormat })}
        />
      </Field>
      <Field
        label="Photo"
        optional
        hint="An image address. Without one, initials show."
      >
        <Input
          value={draft.photoUrl}
          placeholder="https://…"
          onChange={(event) => set({ photoUrl: event.target.value })}
        />
      </Field>
      <div className="grid gap-2">
        <span className="text-foreground">Links</span>
        {draft.links.map((link, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: links have no ids
          <div key={index} className="grid grid-cols-[1fr_1.4fr_auto] gap-1.5">
            <Input
              aria-label="Link label"
              placeholder="LinkedIn"
              value={link.label}
              onChange={(event) =>
                setLink(index, { label: event.target.value })
              }
            />
            <Input
              aria-label="Link address"
              placeholder="https://…"
              value={link.href}
              onChange={(event) => setLink(index, { href: event.target.value })}
            />
            <Button
              variant="ghost"
              size="icon"
              aria-label="Remove link"
              onClick={() =>
                set({ links: draft.links.filter((_, i) => i !== index) })
              }
            >
              <Trash2 />
            </Button>
          </div>
        ))}
        {draft.links.length < answerLimits.links && (
          <Button
            variant="secondary"
            className="justify-self-start"
            onClick={() =>
              set({ links: [...draft.links, { label: "", href: "" }] })
            }
          >
            <Plus />
            Add link
          </Button>
        )}
      </div>
    </>
  );
}

function TopicFields({
  draft,
  onChange,
  autoFocus,
}: {
  draft: TopicDraft;
  onChange: (next: TopicDraft) => void;
  autoFocus?: boolean;
}) {
  const descriptionId = useId();
  return (
    <>
      <NameAndSlug
        name={draft.name}
        slug={draft.slug}
        pathFor={topicPath}
        onChange={(next) => onChange({ ...draft, ...next })}
        autoFocus={autoFocus}
      />
      <Field
        label="Description"
        htmlFor={descriptionId}
        optional
        hint="Shown at the top of the topic's page."
      >
        <ShortTextField
          id={descriptionId}
          kind="topic-description"
          label="Description"
          value={draft.description}
          format={draft.descriptionFormat}
          limit={answerLimits.description}
          onChange={(description, descriptionFormat) =>
            onChange({ ...draft, description, descriptionFormat })
          }
        />
      </Field>
    </>
  );
}

/** A dialog that adds an author or topic. */
function NewDialog<T>({
  title,
  description,
  empty,
  fields,
  submit,
}: {
  title: string;
  description: string;
  empty: T;
  fields: (draft: T, onChange: (next: T) => void) => ReactNode;
  submit: (draft: T) => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(empty);
  const create = useMutation({
    mutationFn: submit,
    onSuccess: () => setOpen(false),
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setDraft(empty);
          create.reset();
        }
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <Plus />
          {title}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form
          className="grid gap-4"
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            create.mutate(draft);
          }}
        >
          <div className="grid gap-1">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </div>
          {fields(draft, setDraft)}
          <Feedback error={create.error?.message} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={create.isPending}>
              Add
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The inspector's form: save the selected author or topic, or delete it. */
function EditInspector<T>({
  title,
  initial,
  fields,
  save,
  destroy,
  deleteCopy,
  onClose,
}: {
  title: string;
  initial: T;
  fields: (draft: T, onChange: (next: T) => void) => ReactNode;
  save: (draft: T) => Promise<unknown>;
  destroy: () => Promise<unknown>;
  deleteCopy: string;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const saving = useMutation({ mutationFn: save });
  const deleting = useMutation({ mutationFn: destroy, onSuccess: onClose });
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  return (
    <Inspector title={title} onClose={onClose}>
      <PanelSection title="Details">
        <form
          className="grid gap-4 pb-2.5 pl-1.25"
          onSubmit={(event) => {
            event.preventDefault();
            saving.mutate(draft);
          }}
        >
          {fields(draft, setDraft)}
          <Feedback
            error={saving.error?.message ?? deleting.error?.message}
            notice={saving.isSuccess && !dirty ? "Saved" : undefined}
          />
          <div className="flex gap-2">
            <Button type="submit" disabled={!dirty || saving.isPending}>
              Save
            </Button>
            <ConfirmAction
              title={`Delete "${title}"?`}
              description={deleteCopy}
              confirmLabel="Delete"
              disabled={deleting.isPending}
              onConfirm={() => deleting.mutate()}
            >
              Delete
            </ConfirmAction>
          </div>
        </form>
      </PanelSection>
    </Inspector>
  );
}

function useTabSearch() {
  const search = useSearch({ from: "/admin/answers" });
  const navigate = useNavigate({ from: "/admin/answers" });
  const select = (selected?: string) =>
    void navigate({ search: (prev) => ({ ...prev, selected }) });
  return { selected: search.selected, select };
}

function useSaver() {
  const queryClient = useQueryClient();
  return async <T,>(request: Promise<T>) => {
    const result = await request;
    await queryClient.invalidateQueries({ queryKey: answersAdminKey });
    return result;
  };
}

const authorDraft = (author?: AdminAuthor): AuthorDraft => ({
  name: author?.name ?? "",
  slug: author?.slug ?? "",
  role: author?.role ?? "",
  bio: author?.bio ?? "",
  ...(author?.bioFormat ? { bioFormat: author.bioFormat } : {}),
  photoUrl: author?.photoUrl ?? "",
  links: author?.links ?? [],
});

const authorCol = createDataTableColumnHelper<AdminAuthor>();
const topicCol = createDataTableColumnHelper<AdminTopic>();

export function AuthorsTab() {
  const list = useQuery(adminAuthorsOptions);
  const { selected, select } = useTabSearch();
  const saved = useSaver();
  const authors = list.data?.authors ?? [];
  const current = authors.find((author) => author.id === selected);
  const parse = (draft: AuthorDraft) => {
    const parsed = authorInputSchema.safeParse(draft);
    if (!parsed.success) throw new Error(firstIssue(parsed.error));
    return parsed.data;
  };
  const columns = useMemo(
    () => [
      authorCol.accessor("name", {
        header: "Name",
        cell: (info) => (
          <span className="font-[550] text-foreground">{info.getValue()}</span>
        ),
      }),
      authorCol.accessor("role", {
        header: "Role",
        cell: (info) => (
          <span className="text-(--fr-text-muted)">
            {info.getValue() || "—"}
          </span>
        ),
      }),
      authorCol.accessor("slug", {
        header: "Address",
        cell: (info) => (
          <span className="text-(--fr-text-muted)">
            {authorPath(info.getValue())}
          </span>
        ),
      }),
      authorCol.accessor("answers", {
        header: "Answers",
        cell: (info) => <span className="tabular-nums">{info.getValue()}</span>,
      }),
    ],
    [],
  );
  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-12 shrink-0 items-center justify-between gap-2.5 border-border border-b px-2.5">
          <p className="pl-2.5 text-muted-foreground">
            Every answer carries a byline and links to its author's page.
          </p>
          <NewDialog
            title="New author"
            description="Their name, role and bio show on every answer they write."
            empty={authorDraft()}
            fields={(draft, onChange) => (
              <AuthorFields draft={draft} onChange={onChange} autoFocus />
            )}
            submit={(draft) =>
              saved(post("/api/admin/authors", adminAuthorSchema, parse(draft)))
            }
          />
        </div>
        <div className="min-h-0 flex-1 overflow-auto p-5 max-sm:p-3">
          {list.isError ? (
            <QueryError error={list.error} retry={() => list.refetch()} />
          ) : (
            <DataTable
              data={authors}
              columns={columns}
              getRowId={(author) => author.id}
              ariaLabel="Authors"
              pageSize={10}
              loading={list.isPending}
              searchPlaceholder="Search authors…"
              searchLabel="Search authors"
              globalFilterFn={(row, query) =>
                row.name.toLowerCase().includes(query) ||
                row.role.toLowerCase().includes(query) ||
                row.slug.toLowerCase().includes(query)
              }
              onRowClick={(author) => select(author.id)}
              isRowSelected={(author) => selected === author.id}
              emptyState={
                <EmptyState
                  icon={<Users className="size-5" />}
                  title="No authors yet."
                  description="Add the person who answers buyers' questions."
                />
              }
            />
          )}
        </div>
      </div>
      {current && (
        <EditInspector
          key={current.id}
          title={current.name}
          initial={authorDraft(current)}
          fields={(draft, onChange) => (
            <AuthorFields draft={draft} onChange={onChange} />
          )}
          save={(draft) =>
            saved(
              post(
                `/api/admin/authors/${encodeURIComponent(current.id)}`,
                adminAuthorSchema,
                parse(draft),
                "PATCH",
              ),
            )
          }
          destroy={() =>
            saved(
              remove(`/api/admin/authors/${encodeURIComponent(current.id)}`),
            )
          }
          deleteCopy="Their answers stay, without a byline, until you pick another author."
          onClose={() => select(undefined)}
        />
      )}
    </div>
  );
}

const topicDraft = (topic?: AdminTopic): TopicDraft => ({
  name: topic?.name ?? "",
  slug: topic?.slug ?? "",
  description: topic?.description ?? "",
  ...(topic?.descriptionFormat
    ? { descriptionFormat: topic.descriptionFormat }
    : {}),
});

export function TopicsTab() {
  const list = useQuery(adminTopicsOptions);
  const { selected, select } = useTabSearch();
  const saved = useSaver();
  const topics = list.data?.topics ?? [];
  const current = topics.find((topic) => topic.id === selected);
  const parse = (draft: TopicDraft) => {
    const parsed = topicInputSchema.safeParse(draft);
    if (!parsed.success) throw new Error(firstIssue(parsed.error));
    return parsed.data;
  };
  const columns = useMemo(
    () => [
      topicCol.accessor("name", {
        header: "Name",
        cell: (info) => (
          <span className="font-[550] text-foreground">{info.getValue()}</span>
        ),
      }),
      topicCol.accessor("slug", {
        header: "Address",
        cell: (info) => (
          <span className="text-(--fr-text-muted)">
            {topicPath(info.getValue())}
          </span>
        ),
      }),
      topicCol.accessor("published", {
        header: "Published",
        cell: (info) => <span className="tabular-nums">{info.getValue()}</span>,
      }),
      topicCol.accessor("answers", {
        header: "All answers",
        cell: (info) => <span className="tabular-nums">{info.getValue()}</span>,
      }),
    ],
    [],
  );
  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-12 shrink-0 items-center justify-between gap-2.5 border-border border-b px-2.5">
          <p className="pl-2.5 text-muted-foreground">
            A topic gets its own page once it has a published answer.
          </p>
          <NewDialog
            title="New topic"
            description="Visitors browse answers by topic."
            empty={topicDraft()}
            fields={(draft, onChange) => (
              <TopicFields draft={draft} onChange={onChange} autoFocus />
            )}
            submit={(draft) =>
              saved(post("/api/admin/topics", adminTopicSchema, parse(draft)))
            }
          />
        </div>
        <div className="min-h-0 flex-1 overflow-auto p-5 max-sm:p-3">
          {list.isError ? (
            <QueryError error={list.error} retry={() => list.refetch()} />
          ) : (
            <DataTable
              data={topics}
              columns={columns}
              getRowId={(topic) => topic.id}
              ariaLabel="Topics"
              pageSize={10}
              loading={list.isPending}
              searchPlaceholder="Search topics…"
              searchLabel="Search topics"
              globalFilterFn={(row, query) =>
                row.name.toLowerCase().includes(query) ||
                row.slug.toLowerCase().includes(query)
              }
              onRowClick={(topic) => select(topic.id)}
              isRowSelected={(topic) => selected === topic.id}
              emptyState={
                <EmptyState
                  icon={<Tag className="size-5" />}
                  title="No topics yet."
                  description="Add one here, or type a new one in an answer."
                />
              }
            />
          )}
        </div>
      </div>
      {current && (
        <EditInspector
          key={current.id}
          title={current.name}
          initial={topicDraft(current)}
          fields={(draft, onChange) => (
            <TopicFields draft={draft} onChange={onChange} />
          )}
          save={(draft) =>
            saved(
              post(
                `/api/admin/topics/${encodeURIComponent(current.id)}`,
                adminTopicSchema,
                parse(draft),
                "PATCH",
              ),
            )
          }
          destroy={() =>
            saved(remove(`/api/admin/topics/${encodeURIComponent(current.id)}`))
          }
          deleteCopy="It comes off every answer filed under it, and its page goes."
          onClose={() => select(undefined)}
        />
      )}
    </div>
  );
}
