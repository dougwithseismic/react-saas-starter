/*
 * Compare (PRD 110): two sides of a page drawn live, full window like the
 * page editor (stage.tsx). Its draft against what's live, or a saved
 * version against either (part A); an agent's suggested edit against the
 * draft, or an experiment's variant against its control (part B). Any pair
 * can be shared with someone signed out through a link that expires.
 *
 * On a local checkout only, it also draws a component on this branch
 * against the same component on main, from a build of main that
 * `pnpm design:main` makes (part B).
 *
 * A reusable component's variant (PRD 109) against Current or another of
 * its variants is where a note's Ready to review leads (PRD 111, part A),
 * with the component's notes beside it.
 */
import {
  type ComparePageSide,
  codeVariantPath,
  codeVariantSlug,
  compareSideKind,
  componentTargetPrefix,
  designMainFramePath,
  designTargetId,
  type Experiment,
  editIdOf,
  editSide,
  homeSlug,
  isReadOnly,
  type PageVersionSummary,
  pageHasAddress,
  runsOnEveryPage,
  sitePartSlugs,
  variantOf,
  variantSide,
  versionIdOf,
  versionSide,
} from "@repo/contracts";
import {
  Button,
  EmptyState,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tooltip,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import {
  defaultStringifySearch,
  Link,
  useCanGoBack,
  useNavigate,
  useRouter,
  useSearch,
} from "@tanstack/react-router";
import { ArrowLeftRight, GitCompareArrows, Link2 } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { PageLoading, QueryError } from "../../../components/query-state";
import { ShareDialog } from "../../admin/page-share";
import {
  pageOptions,
  pagesOptions,
  pageVersionsOptions,
} from "../../admin/queries";
import { sessionOptions } from "../../auth/queries";
import { componentOptions } from "../../editor/components/queries";
import { experimentOptions } from "../../experiments/queries";
import { siteStylesOptions } from "../../site-styles/queries";
import { useNotes } from "../annotate/use-notes";
import { useCodeVariants, variantName } from "../explore/code-variants-list";
import { Inspector, useWide } from "../inspector";
import { designManifestOptions } from "../queries";
import { frameSrc } from "../workshop";
import { designMainOptions } from "./queries";
import {
  type CompareSearch,
  compareFrameSrc,
  comparePath,
  shareViewSearch,
} from "./search";
import { CompareStage, usePhone } from "./stage";
import { type CompareView as CompareViewState, resolveCompare } from "./state";

/**
 * What a side is called: the draft, live, a saved version's number (just
 * "Version" until the page's versions have loaded), the suggested edit, or
 * a variant's name (its letter until the experiment has loaded).
 */
export function sideLabel(
  side: ComparePageSide,
  versions: PageVersionSummary[] | undefined,
  experiment?: Pick<Experiment, "id" | "variants">,
) {
  switch (compareSideKind(side)) {
    case "draft":
      return "Draft";
    case "live":
      return "Live";
    case "proposal":
      return "Suggested edit";
    case "variant": {
      const variant = variantOf(side);
      const named =
        experiment?.id === variant?.experimentId
          ? experiment?.variants.find((item) => item.key === variant?.key)
          : undefined;
      return named?.name ?? `Variant ${variant?.key.toUpperCase() ?? ""}`;
    }
    default: {
      if (!versions) return "Version";
      const version = versions.find((item) => item.id === versionIdOf(side));
      return version ? `Version ${version.number}` : "A version no longer kept";
    }
  }
}

/** The experiment and suggested edit a pair names, if any. */
function namedIn(before: ComparePageSide, after: ComparePageSide) {
  const variant = variantOf(before) ?? variantOf(after);
  const edit = editIdOf(before) ?? editIdOf(after);
  return { experimentId: variant?.experimentId ?? null, editId: edit };
}

/**
 * Which side one half shows: the draft, live or a saved version, and the
 * suggested edit or the experiment's variants when the pair came from one.
 */
function SidePicker({
  label,
  value,
  versions,
  published,
  experiment,
  editId,
  onChange,
}: {
  label: "Before" | "After";
  value: ComparePageSide;
  versions: PageVersionSummary[] | undefined;
  published: boolean;
  experiment: Experiment | undefined;
  editId: string | null;
  onChange: (side: ComparePageSide) => void;
}) {
  const variants = experiment?.variants ?? [];
  const known =
    value === "draft" ||
    value === "live" ||
    (editId !== null && value === editSide(editId)) ||
    variants.some(
      (item) => variantSide(experiment?.id ?? "", item.key) === value,
    ) ||
    versions?.some((item) => versionSide(item.id) === value);
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <span className="shrink-0 text-(--fr-text-muted) max-sm:sr-only">
        {label}
      </span>
      <Select
        value={value}
        onValueChange={(side) => onChange(side as ComparePageSide)}
      >
        <SelectTrigger aria-label={label} className="w-44 max-sm:w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="draft">Draft</SelectItem>
          <SelectItem value="live" disabled={!published}>
            Live
          </SelectItem>
          {editId !== null && (
            <SelectItem value={editSide(editId)}>Suggested edit</SelectItem>
          )}
          {experiment &&
            variants.map((item) => (
              <SelectItem
                key={item.key}
                value={variantSide(experiment.id, item.key)}
                disabled={!published}
              >
                {item.name}
              </SelectItem>
            ))}
          {versions?.map((item) => (
            <SelectItem key={item.id} value={versionSide(item.id)}>
              {`Version ${item.number}${item.live ? " · live" : ""}`}
            </SelectItem>
          ))}
          {!known && (
            <SelectItem value={value} disabled>
              {sideLabel(value, versions, experiment)}
            </SelectItem>
          )}
        </SelectContent>
      </Select>
    </div>
  );
}

