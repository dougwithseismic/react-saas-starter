/*
 * A reusable component's view (PRD 109): `/admin/design/c/component:<id>`.
 * Its draft main (Current) and every variant, drawn live side by side at
 * one width, each with the agent's one-line rationale; the one selected
 * (in the URL) drawn large under the row. Apply makes a variant the draft's
 * main, Discard removes a draft one, Edit opens it in the component editor
 * over a page, and Publish puts the main on every page that uses it, with
 * versions (PRD 81) to restore. Explore, beside it, asks the admin's agent
 * for more. Each frame boots the app and reads the component itself once,
 * so a frame is drawn again when what it draws changes: the main's layers
 * and props, and a variant's own overrides.
 */
import {
  type ComponentVariant,
  componentTarget,
  formIdsIn,
  isReadOnly,
  type SiteComponent,
} from "@repo/contracts";
import {
  Badge,
  Button,
  CheckboxField,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Feedback,
  Segmented,
  SegmentedItem,
  toast,
} from "@repo/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  ArrowLeft,
  Check,
  GitCompareArrows,
  History,
  PenLine,
  Trash2,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { relativeTime } from "../../account/shared";
import { sessionOptions } from "../../auth/queries";
import {
  componentOptions,
  componentsOptions,
  componentVersionsOptions,
  publishComponent,
  restoreComponentVersion,
} from "../../editor/components/queries";
import { formsOptions } from "../../forms/api";
import { siteStylesOptions } from "../../site-styles/queries";
import { useNotes } from "../annotate/use-notes";
import { comparePath } from "../compare/search";
import { useRoom } from "../frames";
import { Inspector, panelLabels, useWide } from "../inspector";
import { fitCards, plural } from "../layout";
import { LiveFrame } from "../live-frame";
import { designPagesOptions } from "../queries";
import type { WorkshopSearch } from "../search";
import { captureFrames } from "./capture";
import { ExplorePanel } from "./explore-panel";
import {
  applyComponentVariant,
  changeComponentVariant,
  designTasksOptions,
} from "./queries";

const widths = [390, 768, 1280] as const;
const defaultWidth = 1280;
const gap = 16;
/** A card in the row, on screen, at least and at most. */
const card = { least: 260, most: 420 };

const message = (cause: unknown, fallback: string) =>
  cause instanceof Error ? cause.message : fallback;

/** A short fingerprint of what a frame draws, for its key. */
function drawnFrom(value: unknown) {
  const text = JSON.stringify(value);
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++)
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  return (hash >>> 0).toString(36);
}

export function VariantsView({ id }: { id: string }): ReactNode {
  const target = componentTarget(id);
  const search = useSearch({ from: "/admin/design/c/$id" });
  const navigate = useNavigate({ from: "/admin/design/c/$id" });
  const set = (patch: Partial<WorkshopSearch>, replace = false) =>
    void navigate({ search: (prev) => ({ ...prev, ...patch }), replace });
  const queryClient = useQueryClient();
  const tasks = useQuery(designTasksOptions(target));
  const component = useQuery(componentOptions(id));
  // The variants agents saved, which the tasks' own polling brings in: when
  // there are more, the component is read again so the row shows them.
  const saved = useMemo(
    () => tasks.data?.tasks.flatMap((task) => task.variants) ?? [],
    [tasks.data],
  );
  const savedKey = tasks.data ? saved.join(",") : null;
  const seen = useRef<string | null>(null);
  useEffect(() => {
    if (savedKey === null) return;
    const before = seen.current;
    seen.current = savedKey;
    if (before !== null && before !== savedKey)
      void queryClient.invalidateQueries({
        queryKey: componentOptions(id).queryKey,
      });
  }, [savedKey, id, queryClient]);
  const fromAgent = useMemo(() => new Set(saved), [saved]);

  if (component.isPending) return <Loading />;
  if (component.isError)
    return (
      <div className="mx-auto grid w-full max-w-180 justify-items-start gap-3 px-5 pt-10 text-muted-foreground">
        <QueryError error={component.error} retry={() => component.refetch()} />
        <Button asChild variant="secondary">
          <Link to="/admin/design" search={{ view: "explore" }}>
            Back to Explore
          </Link>
        </Button>
      </div>
    );
  return (
    <Variants
      component={component.data}
      target={target}
      search={search}
      set={set}
      fromAgent={fromAgent}
    />
  );
}

