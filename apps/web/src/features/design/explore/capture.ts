/*
 * Screenshots of what's in view, for a design task (PRD 109). Each frame
 * draws itself (frame.tsx) and sends the image back; only a frame on this
 * origin, answering for the frame it was asked of, is listened to. A frame
 * that doesn't answer in time, or answers with nothing, is left out.
 */
import { designTaskLimits } from "@repo/contracts";
import {
  type CaptureMessage,
  type FrameMessage,
  isWorkshopMessage,
} from "../workshop";
import type { TaskScreenshot } from "./queries";

const wait = 12_000;

function askFrame(
  frame: HTMLIFrameElement,
  id: string,
): Promise<TaskScreenshot | null> {
  const target = frame.contentWindow;
  const width = Math.round(Number.parseFloat(frame.style.width));
  if (!target || !(width >= 240 && width <= 2560)) return Promise.resolve(null);
  return new Promise((resolve) => {
    const done = (shot: TaskScreenshot | null) => {
      window.removeEventListener("message", onMessage);
      clearTimeout(timer);
      resolve(shot);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.source !== target) return;
      if (!isWorkshopMessage<FrameMessage>(event.data)) return;
      if (event.data.type !== "captured" || event.data.id !== id) return;
      const image = event.data.image;
      done(
        image instanceof Blob &&
          image.size > 0 &&
          image.size <= designTaskLimits.screenshotBytes
          ? { label: (frame.title || "Screenshot").slice(0, 80), width, image }
          : null,
      );
    };
    const timer = setTimeout(() => done(null), wait);
    window.addEventListener("message", onMessage);
    target.postMessage(
      { source: "workshop", type: "capture", id } satisfies CaptureMessage,
      window.location.origin,
    );
  });
}

/** Screenshots of the drawn frames inside `stage`, up to a task's four. */
export async function captureFrames(
  stage: HTMLElement | null,
): Promise<TaskScreenshot[]> {
  if (!stage) return [];
  const frames = [
    ...stage.querySelectorAll<HTMLIFrameElement>("iframe[data-ready]"),
  ].slice(0, designTaskLimits.screenshots);
  const shots = await Promise.all(
    frames.map((frame, index) => askFrame(frame, `shot-${index + 1}`)),
  );
  return shots.filter((shot): shot is TaskScreenshot => shot !== null);
}
