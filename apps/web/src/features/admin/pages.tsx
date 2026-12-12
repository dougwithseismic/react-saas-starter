import {
  comingSoonSlug,
  type DesignSourceId,
  designSourceOf,
  designSources,
  foldersOver,
  isAnswerPageSlug,
  isBookingPageSlug,
  isCommunityPageSlug,
  isContentEditor,
  isGlossaryAddress,
  isGlossaryPageSlug,
  isMemberProfilePageSlug,
  isMembersHomePageSlug,
  isMembersPageSlug,
  isModePageSlug,
  isNewsletterPageSlug,
  isPreviewablePage,
  isReadOnly,
  newsletterPageSlugs,
  newsletterPath,
  type PageBulk,
  type PageBulkAction,
  type PageBulkResult,
  type PageList,
  type PageSummary,
  pageBatchLimit,
  pageBulkResultSchema,
  pageCreateSchema,
  pageHasAddress,
  pageName,
  pagePath,
  pageProtection,
  pageSchema,
  pageSummarySchema,
  profilesBase,
  sitePartSlugs,
  templateInstallSchema,
} from "@repo/contracts";
import {
  Badge,
  Button,
  Checkbox,
  ConfirmAction,
  cn,
  createDataTableColumnHelper,
  DataTable,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  Feedback,
  Field,
  FloatingToolbar,
  Input,
  PanelSection,
  Segmented,
  SegmentedItem,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  ChevronRight,
  Copy,
  ExternalLink,
  FileText,
  Folder,
  FolderInput,
  FolderOpen,
  Hourglass,
  LayoutGrid,
  LayoutTemplate,
  List,
  LockKeyhole,
  LockKeyholeOpen,
  MoreHorizontal,
  PackagePlus,
  Pencil,
  Plus,
  Scan,
  Trash2,
  X,
} from "lucide-react";
import { type ReactNode, useMemo, useRef, useState } from "react";
import { QueryError } from "../../components/query-state";
import { post, remove } from "../../lib/api";
import { useMediaQuery } from "../../lib/media-query";
import { DraftedByAgent } from "../agent-tools/agent-handoff";
import { sessionOptions } from "../auth/queries";
import { formatDate } from "../billing/copy";
import { FrameRoot } from "../design/frames";
import { PagePreview } from "../design/preview";
import { designsLink } from "../designs/link";
import { PageOpenBy } from "../editor/comments/presence";
import { PageAudiences } from "../experiments/audience-rules";
import { count, plural } from "../experiments/queries";
import { membersLandingOptions } from "../members/queries";
import { AccessDialog, accessWords } from "../paywalls/access";
import { lockedPagesOptions } from "../paywalls/queries";
import {
  ImportedBadge,
  ImportedFrom,
  ImportWithAgentDialog,
} from "./import-site";
import { Fact, Inspector, ListToolbar, tickState, withIds } from "./list";
import {
  deleteWarning,
  FolderPasswordDialog,
  MovePagesDialog,
  type PageRow,
  pageFolders,
  pageGroups,
  pageRows,
  pagesInFolder,
  RemoveFolderPasswordDialog,
  RenameFolderDialog,
} from "./page-folders";
import { PageHistorySection } from "./page-history";
import { PageScheduleSection, ScheduleBadge } from "./page-schedule";
import { PreviewLinksSection } from "./page-share";
import {
  blankTemplate,
  SaveTemplateDialog,
  TemplatePicker,
} from "./page-templates";
import { PageTranslations } from "./page-translations";
import { PagesGrid } from "./pages-grid";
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
  // A scheduled publish or unpublish (PRD 81, part B).
  const scheduled = page.schedule && <ScheduleBadge schedule={page.schedule} />;
  if (page.status === "draft")
    return (
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Badge variant="neutral">Draft</Badge>
        {scheduled}
        {agent}
      </span>
    );
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <Badge variant="tint">Published</Badge>
      {page.hasUnpublishedChanges && <Badge variant="label">Edited</Badge>}
      {scheduled}
      {pageProtection(page) && (
        <Badge variant="neutral" className="gap-1" title={passwordLabel(page)}>
          <LockKeyhole aria-hidden="true" className="size-3" />
          Password
        </Badge>
      )}
      {pageAccessOf(page)?.rule && (
        <Badge
          variant="neutral"
          className="gap-1"
          title={`Members only: ${accessWords(pageAccessOf(page))}`}
        >
          <LockKeyhole aria-hidden="true" className="size-3" />
          Members
        </Badge>
      )}
      {agent}
    </span>
  );
}

/** Who can see a page (PRD 94): its own setting, else its folder's. */
function pageAccessOf(page: PageSummary) {
  return page.access ?? page.accessFolder?.access ?? null;
}

/** The password a page asks for: its own, or its folder's (PRD 80, part H). */
function passwordLabel(page: PageSummary) {
  const protection = pageProtection(page);
  if (!protection) return "Anyone can see it";
  return protection.scope === "page"
    ? "Asks for its own password"
    : `Asks for ${pagePath(protection.folder)}/'s password`;
}