/** Back where the compare was opened from, or to the page's editor. */
function useBack(fallback: () => void) {
  const router = useRouter();
  const canGoBack = useCanGoBack();
  return () => {
    if (canGoBack) router.history.back();
    else fallback();
  };
}

/**
 * The compare's URL. What a phone or a desktop opens on goes in it, so a
 * shared link opens the same view on either: how it's shown, and for a
 * page (`sides`) which two sides.
 */
function useCompareUrl(phone: boolean, { sides = false } = {}) {
  const search = useSearch({ from: comparePath });
  const navigate = useNavigate({ from: comparePath });
  /**
   * No crossfade: the app's view transition would hold the pointer and the
   * frames for every step of the slider.
   */
  const update = useCallback(
    (change: (view: CompareViewState) => Partial<CompareSearch>) =>
      navigate({
        search: (prev) => ({
          ...prev,
          ...change(resolveCompare(prev, { phone })),
        }),
        replace: true,
        viewTransition: false,
      }),
    [navigate, phone],
  );
  const missing =
    !search.mode ||
    !search.width ||
    (sides && (!search.before || !search.after));
  useEffect(() => {
    if (!missing) return;
    void update(({ mode, width, before, after }) =>
      sides ? { mode, width, before, after } : { mode, width },
    );
  }, [missing, sides, update]);
  return { search, navigate, update, view: resolveCompare(search, { phone }) };
}

