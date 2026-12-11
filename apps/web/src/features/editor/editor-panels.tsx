import { NodeProvider, ROOT_NODE, useEditor } from "@craftjs/core";
import {
  isOverlaySlug,
  isPartSlug,
  isReadOnly,
  lessonAddress,
  localisedPath,
  overlayHref,
  type Page,
  pageHasAddress,
  pagePath,
  type SiteLanguageCode,
  sitePartSlugs,
} from "@repo/contracts";
import {
  Button,
  Feedback,
  Input,
  PanelRow,
  PanelSection,
  PropertyRow,
  SidePanel,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  Tooltip,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, FileText, Plus, Trash2 } from "lucide-react";
import { createElement, useContext, useEffect, useState } from "react";
import { adminKey, pageOptions, pagesOptions } from "../admin/queries";
import { sessionOptions } from "../auth/queries";
import { LessonSettings } from "../courses/admin/lesson-settings";
import { TestWithAgent } from "../experiments/test-with-agent";
import { PageAccess } from "../paywalls/access";
import { primitives } from "../site/primitives";
import { saveDraft, trackSettingsSave } from "./autosave";
import { insertables, insertGroups } from "./blocks";
import {
  ComponentsGroup,
  useComponentsListed,
} from "./components/insert-group";
import { VariantChromeContext, type VariantMode } from "./editor-types";
import { givenName, iconFor } from "./icons";
import { blockLabel, useInsertBlock } from "./insert";
import { InsertImages } from "./insert-images";
import { useLayerTools } from "./layer-actions";
import { SelectionPanel } from "./layer-menu";
import { Breadcrumb } from "./layers";
import { FrameStyleSections } from "./layout-panel";
import { OverlayTab } from "./overlay-panel";
import { useEditorSearch } from "./overlay-stage";
import { EditCopyWithAgent } from "./page-edits";
import {
  PageCode,
  PageKeepOpen,
  PagePassword,
  PageSharing,
  PageTemplate,
} from "./page-settings";
import { shortcutText } from "./shortcuts";
import { TranslateWithAgent } from "./translate";
import { useTranslationSave } from "./translation-save";

/**
 * The blocks to add, and the site's components (PRD 78); `hide` leaves
 * some out (a form's screens, PRD 87).
 */
export function InsertTab({
  hide,
  images = false,
}: {
  hide?: ReadonlySet<string>;
  /** The template's images as tiles: the page editor's, not a form's. */
  images?: boolean;
} = {}) {
  const { connectors } = useEditor();
  const groups = insertGroups
    .map(
      ([title, names]) => [title, names.filter((n) => !hide?.has(n))] as const,
    )
    .filter(([, names]) => names.length > 0);
  // A click adds into the selected container (or next to the selected block).
  const insert = useInsertBlock();
  // On a phone the panel is a sheet over the canvas: out of the way of what
  // was added.
  const chrome = useContext(VariantChromeContext);
  // Only "Loading components…" until the site's components are in, so the
  // blocks never move under the pointer as they arrive.
  const listed = useComponentsListed();
  if (!listed) return <ComponentsGroup />;
  return (
    <>
      <ComponentsGroup />
      {/* Images you can see, where this editor's blocks include an Image. */}
      {images && !hide?.has("Image") && <InsertImages />}
      {groups.map(([title, names]) => (
        <PanelSection key={title} title={title}>
          {names.map((name) => {
            const Icon = iconFor(name);
            return (
              <PanelRow
                key={name}
                ref={(element: HTMLButtonElement | null) => {
                  const make = insertables[name];
                  if (element && make) connectors.create(element, make());
                }}
                icon={<Icon />}
                iconClassName="text-tint"
                label={blockLabel(name)}
                trailing={<Plus className="size-3" />}
                onClick={() => {
                  insert(name);
                  chrome?.sheet(null);
                }}
              />
            );
          })}
        </PanelSection>
      ))}
      <p className="px-2.5 pt-1 text-(--fr-text-muted) leading-[1.6]">
        Drag a block onto the canvas, or click to add it to the selection. Drop
        an image file on the canvas to upload it and place it there.
        Double-click text to edit it.
      </p>
    </>
  );
}

