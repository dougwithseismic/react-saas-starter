/*
 * Admin → Analytics → Speed (PRD 69): what real visitors get, as the 75th
 * percentile of each Core Web Vital for the site, each page and each test
 * variant, in Google's Good / Needs work / Poor bands. Every number comes
 * from the server.
 */
import {
  type ExperimentSpeed,
  formatVital,
  type SpeedSummary,
  type SpeedWindow,
  type VitalMetric,
  type VitalStat,
  type VitalsDevice,
  vitalBand,
  vitalLabels,
  vitalMetrics,
  vitalsLimits,
  vitalThresholds,
} from "@repo/contracts";
import {
  Badge,
  createDataTableColumnHelper,
  DataTable,
  Segmented,
  SegmentedItem,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useMemo } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { experimentSpeedOptions, speedOptions } from "../analytics/queries";
import { count } from "../experiments/queries";
import { Tile } from "./list";

const bandCopy = {
  good: { label: "Good", variant: "success" },
  "needs-work": { label: "Needs work", variant: "warning" },
  poor: { label: "Poor", variant: "destructive" },
} as const;

/** A p75 with its band, or a dash without samples. */
export function VitalValue({
  metric,
  stat,
}: {
  metric: VitalMetric;
  stat: VitalStat;
}) {
  if (stat.p75 === null)
    return <span className="text-(--fr-text-muted)">—</span>;
  const band = bandCopy[vitalBand(metric, stat.p75)];
  return (
    <span className="inline-flex items-center gap-1.5 tabular-nums">
      {formatVital(metric, stat.p75)}
      <Badge variant={band.variant}>{band.label}</Badge>
    </span>
  );
}

const lines = (metric: VitalMetric) => {
  const { good, poor } = vitalThresholds[metric];
  return `Good ≤ ${formatVital(metric, good)}, Poor > ${formatVital(metric, poor)}`;
};

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="border-border border-t">
      <div className="flex flex-wrap items-baseline gap-2.5 px-5 py-2.5">
        <h2 className="font-[550] text-foreground">{title}</h2>
        {hint && <span className="text-(--fr-text-muted)">{hint}</span>}
      </div>
      <div className="px-5 pb-5">{children}</div>
    </section>
  );
}

function SiteTiles({ data }: { data: SpeedSummary }) {
  return (
    <div className="grid grid-cols-4 gap-2.5 max-xl:grid-cols-2 max-sm:grid-cols-1">
      {vitalMetrics.map((metric) => (
        <Tile
          key={metric}
          label={`${metric} · ${vitalLabels[metric].name}`}
          value={<VitalValue metric={metric} stat={data.site[metric]} />}
          hint={`${count(data.site[metric].samples)} samples. ${lines(metric)}.`}
        />
      ))}
    </div>
  );
}

type SpeedPageRow = SpeedSummary["pages"][number];
type VariantSpeedRow = ExperimentSpeed["variants"][number];

const speedPageCol = createDataTableColumnHelper<SpeedPageRow>();
const variantCol = createDataTableColumnHelper<VariantSpeedRow>();

const speedPageColumns = [
  speedPageCol.accessor("path", {
    header: "Page",
    cell: (info) => (
      <span className="font-mono text-[11px] text-foreground">
        {info.getValue()}
      </span>
    ),
  }),
  ...vitalMetrics.map((metric) =>
    speedPageCol.accessor((row) => row.metrics[metric].p75 ?? -1, {
      id: metric,
      header: metric,
      cell: ({ row }) => (
        <VitalValue metric={metric} stat={row.original.metrics[metric]} />
      ),
    }),
  ),
  speedPageCol.accessor(
    (row) => Math.max(...vitalMetrics.map((m) => row.metrics[m].samples)),
    {
      id: "samples",
      header: "Samples",
      cell: (info) => (
        <span className="block text-right tabular-nums">
          {count(info.getValue())}
        </span>
      ),
    },
  ),
];

function Pages({ data }: { data: SpeedSummary }) {
  return (
    <DataTable
      data={data.pages}
      columns={speedPageColumns}
      getRowId={(row) => row.path}
      dense
      pageSize={10}
      hideFooterWhenSinglePage
      ariaLabel="Pages speed"
      searchPlaceholder="Search pages…"
      searchLabel="Search pages"
      globalFilterFn={(row, query) => row.path.toLowerCase().includes(query)}
      emptyState={`No samples in this window yet. One visit in ${Math.round(1 / vitalsLimits.sampleRate)} reports.`}
    />
  );
}

/** How a variant's p75 LCP compares with the control's, in a sentence. */
export function verdictCopy(
  variant: ExperimentSpeed["variants"][number],
  control: ExperimentSpeed["variants"][number] | undefined,
) {
  if (variant.verdict === "control") return "The baseline";
  if (variant.verdict === "not-enough")
    return `Not enough samples yet (${vitalsLimits.minSamples} each needed)`;
  if (variant.verdict === "fine" || !control?.lcp.p75 || !variant.lcp.p75)
    return "About as fast as the control";
  const worse = variant.lcp.p75 - control.lcp.p75;
  return `Slower than the control: p75 LCP ${formatVital("LCP", worse)} (${Math.round((worse / control.lcp.p75) * 100)}%) worse`;
}

