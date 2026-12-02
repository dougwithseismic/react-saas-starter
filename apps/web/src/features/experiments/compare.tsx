import type { Experiment, ExperimentVariant } from "@repo/contracts";
import {
  Badge,
  Button,
  Segmented,
  SegmentedItem,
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
import { ArrowLeft, ExternalLink } from "lucide-react";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { pageOptions } from "../admin/queries";
import { ChangeSummary, changeCountCopy } from "./changes";
import { experimentOptions, keyIndex } from "./queries";
import { useTestPath } from "./test-path";

const route = "/admin/experiments/$experimentId/compare" as const;

// The width each preview is laid out at, then scaled to fit its pane.
const frameWidth = { desktop: 1280, mobile: 390 } as const;
type Device = keyof typeof frameWidth;

const selectClass =
  "h-7 min-w-0 max-w-48 rounded-md border border-transparent bg-input px-[5px] font-[550] text-foreground outline-none focus:border-(--fr-input-border-active)";

/** A variant on its page; `path` is where the page shows (useTestPath). */
const previewSrc = (path: string, experiment: Experiment, key: string) =>
  `${path}?experiment=${encodeURIComponent(experiment.id)}&variant=${key}`;

/** A live preview laid out at a device width and scaled to fit its box. */
function PreviewFrame({
  src,
  device,
  title,
  onFrame,
}: {
  src: string;
  device: Device;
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
  const width = frameWidth[device];
  const scale = size.width ? Math.min(1, size.width / width) : 1;
  return (
    <div
      ref={box}
      className="relative min-h-0 flex-1 overflow-hidden bg-(--fr-input)"
    >
      {size.width > 0 && (
        <iframe
          key={`${src}-${device}`}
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
  side,
  device,
  onPick,
  onFrame,
}: {
  experiment: Experiment;
  variant: ExperimentVariant;
  side: "left" | "right";
  device: Device;
  onPick: (key: string) => void;
  onFrame: (frame: HTMLIFrameElement | null) => void;
}) {
  const control = variant.key === experiment.variants[0]?.key;
  const shown = useTestPath([experiment.pageSlug]);
  return (
    <section
      aria-label={`${variant.name} preview`}
      className="flex min-h-0 min-w-0 flex-col bg-panel"
    >
      <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-2 border-border border-b px-3 py-1.5">
        <SeriesSwatch index={keyIndex(variant.key)} />
        <select
          aria-label={side === "left" ? "Left variant" : "Right variant"}
          value={variant.key}
          onChange={(event) => onPick(event.target.value)}
          className={selectClass}
        >
          {experiment.variants.map((option) => (
            <option key={option.id} value={option.key}>
              {option.name}
            </option>
          ))}
        </select>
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
            href={previewSrc(
              shown.path(experiment.pageSlug),
              experiment,
              variant.key,
            )}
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
        src={previewSrc(
          shown.path(experiment.pageSlug),
          experiment,
          variant.key,
        )}
        device={device}
        title={`${variant.name} preview`}
        onFrame={onFrame}
      />
    </section>
  );
}

/**
 * Two variants side by side, live, at a desktop or phone width. Scrolling
 * one scrolls the other to the same place, so the same part of the page is
 * always compared.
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
  const [synced, setSynced] = useState(true);
  const syncedRef = useRef(synced);
  syncedRef.current = synced;
  const frames = useRef<[HTMLIFrameElement | null, HTMLIFrameElement | null]>([
    null,
    null,
  ]);
  // The position each frame was last scrolled to by the other, so that
  // scroll isn't echoed back.
  const placed = useRef<[number | null, number | null]>([null, null]);
  const attach = useCallback(
    (index: 0 | 1) => (frame: HTMLIFrameElement | null) => {
      frames.current[index] = frame;
      if (!frame) return;
      const listen = () => {
        const view = frame.contentWindow;
        if (!view) return;
        view.addEventListener("scroll", () => {
          const own = placed.current[index];
          placed.current[index] = null;
          if (!syncedRef.current || own === view.scrollY) return;
          const other = 1 - index;
          const target = frames.current[other]?.contentWindow;
          if (!target) return;
          target.scrollTo({ top: view.scrollY, behavior: "instant" });
          placed.current[other] = target.scrollY;
        });
      };
      // Each load (the first, or a reload inside the frame) gets a new
      // window to listen to.
      frame.addEventListener("load", listen);
    },
    [],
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
  const device: Device = search.device ?? "desktop";
  const published = page.data?.status === "published";
  const set = (patch: { left?: string; right?: string; device?: "mobile" }) =>
    void navigate({
      search: (prev) => ({ ...prev, ...patch }),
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
          <Segmented
            type="single"
            aria-label="Width"
            value={device}
            onValueChange={(value) =>
              value &&
              set({ device: value === "desktop" ? undefined : "mobile" })
            }
            className="w-auto whitespace-nowrap"
          >
            <SegmentedItem value="desktop" className="px-2.5">
              Desktop
            </SegmentedItem>
            <SegmentedItem value="mobile" className="px-2.5">
              Mobile
            </SegmentedItem>
          </Segmented>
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
          </div>
        }
      />
      {page.isPending ? (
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
            side="left"
            device={device}
            onPick={(key) => pick("left", key)}
            onFrame={left}
          />
          <Pane
            experiment={data}
            variant={second}
            side="right"
            device={device}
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
