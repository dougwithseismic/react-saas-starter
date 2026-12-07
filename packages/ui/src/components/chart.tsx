import {
  type ComponentProps,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { cn } from "../lib/utils";

// Small data components for the admin: series colours in fixed order, a
// line chart with a crosshair, a share bar, a stat tile and a chance meter.
// Marks are thin, grids recessive, and text never wears a series colour.

/** The colour of the series at this position; follows the entity, not rank. */
export function seriesColor(index: number) {
  return `var(--chart-${(index % 8) + 1})`;
}

export function SeriesSwatch({
  index,
  className,
}: {
  index: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn("inline-block size-2 shrink-0 rounded-full", className)}
      style={{ background: seriesColor(index) }}
    />
  );
}

export function ChartLegend({
  items,
  className,
}: {
  items: { id: string; name: string; index: number }[];
  className?: string;
}) {
  return (
    <ul
      className={cn(
        "flex flex-wrap items-center gap-x-4 gap-y-1 text-(--fr-text-muted)",
        className,
      )}
    >
      {items.map((item) => (
        <li key={item.id} className="flex items-center gap-1.5">
          <SeriesSwatch index={item.index} />
          {item.name}
        </li>
      ))}
    </ul>
  );
}

/** A big number with a label: the headline of a panel. */
export function Metric({
  label,
  value,
  hint,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "grid min-w-0 gap-1 rounded-(--fr-radius) bg-(--fr-input) px-3 py-2.5",
        className,
      )}
    >
      <span className="text-(--fr-text-muted)">{label}</span>
      <span className="truncate font-[550] text-[18px] text-foreground tabular-nums leading-6">
        {value}
      </span>
      {hint && <span className="text-(--fr-text-muted)">{hint}</span>}
    </div>
  );
}

/** How likely something is, 0 to 1, with an optional threshold tick. */
export function ChanceMeter({
  value,
  threshold,
  index,
  neutral,
  label,
  className,
}: {
  value: number;
  threshold?: number;
  /** The series it belongs to; otherwise the tint. */
  index?: number;
  /** Not about any series (progress, say): a grey fill. */
  neutral?: boolean;
  label: string;
  className?: string;
}) {
  const clamped = Math.min(1, Math.max(0, value));
  return (
    // A native <meter> can't hold the series colour or the threshold tick.
    // biome-ignore lint/a11y/useSemanticElements: styled meter with a tick
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped * 100)}
      className={cn(
        "relative h-1.5 w-full min-w-12 overflow-hidden rounded-full bg-(--fr-input)",
        className,
      )}
    >
      <span
        className="absolute inset-y-0 left-0 rounded-full"
        style={{
          width: `${clamped * 100}%`,
          background: neutral
            ? "var(--fr-text-muted)"
            : index === undefined
              ? "var(--fr-tint)"
              : seriesColor(index),
        }}
      />
      {threshold !== undefined && (
        <span
          aria-hidden
          className="absolute inset-y-0 w-px bg-foreground/50"
          style={{ left: `${threshold * 100}%` }}
        />
      )}
    </div>
  );
}

/** Parts of a whole side by side, such as each variant's share of traffic. */
export function ShareBar({
  segments,
  className,
  ...props
}: ComponentProps<"div"> & {
  segments: { id: string; name: string; value: number; index: number }[];
}) {
  const total = segments.reduce((sum, segment) => sum + segment.value, 0) || 1;
  return (
    <div className={cn("flex h-2 w-full gap-0.5", className)} {...props}>
      {segments
        .filter((segment) => segment.value > 0)
        .map((segment) => (
          <span
            key={segment.id}
            title={`${segment.name}: ${Math.round((segment.value / total) * 100)}%`}
            className="h-full rounded-[3px] first:rounded-l-full last:rounded-r-full"
            style={{
              flexGrow: segment.value,
              flexBasis: 0,
              background: seriesColor(segment.index),
            }}
          />
        ))}
    </div>
  );
}

export type TrendSeries = {
  id: string;
  name: string;
  index: number;
  points: { x: string; y: number | null }[];
};

const pad = { top: 12, right: 12, bottom: 24, left: 44 };

function niceMax(value: number) {
  if (value <= 0) return 1;
  const step = 10 ** Math.floor(Math.log10(value));
  for (const factor of [1, 2, 2.5, 5, 10])
    if (factor * step >= value) return factor * step;
  return 10 * step;
}

/**
 * The y axis's ticks for a chart whose axis ends at `max` and whose largest
 * value is `top`: nothing, half and all of it. With nothing to plot it's the
 * zero line alone, and a tick that would read the same as the one above it
 * is left out (half of a top of 1 under a format that rounds), so the axis
 * never says the same amount twice.
 */
export function axisTicks(
  max: number,
  top: number,
  format: (value: number) => string,
) {
  if (top <= 0) return [0];
  return [0, max / 2, max].filter(
    (tick, index, all) =>
      index === 0 ||
      index === all.length - 1 ||
      format(tick) !== format(all[index + 1] as number),
  );
}