function Variants({
  component,
  target,
  search,
  set,
  fromAgent,
}: {
  component: SiteComponent;
  target: string;
  search: WorkshopSearch;
  set: (patch: Partial<WorkshopSearch>, replace?: boolean) => void;
  /** Variants an agent saved for a task. */
  fromAgent: ReadonlySet<string>;
}) {
  const wide = useWide();
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  // A component is light unless the site has a dark mode to show (PRD 77B).
  const styles = useQuery(siteStylesOptions);
  const themed = styles.data?.draft.dark === true;
  const theme = themed ? (search.theme ?? "light") : "light";
  const bg = search.bg ?? "#ffffff";
  const width = typeof search.width === "number" ? search.width : defaultWidth;
  const selected = search.variant
    ? component.variants.find((each) => each.id === search.variant)
    : undefined;
  const [publishing, setPublishing] = useState(false);
  // A draft variant can go live on its own, after the main is published.
  const publishable =
    component.hasUnpublishedChanges ||
    component.variants.some((each) => each.draft);
  const [history, setHistory] = useState(false);

  // The page the editor opens it over: one that uses it, or else any page.
  const list = useQuery(componentsOptions);
  const usage = useMemo(
    () => list.data?.components.find((each) => each.id === component.id)?.usage,
    [list.data, component.id],
  );
  const pages = useQuery({
    ...designPagesOptions,
    enabled: usage !== undefined && usage.length === 0,
  });
  const editPage =
    usage?.[0]?.id ?? pages.data?.pages.find((page) => !page.part)?.id;

  // The stage's width, for the cards' and the large frame's scale.
  const stage = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLUListElement>(null);
  const room = useRoom(stage);
  // As many cards a line as fit at their least, so every variant is in view
  // beside Current at once.
  const { width: cardWidth } = fitCards(room, {
    ...card,
    gap,
    count: component.variants.length + 1,
  });
  // The card's padding either side of its frame.
  const cardScale = Math.min(1, (cardWidth - 16) / width);
  const bigScale = room > 0 ? Math.min(1, room / width) : 1;
  // A frame reads the component once, so it's drawn again (a new key) when
  // what it draws changes, and only then: an agent's new variant or a
  // discarded one leaves the other frames as they are.
  const main = useMemo(
    () => drawnFrom([component.tree, component.props]),
    [component.tree, component.props],
  );
  const shown: (ComponentVariant | null)[] = [null, ...component.variants];

  // Notes pinned on it, or on one of its variants (PRD 111), on the large
  // frame: a note opens on the variant, at the width, it was pinned at.
  const notes = useNotes({
    component: target,
    name: component.name,
    annotating: Boolean(search.annotate),
    noteId: search.note,
    onAnnotating: (on) =>
      set(
        {
          annotate: on || undefined,
          ...(on && !wide ? { panel: undefined } : {}),
        },
        true,
      ),
    onNote: (note) => set({ note, panel: note ? "notes" : search.panel }, true),
    onRestore: (note) =>
      set({
        note: note.id,
        panel: "notes",
        width: note.pin.width === defaultWidth ? undefined : note.pin.width,
        theme: note.pin.theme,
        variant: note.variant ?? undefined,
      }),
  });
  const panel =
    search.panel === "explore" || search.panel === "notes"
      ? search.panel
      : undefined;

  const inspector = (
    <Inspector
      className="col-start-2 row-span-2 row-start-2 min-h-0"
      wide={wide}
      panel={panel}
      onPanel={(next) => set({ panel: next }, true)}
      onClose={() => set({ panel: undefined }, true)}
      tabs={{
        explore: (
          <ExplorePanel
            target={target}
            name={component.name}
            view={{
              widths: [width],
              state: selected?.id ?? null,
              states: [],
              theme,
            }}
            capture={() => captureFrames(row.current)}
          />
        ),
        notes: notes.panel,
      }}
    />
  );

  return (
    <div className="grid min-h-0 min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] grid-rows-[auto_minmax(0,1fr)]">
      <div className="col-span-2 flex shrink-0 flex-wrap items-center gap-2.5 border-border border-b px-2.5 py-2.5 sm:min-h-12.75 sm:py-1.5">
        <Button
          asChild
          variant="ghost"
          size="icon"
          aria-label="Back to Explore"
        >
          <Link to="/admin/design" search={{ view: "explore" }}>
            <ArrowLeft />
          </Link>
        </Button>
        <div className="flex min-w-0 flex-[1_1_9rem] items-center gap-2">
          <h1 className="truncate font-[550] text-[13px] text-foreground">
            {component.name}
          </h1>
          <Badge variant="component">Component</Badge>
          <span className="truncate text-[11px] text-muted-foreground max-sm:hidden">
            {component.variants.length
              ? plural(component.variants.length, "variant")
              : "No variants yet"}
          </span>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2.5 max-sm:w-full">
          <Segmented
            type="single"
            aria-label="Width"
            value={String(width)}
            className="w-auto"
            onValueChange={(value) =>
              value &&
              set(
                {
                  width:
                    Number(value) === defaultWidth ? undefined : Number(value),
                },
                true,
              )
            }
          >
            {widths.map((value) => (
              <SegmentedItem
                key={value}
                value={String(value)}
                className="px-2 tabular-nums"
              >
                {value}
              </SegmentedItem>
            ))}
          </Segmented>
          {themed && (
            <Segmented
              type="single"
              aria-label="Theme"
              value={theme}
              className="w-auto"
              onValueChange={(value) =>
                value && set({ theme: value as "light" | "dark" }, true)
              }
            >
              <SegmentedItem value="light" className="px-2.5">
                Light
              </SegmentedItem>
              <SegmentedItem value="dark" className="px-2.5">
                Dark
              </SegmentedItem>
            </Segmented>
          )}
          {notes.button}
          {!wide &&
            (["explore", "notes"] as const).map((name) => (
              <Button
                key={name}
                size="sm"
                variant={panel === name ? "tinted" : "secondary"}
                aria-pressed={panel === name}
                onClick={() =>
                  set({ panel: panel === name ? undefined : name }, true)
                }
              >
                {panelLabels[name]}
              </Button>
            ))}
          <Button
            variant="ghost"
            size="icon"
            aria-label="Versions"
            onClick={() => setHistory(true)}
          >
            <History />
          </Button>
          <Button
            size="sm"
            disabled={readOnly || !publishable}
            onClick={() => setPublishing(true)}
          >
            {publishable ? "Publish" : "Published"}
          </Button>
        </div>
      </div>
      <div className="col-start-1 row-start-2 min-h-0 overflow-auto bg-canvas">
        <div ref={stage} className="grid min-w-0 gap-6 p-4 sm:p-6">
          <p className="text-[12px] text-muted-foreground">
            {component.variants.length
              ? "Current is the draft's main. Apply a variant to make it the main; live pages change when you publish."
              : "No variants yet. Ask your agent for some in Explore: they show here beside Current."}
          </p>
          <ul
            ref={row}
            aria-label="Variants"
            className="flex min-w-0 flex-wrap items-start gap-4"
          >
            {shown.map((variant, number) => (
              <VariantCard
                key={`${variant?.id ?? "current"}:${main}:${variant ? drawnFrom(variant.overrides) : ""}`}
                component={component}
                variant={variant}
                number={number}
                width={width}
                cardWidth={cardWidth}
                scale={cardScale}
                theme={theme}
                bg={bg}
                selected={(selected ?? null) === variant}
                onSelect={() => set({ variant: variant?.id }, true)}
                editPage={editPage}
                readOnly={readOnly}
                fromAgent={variant ? fromAgent.has(variant.id) : false}
                onApplied={() => set({ variant: undefined }, true)}
              />
            ))}
          </ul>
          <section
            aria-label={`${selected ? selected.name : "Current"}, large`}
            className="grid min-w-0 gap-2"
          >
            <div className="flex min-w-0 items-baseline gap-2">
              <h2 className="truncate font-[550] text-[12px] text-foreground">
                {selected
                  ? `${component.variants.indexOf(selected) + 1} · ${selected.name}`
                  : "Current"}
              </h2>
              <span className="shrink-0 font-mono text-(--fr-text-muted) text-[11px] tabular-nums">
                {width} px
                {bigScale < 0.995 && ` · ${Math.round(bigScale * 100)}%`}
              </span>
            </div>
            {selected?.note && (
              <p className="text-[12px] text-muted-foreground">
                {selected.note}
              </p>
            )}
            <LiveFrame
              key={`big:${selected?.id ?? ""}:${main}:${selected ? drawnFrom(selected.overrides) : ""}`}
              id={componentTarget(component.id)}
              state={selected?.id}
              width={width}
              scale={bigScale}
              theme={theme}
              bg={bg}
              title={`${component.name}, ${selected ? selected.name : "Current"}, large`}
              overlay={notes.layer({
                key: `big:${selected?.id ?? ""}`,
                width,
                theme,
                variant: selected?.id ?? null,
                view: "workshop",
              })}
              className="rounded-md shadow-card ring-1 ring-(--fr-card-border)"
            />
          </section>
        </div>
      </div>
      {inspector}
      {notes.box}
      {publishing && (
        <PublishDialog
          component={component}
          onClose={() => setPublishing(false)}
        />
      )}
      {history && (
        <HistoryDialog
          component={component}
          readOnly={readOnly}
          onClose={() => setHistory(false)}
        />
      )}
    </div>
  );
}

