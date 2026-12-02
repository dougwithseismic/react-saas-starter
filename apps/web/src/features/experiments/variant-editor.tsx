import { experimentSchema } from "@repo/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Link,
  useNavigate,
  useParams,
  useSearch,
} from "@tanstack/react-router";
import { lazy, Suspense, useCallback } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import { pageOptions } from "../admin/queries";
import { EditorShell } from "../editor/editor";
import { experimentOptions, experimentPath, experimentsKey } from "./queries";

// A component's main, opened from one of its instances in the variant.
const ComponentEditor = lazy(
  () => import("../editor/components/component-editor"),
);

/** The full editor over one variant of a page experiment. */
export default function VariantEditor() {
  const { experimentId, variantId } = useParams({
    from: "/admin/experiments/$experimentId/variants/$variantId/edit",
  });
  const { component, variant: componentVariant } = useSearch({
    from: "/admin/experiments/$experimentId/variants/$variantId/edit",
  });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const experiment = useQuery(experimentOptions(experimentId));
  const page = useQuery({
    ...pageOptions(experiment.data?.pageId ?? ""),
    enabled: !!experiment.data,
  });
  // Saves only this variant's tree, so names and weights edited elsewhere
  // aren't overwritten by the editor's copy.
  const persist = useCallback(
    async (content: Record<string, unknown>) => {
      const saved = await post(
        `${experimentPath(experimentId)}/variants/${variantId}/content`,
        experimentSchema,
        { content },
        "PUT",
      );
      queryClient.setQueryData(experimentOptions(experimentId).queryKey, saved);
      void queryClient.invalidateQueries({
        queryKey: experimentsKey,
        exact: true,
      });
    },
    [experimentId, variantId, queryClient],
  );
  if (experiment.isPending || page.isPending) return <Loading page />;
  const variant = experiment.data?.variants.find((v) => v.id === variantId);
  const error = experiment.error ?? page.error;
  if (error || !experiment.data || !page.data || !variant?.content)
    return (
      <main
        id="main-content"
        className="grid h-dvh place-content-center gap-2.5 bg-panel"
      >
        {error ? (
          <QueryError error={error} retry={() => experiment.refetch()} />
        ) : (
          <p>This variant has no page to edit.</p>
        )}
        <Link to="/admin/experiments/$experimentId" params={{ experimentId }}>
          Back to the experiment
        </Link>
      </main>
    );
  if (experiment.data.status !== "draft")
    return (
      <main
        id="main-content"
        className="grid h-dvh place-content-center gap-2.5 bg-panel text-center"
      >
        <p>Variants are locked while the test runs.</p>
        <Link to="/admin/experiments/$experimentId" params={{ experimentId }}>
          Back to the experiment
        </Link>
      </main>
    );
  if (component)
    return (
      <Suspense fallback={<Loading page />}>
        <ComponentEditor
          key={component}
          page={{ ...page.data, content: variant.content }}
          componentId={component}
          variantId={componentVariant ?? null}
          backLabel="Back to the variant"
        />
      </Suspense>
    );
  return (
    <EditorShell
      key={variantId}
      page={{ ...page.data, content: variant.content }}
      variant={{
        title: `${experiment.data.name} · ${variant.name}`,
        backLabel: "Back to the experiment",
        back: () =>
          navigate({
            to: "/admin/experiments/$experimentId",
            params: { experimentId },
          }),
        persist,
      }}
    />
  );
}
