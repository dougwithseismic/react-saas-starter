import { runsOnEveryPage, variantSide } from "@repo/contracts";
import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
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
import { ArrowLeft, ArrowLeftRight, GitCompareArrows } from "lucide-react";
import { useMemo, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { pageOptions, pagesOptions } from "../admin/queries";
import { comparePath } from "../design/compare/search";
import { WidthControls } from "../design/compare/stage";
import { adminProductOptions } from "../store/queries";
import { ComparePane } from "./compare-pane";
import {
  deviceWidth,
  pickVariantPatch,
  resolveCompareWidth,
  resolveHostPages,
  resolvePreviewTarget,
  resolveVariantPair,
  swapVariantsPatch,
  useSyncedFrames,
} from "./compare-state";
import { experimentOptions } from "./queries";
import { useTestPath } from "./test-path";

const route = "/admin/experiments/$experimentId/compare" as const;

/**
 * Two variants side by side, live, at any width (PRD 161).
 *
 * Composes pure URL/host resolution (`compare-state.ts`) and isolated,
 * reloadable preview panes (`compare-pane.tsx` + `ScaledPreviewFrame`).
 * Header/footer section tests preview on a real published page (Home first),
 * and single-product tests preview on that product's page.
 */
export default function CompareVariants() {
  const { experimentId } = useParams({ from: route });
  const search = useSearch({ from: route });
  const navigate = useNavigate({ from: route });

  const experiment = useQuery(experimentOptions(experimentId));
  const page = useQuery({
    ...pageOptions(experiment.data?.pageId ?? ""),
    enabled: Boolean(experiment.data),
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
    () => resolveHostPages(pageList.data?.pages ?? []),
    [pageList.data],
  );
  const [chosenHostId, setChosenHostId] = useState("");
  const activeHost =
    hosts.find((host) => host.id === chosenHostId) ?? hosts[0] ?? null;
  const shown = useTestPath([experiment.data?.pageSlug]);

  const [synced, setSynced] = useState(true);
  const { leftRef, rightRef, onLeftLoad, onRightLoad } =
    useSyncedFrames(synced);

  if (experiment.isPending) return <Loading page />;
  if (experiment.isError || !experiment.data) {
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
  }

  const data = experiment.data;
  const { first, second } = resolveVariantPair(data.variants, search);
  const width = resolveCompareWidth(search);
  const published = page.data?.status === "published";
  const resolvingPath =
    page.isPending ||
    (everywhere && pageList.isPending) ||
    (Boolean(data.productId) && product.isPending);
  const { previewPath, comparePageId } = resolvePreviewTarget({
    experiment: data,
    everywhere,
    productSlug: product.data?.slug,
    activeHost,
    fallbackPath: shown.path(data.pageSlug),
  });

  const set = (patch: { left?: string; right?: string; width?: number }) =>
    void navigate({
      search: ({ device, ...prev }) => ({
        ...prev,
        width: prev.width ?? deviceWidth(device),
        ...patch,
      }),
      replace: true,
    });

  const pick = (side: "left" | "right", key: string) =>
    set(pickVariantPatch(side, key, first?.key, second?.key));

  const swap = () => set(swapVariantsPatch(first?.key, second?.key));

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
            {first && second && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                title="Swap sides"
                aria-label="Swap sides"
                onClick={swap}
              >
                <ArrowLeftRight />
              </Button>
            )}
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
          <ComparePane
            experiment={data}
            variant={first}
            path={previewPath}
            side="left"
            width={width}
            onPick={(key) => pick("left", key)}
            onFrame={leftRef}
            onLoad={onLeftLoad}
          />
          <ComparePane
            experiment={data}
            variant={second}
            path={previewPath}
            side="right"
            width={width}
            onPick={(key) => pick("right", key)}
            onFrame={rightRef}
            onLoad={onRightLoad}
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