/** Current or a variant in the row: drawn live, with what it's for. */
function VariantCard({
  component,
  variant,
  number,
  width,
  cardWidth,
  scale,
  theme,
  bg,
  selected,
  onSelect,
  editPage,
  readOnly,
  fromAgent,
  onApplied,
}: {
  component: SiteComponent;
  /** Null for Current, the draft's main. */
  variant: ComponentVariant | null;
  number: number;
  width: number;
  cardWidth: number;
  scale: number;
  theme: "light" | "dark";
  bg: string;
  selected: boolean;
  onSelect: () => void;
  /** The page the component editor opens over. */
  editPage: string | undefined;
  readOnly: boolean;
  fromAgent: boolean;
  onApplied: () => void;
}) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const name = variant ? variant.name : "Current";
  const apply = async () => {
    if (!variant) return;
    setBusy(true);
    try {
      await applyComponentVariant(queryClient, component, variant.id);
      onApplied();
      toast.success(`${variant.name} is the main now`, {
        id: "component",
        description: "Live pages change when you publish it.",
      });
    } catch (cause) {
      toast.error(message(cause, "It wasn't applied"), { id: "component" });
      void queryClient.invalidateQueries({
        queryKey: componentOptions(component.id).queryKey,
      });
    } finally {
      setBusy(false);
    }
  };
  const discard = async () => {
    if (!variant) return;
    setBusy(true);
    const index = component.variants.indexOf(variant);
    try {
      const saved = await changeComponentVariant(queryClient, component, {
        id: variant.id,
        remove: true,
      });
      if (selected) onApplied();
      toast.success(`Discarded ${variant.name}`, {
        id: "component",
        action: {
          label: "Undo",
          onClick: () =>
            void changeComponentVariant(queryClient, saved, {
              ...variant,
              index,
            }).catch((cause) =>
              toast.error(message(cause, "It couldn't be put back"), {
                id: "component",
              }),
            ),
        },
      });
    } catch (cause) {
      toast.error(message(cause, "It wasn't discarded"), { id: "component" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <li
      aria-label={name}
      aria-current={selected || undefined}
      className={cn(
        "grid shrink-0 content-start gap-2 rounded-lg bg-panel p-2 shadow-card ring-1",
        selected ? "ring-2 ring-tint" : "ring-(--fr-card-border)",
      )}
      style={{ width: cardWidth }}
    >
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        aria-label={`Show ${name} large`}
        className="flex min-w-0 items-center gap-1.5 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="grid size-5 shrink-0 place-content-center rounded-sm bg-button font-[550] text-[10px] text-foreground tabular-nums">
          {variant ? number : <Check className="size-3" />}
        </span>
        <span className="min-w-0 truncate font-[550] text-foreground">
          {name}
        </span>
        {variant?.draft && <Badge variant="neutral">Draft</Badge>}
        {fromAgent && <Badge variant="tint">Agent</Badge>}
      </button>
      <LiveFrame
        id={componentTarget(component.id)}
        state={variant?.id}
        width={width}
        scale={scale}
        theme={theme}
        bg={bg}
        maxHeight={2400}
        title={`${component.name}, ${name} at ${width} px`}
        interactive={false}
        className="rounded-md ring-1 ring-(--fr-card-border)"
      />
      <p className="line-clamp-2 min-h-[2lh] text-[11px] text-muted-foreground leading-[1.5]">
        {variant
          ? variant.note || "No rationale given."
          : "The draft's main, as pages show it once published."}
      </p>
      <div className="flex flex-wrap items-center gap-1">
        {variant && (
          <Button
            size="sm"
            disabled={busy || readOnly}
            onClick={() => void apply()}
          >
            Apply
          </Button>
        )}
        {/* Against Current, slider or overlay (PRD 110, part C). */}
        {variant && (
          <Button asChild size="sm" variant="secondary">
            <Link
              to={comparePath}
              search={{
                component: componentTarget(component.id),
                variant: variant.id,
              }}
              aria-label={`Compare ${name} with Current`}
            >
              <GitCompareArrows />
              Compare
            </Link>
          </Button>
        )}
        {editPage && (
          <Button asChild size="sm" variant="secondary">
            <Link
              to="/admin/pages/$pageId/edit"
              params={{ pageId: editPage }}
              search={{
                component: component.id,
                ...(variant ? { variant: variant.id } : {}),
              }}
              aria-label={`Edit ${name}`}
            >
              <PenLine />
              Edit
            </Link>
          </Button>
        )}
        {variant?.draft && (
          <Button
            size="sm"
            variant="ghost"
            disabled={busy || readOnly}
            aria-label={`Discard ${name}`}
            onClick={() => void discard()}
          >
            <Trash2 />
            Discard
          </Button>
        )}
      </div>
    </li>
  );
}

/** Publish: the draft's main goes to every live page that uses it. */
function PublishDialog({
  component,
  onClose,
}: {
  component: SiteComponent;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const list = useQuery(componentsOptions);
  const usage =
    list.data?.components.find((each) => each.id === component.id)?.usage ?? [];
  const live = usage.filter((page) => page.live);
  // Draft variants go live only if ticked; draft forms it shows go live
  // with it unless unticked (PRD 88), as in the component editor.
  const drafts = component.variants.filter((each) => each.draft);
  const [chosen, setChosen] = useState<string[]>([]);
  const formList = useQuery(formsOptions);
  const draftForms = useMemo(() => {
    const ids = formIdsIn([component.tree]);
    return (formList.data?.forms ?? []).filter(
      (form) => ids.has(form.id) && form.status === "draft",
    );
  }, [component.tree, formList.data]);
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set());
  const forms = draftForms
    .filter((form) => !unticked.has(form.id))
    .map((form) => form.id);
  // Current already live and nothing ticked: a publish would only add a
  // version the same as the last.
  const nothing =
    !component.hasUnpublishedChanges && !chosen.length && !forms.length;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const publish = async () => {
    setPending(true);
    setError(null);
    try {
      await publishComponent(queryClient, component.id, chosen, forms);
      onClose();
      toast.success(
        live.length
          ? `${component.name} is live on ${plural(live.length, "page")}`
          : `${component.name} is published`,
        { id: "component" },
      );
    } catch (cause) {
      setError(message(cause, "It didn't publish."));
    } finally {
      setPending(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(opened) => {
        if (!opened && !pending) onClose();
      }}
    >
      <DialogContent className="w-[min(460px,calc(100%-32px))] gap-4">
        <div className="grid gap-1">
          <DialogTitle>Publish {component.name}</DialogTitle>
          <DialogDescription>
            {!component.hasUnpublishedChanges
              ? "Current is live as it is. Tick a draft variant to put it live too."
              : live.length
                ? `Updates ${plural(live.length, "live page")} to show Current as it is now.`
                : "No live page shows it yet, so nothing on the site changes now."}
          </DialogDescription>
        </div>
        {live.length > 0 && (
          <ul
            aria-label="Live pages it updates"
            className="grid max-h-48 gap-1 overflow-y-auto"
          >
            {live.map((page) => (
              <li
                key={page.id}
                className="flex items-center gap-2 rounded-md bg-input px-2.5 py-1.5"
              >
                <span className="min-w-0 flex-1 truncate text-foreground">
                  {page.title}
                </span>
                <span className="shrink-0 truncate text-(--fr-text-muted)">
                  {page.path ?? "Every page"}
                </span>
              </li>
            ))}
          </ul>
        )}
        {drafts.length > 0 && (
          <fieldset className="grid gap-2">
            <legend className="pb-1.5 font-[550] text-foreground">
              Draft variants
            </legend>
            <p className="-mt-1 text-(--fr-text-muted) leading-[1.5]">
              Live pages show Current instead of these. Tick one to publish it
              too.
            </p>
            {drafts.map((each) => (
              <CheckboxField
                key={each.id}
                label={each.name}
                description={each.note || undefined}
                checked={chosen.includes(each.id)}
                onCheckedChange={(on) =>
                  setChosen((before) =>
                    on
                      ? [...before, each.id]
                      : before.filter((id) => id !== each.id),
                  )
                }
              />
            ))}
          </fieldset>
        )}
        {draftForms.length > 0 && (
          <fieldset className="grid gap-2">
            <legend className="pb-1.5 font-[550] text-foreground">
              Draft forms
            </legend>
            <p className="-mt-1 text-(--fr-text-muted) leading-[1.5]">
              It shows these forms, which can't take answers until they're
              published. Ticked ones go live with it.
            </p>
            {draftForms.map((form) => (
              <CheckboxField
                key={form.id}
                label={form.name}
                checked={!unticked.has(form.id)}
                onCheckedChange={(on) =>
                  setUnticked((before) => {
                    const next = new Set(before);
                    if (on) next.delete(form.id);
                    else next.add(form.id);
                    return next;
                  })
                }
              />
            ))}
          </fieldset>
        )}
        {error && <Feedback error={error} />}
        <DialogFooter>
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={pending}
            disabled={nothing}
            onClick={() => void publish()}
          >
            {live.length
              ? `Update ${plural(live.length, "live page")}`
              : "Publish"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The component's publishes (PRD 81): one goes back into the draft. */
function HistoryDialog({
  component,
  readOnly,
  onClose,
}: {
  component: SiteComponent;
  readOnly: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const versions = useQuery(componentVersionsOptions(component.id));
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const restore = async (versionId: string, number: number) => {
    setPending(versionId);
    setError(null);
    try {
      await restoreComponentVersion(queryClient, component.id, versionId);
      onClose();
      toast.success(`Version ${number} is the draft again`, {
        id: "component",
        description: "Live pages change when you publish it.",
      });
    } catch (cause) {
      setError(message(cause, "It didn't restore."));
    } finally {
      setPending(null);
    }
  };
  const list = versions.data?.versions ?? [];
  return (
    <Dialog
      open
      onOpenChange={(opened) => {
        if (!opened && !pending) onClose();
      }}
    >
      <DialogContent className="w-[min(460px,calc(100%-32px))] gap-4">
        <div className="grid gap-1">
          <DialogTitle>Versions</DialogTitle>
          <DialogDescription>
            {component.name}'s publishes. A restore changes the draft, not the
            site, until you publish it.
          </DialogDescription>
        </div>
        {versions.isPending ? (
          <Loading />
        ) : versions.isError ? (
          <QueryError error={versions.error} retry={() => versions.refetch()} />
        ) : list.length === 0 ? (
          <p className="text-muted-foreground">
            No versions yet: each publish is kept here.
          </p>
        ) : (
          <ul
            aria-label="Versions"
            className="grid max-h-72 gap-1 overflow-y-auto"
          >
            {list.map((each, index) => (
              <li
                key={each.id}
                className="flex items-center gap-2 rounded-md bg-input px-2.5 py-1.5"
              >
                <span className="grid min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 font-[550] text-foreground">
                    Version {each.number}
                    {index === 0 && <Badge variant="success">Live</Badge>}
                  </span>
                  <span className="truncate text-(--fr-text-muted)">
                    {relativeTime(each.createdAt)}
                    {each.publishedBy ? ` · ${each.publishedBy}` : ""}
                  </span>
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={readOnly || pending !== null}
                  loading={pending === each.id}
                  onClick={() => void restore(each.id, each.number)}
                >
                  Restore
                </Button>
              </li>
            ))}
          </ul>
        )}
        {error && <Feedback error={error} />}
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
