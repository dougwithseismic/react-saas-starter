import { workshop } from "../workshop";
import {
  ChanceMeter,
  ChartLegend,
  Metric,
  SeriesSwatch,
  ShareBar,
  Sparkline,
  TrendChart,
  type TrendSeries,
} from "./chart";

const days = ["1 Dec", "2 Dec", "3 Dec", "4 Dec", "5 Dec", "6 Dec", "7 Dec"];
const visits = [120, 180, 150, 240, 210, 300, 280];
const signups = [8, 12, 9, 18, 14, 22, 25];
const series: TrendSeries[] = [
  {
    id: "visits",
    name: "Visits",
    index: 0,
    points: days.map((x, i) => ({ x, y: visits[i] ?? null })),
  },
  {
    id: "signups",
    name: "Sign-ups",
    index: 1,
    points: days.map((x, i) => ({ x, y: signups[i] ?? null })),
  },
];
const whole = (value: number) => Math.round(value).toLocaleString("en");
const legend = series.map(({ id, name, index }) => ({ id, name, index }));

export default {
  SeriesSwatch: workshop(SeriesSwatch, {
    states: { default: { index: 0 }, second: { index: 1 } },
  }),
  ChartLegend: workshop(ChartLegend, {
    states: {
      default: { items: legend },
      many: {
        items: Array.from({ length: 8 }, (_, index) => ({
          id: `series-${index}`,
          name: `Variant ${String.fromCharCode(65 + index)}`,
          index,
        })),
      },
      empty: { items: [] },
    },
  }),
  Metric: workshop(Metric, {
    states: {
      default: { label: "Visitors", value: "12,480", hint: "+8% on last week" },
      plain: { label: "Conversion", value: "3.2%" },
    },
  }),
  ChanceMeter: workshop(ChanceMeter, {
    states: {
      default: { value: 0.72, label: "Chance to beat the original" },
      threshold: {
        value: 0.96,
        threshold: 0.95,
        index: 1,
        label: "Chance to beat the original",
      },
      neutral: { value: 0.4, neutral: true, label: "Progress" },
      empty: { value: 0, label: "Chance to beat the original" },
    },
  }),
  ShareBar: workshop(ShareBar, {
    states: {
      default: {
        segments: [
          { id: "a", name: "Original", value: 52, index: 0 },
          { id: "b", name: "Variant B", value: 30, index: 1 },
          { id: "c", name: "Variant C", value: 18, index: 2 },
        ],
      },
      empty: { segments: [] },
    },
  }),
  TrendChart: workshop(TrendChart, {
    states: {
      default: { series, format: whole, label: "Visits and sign-ups" },
      single: {
        series: series.slice(0, 1),
        format: whole,
        label: "Visits",
        height: 160,
      },
      // Today isn't over: the last day is dashed and reads "so far".
      partial: {
        series: series.map((line) => ({
          ...line,
          points: line.points.map((point, i) =>
            i === days.length - 1 && point.y !== null
              ? { ...point, y: Math.round(point.y / 3) }
              : point,
          ),
        })),
        format: whole,
        label: "Visits and sign-ups, today so far",
        partial: true,
      },
      empty: { series: [], format: whole, label: "No data yet" },
    },
  }),
  Sparkline: workshop(Sparkline, {
    states: {
      default: {
        values: visits,
        labels: days,
        format: whole,
        label: "Visits this week",
      },
      neutral: { values: signups, neutral: true, label: "Sign-ups" },
      partial: {
        values: [...visits.slice(0, -1), 90],
        labels: days,
        format: whole,
        label: "Visits this week, today so far",
        partial: true,
      },
      empty: { values: [], label: "No data yet" },
    },
  }),
};
