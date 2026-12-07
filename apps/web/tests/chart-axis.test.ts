import { axisTicks } from "@repo/ui";
import { expect, test } from "vitest";

// The y axis of a trend chart: nothing, half and all of its top, but never
// the same amount twice. Seen on Analytics → Revenue with no MRR yet, whose
// axis read £0.00, £0.01, £0.01.
const pounds = (pence: number) => `£${(Math.round(pence) / 100).toFixed(2)}`;
const plain = (value: number) => value.toLocaleString("en-GB");

test("a chart with something to plot has three ticks", () => {
  expect(axisTicks(100_000, 68_417, pounds).map(pounds)).toEqual([
    "£0.00",
    "£500.00",
    "£1000.00",
  ]);
  expect(axisTicks(50, 42, plain)).toEqual([0, 25, 50]);
});

test("a chart with nothing to plot has the zero line alone", () => {
  expect(axisTicks(1, 0, pounds)).toEqual([0]);
  expect(axisTicks(1, 0, plain)).toEqual([0]);
});

test("a tick that would read as the one above it is left out", () => {
  // A top of one penny: half of it rounds to the same penny.
  expect(axisTicks(1, 1, pounds).map(pounds)).toEqual(["£0.00", "£0.01"]);
  // A count keeps its half: 0.5 doesn't read as 1.
  expect(axisTicks(1, 1, plain)).toEqual([0, 0.5, 1]);
});
