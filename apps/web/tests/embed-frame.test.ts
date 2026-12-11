/*
 * Embedded preview frame detection tests (PRD 161): verifies unified frame
 * detection across Design screen previews, Experiment compare panes,
 * embedded variant/overlay previews, and cross-origin SecurityError guards.
 */
import { overlayPreviewParam } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import {
  isEmbeddedFrame,
  isEmbeddedPreview,
  isNamedPreviewFrame,
  isPreviewSearch,
  previewFrameNames,
} from "../src/lib/embed-frame";

const topWindow = {};
const childWindow = (name = "") => ({
  self: {},
  top: topWindow,
  name,
});

describe("embed-frame detection", () => {
  it("detects top-level vs embedded windows safely", () => {
    const selfWin = {} as { self: unknown; top: unknown };
    selfWin.self = selfWin;
    selfWin.top = selfWin;
    expect(isEmbeddedFrame(selfWin)).toBe(false);
    expect(isEmbeddedFrame(childWindow())).toBe(true);
    expect(isEmbeddedFrame(undefined)).toBe(false);

    const crossOrigin = {
      self: {},
      get top(): unknown {
        throw new DOMException("Blocked", "SecurityError");
      },
    };
    expect(isEmbeddedFrame(crossOrigin)).toBe(true);
  });

  it("matches named internal preview frames only when embedded", () => {
    const topNamed = { name: previewFrameNames.experimentPreview } as {
      self: unknown;
      top: unknown;
      name: string;
    };
    topNamed.self = topNamed;
    topNamed.top = topNamed;
    expect(
      isNamedPreviewFrame(previewFrameNames.experimentPreview, topNamed),
    ).toBe(false);

    expect(
      isNamedPreviewFrame(
        previewFrameNames.experimentPreview,
        childWindow(previewFrameNames.experimentPreview),
      ),
    ).toBe(true);
    expect(
      isNamedPreviewFrame(
        previewFrameNames.designScreen,
        childWindow(previewFrameNames.experimentPreview),
      ),
    ).toBe(false);
    expect(
      isNamedPreviewFrame(
        undefined,
        childWindow(previewFrameNames.designScreen),
      ),
    ).toBe(true);
    expect(isNamedPreviewFrame(undefined, childWindow("other-frame"))).toBe(
      false,
    );
  });

  it("identifies experiment variant and overlay preview queries", () => {
    expect(isPreviewSearch("?experiment=exp_1&variant=b")).toBe(true);
    expect(isPreviewSearch(`?${overlayPreviewParam}=ov_1`)).toBe(true);
    expect(isPreviewSearch("?experiment=exp_1")).toBe(false);
    expect(isPreviewSearch("")).toBe(false);
  });

  it("combines frame identity and preview queries for root isolation", () => {
    expect(
      isEmbeddedPreview("", childWindow(previewFrameNames.experimentPreview)),
    ).toBe(true);
    expect(
      isEmbeddedPreview("?experiment=exp_1&variant=a", childWindow("")),
    ).toBe(true);
    expect(isEmbeddedPreview("", childWindow(""))).toBe(false);
  });
});