export function PagesTab({
  current,
  onOpen,
}: {
  current: string;
  onOpen: (id: string) => void;
}) {
  const pages = useQuery(pagesOptions);
  return (
    <PanelSection title="Pages">
      {pages.data?.pages.map((page) => (
        <PanelRow
          key={page.id}
          active={page.id === current}
          icon={<FileText />}
          label={page.title}
          trailing={page.status === "draft" ? "Draft" : undefined}
          onClick={() => page.id !== current && onOpen(page.id)}
        />
      ))}
    </PanelSection>
  );
}

/** A translation's own title and description; its address follows the page's. */
export function TranslationDetails({
  page,
  language,
}: {
  page: Page;
  language: SiteLanguageCode;
}) {
  const { save } = useTranslationSave(page.id, language);
  const addressed = !sitePartSlugs.includes(page.slug);
  return (
    <PageDetails
      page={page}
      save={save}
      addressReadOnly={addressed ? localisedPath(language, page.slug) : null}
      note={`${addressed ? "The address follows the page's own. " : ""}Blocks you add or move here change this translation only.`}
    />
  );
}

/** The right panel when the page itself is selected: its details. */
type DetailsChange = Partial<Pick<Page, "title" | "slug" | "description">>;

/** Saves a page's title, address or description, beside its draft. */
function useDetailsSave(
  page: Page,
  onError: () => void,
  save?: (input: DetailsChange) => Promise<unknown>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: DetailsChange) =>
      trackSettingsSave(
        (async () => {
          if (save) return save(input);
          const saved = await saveDraft(page.id, input);
          queryClient.setQueryData(pageOptions(page.id).queryKey, saved);
        })(),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: adminKey });
    },
    onError,
  });
}

export function PageDetails({
  page,
  save,
  addressReadOnly,
  note,
}: {
  page: Page;
  /** Saves elsewhere than the page itself (a translation's draft). */
  save?: (input: DetailsChange) => Promise<unknown>;
  /** Shown instead of the address field; null hides the address. */
  addressReadOnly?: string | null;
  note?: string;
}) {
  const [title, setTitle] = useState(page.title);
  const [slug, setSlug] = useState(page.slug);
  const [description, setDescription] = useState(page.description);
  useEffect(() => {
    setTitle(page.title);
    setSlug(page.slug);
    setDescription(page.description);
  }, [page.title, page.slug, page.description]);
  const update = useDetailsSave(
    page,
    () => {
      setTitle(page.title);
      setSlug(page.slug);
      setDescription(page.description);
    },
    save,
  );
  const commit = (field: "title" | "slug" | "description", value: string) => {
    if (value.trim() !== page[field]) update.mutate({ [field]: value });
  };
  return (
    <PanelSection title="Details">
      <PropertyRow label="Title" htmlFor="page-title">
        <Input
          id="page-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          onBlur={(event) => commit("title", event.target.value)}
        />
      </PropertyRow>
      {addressReadOnly === undefined ? (
        <PropertyRow label="Address" htmlFor="page-slug">
          <Input
            id="page-slug"
            value={slug}
            onChange={(event) => setSlug(event.target.value)}
            onBlur={(event) => commit("slug", event.target.value)}
          />
        </PropertyRow>
      ) : (
        addressReadOnly !== null && (
          <PropertyRow label="Address" htmlFor="page-slug">
            <Input id="page-slug" value={addressReadOnly} readOnly disabled />
          </PropertyRow>
        )
      )}
      {addressReadOnly === undefined &&
        page.status === "published" &&
        slug.trim() &&
        slug.trim() !== page.slug && (
          <p className="pl-2.5 text-(--fr-text-muted) leading-[1.5]">
            {pagePath(page.slug)} will send visitors to the new address.
          </p>
        )}
      <div className="grid gap-2.5 py-1.25 pl-2.5">
        <label htmlFor="page-description" className="text-label">
          Description
        </label>
        <Textarea
          id="page-description"
          value={description}
          placeholder="Shown in search results and link previews"
          onChange={(event) => setDescription(event.target.value)}
          onBlur={(event) => commit("description", event.target.value)}
        />
      </div>
      {note && (
        <p className="px-2.5 text-(--fr-text-muted) leading-[1.6]">{note}</p>
      )}
      <div className="pl-2.5">
        <Feedback error={update.error?.message} />
      </div>
    </PanelSection>
  );
}

