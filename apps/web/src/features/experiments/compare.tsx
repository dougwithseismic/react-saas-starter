import {
  type Experiment,
  type ExperimentVariant,
  homeSlug,
  pageHasAddress,
  pagePath,
  productPath,
  runsOnEveryPage,
  variantSide,
} from "@repo/contracts";
import {
  Badge,
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SeriesSwatch,
  Switch,
  TopBar,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import {
  Link,
  useNavigate,
  useParams,
  useSearch,
} from "@tanstack/react-router";
import { ArrowLeft, ExternalLink, GitCompareArrows } from "lucide-react";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { pageOptions, pagesOptions } from "../admin/queries";
import { comparePath, compareWidths } from "../design/compare/search";
import { WidthControls } from "../design/compare/stage";
import { scrollLink } from "../design/compare/state";
import { adminProductOptions } from "../store/queries";
import { ChangeSummary, changeCountCopy } from "./changes";
import { experimentOptions, keyIndex } from "./queries";
import { useTestPath } from "./test-path";

const route = "/admin/experiments/$experimentId/compare" as const;

const [phoneWidth, , desktopWidth] = compareWidths;
/** Older links name a device rather than a width. */
const deviceWidth = (device: "mobile" | undefined) =>
  device === "mobile" ? phoneWidth : undefined;

/** A variant on its page; `path` is where the page shows. */
const previewSrc = (path: string, experiment: Experiment, key: string) =>
  `${path}?experiment=${encodeURIComponent(experiment.id)}&variant=${key}`;

/** A live preview laid out at a width and scaled to fit its box. */
function PreviewFrame({
  src,
  width,
  title,
  onFrame,
}: {
  src: string;
  width: number;
  title: string;
  onFrame: (frame: HTMLIFrameElement | null) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry)
        setSize({
          width: entry.contentRect.width,
          height: entry.contentRect.height,
        });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const scale = size.width ? Math.min(1, size.width / width) : 1;
  return (
    <div
      ref={box}
      className="relative min-h-0 flex-1 overflow-hidden bg-(--fr-input)"
    >
      {size.width > 0 && (
        <iframe
          key={src}
          ref={onFrame}
          src={src}
          title={title}
          className="absolute top-0 border-0 bg-white"
          style={{
            width,
            height: size.height / scale,
            left: Math.max(0, (size.width - width * scale) / 2),
            transform: `scale(${scale})`,
            transformOrigin: "top left",
          }}
        />
      )}
    </div>
  );
}

function Pane({
  experiment,
  variant,
  path,
  side,
  width,
  onPick,
  onFrame,
}: {
  experiment: Experiment;
  variant: ExperimentVariant;
  path: string;
  side: "left" | "right";
  width: number;
  onPick: (key: string) => void;
  onFrame: (frame: HTMLIFrameElement | null) => void;
}) {
  const control = variant.key === experiment.variants[0]?.key;
  return (
    <section
      aria-label={`${variant.name} preview`}
      className="flex min-h-0 min-w-0 flex-col bg-panel"
    >
      <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-2 border-border border-b px-3 py-1.5">
        <SeriesSwatch index={keyIndex(variant.key)} />
        <Select value={variant.key} onValueChange={onPick}>
          <SelectTrigger
            aria-label={side === "left" ? "Left variant" : "Right variant"}
            className="h-7 w-auto min-w-32 max-w-48 font-[550] text-foreground"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {experiment.variants.map((option) => (
              <SelectItem key={option.id} value={option.key}>
                {option.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {control && experiment.kind === "page" ? (
          <span className="text-(--fr-text-muted)">
            The page as visitors see it now
          </span>
        ) : variant.changed === false ? (
          <Badge variant="warning">Not changed yet</Badge>
        ) : variant.changeCount ? (
          <Badge variant="tint">{changeCountCopy(variant)}</Badge>
        ) : null}
        <span className="flex-1" />
        <Button asChild variant="ghost" size="icon" title="Open in a new tab">
          <a
            href={previewSrc(path, experiment, variant.key)}
            target="_blank"
            rel="noreferrer"
            aria-label={`Open ${variant.name} in a new tab`}
          >
            <ExternalLink />
          </a>
        </Button>
      </div>
      {!control && (variant.changes?.length ?? 0) > 0 && (
        <div className="shrink-0 border-border border-b px-3 py-1.5">
          <ChangeSummary variant={variant} />
        </div>
      )}
      <PreviewFrame
        src={previewSrc(path, experiment, variant.key)}
        width={width}
        title={`${variant.name} preview`}
        onFrame={onFrame}
      />
    </section>
  );
}

/**
 * Two variants side by side, live, at any width. Scrolling
 * one scrolls the other to the same place, so the same part of the page is
 * always compared. Header/footer section tests preview on a real published
 * page (Home first), and single-product tests preview on that product's page
 * (closing PRD 110 C's open UX note).
 */
export default function CompareVariants() {
  const { experimentId } = useParams({ from: route });
  const search = useSearch({ from: route });
  const navigate = useNavigate({ from: route });
  const experiment = useQuery(experimentOptions(experimentId));
  const page = useQuery({
    ...pageOptions(experiment.data?.pageId ?? ""),
    enabled: !!experiment.data,
  });
  const everywhere = Boolean(
    experiment.data && runsOnEveryPage(experiment.data),
  );
  const pageList = useQuery({ ...pagesOptions, enabled: everywhere });
  const product = useQuery({
    ...adminProductOptions(experiment.data?.productId ?? ""),
    enabled: Boolean(experiment.data?.productId),
  });
  const hosts = useMemo(
    () =>
      (pageList.data?.pages ?? [])
        .filter(
          (each) => each.status === "published" && pageHasAddress(each.slug),
        )
        .sort(
          (a, b) =>
            Number(b.slug === homeSlug) - Number(a.slug === homeSlug) ||
            a.title.localeCompare(b.title),
        ),
    [pageList.data],
  );
  const [chosenHostId, setChosenHostId] = useState<string>("");
  const activeHost =
    hosts.find((host) => host.id === chosenHostId) ?? hosts[0] ?? null;
  const shown = useTestPath([experiment.data?.pageSlug]);

  const [synced, setSynced] = useState(true);
  const syncedRef = useRef(synced);
  syncedRef.current = synced;
  const frames = useRef<[HTMLIFrameElement | null, HTMLIFrameElement | null]>([
    null,
    null,
  ]);
  // Compare's scroll link (PRD 110): the scroll a move causes isn't echoed
  // back, and a shorter page stops at its end.
  const [link] = useState(scrollLink);
  const attach = useCallback(
    (index: 0 | 1) => (frame: HTMLIFrameElement | null) => {
      frames.current[index] = frame;
      if (!frame) return;
      const listen = () => {
        const view = frame.contentWindow;
        if (!view) return;
        view.addEventListener(
          "scroll",
          () => {
            const y = link.moved(index, view.scrollY);
            if (y === null || !syncedRef.current) return;
            const other = index === 0 ? 1 : 0;
            const target = frames.current[other]?.contentWindow;
            if (target) link.place(other, target, y);
          },
          { passive: true },
        );
      };
      // Each load (the first, or a reload inside the frame) gets a new
      // window to listen to.
      frame.addEventListener("load", listen);
    },
    [link],
  );
  // Stable, so React doesn't re-run them (and add listeners) every render.
  const left = useMemo(() => attach(0), [attach]);
  const right = useMemo(() => attach(1), [attach]);
  if (experiment.isPending) return <Loading page />;
  if (experiment.isError || !experiment.data)
    return (
      <main
        id="main-content"
        className="grid h-dvh place-content-center gap-2.5 bg-panel"
      >
        <QueryError
          error={experiment.error}
          retry={() => experiment.refetch()}
        />
      </main>
    );
  const data = experiment.data;
  const variants = data.variants;
  const first =
    variants.find((variant) => variant.key === search.left) ?? variants[0];
  const second =
    variants.find(
      (variant) => variant.key === search.right && variant.key !== first?.key,
    ) ?? variants.find((variant) => variant.key !== first?.key);
  const width = search.width ?? deviceWidth(search.device) ?? desktopWidth;
  const published = page.data?.status === "published";
  const resolvingPath =
    page.isPending ||
    (everywhere && pageList.isPending) ||
    (Boolean(data.productId) && product.isPending);
  const previewPath =
    data.productId && product.data
      ? productPath(product.data.slug)
      : everywhere && activeHost
        ? pagePath(activeHost.slug)
        : shown.path(data.pageSlug);
  const comparePageId = everywhere && activeHost ? activeHost.id : data.pageId;
  const set = (patch: { left?: string; right?: string; width?: number }) =>
    void navigate({
      search: ({ device, ...prev }) => ({
        ...prev,
        width: prev.width ?? deviceWidth(device),
        ...patch,
      }),
      replace: true,
    });
  // Picking the variant the other side shows swaps the two.
  const pick = (side: "left" | "right", key: string) =>
    side === "left"
      ? set(
          key === second?.key
            ? { left: key, right: first?.key }
            : { left: key },
        )
      : set(
          key === first?.key
            ? { right: key, left: second?.key }
            : { right: key },
        );
  return (
    <div className="flex h-dvh flex-col bg-panel">
      <TopBar
        start={
          <>
            <Button
              asChild
              variant="ghost"
              size="icon"
              aria-label="Back to the experiment"
            >
              <Link
                to="/admin/experiments/$experimentId"
                params={{ experimentId }}
              >
                <ArrowLeft />
              </Link>
            </Button>
            <h1 className="truncate font-[550] text-[12px] text-foreground">
              Compare · {data.name}
            </h1>
          </>
        }
        center={
          <WidthControls
            width={width}
            onChange={(next) => set({ width: next })}
          />
        }
        end={
          <div className="flex items-center gap-2 whitespace-nowrap text-muted-foreground">
            <Switch
              id="compare-sync"
              checked={synced}
              onCheckedChange={setSynced}
            />
            <label htmlFor="compare-sync" className="max-sm:sr-only">
              Scroll together
            </label>
            {/* The same two, with a slider and an overlay (PRD 110). */}
            {published && first && second && (
              <Button
                asChild
                variant="ghost"
                size="icon"
                title="Slider and overlay"
              >
                <Link
                  to={comparePath}
                  search={{
                    page: comparePageId,
                    before: variantSide(data.id, first.key),
                    after: variantSide(data.id, second.key),
                    width,
                  }}
                  aria-label="Compare with a slider or overlay"
                >
                  <GitCompareArrows />
                </Link>
              </Button>
            )}
          </div>
        }
      />
      {everywhere && hosts.length > 1 && activeHost && (
        <div className="flex shrink-0 items-center gap-2 border-border border-b bg-panel px-3 py-1.5 text-[12px]">
          <span className="text-muted-foreground">Page it's drawn on</span>
          <Select value={activeHost.id} onValueChange={setChosenHostId}>
            <SelectTrigger
              aria-label="Page it's drawn on"
              className="h-7 w-auto min-w-28 max-w-52 text-[12px]"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {hosts.map((host) => (
                <SelectItem key={host.id} value={host.id}>
                  {host.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {resolvingPath ? (
        <Loading />
      ) : !published ? (
        <main
          id="main-content"
          className="grid flex-1 place-content-center justify-items-center gap-2.5 text-center"
        >
          <p className="max-w-[360px] leading-[1.6]">
            Previews need the page published. Publish {data.pageTitle} to
            compare its variants.
          </p>
          <Button asChild variant="secondary">
            <Link
              to="/admin/pages/$pageId/edit"
              params={{ pageId: data.pageId }}
            >
              Open the page
            </Link>
          </Button>
        </main>
      ) : first && second ? (
        <main
          id="main-content"
          className="grid min-h-0 flex-1 grid-cols-2 gap-px bg-border max-md:grid-cols-1 max-md:grid-rows-2"
        >
          <Pane
            experiment={data}
            variant={first}
            path={previewPath}
            side="left"
            width={width}
            onPick={(key) => pick("left", key)}
            onFrame={left}
          />
          <Pane
            experiment={data}
            variant={second}
            path={previewPath}
            side="right"
            width={width}
            onPick={(key) => pick("right", key)}
            onFrame={right}
          />
        </main>
      ) : (
        <main className="grid flex-1 place-content-center">
          This test needs two variants to compare.
        </main>
      )}
    </div>
  );
}