/** A page's two sides. */
function PageCompare({ pageId }: { pageId: string }): ReactNode {
  const phone = usePhone();
  const { search, navigate, update, view } = useCompareUrl(phone, {
    sides: true,
  });
  const [sharing, setSharing] = useState(false);

  const page = useQuery(pageOptions(pageId));
  const versionList = useQuery(pageVersionsOptions(pageId));
  const styles = useQuery(siteStylesOptions);
  const session = useQuery(sessionOptions);
  const { experimentId, editId } = namedIn(view.before, view.after);
  const experiment = useQuery({
    ...experimentOptions(experimentId ?? ""),
    enabled: experimentId !== null,
  });
  // A header or footer section test runs on every page, so it's drawn on
  // one of them (the home page to start with), never on the part alone,
  // where the middle of the page would be empty. PRD 110, part C.
  const everywhere = Boolean(
    experiment.data && runsOnEveryPage(experiment.data),
  );
  const pageList = useQuery({ ...pagesOptions, enabled: everywhere });
  const hosts = (pageList.data?.pages ?? [])
    .filter((each) => each.status === "published" && pageHasAddress(each.slug))
    .sort(
      (a, b) =>
        Number(b.slug === homeSlug) - Number(a.slug === homeSlug) ||
        a.title.localeCompare(b.title),
    );
  const onPart = Boolean(page.data && sitePartSlugs.includes(page.data.slug));
  const hostId = everywhere && onPart ? hosts[0]?.id : undefined;
  useEffect(() => {
    if (hostId) void update(() => ({ page: hostId }));
  }, [hostId, update]);
  const moving =
    onPart &&
    experimentId !== null &&
    (experiment.isPending || pageList.isLoading || hostId !== undefined);
  const versions = versionList.data?.versions;
  const published = page.data?.status === "published";
  const readOnly = isReadOnly(session.data?.user.role);
  const darkMode = Boolean(
    styles.data?.draft.dark || styles.data?.published.dark,
  );
  const back = useBack(
    () =>
      void navigate({
        to: "/admin/pages/$pageId/edit",
        params: { pageId },
      }),
  );

  // A refetch that fails keeps the frames already drawn.
  if (page.isError && !page.data)
    return (
      <main
        id="main-content"
        className="grid h-dvh place-content-center gap-2.5 bg-panel p-6"
      >
        <QueryError error={page.error} retry={() => page.refetch()} />
      </main>
    );

  if (moving) return <PageLoading />;

  const labels = {
    before: sideLabel(view.before, versions, experiment.data),
    after: sideLabel(view.after, versions, experiment.data),
  };
  const side = (slot: "before" | "after") => ({
    key: `${slot}-${pageId}-${view[slot]}`,
    src: compareFrameSrc({
      page: pageId,
      side: view[slot],
      state: view.state,
    }),
    label: labels[slot],
  });
  const picker = (label: "Before" | "After") => (
    <SidePicker
      label={label}
      value={label === "Before" ? view.before : view.after}
      versions={versions}
      published={published}
      experiment={experiment.data}
      editId={editId}
      onChange={(next) =>
        void update(() =>
          label === "Before" ? { before: next } : { after: next },
        )
      }
    />
  );

  return (
    <>
      <CompareStage
        view={view}
        update={update}
        phone={phone}
        title={page.data?.title}
        onBack={back}
        darkMode={darkMode}
        pending={page.isPending}
        actions={
          <>
            {everywhere && hosts.length > 0 && (
              <Select
                value={pageId}
                onValueChange={(next) => void update(() => ({ page: next }))}
              >
                <SelectTrigger
                  aria-label="Page it's drawn on"
                  className="w-40 max-sm:w-28"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {hosts.map((each) => (
                    <SelectItem key={each.id} value={each.id}>
                      {each.title}
                    </SelectItem>
                  ))}
                  {!hosts.some((each) => each.id === pageId) && (
                    <SelectItem value={pageId} disabled>
                      {page.data?.title ?? "This page"}
                    </SelectItem>
                  )}
                </SelectContent>
              </Select>
            )}
            {!readOnly && (
              <Tooltip content="Share these two sides with a link">
                <Button
                  variant="secondary"
                  size="sm"
                  aria-label="Share"
                  onClick={() => setSharing(true)}
                >
                  <Link2 />
                  <span className="max-md:hidden">Share</span>
                </Button>
              </Tooltip>
            )}
          </>
        }
        sides={
          <>
            {picker("Before")}
            <Tooltip content="Swap before and after">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Swap before and after"
                onClick={() =>
                  void update(({ before, after }) => ({
                    before: after,
                    after: before,
                  }))
                }
              >
                <ArrowLeftRight />
              </Button>
            </Tooltip>
            <div className="flex min-w-0 justify-end">{picker("After")}</div>
          </>
        }
        before={side("before")}
        after={side("after")}
      />
      <ShareDialog
        pageId={pageId}
        open={sharing}
        onOpenChange={setSharing}
        compare={{
          before: view.before,
          after: view.after,
          labels,
          // How the two sides are shown, never which: the link names them.
          view: shareViewSearch(search),
        }}
      />
    </>
  );
}

/**
 * A component on this branch against the same component on main, on a
 * local checkout only: main's workshop frame comes from a build of main
 * that only a development server serves. Every state draws, in both.
 */
