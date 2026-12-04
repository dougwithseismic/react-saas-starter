/*
 * The media picker in the workshop (PRD 108, part C1), over a library of
 * its own: a query cache filled with typed fixtures, drawn as solid
 * swatches, so nothing asks the server. Files chosen or dropped stop at
 * the workshop's frame (frame.tsx): nothing is uploaded from here.
 */
import type { MediaAsset, MediaList } from "@repo/contracts";
import { workshop } from "@repo/ui/workshop";
import { SeededQueries } from "../design/feature-frames";
import { MediaPicker } from "./picker";
import { mediaListOptions } from "./queries";

const keep = () => {};

const swatch = (color: string) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3 2"><rect width="3" height="2" fill="${color}"/></svg>`,
  )}`;

const asset = (
  id: string,
  filename: string,
  color: string,
  alt: string,
): MediaAsset => ({
  id,
  kind: "image",
  visibility: "public",
  filename,
  mime: "image/jpeg",
  bytes: 820_000,
  width: 2400,
  height: 1600,
  alt,
  focus: null,
  folder: "",
  renditions: [],
  placeholder: null,
  color,
  url: swatch(color),
  src: swatch(color),
  thumb: swatch(color),
  revision: "1",
  uploadedBy: null,
  usedOn: [],
  video: null,
  createdAt: "2026-11-02T09:00:00.000Z",
  updatedAt: "2026-11-02T09:00:00.000Z",
});

const assets = [
  asset("m1", "team-offsite.jpg", "#d6c7b0", "The team at the offsite"),
  asset("m2", "product-hero.jpg", "#9fb8c9", "The app on a laptop"),
  asset("m3", "founder.jpg", "#c9a29f", ""),
  asset("m4", "pricing-card.jpg", "#a9c4a1", "The pricing table"),
  asset("m5", "office.jpg", "#b7b0d1", "The office in the morning"),
  asset("m6", "launch-day.jpg", "#e0c98f", "Launch day"),
];

const library = (list: MediaAsset[]): MediaList => ({
  assets: list,
  total: list.length,
  page: 1,
  pageSize: 40,
  folders: [],
  counts: {
    all: list.length,
    image: list.length,
    video: 0,
    document: 0,
    captions: 0,
    font: 0,
    audio: 0,
    other: 0,
    missingAlt: list.filter((each) => !each.alt).length,
  },
  limits: { image: 20_000_000, video: 200_000_000, document: 20_000_000 },
  storage: { ready: true, kind: "disk", problem: null },
});

// The key the picker asks for when it opens: its first page of images,
// 40 to a page.
const firstPage = mediaListOptions({ kind: "image", page: 1 }, 40).queryKey;

const picker = { open: true, onOpenChange: keep, onPick: keep };

export default {
  MediaPicker: workshop(MediaPicker, {
    minHeight: 640,
    frame: (children, state) => (
      <SeededQueries
        seed={[[firstPage, library(state === "empty" ? [] : assets)]]}
      >
        {children}
      </SeededQueries>
    ),
    states: {
      default: picker,
      empty: picker,
      loading: { ...picker, kind: "video" },
    },
  }),
};