/** What the readout says after the last point's label when it's `partial`. */
const soFar = "so far";
/** A sparkline readout's lead: "3 Dec: ", "3 Dec so far: " or "So far: ". */
const readout = (name: string | undefined, underWay: boolean | undefined) =>
  underWay
    ? name
      ? `${name} ${soFar}: `
      : "So far: "
    : name
      ? `${name}: `
      : "";

/**
 * Lines over shared x labels (dates). Hovering shows a crosshair and every
 * series' value at that point. `format` writes the y values. `partial`
 * says the last point is a period still under way (today, or this hour):
 * its segment is dashed, its marker hollow, and the tooltip says "so far",
 * so a day half over doesn't read as a fall.
 */
export function TrendChart({
  series,
  format,
  height = 220,
  label,
  partial,
  className,
}: {
  series: TrendSeries[];
  format: (value: number) => string;
  height?: number;
  label: string;
  partial?: boolean;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.floor(entry?.contentRect.width ?? 0)),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const xs = series[0]?.points.map((point) => point.x) ?? [];
  const values = series.flatMap((line) =>
    line.points.flatMap((point) => (point.y === null ? [] : [point.y])),
  );
  const top = Math.max(0, ...values);
  const max = niceMax(top);
  const plotWidth = Math.max(0, width - pad.left - pad.right);
  const plotHeight = height - pad.top - pad.bottom;
  const x = (i: number) =>
    pad.left +
    (xs.length <= 1 ? plotWidth / 2 : (i / (xs.length - 1)) * plotWidth);
  const y = (value: number) =>
    pad.top + plotHeight - (value / max) * plotHeight;
  const ticks = axisTicks(max, top, format);
  const labelEvery = Math.max(
    1,
    Math.ceil(xs.length / Math.max(1, plotWidth / 90)),
  );
  const tooltipLeft =
    hover === null ? 0 : Math.min(Math.max(x(hover) + 12, 0), width - 180);

  return (
    <div ref={box} className={cn("relative w-full", className)}>
      {width > 0 && (
        <svg
          role="img"
          aria-label={label}
          width={width}
          height={height}
          className="block overflow-visible"
          onPointerLeave={() => setHover(null)}
          onPointerMove={(event) => {
            if (xs.length === 0) return;
            const rect = event.currentTarget.getBoundingClientRect();
            const offset = event.clientX - rect.left - pad.left;
            const i =
              xs.length <= 1
                ? 0
                : Math.round((offset / plotWidth) * (xs.length - 1));
            setHover(Math.min(xs.length - 1, Math.max(0, i)));
          }}
        >
          {ticks.map((tick) => (
            <g key={tick}>
              <line
                x1={pad.left}
                x2={pad.left + plotWidth}
                y1={y(tick)}
                y2={y(tick)}
                stroke="var(--border)"
                strokeWidth={1}
              />
              <text
                x={pad.left - 8}
                y={y(tick)}
                dy="0.32em"
                textAnchor="end"
                className="fill-(--fr-text-muted) text-[10px] tabular-nums"
              >
                {format(tick)}
              </text>
            </g>
          ))}
          {xs.map((value, i) =>
            // Every few, and the last, but not one so near the last that
            // the two overlap.
            i === xs.length - 1 ||
            (i % labelEvery === 0 && xs.length - 1 - i >= labelEvery / 2) ? (
              <text
                key={value}
                x={x(i)}
                y={height - 6}
                textAnchor={
                  xs.length > 1 && i === xs.length - 1
                    ? "end"
                    : i === 0 && xs.length > 1
                      ? "start"
                      : "middle"
                }
                className="fill-(--fr-text-muted) text-[10px]"
              >
                {value}
              </text>
            ) : null,
          )}
          {hover !== null && (
            <line
              x1={x(hover)}
              x2={x(hover)}
              y1={pad.top}
              y2={pad.top + plotHeight}
              stroke="var(--fr-text-muted)"
              strokeWidth={1}
              strokeDasharray="2 3"
            />
          )}
          {series.map((line) => {
            const drawn = line.points.flatMap((point, i) =>
              point.y === null ? [] : [{ i, y: point.y }],
            );
            // The period under way is dashed from the point before it.
            const tail =
              partial && drawn.length > 1 && drawn.at(-1)?.i === xs.length - 1;
            const path = (points: typeof drawn) =>
              points.map((point) => `${x(point.i)},${y(point.y)}`).join(" L ");
            const solid = path(tail ? drawn.slice(0, -1) : drawn);
            const hovered = hover === null ? undefined : line.points[hover]?.y;
            const last = drawn.at(-1);
            const marker =
              hover !== null
                ? hovered == null
                  ? null
                  : { i: hover, y: hovered }
                : (last ?? null);
            const hollow = partial && marker?.i === xs.length - 1;
            return (
              <g key={line.id}>
                {solid && (
                  <path
                    d={`M ${solid}`}
                    fill="none"
                    stroke={seriesColor(line.index)}
                    strokeWidth={2}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                )}
                {tail && (
                  <path
                    data-so-far=""
                    d={`M ${path(drawn.slice(-2))}`}
                    fill="none"
                    stroke={seriesColor(line.index)}
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeDasharray="3 4"
                  />
                )}
                {marker && (
                  <circle
                    cx={x(marker.i)}
                    cy={y(marker.y)}
                    r={4}
                    fill={
                      hollow ? "var(--background)" : seriesColor(line.index)
                    }
                    stroke={
                      hollow ? seriesColor(line.index) : "var(--background)"
                    }
                    strokeWidth={2}
                  />
                )}
              </g>
            );
          })}
        </svg>
      )}
      {hover !== null && xs[hover] !== undefined && (
        <div
          role="tooltip"
          className="pointer-events-none absolute top-2 z-10 grid w-[168px] gap-1 rounded-(--fr-radius) bg-(--fr-menu) p-2.5 text-(--fr-menu-text) shadow-(--fr-menu-shadow)"
          style={{ left: tooltipLeft }}
        >
          <span className="opacity-70">
            {xs[hover]}
            {partial && hover === xs.length - 1 && `, ${soFar}`}
          </span>
          {series.map((line) => {
            const value = line.points[hover]?.y;
            return (
              <span
                key={line.id}
                className="flex items-center justify-between gap-2"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <SeriesSwatch index={line.index} />
                  <span className="truncate">{line.name}</span>
                </span>
                <span className="tabular-nums">
                  {value == null ? "—" : format(value)}
                </span>
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * A small trend with no axes, for a tile or a card. Hovering marks the day
 * and shows its value; `labels` name the points (dates) for that readout.
 * `partial`, as on TrendChart, dashes the last segment, a period still
 * under way, and its readout says "so far".
 */
export function Sparkline({
  values,
  labels,
  format = (value) => value.toLocaleString(),
  index,
  neutral,
  label,
  height = 32,
  partial,
  className,
}: {
  values: number[];
  labels?: string[];
  format?: (value: number) => string;
  index?: number;
  neutral?: boolean;
  label: string;
  height?: number;
  partial?: boolean;
  className?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const width = 100;
  const max = Math.max(1, ...values);
  const last = values.length - 1;
  const x = (i: number) => (last <= 0 ? width / 2 : (i / last) * width);
  // Two px of headroom so the 2px line isn't clipped at the top or bottom.
  const y = (value: number) => 2 + (1 - value / max) * (height - 4);
  const tail = partial && last > 0;
  // The filled line stops at the last whole period; the one under way is
  // a dashed segment on its own.
  const end = tail ? last - 1 : last;
  const line = values
    .slice(0, end + 1)
    .map((value, i) => `${x(i)},${y(value)}`)
    .join(" L ");
  const colour = neutral
    ? "var(--fr-text-muted)"
    : index === undefined
      ? "var(--fr-tint)"
      : seriesColor(index);
  const shown = hover ?? last;
  return (
    <div className={cn("relative w-full", className)}>
      <svg
        role="img"
        aria-label={label}
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        className="block w-full overflow-visible"
        style={{ height }}
        onPointerLeave={() => setHover(null)}
        onPointerMove={(event) => {
          if (last < 0) return;
          const rect = event.currentTarget.getBoundingClientRect();
          const ratio = (event.clientX - rect.left) / Math.max(1, rect.width);
          setHover(Math.min(last, Math.max(0, Math.round(ratio * last))));
        }}
      >
        {values.length > 0 && (
          <>
            <path
              d={`M ${x(0)},${height} L ${line} L ${x(end)},${height} Z`}
              fill={colour}
              opacity={0.12}
            />
            <path
              d={`M ${line}`}
              fill="none"
              stroke={colour}
              strokeWidth={2}
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
            {tail && (
              <path
                data-so-far=""
                d={`M ${x(end)},${y(values[end] ?? 0)} L ${x(last)},${y(values[last] ?? 0)}`}
                fill="none"
                stroke={colour}
                strokeWidth={2}
                strokeDasharray="2 3"
                vectorEffect="non-scaling-stroke"
              />
            )}
          </>
        )}
        {hover !== null && (
          <line
            x1={x(hover)}
            x2={x(hover)}
            y1={0}
            y2={height}
            stroke="var(--fr-text-muted)"
            strokeWidth={1}
            strokeDasharray="2 3"
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
      {hover !== null && shown >= 0 && (
        <span
          className="pointer-events-none absolute -top-5 whitespace-nowrap rounded-[4px] bg-(--fr-panel) px-1.5 py-0.5 text-[10px] text-foreground tabular-nums shadow-(--fr-card-shadow)"
          style={{
            left: `${(x(shown) / width) * 100}%`,
            transform: `translateX(${shown > last / 2 ? "-100%" : "0"})`,
          }}
        >
          {readout(labels?.[shown], tail && shown === last)}
          {format(values[shown] ?? 0)}
        </span>
      )}
    </div>
  );
}