function ComponentCompare({ id }: { id: string }): ReactNode {
  const phone = usePhone();
  const { navigate, update, view } = useCompareUrl(phone);
  const main = useQuery({
    ...designMainOptions,
    enabled: import.meta.env.DEV,
  });
  const back = useBack(
    () => void navigate({ to: "/admin/design/c/$id", params: { id } }),
  );
  if (!import.meta.env.DEV || main.isError)
    return (
      <main
        id="main-content"
        className="grid h-dvh place-items-center bg-panel p-6"
      >
        <EmptyState
          icon={<GitCompareArrows />}
          title="Main isn't built on this machine"
          description={
            import.meta.env.DEV
              ? "Run pnpm design:main in the repo, then try again. It builds main beside your checkout; nothing in your working tree changes."
              : "Comparing a component with main works on a local checkout only."
          }
          action={
            import.meta.env.DEV ? (
              <Button onClick={() => void main.refetch()}>Try again</Button>
            ) : undefined
          }
        />
      </main>
    );
  // Main's frame waits for which build it is, so it loads once.
  if (main.isPending) return <PageLoading />;
  const query = defaultStringifySearch({ id });
  return (
    <CompareStage
      view={view}
      update={update}
      phone={phone}
      title={id}
      onBack={back}
      darkMode
      before={{
        key: `main-${id}-${main.data.sha}`,
        src: `${designMainFramePath}${query}`,
        label: `main · ${main.data.sha.slice(0, 7)}`,
        protocol: "workshop",
      }}
      after={{
        key: `branch-${id}`,
        src: frameSrc({ id }),
        label: "This branch",
        protocol: "workshop",
      }}
    />
  );
}

/** Current in a component's pickers: no variant id or file looks like it. */
const current = "@current";

/**
 * A component pair's two pickers, each side Current (the before side only:
 * it's the baseline) or one of its variants, by id or file. Undefined is
 * Current.
 */
function VariantSides({
  before,
  after,
  options,
  name,
  onBefore,
  onAfter,
}: {
  before: string | undefined;
  after: string | undefined;
  options: { value: string; name: string }[];
  /** What a side is called, for one no longer among the options. */
  name: (value: string) => string;
  onBefore: (value: string | undefined) => void;
  onAfter: (value: string | undefined) => void;
}) {
  const shared = { options, name };
  return (
    <>
      <VariantPicker
        label="Before"
        value={before}
        onChange={onBefore}
        {...shared}
      />
      <span />
      <div className="flex min-w-0 justify-end">
        <VariantPicker
          label="After"
          value={after}
          onChange={onAfter}
          {...shared}
        />
      </div>
    </>
  );
}

function VariantPicker({
  label,
  value,
  options,
  name,
  onChange,
}: {
  label: "Before" | "After";
  /** Undefined for Current. */
  value: string | undefined;
  options: { value: string; name: string }[];
  /** What a side is called, for one no longer among the options. */
  name: (value: string) => string;
  onChange: (value: string | undefined) => void;
}) {
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <span className="shrink-0 text-(--fr-text-muted) max-sm:sr-only">
        {label}
      </span>
      <Select
        value={value ?? current}
        onValueChange={(next) => onChange(next === current ? undefined : next)}
      >
        <SelectTrigger aria-label={label} className="w-44 max-sm:w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {label === "Before" && (
            <SelectItem value={current}>Current</SelectItem>
          )}
          {options.map((each) => (
            <SelectItem key={each.value} value={each.value}>
              {each.name}
            </SelectItem>
          ))}
          {value && !options.some((each) => each.value === value) && (
            <SelectItem value={value} disabled>
              {name(value)}
            </SelectItem>
          )}
        </SelectContent>
      </Select>
    </div>
  );
}

/**
 * A reusable component's variant against Current or another of its
 * variants (PRD 111, part A). Both sides are read through the admin API;
 * the address only names them. Its notes are beside it, and pinned here
 * on whichever side they're on.
 */
