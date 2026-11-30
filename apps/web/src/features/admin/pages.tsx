import {
  type PageSummary,
  pageCreateSchema,
  pagePath,
  pageSchema,
  sitePartSlugs,
  templateInstallSchema,
} from "@repo/contracts";
import {
  Badge,
  Button,
  ConfirmAction,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
  Feedback,
  Field,
  Input,
  PanelSection,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ExternalLink, LockKeyhole, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { QueryError } from "../../components/query-state";
import { post, remove } from "../../lib/api";
import { DraftedByAgent } from "../agent-tools/agent-handoff";
import { formatDate } from "../billing/copy";
import { PageAudiences } from "../experiments/audience-rules";
import {
  ImportedBadge,
  ImportedFrom,
  ImportWithAgentDialog,
} from "./import-site";
import { EmptyRow, Fact, Inspector, ListToolbar, SelectableRow } from "./list";
import { PageTranslations } from "./page-translations";
import { adminKey, pageRulesOptions, pagesKey, pagesOptions } from "./queries";

export function slugify(title: string) {
  return title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);
}

export function PageStatus({ page }: { page: PageSummary }) {
  // An agent's draft_article page, until a person edits or publishes it;
  // a page an agent imported from the old site (PRD 66) says so instead.
  const agent = page.importedFrom ? (
    <ImportedBadge from={page.importedFrom} />
  ) : (
    page.draftedByAgent && <DraftedByAgent short />
  );
  if (page.status === "draft")
    return (
      <span className="flex items-center gap-2">
        <Badge variant="neutral">Draft</Badge>
        {agent}
      </span>
    );
  return (
    <span className="flex items-center gap-2">
      <Badge variant="tint">Published</Badge>
      {page.hasUnpublishedChanges && <Badge variant="label">Edited</Badge>}
      {page.passwordProtected && (
        <Badge variant="neutral">
          <LockKeyhole aria-hidden="true" className="size-3" />
          Password
        </Badge>
      )}
      {agent}
    </span>
  );
}

function NewPageDialog() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: (input: { title: string; slug: string }) =>
      post("/api/admin/pages", pageSchema, input),
    onSuccess: (page) => {
      void queryClient.invalidateQueries({ queryKey: adminKey });
      setOpen(false);
      void navigate({
        to: "/admin/pages/$pageId/edit",
        params: { pageId: page.id },
      });
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setTitle("");
          setSlug("");
          setSlugEdited(false);
          setError(null);
          create.reset();
        }
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <Plus />
          New page
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const parsed = pageCreateSchema.safeParse({ title, slug });
            if (!parsed.success) {
              setError(parsed.error.issues[0]?.message ?? "Check the page");
              return;
            }
            setError(null);
            create.mutate(parsed.data);
          }}
        >
          <div className="grid gap-1">
            <DialogTitle>New page</DialogTitle>
            <DialogDescription>
              It starts as a draft. Visitors see it once you publish.
            </DialogDescription>
          </div>
          <Field label="Title">
            <Input
              autoFocus
              value={title}
              onChange={(event) => {
                setTitle(event.target.value);
                if (!slugEdited) setSlug(slugify(event.target.value));
              }}
            />
          </Field>
          <Field label="Address" hint={pagePath(slug || "your-page")}>
            <Input
              value={slug}
              onChange={(event) => {
                setSlugEdited(true);
                setSlug(event.target.value);
              }}
            />
          </Field>
          <Feedback error={error ?? create.error?.message} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={create.isPending}>
              Create and edit
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Audiences shown a test's variant instead of the page (PRD 49). */
function PageAudiencesSection({ pageId }: { pageId: string }) {
  const rules = useQuery(pageRulesOptions(pageId));
  if (!rules.data?.rules.length) return null;
  return (
    <PanelSection title="Shown to audiences">
      <PageAudiences pageId={pageId} />
    </PanelSection>
  );
}

