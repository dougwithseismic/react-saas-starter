/*
 * The snapshot renderer (snapshots.ts): the workshop's frame, booted once
 * and kept hidden, that draws one state after another as the view sends
 * them and captures each as WebP. The view sizes the frame to the job
 * before sending it, so the state draws at the width (and, for a dialog or
 * a menu, the height) its live frame would have.
 */
import { type ReactNode, useEffect, useState } from "react";
import { holdMotion } from "../site/kit/motion";
import { WorkshopFrame } from "./frame";
import {
  isWorkshopMessage,
  type RendererMessage,
  type SnapshotJob,
} from "./workshop";

/*
 * A snapshot is the state at rest, as a review board's still frame draws it
 * (compare/frame.tsx): every reveal shown, every count finished, nothing
 * half way through an animation. The renderer's frame is never on screen,
 * so a block that reveals as it scrolls into view would otherwise be
 * captured blank. This window draws snapshots only; set before any does.
 */
holdMotion();
const still = document.createElement("style");
still.textContent =
  "*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important}";
document.head.append(still);

const settleLimit = 3000;

function tell(message: RendererMessage) {
  window.parent.postMessage(message, window.location.origin);
}

/** Resolves after two frames, or a moment, whichever is first: a hidden frame may not paint. */
const twoFrames = () =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, 60);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        clearTimeout(timer);
        resolve();
      }),
    );
  });

const within = <T,>(promise: Promise<T>, ms: number) =>
  Promise.race([promise, new Promise<void>((done) => setTimeout(done, ms))]);

/** Fonts and images in, so the capture has them. */
async function settled() {
  await within(
    Promise.all([
      document.fonts.ready,
      ...[...document.images].map((image) =>
        image.complete ? null : image.decode().catch(() => null),
      ),
    ]),
    settleLimit,
  );
  await twoFrames();
}

async function capture(main: HTMLElement, job: SnapshotJob) {
  const height = Math.ceil(main.getBoundingClientRect().height);
  const captured = Math.min(job.crop, Math.max(job.height, height));
  try {
    await settled();
    const { domToBlob } = await import("modern-screenshot");
    const image = await domToBlob(document.body, {
      type: "image/webp",
      quality: 0.92,
      scale: job.scale,
      width: job.width,
      height: captured,
      timeout: settleLimit,
      // The clone sits in a document of its own, whose body has a margin.
      style: { margin: "0px" },
      backgroundColor: getComputedStyle(document.body).backgroundColor,
    });
    return { image, height, captured };
  } catch {
    return { image: null, height, captured };
  }
}

export default function SnapshotRenderer(): ReactNode {
  const [job, setJob] = useState<{ key: string; job: SnapshotJob } | null>(
    null,
  );
  // Sized to the job: the frame waits for its window to be that wide.
  const [sized, setSized] = useState(false);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.source !== window.parent) return;
      if (!isWorkshopMessage<RendererMessage>(event.data)) return;
      if (event.data.type !== "render") return;
      setSized(false);
      setJob({ key: event.data.key, job: event.data.job });
    };
    window.addEventListener("message", onMessage);
    tell({ source: "workshop", type: "renderer-ready" });
    return () => window.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => {
    if (!job || sized) return;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      if (window.innerWidth === job.job.width || tries > 20) setSized(true);
      else {
        tries += 1;
        timer = setTimeout(check, 16);
      }
    };
    check();
    return () => clearTimeout(timer);
  }, [job, sized]);

  if (!job || !sized) return null;
  return (
    <WorkshopFrame
      key={job.key}
      search={{ id: job.job.id, state: job.job.state, theme: job.job.theme }}
      onDrawn={(main) => {
        void capture(main, job.job).then((done) =>
          tell({ source: "workshop", type: "rendered", key: job.key, ...done }),
        );
      }}
    />
  );
}