function VariantCompare({ target }: { target: string }): ReactNode {
  const id = designTargetId(target);
  const phone = usePhone();
  const wide = useWide();
  const { search, navigate, update, view } = useCompareUrl(phone);
  const component = useQuery(componentOptions(id));
  const styles = useQuery(siteStylesOptions);
  const back = useBack(
    () => void navigate({ to: "/admin/design/c/$id", params: { id: target } }),
  );
  const variants = component.data?.variants ?? [];
  // The newest variant unless one is named; Current unless another is.
  const after = search.variant ?? variants.at(-1)?.id;
  const before = search.base;
  const name = (variantId: string | undefined) =>
    !variantId
      ? "Current"
      : (variants.find((each) => each.id === variantId)?.name ??
        (component.data ? "A variant no longer there" : "Variant"));
  const notes = useNotes({
    component: target,
    name: component.data?.name ?? "Component",
    annotating: Boolean(search.annotate),
    noteId: search.note,
    onAnnotating: (on) =>
      void update(() => ({
        annotate: on || undefined,
        ...(on && !wide ? { notes: undefined } : {}),
      })),
    onNote: (note) =>
      void update(() => ({ note, notes: note ? true : search.notes })),
    // A note opens at its width and scheme, on a side that shows what it
    // was pinned on.
    onRestore: (note) =>
      void update(() => ({
        note: note.id,
        notes: true,
        width: note.pin.width,
        state: note.pin.theme === "dark" ? "dark" : undefined,
        ...(note.variant === (after ?? null) ||
        note.variant === (before ?? null)
          ? {}
          : note.variant
            ? { variant: note.variant }
            : { base: undefined }),
      })),
  });

  if (component.isError && !component.data)
    return (
      <main
        id="main-content"
        className="grid h-dvh place-content-center gap-2.5 bg-panel p-6"
      >
        <QueryError error={component.error} retry={() => component.refetch()} />
      </main>
    );
  if (component.data && !after)
    return (
      <main
        id="main-content"
        className="grid h-dvh place-items-center bg-panel p-6"
      >
        <EmptyState
          icon={<GitCompareArrows />}
          title="No variants to compare yet"
          description="Ask your agent for some in Explore, or send it a note: what it makes shows here against Current."
          action={
            <Button asChild>
              <Link to="/admin/design/c/$id" params={{ id: target }}>
                Open {component.data.name}
              </Link>
            </Button>
          }
        />
      </main>
    );

  const side = (slot: "before" | "after", variantId: string | undefined) => ({
    key: `${slot}-${id}-${variantId ?? "main"}`,
    src: compareFrameSrc({
      component: id,
      variant: variantId,
      state: view.state,
    }),
    label: name(variantId),
  });
  return (
    <>
      <CompareStage
        view={view}
        update={update}
        phone={phone}
        title={component.data?.name}
        onBack={back}
        darkMode={Boolean(styles.data?.draft.dark)}
        pending={component.isPending}
        actions={
          <>
            {notes.button}
            <Button
              size="sm"
              variant={search.notes ? "tinted" : "secondary"}
              aria-pressed={Boolean(search.notes)}
              onClick={() =>
                void update(() => ({ notes: search.notes ? undefined : true }))
              }
            >
              Notes
              {notes.open > 0 && (
                <span className="tabular-nums">{notes.open}</span>
              )}
            </Button>
          </>
        }
        sides={
          <VariantSides
            before={before}
            after={after}
            options={variants.map((each) => ({
              value: each.id,
              name: each.name,
            }))}
            name={name}
            onBefore={(base) => void update(() => ({ base }))}
            onAfter={(variant) => void update(() => ({ variant }))}
          />
        }
        before={side("before", before)}
        after={side("after", after)}
        // Pins on both sides side by side; on top of each other, the
        // after side's.
        overlay={(index) =>
          index === 0 && view.mode !== "side"
            ? undefined
            : notes.layer({
                key: `${index}:${(index ? after : before) ?? "main"}`,
                width: view.width,
                theme: view.state,
                variant: (index ? after : before) ?? null,
                view: "compare",
                scrollsInside: true,
              })
        }
        aside={
          search.notes ? (
            <Inspector
              className="min-h-0"
              wide={wide}
              panel="notes"
              onPanel={() => {}}
              onClose={() => void update(() => ({ notes: undefined }))}
              tabs={{ notes: notes.panel }}
            />
          ) : null
        }
      />
      {notes.box}
    </>
  );
}