/**
 * An overlay's name in the top bar (PRD 88): a click renames it in place,
 * Enter or leaving keeps it, Escape puts it back. Viewers read it.
 */
export function OverlayTitle({ page }: { page: Page }) {
  const session = useQuery(sessionOptions);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(page.title);
  useEffect(() => setTitle(page.title), [page.title]);
  const update = useDetailsSave(page, () => setTitle(page.title));
  if (isReadOnly(session.data?.user.role))
    return <span className="truncate">{page.title}</span>;
  if (!editing)
    return (
      <Tooltip content="Rename">
        <button
          type="button"
          aria-label={`Rename ${page.title}`}
          onClick={() => setEditing(true)}
          className="min-w-0 truncate rounded-sm px-1 outline-none hover:bg-button focus-visible:ring-2 focus-visible:ring-ring"
        >
          {title}
        </button>
      </Tooltip>
    );
  const commit = () => {
    setEditing(false);
    const next = title.trim();
    if (next && next !== page.title) update.mutate({ title: next });
    else setTitle(page.title);
  };
  return (
    <Input
      autoFocus
      aria-label="Overlay name"
      value={title}
      maxLength={200}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setTitle(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          setTitle(page.title);
          setEditing(false);
        }
      }}
      className="h-6 w-56"
    />
  );
}

/** An overlay's link in the top bar: a click copies it. */
export function OverlayLinkBadge({ name }: { name: string }) {
  const href = overlayHref(name);
  return (
    <Tooltip content="Copy its link: any button can open it">
      <button
        type="button"
        aria-label={`Copy the link ${href}`}
        onClick={() =>
          void navigator.clipboard
            .writeText(href)
            .then(() => toast.success(`Copied ${href}`))
            .catch(() => toast.error("The browser didn't allow copying."))
        }
        className="flex h-4.5 shrink-0 items-center gap-1 rounded-sm bg-button px-1.25 font-mono text-[11px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        {href}
        <Copy aria-hidden className="size-2.5" />
      </button>
    </Tooltip>
  );
}

/** An overlay's right panel, with its frame or nothing selected: two tabs. */
export function OverlayPanels({ page }: { page: Page }) {
  const [search, setSearch] = useEditorSearch();
  return (
    <Tabs
      value={search.panel ?? "overlay"}
      onValueChange={(panel) =>
        setSearch({ panel: panel === "style" ? "style" : "overlay" })
      }
    >
      <TabsList className="pb-2.5">
        <TabsTrigger value="overlay">Overlay</TabsTrigger>
        <TabsTrigger value="style">Style</TabsTrigger>
      </TabsList>
      <TabsContent value="overlay">
        <OverlayTab page={page} />
        <EditCopyWithAgent page={page} />
      </TabsContent>
      <TabsContent value="style">
        {/* The frame is the overlay's root layer. */}
        <NodeProvider id={ROOT_NODE}>
          <FrameStyleSections />
        </NodeProvider>
      </TabsContent>
    </Tabs>
  );
}