/** A new draft page; in `folder` when it's started from one. */
function NewPageDialog({
  folder,
  onClose,
}: {
  folder: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const prefix = folder ? `${folder}/` : "";
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState(prefix);
  const [slugEdited, setSlugEdited] = useState(false);
  const [start, setStart] = useState(blankTemplate);
  const [error, setError] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: (input: { title: string; slug: string; templateId?: string }) =>
      post("/api/admin/pages", pageSchema, input),
    onSuccess: (page) => {
      void queryClient.invalidateQueries({ queryKey: adminKey });
      onClose();
      void navigate({
        to: "/admin/pages/$pageId/edit",
        params: { pageId: page.id },
      });
    },
  });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[560px]">
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const parsed = pageCreateSchema.safeParse({
              title,
              slug,
              ...(start !== blankTemplate && { templateId: start }),
            });
            if (!parsed.success) {
              setError(parsed.error.issues[0]?.message ?? "Check the page");
              return;
            }
            setError(null);
            create.mutate(parsed.data);
          }}
        >
          <div className="grid gap-1">
            <DialogTitle>
              {folder ? `New page in ${pagePath(folder)}/` : "New page"}
            </DialogTitle>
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
                if (!slugEdited) setSlug(prefix + slugify(event.target.value));
              }}
            />
          </Field>
          <Field
            label="Address"
            hint={pagePath(
              !slug || slug.endsWith("/") ? `${slug}your-page` : slug,
            )}
          >
            <Input
              value={slug}
              onChange={(event) => {
                setSlugEdited(true);
                setSlug(event.target.value);
              }}
            />
          </Field>
          <TemplatePicker value={start} onChange={setStart} />
          <Feedback error={error ?? create.error?.message} />
          <DialogFooter>
            <Button variant="secondary" onClick={onClose}>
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
  site,
  onClose,
  onMove,
  onDuplicated,
}: {
  page: PageSummary;
  site: PageList;
  onClose: () => void;
  onMove: () => void;
  onDuplicated: (id: string) => void;
}) {
  const queryClient = useQueryClient();
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const path = `/api/admin/pages/${encodeURIComponent(page.id)}`;
  const done = () => void queryClient.invalidateQueries({ queryKey: adminKey });
  const addressed = pageHasAddress(page.slug);
  const protection = pageProtection(page);
  // Members' home answers at the address Site settings gives it (PRD 101).
  const members = isMembersHomePageSlug(page.slug);
  const membersHome = useQuery({ ...membersLandingOptions, enabled: members });
  const membersPath = membersHome.data?.path ?? "/home";
  // A member's page shows at each member's address (PRD 101, part A2).
  const profile = isMemberProfilePageSlug(page.slug);
  // A design (PRD 155, part C; PRD 156, part A2) is drawn at each of its
  // events', products' or categories' addresses, and managed in Designs.
  const design = designSourceOf(page.slug);
  const publish = useMutation({
    mutationFn: (action: "publish" | "unpublish") =>
      post(`${path}/${action}`, pageSchema),
    onSuccess: done,
  });
  const duplicate = useMutation({
    mutationFn: () => post(`${path}/duplicate`, pageSchema),
    onSuccess: (copy) => {
      // In the list at once, so it opens without waiting for the refetch.
      queryClient.setQueryData(
        pagesOptions.queryKey,
        (list) =>
          list && {
            ...list,
            pages: [...list.pages, pageSummarySchema.parse(copy)],
          },
      );
      done();
      toast.success(`Duplicated as ${pagePath(copy.slug)}`);
      onDuplicated(copy.id);
    },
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
        {addressed && isGlossaryAddress(page.slug) && (
          // Made before the glossary (PRD 96) took the address.
          <p
            role="note"
            className="mb-1 ml-2.5 rounded-(--fr-radius) bg-(--fr-input) p-3 text-foreground leading-[1.6]"
          >
            The glossary now answers at this address; rename or delete this
            page.
          </p>
        )}
        <Fact label="Address">
          {sitePartSlugs.includes(page.slug)
            ? "Shared by every page"
            : isModePageSlug(page.slug)
              ? `Every address, in ${page.slug === comingSoonSlug ? "coming soon" : "maintenance"} mode`
              : design
                ? `Each ${designSources[design].one} that uses it, at ${designSources[design].addresses}`
                : page.slug === newsletterPageSlugs.post
                  ? `Every post, at ${newsletterPath}/…`
                  : isBookingPageSlug(page.slug)
                    ? "Each open booking type, at /book/…"
                    : isAnswerPageSlug(page.slug)
                      ? "Every answer, at /answers/…"
                      : isGlossaryPageSlug(page.slug)
                        ? "Every glossary term, at /glossary/…"
                        : page.slug === newsletterPageSlugs.archive
                          ? newsletterPath
                          : members
                            ? `${membersPath}, for each signed-in member`
                            : profile
                              ? `${profilesBase}/…, for each member's profile`
                              : pagePath(page.slug)}
        </Fact>
        <Fact label="Status">
          <PageStatus page={page} />
        </Fact>
        <Fact label="Edited">{formatDate(page.updatedAt)}</Fact>
        <Fact label="Published">
          {page.publishedAt ? formatDate(page.publishedAt) : "—"}
        </Fact>
        {addressed && (
          <Fact label="Access">
            {pageAccessOf(page)?.rule
              ? `Members only: ${accessWords(pageAccessOf(page))}`
              : "Everyone"}
          </Fact>
        )}
        {addressed && (
          <Fact label="Password">
            {!protection
              ? "None"
              : protection.scope === "page"
                ? "Its own"
                : `${pagePath(protection.folder)}/'s`}
          </Fact>
        )}
      </PanelSection>
      {page.importedFrom && (
        <ImportedFrom page={{ ...page, importedFrom: page.importedFrom }} />
      )}
      <PageAudiencesSection pageId={page.id} />
      <PageTranslations page={page} />
      <PageScheduleSection
        pageId={page.id}
        live={page.status === "published"}
        readOnly={readOnly}
      />
      {isPreviewablePage(page.slug) && (
        <PreviewLinksSection pageId={page.id} readOnly={readOnly} />
      )}
      <PageHistorySection page={page} />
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
              {isModePageSlug(page.slug) && (
                <Button asChild variant="secondary">
                  <Link to="/admin/site/status">
                    <Hourglass />
                    Site status
                  </Link>
                </Button>
              )}
              {/* The newsletter's post page, the booking type page and the
                  member's page have no address of their own. */}
              {!sitePartSlugs.includes(page.slug) &&
                !isModePageSlug(page.slug) &&
                !profile &&
                !design &&
                !isBookingPageSlug(page.slug) &&
                !isAnswerPageSlug(page.slug) &&
                !isGlossaryPageSlug(page.slug) &&
                page.slug !== newsletterPageSlugs.post && (
                  <Button asChild variant="secondary">
                    <a
                      href={
                        page.slug === newsletterPageSlugs.archive
                          ? newsletterPath
                          : members
                            ? membersPath
                            : pagePath(page.slug)
                      }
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
          {addressed && (
            <>
              <Button
                variant="secondary"
                disabled={duplicate.isPending}
                onClick={() => duplicate.mutate()}
              >
                <Copy />
                Duplicate
              </Button>
              <Button variant="secondary" onClick={onMove}>
                <FolderInput />
                Move to folder
              </Button>
              <Button
                variant="secondary"
                onClick={() => setSavingTemplate(true)}
              >
                <LayoutTemplate />
                Save as template
              </Button>
            </>
          )}
          {/* The coming soon and maintenance pages (PRD 92), the
              newsletter's (PRD 100), members' home and the member's page
              (PRD 101) and the community's (PRD 102) are edited, never
              deleted. A design is deleted in its Designs, which names the
              events, products or categories that move to the default (PRD
              155, part C; PRD 156, part A2). */}
          {design && (
            <Button asChild variant="secondary">
              {designsLink(
                design,
                <>
                  <LayoutTemplate />
                  Manage in {designSources[design].area} → Designs
                </>,
              )}
            </Button>
          )}
          {!isModePageSlug(page.slug) &&
            !isNewsletterPageSlug(page.slug) &&
            !isMembersPageSlug(page.slug) &&
            !isCommunityPageSlug(page.slug) &&
            !design && (
              <ConfirmAction
                title={`Delete "${page.title}"?`}
                description={() =>
                  `The page and its draft are removed. Visitors get a not found page.${deleteWarning([page.id], site)}`
                }
                confirmLabel="Delete page"
                disabled={destroy.isPending}
                onConfirm={() => destroy.mutate()}
              >
                Delete
              </ConfirmAction>
            )}
          <Feedback
            error={
              publish.error?.message ??
              duplicate.error?.message ??
              destroy.error?.message
            }
          />
        </div>
      </PanelSection>
      {savingTemplate && (
        <SaveTemplateDialog
          page={page}
          onClose={() => setSavingTemplate(false)}
        />
      )}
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
        {/* On a phone the toolbar's actions are icons, to fit its width. */}
        <PackagePlus className="sm:hidden" />
        <span className="max-sm:sr-only">Install site template</span>
      </Button>
    </div>
  );
}

const bulkDone: Record<PageBulkAction, string> = {
  publish: "published",
  unpublish: "unpublished",
  delete: "deleted",
};

const pageRowCol = createDataTableColumnHelper<PageRow>();

/**
 * The tick box inside a row cell. A click ticks without opening the page;
 * shift-click ticks every page between this and the last.
 */
function TickBox({
  label,
  checked,
  onTick,
}: {
  label: string;
  checked: boolean | "indeterminate";
  onTick?: (range: boolean) => void;
}) {
  if (!onTick) return null;
  return (
    <Checkbox
      checked={checked}
      aria-label={label}
      onClick={(event) => {
        event.stopPropagation();
        event.preventDefault();
        onTick(event.shiftKey);
      }}
    />
  );
}

const indent = (depth: number) => ({ paddingInlineStart: depth * 18 });

/**
 * What a pages list shows, kept in its address: the search, the page in the
 * inspector, rows or a grid (PRD 107, part B), and a folder shown alone.
 */
export type PagesListView = {
  q?: string;
  selected?: string;
  layout?: "grid";
  folder?: string;
};

export default function AdminPagesPage() {
  const search = useSearch({ from: "/admin/pages" });
  const navigate = useNavigate({ from: "/admin/pages" });
  return (
    <PagesList
      view={search}
      onView={(patch) =>
        void navigate({ search: (prev) => ({ ...prev, ...patch }) })
      }
    />
  );
}

/**
 * The site's pages, in folders, as rows or as a grid of live previews. One
 * component in two places (PRD 107, part B): in Admin → Pages a click
 * selects a page into the inspector and a double-click edits it; in Admin →
 * Design → Pages a click opens the page's map (`onOpen`), each row has a
 * small live preview, the pages that use a component can be marked, and
 * the app's own screens follow the pages. Admin → Pages' rows have no
 * preview: each would boot the app, and its Grid draws them.
 */
export function PagesList({
  view: search,
  onView,
  onOpen,
  marked,
  screens,
}: {
  view: PagesListView;
  onView: (patch: Partial<PagesListView>) => void;
  /** Opens a page instead of selecting it: Design's map. */
  onOpen?: (page: PageSummary) => void;
  /** Pages to mark, the rest faded, with a note over the list saying why. */
  marked?: { ids: ReadonlySet<string>; note: ReactNode };
  /** More under the pages, as rows and as grid sections: Design's app screens. */
  screens?: { rows: ReactNode; grid: ReactNode };
}) {
  const go = useNavigate();
  const queryClient = useQueryClient();
  const list = useQuery(pagesOptions);
  // On a phone the address sits under the title, not in its own column.
  const phone = useMediaQuery("(max-width: 639px)");
  // A content editor (PRD 83, part B) opens pages to change their words
  // and pictures: no new pages, folders, settings or bulk changes.
  const session = useQuery(sessionOptions);
  const writer = isContentEditor(session.data?.user.role);
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set());
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set());
  const [creating, setCreating] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [moving, setMoving] = useState<PageSummary[] | null>(null);
  const [locking, setLocking] = useState<{
    folder: string;
    mode: "set" | "remove";
  } | null>(null);
  // A folder's members-only setting (PRD 94).
  const [membering, setMembering] = useState<string | null>(null);
  const locks = useQuery({ ...lockedPagesOptions, enabled: !writer });
  const folderAccess = (folder: string) =>
    locks.data?.folders.find((each) => each.folder === folder)?.access ?? null;
  // The nearest folder above one that sets access: what it follows.
  const parentAccess = (folder: string) => {
    const over = foldersOver(folder);
    for (let at = over.length - 1; at >= 0; at--) {
      const above = over[at] as string;
      const access = folderAccess(above);
      if (access) return { folder: above, access };
    }
    return null;
  };
  const anchor = useRef<string | null>(null);
  // The list scrolls on its own: previews load near what it shows.
  const scroller = useRef<HTMLDivElement>(null);
  const site = list.data ?? { pages: [], folderPasswords: [] };
  const all = site.pages;
  const grid = search.layout === "grid";
  // A folder shown alone: its own page and everything inside it.
  const scoped = pagesInFolder(all, search.folder);
  const term = search.q?.toLowerCase() ?? "";
  const matching = term
    ? scoped.filter(
        (page) =>
          page.title.toLowerCase().includes(term) || page.slug.includes(term),
      )
    : scoped;
  // Searching lists the pages that match by their full address, no folders.
  const rows: PageRow[] = term
    ? matching.map((page) => ({ kind: "page", page, depth: 0 }))
    : pageRows(scoped, closed);
  const nested = rows.some((row) => row.kind === "folder");
  const tickable = matching.filter((page) => pageHasAddress(page.slug));
  const chosen = all.filter((page) => ticked.has(page.id));
  const shownTicked = tickable.filter((page) => ticked.has(page.id)).length;
  const order = rows.flatMap((row) =>
    row.kind === "page" && pageHasAddress(row.page.slug) ? [row.page.id] : [],
  );
  const select = (id: string | undefined) => onView({ selected: id });
  const edit = (page: PageSummary) =>
    void go({ to: "/admin/pages/$pageId/edit", params: { pageId: page.id } });
  // Design opens pages rather than selecting them: it has no inspector,
  // and nor has a content editor, whose click opens the editor.
  const opens = onOpen ?? (writer ? edit : undefined);
  const selected = opens
    ? undefined
    : all.find((page) => page.id === search.selected);
  const open = (page: PageSummary) => (opens ? opens(page) : select(page.id));
  const dimmed = (page: PageSummary) =>
    marked ? !marked.ids.has(page.id) : false;
  const tick = (ids: string[], on: boolean) =>
    setTicked((current) => withIds(current, ids, on));
  const tickPage = (id: string, range: boolean) => {
    const on = !ticked.has(id);
    const from = anchor.current ? order.indexOf(anchor.current) : -1;
    const to = order.indexOf(id);
    anchor.current = id;
    tick(
      range && from !== -1 && to !== -1
        ? order.slice(Math.min(from, to), Math.max(from, to) + 1)
        : [id],
      on,
    );
  };
  const toggle = (folder: string, open?: boolean) =>
    setClosed((current) =>
      withIds(current, [folder], !(open ?? current.has(folder))),
    );
  const bulk = useMutation({
    // In batches the server takes, each page on its own either way.
    mutationFn: async ({ ids, action }: PageBulk) => {
      const result: PageBulkResult = { done: [], failed: [] };
      for (let at = 0; at < ids.length; at += pageBatchLimit) {
        const part = await post("/api/admin/pages/bulk", pageBulkResultSchema, {
          ids: ids.slice(at, at + pageBatchLimit),
          action,
        });
        result.done.push(...part.done);
        result.failed.push(...part.failed);
      }
      return result;
    },
    onSuccess: ({ done, failed }, { action }) => {
      if (action === "delete") {
        for (const id of done)
          queryClient.removeQueries({ queryKey: [...pagesKey, id] });
        if (search.selected && done.includes(search.selected))
          select(undefined);
      }
      void queryClient.invalidateQueries({ queryKey: adminKey });
      setTicked(new Set(failed.map((item) => item.id)));
      const verb = bulkDone[action];
      if (done.length) toast.success(`${plural(done.length, "page")} ${verb}`);
      if (failed[0])
        toast.error(
          `${plural(failed.length, "page")} not ${verb}: ${failed[0].message}`,
        );
    },
    onError: (error) => toast.error(error.message),
  });
  const act = (action: PageBulkAction) =>
    bulk.mutate({ ids: chosen.map((page) => page.id), action });

  // biome-ignore lint/correctness/useExhaustiveDependencies: helpers close over current render state
  const columns = useMemo(
    () => [
      pageRowCol.display({
        id: "select",
        enableSorting: false,
        header: () => (
          <TickBox
            label="Select every page shown"
            checked={tickState(shownTicked, tickable.length)}
            onTick={
              tickable.length && !writer
                ? () =>
                    tick(
                      tickable.map((page) => page.id),
                      shownTicked < tickable.length,
                    )
                : undefined
            }
          />
        ),
        cell: ({ row }) => {
          const item = row.original;
          if (item.kind === "folder") {
            const inside = item.pages.filter((page) =>
              ticked.has(page.id),
            ).length;
            return (
              <TickBox
                label={`Select every page in ${pagePath(item.path)}/`}
                checked={tickState(inside, item.pages.length)}
                onTick={
                  !writer
                    ? () =>
                        tick(
                          item.pages.map((page) => page.id),
                          inside < item.pages.length,
                        )
                    : undefined
                }
              />
            );
          }
          const { page } = item;
          const addressed = pageHasAddress(page.slug);
          return (
            <TickBox
              label={`Select ${page.title}`}
              checked={ticked.has(page.id)}
              onTick={
                addressed && !writer
                  ? (range) => tickPage(page.id, range)
                  : undefined
              }
            />
          );
        },
      }),
      pageRowCol.accessor(
        (item) =>
          item.kind === "folder" ? pageName(item.path) : item.page.title,
        {
          id: "title",
          header: "Title",
          enableSorting: !nested,
          cell: ({ row }) => {
            const item = row.original;
            if (item.kind === "folder") {
              const Icon = item.open ? FolderOpen : Folder;
              const locked = site.folderPasswords.includes(item.path);
              const members = !!folderAccess(item.path)?.rule;
              return (
                <span
                  className="flex items-center gap-1.5"
                  style={indent(item.depth)}
                >
                  <ChevronRight
                    aria-hidden="true"
                    className={cn(
                      "size-3.5 shrink-0 text-(--fr-text-muted) transition-transform",
                      item.open && "rotate-90",
                    )}
                  />
                  <Icon
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-(--fr-text-muted)"
                  />
                  <span className="truncate font-[550] text-foreground">
                    {pageName(item.path)}
                  </span>
                  <Badge variant="count">{count(item.pages.length)}</Badge>
                  {locked && (
                    <span
                      className="flex shrink-0 items-center text-(--fr-text-muted)"
                      title="Asks for a password"
                    >
                      <LockKeyhole aria-hidden="true" className="size-3.5" />
                      <span className="sr-only">Asks for a password</span>
                    </span>
                  )}
                  {members && (
                    <Badge variant="neutral" className="gap-1">
                      <LockKeyhole aria-hidden="true" className="size-3" />
                      Members
                    </Badge>
                  )}
                  {!writer && (
                    // biome-ignore lint/a11y/noStaticElementInteractions: stop menu clicks from toggling the folder row
                    <span
                      className="ml-auto shrink-0"
                      onClick={(event) => event.stopPropagation()}
                      onKeyDown={(event) => event.stopPropagation()}
                    >
                      <FolderMenu
                        folder={item.path}
                        locked={locked}
                        members={members}
                        onNewPage={() => setCreating(item.path)}
                        onRename={() => setRenaming(item.path)}
                        onPassword={(mode) =>
                          setLocking({ folder: item.path, mode })
                        }
                        onAccess={() => setMembering(item.path)}
                        onAlone={
                          item.path === search.folder
                            ? undefined
                            : () => onView({ folder: item.path })
                        }
                      />
                    </span>
                  )}
                </span>
              );
            }
            const { page } = item;
            return (
              // biome-ignore lint/a11y/noStaticElementInteractions: double-click shortcut to open editor; row click/keyboard handled by DataTable
              <div
                data-page-row={page.slug}
                onDoubleClick={opens ? undefined : () => edit(page)}
                className={cn(
                  "min-w-0 transition-opacity",
                  dimmed(page) && "opacity-40",
                )}
              >
                <span
                  className="flex items-center gap-1.5"
                  style={indent(item.depth)}
                >
                  {nested && (
                    <>
                      <span aria-hidden="true" className="w-3.5" />
                      <FileText
                        aria-hidden="true"
                        className={cn(
                          "size-3.5 shrink-0 text-(--fr-text-muted)",
                          onOpen && "sm:hidden",
                        )}
                      />
                    </>
                  )}
                  {onOpen && (
                    <PagePreview
                      pageId={page.id}
                      title={page.title}
                      width={64}
                      className="rounded-[3px] border border-(--fr-card-border) max-sm:hidden"
                    />
                  )}
                  <span className="truncate font-[550] text-foreground">
                    {page.title}
                  </span>
                  <PageOpenBy pageId={page.id} />
                </span>
                {phone && (
                  <span
                    className="mt-0.5 block truncate text-(--fr-text-muted) text-xs"
                    style={indent(item.depth)}
                  >
                    <PageAddress slug={page.slug} />
                  </span>
                )}
              </div>
            );
          },
        },
      ),
      pageRowCol.accessor(
        (item) =>
          item.kind === "folder"
            ? pagePath(item.path)
            : pagePath(item.page.slug),
        {
          id: "address",
          header: "Address",
          enableSorting: !nested,
          cell: ({ row }) => {
            const item = row.original;
            if (item.kind === "folder") {
              return (
                <span className="text-(--fr-text-muted)">
                  {pagePath(item.path)}/
                </span>
              );
            }
            return <PageAddress slug={item.page.slug} />;
          },
        },
      ),
      pageRowCol.accessor(
        (item) => (item.kind === "folder" ? "" : item.page.status),
        {
          id: "status",
          header: "Status",
          enableSorting: !nested,
          cell: ({ row }) => {
            const item = row.original;
            if (item.kind === "folder") {
              const published = item.pages.filter(
                (page) => page.status === "published",
              ).length;
              return (
                <span className="text-(--fr-text-muted)">
                  {published === item.pages.length
                    ? "All published"
                    : `${count(published)} of ${count(item.pages.length)} published`}
                </span>
              );
            }
            return <PageStatus page={item.page} />;
          },
        },
      ),
      pageRowCol.accessor(
        (item) => (item.kind === "folder" ? "" : item.page.updatedAt),
        {
          id: "updatedAt",
          header: "Edited",
          enableSorting: !nested,
          cell: ({ row }) => {
            const item = row.original;
            if (item.kind === "folder") {
              return <span className="text-(--fr-text-muted)">—</span>;
            }
            return (
              <span className="whitespace-nowrap text-(--fr-text-muted) tabular-nums">
                {formatDate(item.page.updatedAt)}
              </span>
            );
          },
        },
      ),
    ],
    [
      shownTicked,
      tickable,
      writer,
      ticked,
      nested,
      site.folderPasswords,
      locks.data,
      search.folder,
      onOpen,
      opens,
      phone,
      marked,
    ],
  );
  return (
    <div className="flex min-h-0 flex-1">
      <div className="relative flex min-w-0 flex-1 flex-col">
        <ListToolbar
          title="Pages"
          titleOnPhones={false}
          total={list.data?.pages.length}
          search={search.q}
          onSearch={(q) => onView({ q: q || undefined })}
        >
          <Segmented
            type="single"
            aria-label="Show pages as"
            value={grid ? "grid" : "list"}
            className="w-auto shrink-0"
            onValueChange={(value) =>
              value && onView({ layout: value === "grid" ? "grid" : undefined })
            }
          >
            <SegmentedItem
              value="list"
              aria-label="List"
              title="List"
              className="w-8 flex-none"
            >
              <List />
            </SegmentedItem>
            <SegmentedItem
              value="grid"
              aria-label="Grid"
              title="Grid"
              className="w-8 flex-none"
            >
              <LayoutGrid />
            </SegmentedItem>
          </Segmented>
          {!onOpen && !writer && <InstallTemplate />}
          {!onOpen && !writer && <ImportWithAgentDialog />}
          {!writer && (
            <Button
              data-find="new.page"
              onClick={() => setCreating(search.folder ?? "")}
            >
              <Plus />
              <span className="max-sm:sr-only">New page</span>
            </Button>
          )}
        </ListToolbar>
        {(search.folder || marked) && (
          <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-border border-b px-5 py-2 max-sm:px-3">
            {search.folder && (
              <nav
                aria-label="Folder"
                className="flex min-w-0 flex-wrap items-center gap-1"
              >
                <Button
                  variant="ghost"
                  className="h-6 px-1.5"
                  onClick={() => onView({ folder: undefined })}
                >
                  All pages
                </Button>
                {foldersOver(search.folder).map((folder) => (
                  <span key={folder} className="flex items-center gap-1">
                    <ChevronRight
                      aria-hidden="true"
                      className="size-3 text-(--fr-text-muted)"
                    />
                    <Button
                      variant="ghost"
                      className="h-6 px-1.5 font-mono text-[11px]"
                      aria-current={
                        folder === search.folder ? "page" : undefined
                      }
                      onClick={() => onView({ folder })}
                    >
                      {pageName(folder)}/
                    </Button>
                  </span>
                ))}
              </nav>
            )}
            {marked?.note}
          </div>
        )}
        <div
          ref={scroller}
          className={cn(
            "min-h-0 flex-1 overflow-auto",
            chosen.length > 0 && "pb-16",
          )}
        >
          <FrameRoot.Provider value={scroller}>
            {list.isError ? (
              <div className="p-5">
                <QueryError error={list.error} retry={() => list.refetch()} />
              </div>
            ) : grid ? (
              list.data && matching.length === 0 && !screens ? (
                <p className="p-5 text-muted-foreground">
                  {term ? "No pages match." : "No pages yet."}
                </p>
              ) : (
                <PagesGrid
                  groups={pageGroups(matching)}
                  closed={closed}
                  onToggle={(folder) => toggle(folder)}
                  onFolder={(folder) => onView({ folder })}
                  opens={!!opens}
                  selected={selected?.id}
                  marked={marked?.ids}
                  onOpen={open}
                  // As the list's rows: where the click opens the page, a
                  // double-click has nothing more to do.
                  onEdit={opens ? undefined : edit}
                  status={(page) => <PageStatus page={page} />}
                  openLabel={(page) =>
                    onOpen
                      ? `Open ${page.title}'s map`
                      : opens
                        ? `Open ${page.title}`
                        : `Select ${page.title}`
                  }
                  after={screens?.grid}
                />
              )
            ) : (
              <div data-tour="pages-list" className="grid gap-4 p-5 max-sm:p-3">
                <DataTable
                  data={rows}
                  columns={columns}
                  getRowId={(row) =>
                    row.kind === "folder" ? `folder:${row.path}` : row.page.id
                  }
                  ariaLabel="Pages"
                  pageSize={onOpen ? Math.max(50, rows.length) : 10}
                  hideFooterWhenSinglePage={Boolean(onOpen)}
                  loading={list.isPending}
                  onRowClick={(row) =>
                    row.kind === "folder" ? toggle(row.path) : open(row.page)
                  }
                  isRowSelected={(row) =>
                    row.kind === "page" && selected?.id === row.page.id
                  }
                  emptyState={
                    term ? (
                      <EmptyState
                        icon={<FileText className="size-5" />}
                        title="No pages match."
                        description={`No pages matched “${search.q}”.`}
                      />
                    ) : (
                      <EmptyState
                        icon={<FileText className="size-5" />}
                        title="No pages yet."
                        description={
                          writer
                            ? "Pages will appear here once they are created."
                            : "Create one to start building, or bring your current site over."
                        }
                        action={
                          writer ? undefined : (
                            <ImportWithAgentDialog variant="primary" />
                          )
                        }
                      />
                    )
                  }
                />
                {screens?.rows && (
                  <div className="overflow-hidden rounded-lg border border-border">
                    <table
                      aria-label="App screens"
                      className="w-full border-collapse text-left text-[12px]"
                    >
                      <tbody>{screens.rows}</tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </FrameRoot.Provider>
        </div>
        {chosen.length > 0 && (
          <FloatingToolbar
            aria-label="Selected pages"
            className="bottom-4 max-w-[calc(100%-1.5rem)] gap-1.5 overflow-x-auto whitespace-nowrap rounded-lg bg-menu p-1.5 pl-3 shadow-menu"
          >
            <span className="mr-1 font-[550]">
              {count(chosen.length)}
              <span className="max-sm:sr-only"> selected</span>
            </span>
            <Button
              size="sm"
              variant="secondary"
              disabled={bulk.isPending}
              onClick={() => act("publish")}
            >
              Publish
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={bulk.isPending}
              onClick={() => act("unpublish")}
            >
              Unpublish
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={bulk.isPending}
              onClick={() => setMoving(chosen)}
            >
              <FolderInput className="size-3.5" />
              Move<span className="max-sm:sr-only"> to folder</span>
            </Button>
            <ConfirmAction
              size="sm"
              title={`Delete ${plural(chosen.length, "page")}?`}
              description={() =>
                `The pages and their drafts are removed. Visitors get a not found page at their addresses.${deleteWarning(
                  chosen.map((item) => item.id),
                  site,
                )}`
              }
              confirmLabel="Delete"
              disabled={bulk.isPending}
              onConfirm={() => act("delete")}
            >
              <Trash2 className="size-3.5" />
              <span className="max-sm:sr-only">Delete</span>
            </ConfirmAction>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Clear selection"
              onClick={() => setTicked(new Set())}
            >
              <X />
            </Button>
          </FloatingToolbar>
        )}
      </div>
      {selected && (
        <PageInspector
          key={selected.id}
          page={selected}
          site={site}
          onClose={() => select(undefined)}
          onMove={() => setMoving([selected])}
          onDuplicated={select}
        />
      )}
      {creating !== null && (
        <NewPageDialog folder={creating} onClose={() => setCreating(null)} />
      )}
      {renaming !== null && (
        <RenameFolderDialog
          folder={renaming}
          // The home page lives at /, whatever its slug: never in a folder.
          pages={all.filter((page) =>
            foldersOver(page.slug).includes(renaming),
          )}
          site={site}
          onClose={() => setRenaming(null)}
        />
      )}
      {moving && (
        <MovePagesDialog
          pages={moving}
          folders={pageFolders(all)}
          site={site}
          onClose={() => setMoving(null)}
          onMoved={() => setTicked(new Set())}
        />
      )}
      {locking?.mode === "set" && (
        <FolderPasswordDialog
          folder={locking.folder}
          site={site}
          onClose={() => setLocking(null)}
        />
      )}
      {locking?.mode === "remove" && (
        <RemoveFolderPasswordDialog
          folder={locking.folder}
          site={site}
          onClose={() => setLocking(null)}
        />
      )}
      {membering !== null && (
        <AccessDialog
          target={{ folder: membering }}
          current={folderAccess(membering)}
          folder={parentAccess(membering)}
          onClose={() => setMembering(null)}
        />
      )}
    </div>
  );
}

/** A folder's own actions: a page started in it, a new name, or a password. */
function FolderMenu({
  folder,
  locked,
  members,
  onNewPage,
  onRename,
  onPassword,
  onAccess,
  onAlone,
}: {
  folder: string;
  locked: boolean;
  members: boolean;
  onNewPage: () => void;
  onRename: () => void;
  onPassword: (mode: "set" | "remove") => void;
  onAccess: () => void;
  onAlone?: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={`${pagePath(folder)}/ actions`}
          className="ml-auto shrink-0"
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {onAlone && (
          <DropdownMenuItem onSelect={onAlone}>
            <Scan />
            Show only this folder
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={onNewPage}>
          <Plus />
          New page here
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onRename}>
          <Pencil />
          Rename folder
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onPassword("set")}>
          <LockKeyhole />
          {locked ? "Change password" : "Ask for a password"}
        </DropdownMenuItem>
        {locked && (
          <DropdownMenuItem onSelect={() => onPassword("remove")}>
            <LockKeyholeOpen />
            Remove password
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={onAccess}>
          <LockKeyhole />
          {members ? "Change who can see it" : "Make it members-only"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const designBadges = {
  event: "Event design",
  product: "Product design",
  category: "Category design",
  course: "Course design",
} as const satisfies Record<DesignSourceId, string>;

/** Where a page lives: its path, or what kind of page it is. */
function PageAddress({ slug }: { slug: string }) {
  if (sitePartSlugs.includes(slug))
    return <Badge variant="component">Shared</Badge>;
  if (isModePageSlug(slug)) return <Badge variant="label">Site status</Badge>;
  const design = designSourceOf(slug);
  if (design) return <Badge variant="label">{designBadges[design]}</Badge>;
  if (isNewsletterPageSlug(slug))
    return <Badge variant="label">Newsletter</Badge>;
  if (isMembersPageSlug(slug)) return <Badge variant="label">Members</Badge>;
  if (isCommunityPageSlug(slug))
    return <Badge variant="label">Community</Badge>;
  if (isBookingPageSlug(slug)) return <Badge variant="label">Bookings</Badge>;
  if (isAnswerPageSlug(slug)) return <Badge variant="label">Answers</Badge>;
  if (isGlossaryPageSlug(slug)) return <Badge variant="label">Glossary</Badge>;
  return <>{pagePath(slug)}</>;
}