/**
 * A code component's variant file (PRD 109, part B) against Current or
 * another of its files (PRD 110, part C). Both sides are the workshop's
 * frame, every state, the variant drawn in place of the component, so it
 * works wherever the files are in the build. They're listed as the
 * component's variants row lists them.
 */
function CodeVariantCompare({ id }: { id: string }): ReactNode {
  const phone = usePhone();
  const { search, navigate, update, view } = useCompareUrl(phone);
  const manifest = useQuery(designManifestOptions);
  const record = manifest.data?.records.find((item) => item.id === id);
  // Variant files export the component under its name in the code.
  const files = useCodeVariants({ id, name: record?.code ?? "" }, record?.file);
  const back = useBack(
    () =>
      void navigate({
        to: "/admin/design/c/$id",
        params: { id },
        search: { variant: search.file },
      }),
  );
  const listed = files.map((each) => ({
    value: codeVariantSlug(each.path),
    name: variantName(each),
    local: each.local,
  }));
  // Those in this build, which the frames can draw.
  const options = listed.filter((each) => each.local);
  // The last file by name unless one is named; Current unless another is.
  const after = search.file ?? options.at(-1)?.value;
  const before = search.baseFile;
  const name = (slug: string | undefined) =>
    slug
      ? (listed.find((each) => each.value === slug)?.name ?? slug)
      : "Current";

  if (manifest.isError && !manifest.data)
    return (
      <main
        id="main-content"
        className="grid h-dvh place-content-center gap-2.5 bg-panel p-6"
      >
        <QueryError error={manifest.error} retry={() => manifest.refetch()} />
      </main>
    );
  // The sides name files by the component's folder, so they wait for it.
  if (!manifest.data) return <PageLoading />;
  if (!record || !after)
    return (
      <main
        id="main-content"
        className="grid h-dvh place-items-center bg-panel p-6"
      >
        <EmptyState
          icon={<GitCompareArrows />}
          title={
            record
              ? "No variant files to compare yet"
              : "There's no such component"
          }
          description={
            record
              ? "Ask your agent for some in Explore: the files it writes beside the component show here against Current."
              : `Nothing in the design manifest is called “${id}”.`
          }
          action={
            <Button asChild>
              <Link to="/admin/design">Back to Design</Link>
            </Button>
          }
        />
      </main>
    );

  const side = (slot: "before" | "after", slug: string | undefined) => ({
    key: `${slot}-${id}-${slug ?? "current"}`,
    src: frameSrc({
      id,
      ...(slug ? { variant: codeVariantPath(record.file, slug) } : {}),
    }),
    label: name(slug),
    protocol: "workshop" as const,
  });

  return (
    <CompareStage
      view={view}
      update={update}
      phone={phone}
      title={record.name}
      onBack={back}
      darkMode
      sides={
        <VariantSides
          before={before}
          after={after}
          options={options}
          name={name}
          onBefore={(baseFile) => void update(() => ({ baseFile }))}
          onAfter={(file) => void update(() => ({ file }))}
        />
      }
      before={side("before", before)}
      after={side("after", after)}
    />
  );
}

// The return type is written out: inferring it reads the router's types,
// which include this page.
export default function CompareView(): ReactNode {
  const search = useSearch({ from: comparePath });
  if (search.component?.startsWith(componentTargetPrefix))
    return <VariantCompare target={search.component} />;
  if (search.component && (search.file || search.baseFile))
    return <CodeVariantCompare id={search.component} />;
  if (search.component) return <ComponentCompare id={search.component} />;
  if (search.page) return <PageCompare pageId={search.page} />;
  return (
    <main
      id="main-content"
      className="grid h-dvh place-items-center bg-panel p-6"
    >
      <EmptyState
        icon={<GitCompareArrows />}
        title="Pick a page to compare"
        description="Open a page in the editor and choose Compare, or pick a version in its history."
        action={
          <Button asChild>
            <Link to="/admin/pages">Open pages</Link>
          </Button>
        }
      />
    </main>
  );
}