export function StylePanel({
  page,
  variant,
  panels,
  rootLabel,
  translation,
  saveDraft,
  kept,
}: {
  page: Page;
  variant?: boolean;
  /** Why a layer stays as it is: its Visible switch isn't offered. */
  kept?: (id: string) => string | null;
  panels?: VariantMode["panels"];
  rootLabel?: string;
  translation?: SiteLanguageCode;
  /** Saves what's typed, before the page is saved as a template. */
  saveDraft: () => Promise<unknown>;
}) {
  const tools = useLayerTools();
  const { actions, selected, several } = useEditor((state, query) => {
    const [id] = state.events.selected;
    // Several layers (PRD 77, part A): what they share instead.
    const several = state.events.selected.size > 1;
    if (!id || !state.nodes[id]) return { selected: null, several };
    const node = state.nodes[id];
    return {
      several,
      selected: {
        id,
        name: givenName(node.data),
        settings: node.related?.settings,
        deletable: query.node(id).isDeletable(),
        // A section on the page itself, outside any split test.
        section:
          node.data.parent === ROOT_NODE && node.data.name !== "SplitTest",
        hidden: node.data.hidden,
        primitive: node.data.name in primitives,
      },
    };
  });
  if (several) return <SelectionPanel />;
  const isPage = !selected || selected.id === ROOT_NODE;
  // An overlay (PRD 79, part C; PRD 88): its frame, with its settings.
  const frame = isOverlaySlug(page.slug) && isPage && !variant && !translation;
  if (frame)
    return (
      <SidePanel
        side="right"
        aria-label="Style"
        className="max-[1023px]:hidden"
      >
        <div className="flex h-12.75 shrink-0 items-center pl-1.25">
          <span className="font-[550] text-foreground">Frame</span>
        </div>
        <OverlayPanels page={page} />
      </SidePanel>
    );
  return (
    <SidePanel side="right" aria-label="Style" className="max-[1023px]:hidden">
      <div className="flex h-12.75 shrink-0 items-center justify-between pl-1.25">
        <span className="font-[550] text-foreground">
          {isPage ? (panels?.title ?? "Page") : selected.name}
        </span>
        {!isPage && selected.deletable && !kept?.(selected.id) && (
          <Tooltip content={`Delete (${shortcutText("delete")})`}>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Delete ${selected.name}`}
              // The same checks as its key: a locked layer stays.
              onClick={() => tools?.remove()}
            >
              <Trash2 />
            </Button>
          </Tooltip>
        )}
      </div>
      {!isPage && <Breadcrumb id={selected.id} rootLabel={rootLabel} />}
      {/* First, as what this editor is for (a component's props). */}
      {!isPage && panels?.layer}
      {isPage && !variant && !translation && (
        // The header, footer and not-found page keep their addresses.
        <PageDetails
          page={page}
          addressReadOnly={pageHasAddress(page.slug) ? undefined : null}
        />
      )}
      {isPage && !variant && !translation && pageHasAddress(page.slug) && (
        <>
          {/* A lesson opens by its course's access (PRD 99). */}
          {lessonAddress(page.slug) && <LessonSettings pageId={page.id} />}
          <PageSharing page={page} />
          {!lessonAddress(page.slug) && (
            <>
              <PagePassword page={page} />
              <PageAccess page={page} />
            </>
          )}
          <PageKeepOpen page={page} />
          <PageTemplate page={page} saveDraft={saveDraft} />
        </>
      )}
      {isPage && !variant && !translation && !isPartSlug(page.slug) && (
        <PageCode page={page} />
      )}
      {isPage &&
        !variant &&
        !translation &&
        !sitePartSlugs.includes(page.slug) && <EditCopyWithAgent page={page} />}
      {isPage && translation && (
        <>
          <TranslationDetails page={page} language={translation} />
          <TranslateWithAgent page={page} language={translation} />
        </>
      )}
      {isPage && panels?.page}
      {isPage && variant && !panels && (
        <p className="px-2.5 text-(--fr-text-muted)">
          This variant replaces the whole page for the visitors it is shown to.
          Select a block to style it.
        </p>
      )}
      {!isPage && !selected.primitive && !kept?.(selected.id) && (
        <PanelSection title="Visibility">
          <PropertyRow label="Visible">
            <Switch
              aria-label="Visible"
              checked={!selected.hidden}
              onCheckedChange={(on) => actions.setHidden(selected.id, !on)}
            />
          </PropertyRow>
        </PanelSection>
      )}
      {/* A component's root is no page: only its main is drawn. */}
      {selected?.settings && !(isPage && panels)
        ? createElement(selected.settings)
        : null}
      {selected?.section &&
        !variant &&
        !translation &&
        !isPartSlug(page.slug) && (
          <TestWithAgent
            key={selected.id}
            page={page}
            sectionId={selected.id}
            sectionName={selected.name}
          />
        )}
      {!selected && (
        <p className="px-2.5 pt-2.5 text-(--fr-text-muted) leading-[1.6]">
          Select a block on the canvas or in Layers to style it; double-click
          its words to change them.
        </p>
      )}
    </SidePanel>
  );
}