function PageInspector({
  page,
  onClose,
}: {
  page: PageSummary;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const path = `/api/admin/pages/${encodeURIComponent(page.id)}`;
  const done = () => void queryClient.invalidateQueries({ queryKey: adminKey });
  const publish = useMutation({
    mutationFn: (action: "publish" | "unpublish") =>
      post(`${path}/${action}`, pageSchema),
    onSuccess: done,
  });
  const destroy = useMutation({
    mutationFn: () => remove(path),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: [...pagesKey, page.id] });
      done();
      onClose();
    },
  });
  return (
    <Inspector title={page.title} onClose={onClose}>
      <PanelSection title="Page">
        <Fact label="Address">
          {sitePartSlugs.includes(page.slug)
            ? "Shared by every page"
            : pagePath(page.slug)}
        </Fact>
        <Fact label="Status">
          <PageStatus page={page} />
        </Fact>
        <Fact label="Edited">{formatDate(page.updatedAt)}</Fact>
        <Fact label="Published">
          {page.publishedAt ? formatDate(page.publishedAt) : "—"}
        </Fact>
      </PanelSection>
      {page.importedFrom && (
        <ImportedFrom page={{ ...page, importedFrom: page.importedFrom }} />
      )}
      <PageAudiencesSection pageId={page.id} />
      <PageTranslations page={page} />
      <PanelSection title="Actions">
        <div className="grid gap-2.5 pl-2.5">
          <Button asChild>
            <Link to="/admin/pages/$pageId/edit" params={{ pageId: page.id }}>
              <Pencil />
              Edit page
            </Link>
          </Button>
          {page.status === "published" ? (
            <>
              {page.hasUnpublishedChanges && (
                <Button
                  variant="secondary"
                  disabled={publish.isPending}
                  onClick={() => publish.mutate("publish")}
                >
                  Publish changes
                </Button>
              )}
              {!sitePartSlugs.includes(page.slug) && (
                <Button asChild variant="secondary">
                  <a
                    href={pagePath(page.slug)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <ExternalLink />
                    View live
                  </a>
                </Button>
              )}
              <Button
                variant="secondary"
                disabled={publish.isPending}
                onClick={() => publish.mutate("unpublish")}
              >
                Unpublish
              </Button>
            </>
          ) : (
            <Button
              variant="secondary"
              disabled={publish.isPending}
              onClick={() => publish.mutate("publish")}
            >
              Publish
            </Button>
          )}
          <ConfirmAction
            title={`Delete "${page.title}"?`}
            description="The page and its draft are removed. Visitors get a not found page."
            confirmLabel="Delete page"
            disabled={destroy.isPending}
            onConfirm={() => destroy.mutate()}
          >
            Delete
          </ConfirmAction>
          <Feedback error={publish.error?.message ?? destroy.error?.message} />
        </div>
      </PanelSection>
    </Inspector>
  );
}

/** Adds the site template's pages; addresses already in use are left alone. */
function InstallTemplate() {
  const queryClient = useQueryClient();
  const install = useMutation({
    mutationFn: () => post("/api/admin/pages/template", templateInstallSchema),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: adminKey }),
  });
  const result = install.data;
  return (
    <div className="flex items-center gap-2">
      {result && (
        <span role="status" className="text-(--fr-text-muted)">
          {result.created.length === 0
            ? "Every template page is already here"
            : `Added ${result.created.length} page${result.created.length === 1 ? "" : "s"}`}
        </span>
      )}
      {install.error && (
        <span role="alert" className="text-destructive">
          {install.error.message}
        </span>
      )}
      <Button
        variant="secondary"
        disabled={install.isPending}
        onClick={() => install.mutate()}
      >
        Install site template
      </Button>
    </div>
  );
}

export default function AdminPagesPage() {
  const search = useSearch({ from: "/admin/pages" });
  const navigate = useNavigate({ from: "/admin/pages" });
  const list = useQuery(pagesOptions);
  const term = search.q?.toLowerCase() ?? "";
  const pages =
    list.data?.pages.filter(
      (page) =>
        !term ||
        page.title.toLowerCase().includes(term) ||
        page.slug.includes(term),
    ) ?? [];
  const selected = list.data?.pages.find((page) => page.id === search.selected);
  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <ListToolbar
          title="Pages"
          total={list.data?.pages.length}
          search={search.q}
          onSearch={(q) =>
            void navigate({
              search: (prev) => ({ ...prev, q: q || undefined }),
            })
          }
        >
          <InstallTemplate />
          <ImportWithAgentDialog />
          <NewPageDialog />
        </ListToolbar>
        <div className="min-h-0 flex-1 overflow-auto">
          {list.isError ? (
            <div className="p-5">
              <QueryError error={list.error} retry={() => list.refetch()} />
            </div>
          ) : (
            <Table>
              <TableHeader data-tour="pages-list">
                <TableRow>
                  <TableHead>Title</TableHead>
                  <TableHead>Address</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="max-md:hidden">Edited</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.data && pages.length === 0 && (
                  <EmptyRow columns={4}>
                    {term ? (
                      "No pages match."
                    ) : (
                      <span className="grid justify-items-center gap-3">
                        No pages yet. Create one to start building, or bring
                        your current site over.
                        <ImportWithAgentDialog variant="primary" />
                      </span>
                    )}
                  </EmptyRow>
                )}
                {pages.map((page) => (
                  <SelectableRow
                    key={page.id}
                    selected={search.selected === page.id}
                    onSelect={() =>
                      void navigate({
                        search: (prev) => ({ ...prev, selected: page.id }),
                      })
                    }
                    onDoubleClick={() =>
                      void navigate({
                        to: "/admin/pages/$pageId/edit",
                        params: { pageId: page.id },
                      })
                    }
                  >
                    <TableCell>{page.title}</TableCell>
                    <TableCell>
                      {sitePartSlugs.includes(page.slug) ? (
                        <Badge variant="component">Shared</Badge>
                      ) : (
                        pagePath(page.slug)
                      )}
                    </TableCell>
                    <TableCell>
                      <PageStatus page={page} />
                    </TableCell>
                    <TableCell className="max-md:hidden">
                      {formatDate(page.updatedAt)}
                    </TableCell>
                  </SelectableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      </div>
      {selected && (
        <PageInspector
          key={selected.id}
          page={selected}
          onClose={() =>
            void navigate({
              search: (prev) => ({ ...prev, selected: undefined }),
            })
          }
        />
      )}
    </div>
  );
}
