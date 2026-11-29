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
  Segmented,
  SegmentedItem,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { experimentSpeedOptions, speedOptions } from "../analytics/queries";
import { count } from "../experiments/queries";
import { EmptyRow, Tile } from "./list";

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
      {children}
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

function Pages({ data }: { data: SpeedSummary }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Page</TableHead>
          {vitalMetrics.map((metric) => (
            <TableHead
              key={metric}
              className={
                metric === "INP" || metric === "TTFB" ? "max-md:hidden" : ""
              }
            >
              {metric}
            </TableHead>
          ))}
          <TableHead className="text-right">Samples</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {data.pages.length === 0 && (
          <EmptyRow columns={6}>
            No samples in this window yet. One visit in{" "}
            {Math.round(1 / vitalsLimits.sampleRate)} reports.
          </EmptyRow>
        )}
        {data.pages.map((page) => (
          <TableRow key={page.path}>
            <TableCell className="font-mono text-[11px]">{page.path}</TableCell>
            {vitalMetrics.map((metric) => (
              <TableCell
                key={metric}
                className={
                  metric === "INP" || metric === "TTFB" ? "max-md:hidden" : ""
                }
              >
                <VitalValue metric={metric} stat={page.metrics[metric]} />
              </TableCell>
            ))}
            <TableCell className="text-right tabular-nums">
              {count(
                Math.max(...vitalMetrics.map((m) => page.metrics[m].samples)),
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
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
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Variant</TableHead>
          <TableHead>p75 LCP</TableHead>
          <TableHead>p75 CLS</TableHead>
          <TableHead className="text-right">Samples</TableHead>
          <TableHead className="max-md:hidden">Against the control</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {experiment.variants.map((variant) => (
          <TableRow key={variant.variantId}>
            <TableCell>{variant.name}</TableCell>
            <TableCell>
              <VitalValue metric="LCP" stat={variant.lcp} />
            </TableCell>
            <TableCell>
              <VitalValue metric="CLS" stat={variant.cls} />
            </TableCell>
            <TableCell className="text-right tabular-nums">
              {count(variant.lcp.samples)}
            </TableCell>
            <TableCell
              className={`max-md:hidden ${variant.verdict === "slower" ? "text-destructive" : "text-(--fr-text-muted)"}`}
            >
              {verdictCopy(variant, control)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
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
              <p className="px-5 pb-5 text-(--fr-text-muted)">
                No test variants were sampled in this window.
              </p>
            ) : (
              data.experiments.map((experiment) => (
                <div key={experiment.experimentId} className="pb-2.5">
                  <h3 className="px-5 pt-2.5 pb-1 text-foreground">
                    {experiment.name}
                  </h3>
                  <VariantTable experiment={experiment} />
                </div>
              ))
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