function VariantTable({ experiment }: { experiment: ExperimentSpeed }) {
  const control = experiment.variants[0];
  const columns = useMemo(
    () => [
      variantCol.accessor("name", {
        header: "Variant",
        cell: (info) => (
          <span className="text-foreground">{info.getValue()}</span>
        ),
      }),
      variantCol.accessor((row) => row.lcp.p75 ?? -1, {
        id: "lcp",
        header: "p75 LCP",
        cell: ({ row }) => <VitalValue metric="LCP" stat={row.original.lcp} />,
      }),
      variantCol.accessor((row) => row.cls.p75 ?? -1, {
        id: "cls",
        header: "p75 CLS",
        cell: ({ row }) => <VitalValue metric="CLS" stat={row.original.cls} />,
      }),
      variantCol.accessor((row) => row.lcp.samples, {
        id: "samples",
        header: "Samples",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      variantCol.accessor((row) => verdictCopy(row, control), {
        id: "verdict",
        header: "Against the control",
        cell: ({ row }) => (
          <span
            className={
              row.original.verdict === "slower"
                ? "text-destructive"
                : "text-(--fr-text-muted)"
            }
          >
            {verdictCopy(row.original, control)}
          </span>
        ),
      }),
    ],
    [control],
  );
  return (
    <DataTable
      data={experiment.variants}
      columns={columns}
      getRowId={(row) => row.variantId}
      dense
      pageSize={10}
      hideFooterWhenSinglePage
      ariaLabel={experiment.name}
    />
  );
}

export function SpeedView({
  days,
  device,
  onDevice,
}: {
  days: SpeedWindow;
  device?: VitalsDevice;
  onDevice: (device: VitalsDevice | undefined) => void;
}) {
  const speed = useQuery(speedOptions(days, device));
  const data = speed.data;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2.5 px-5 pt-2.5">
        <Segmented
          type="single"
          aria-label="Device"
          value={device ?? "all"}
          className="w-auto"
          onValueChange={(value) =>
            value &&
            onDevice(value === "all" ? undefined : (value as VitalsDevice))
          }
        >
          <SegmentedItem value="all" className="px-2.5">
            All devices
          </SegmentedItem>
          <SegmentedItem value="mobile" className="px-2.5">
            Mobile
          </SegmentedItem>
          <SegmentedItem value="desktop" className="px-2.5">
            Desktop
          </SegmentedItem>
        </Segmented>
      </div>
      {speed.isError ? (
        <div className="p-5">
          <QueryError error={speed.error} retry={() => speed.refetch()} />
        </div>
      ) : !data ? (
        <div className="p-5">
          <Loading />
        </div>
      ) : (
        <>
          <div className="grid gap-6 p-5">
            <SiteTiles data={data} />
            <p className="text-(--fr-text-muted)">
              The 75th percentile of what real visitors got over the last{" "}
              {data.days} days: three in four visits were at least this good.
              One visit in {Math.round(1 / vitalsLimits.sampleRate)} to a site
              page reports, measured on the page it landed on. Bots and admins
              aren't counted, and no cookie is set for it.
            </p>
          </div>
          <Section title="Pages" hint="The most sampled pages, p75 for each">
            <Pages data={data} />
          </Section>
          <Section
            title="Experiments"
            hint="p75 per variant, so a heavy variant can't win on conversions alone"
          >
            {data.experiments.length === 0 ? (
              <p className="text-(--fr-text-muted)">
                No test variants were sampled in this window.
              </p>
            ) : (
              <div className="grid gap-4">
                {data.experiments.map((experiment) => (
                  <div key={experiment.experimentId} className="grid gap-1.5">
                    <h3 className="font-[550] text-foreground">
                      {experiment.name}
                    </h3>
                    <VariantTable experiment={experiment} />
                  </div>
                ))}
              </div>
            )}
          </Section>
        </>
      )}
    </>
  );
}

/** The results page's speed line (PRD 69): one per variant slower than control. */
export function VariantSpeed({ experimentId }: { experimentId: string }) {
  const speed = useQuery(experimentSpeedOptions(experimentId));
  const data = speed.data;
  if (!data) return null;
  const control = data.variants[0];
  const others = data.variants.slice(1);
  const slower = others.filter((variant) => variant.verdict === "slower");
  const short = others.some((variant) => variant.verdict === "not-enough");
  return (
    <section aria-label="Speed" className="grid gap-1.5">
      <h3 className="font-[550] text-foreground">Speed for real visitors</h3>
      {slower.map((variant) => (
        <p key={variant.variantId} className="text-destructive leading-[1.6]">
          {variant.name}: {verdictCopy(variant, control)}.
        </p>
      ))}
      {!slower.length && (
        <p className="text-(--fr-text-muted) leading-[1.6]">
          {short
            ? `Not enough samples yet to compare load times: each variant needs ${vitalsLimits.minSamples}.`
            : "No variant loads meaningfully slower than the control (p75 LCP)."}
        </p>
      )}
    </section>
  );
}
