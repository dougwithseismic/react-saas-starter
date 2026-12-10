/*
 * The door page's camera (PRD 147, part C1): the phone's back camera reads
 * a ticket's QR code. The browser's own barcode reader is used where it
 * has one (Chrome on Android); elsewhere, iPhones included, frames are
 * read by jsQR, loaded only once the camera starts. The same code isn't
 * reported twice within a few seconds, so a ticket held up isn't scanned
 * over and over.
 */
import { Button } from "@repo/ui";
import { Camera, CameraOff } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

type Reader = (video: HTMLVideoElement) => Promise<string | null>;

type BarcodeDetectorLike = {
  detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]>;
};
type BarcodeDetectorClass = {
  new (options: { formats: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
};

async function makeReader(): Promise<Reader> {
  const Detector = (globalThis as { BarcodeDetector?: BarcodeDetectorClass })
    .BarcodeDetector;
  if (Detector) {
    const formats = (await Detector.getSupportedFormats?.()) ?? ["qr_code"];
    if (formats.includes("qr_code")) {
      const detector = new Detector({ formats: ["qr_code"] });
      return async (video) =>
        (await detector.detect(video))[0]?.rawValue ?? null;
    }
  }
  const { default: jsQR } = await import("jsqr");
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  return async (video) => {
    if (!context || !video.videoWidth) return null;
    // A smaller frame reads as well and much faster.
    const scale = Math.min(1, 720 / Math.max(video.videoWidth, 1));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const frame = context.getImageData(0, 0, canvas.width, canvas.height);
    return (
      jsQR(frame.data, frame.width, frame.height, {
        inversionAttempts: "dontInvert",
      })?.data ?? null
    );
  };
}

type CameraState = "off" | "starting" | "on" | "denied" | "missing";

const repeatMs = 3_000;

export function Scanner({
  onCode,
  disabled,
}: {
  onCode: (text: string) => void;
  disabled?: boolean;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const last = useRef<{ text: string; at: number } | null>(null);
  const report = useRef(onCode);
  report.current = onCode;
  const [state, setState] = useState<CameraState>("off");

  const stop = useCallback(() => {
    for (const track of stream.current?.getTracks() ?? []) track.stop();
    stream.current = null;
    setState((current) => (current === "on" ? "off" : current));
  }, []);

  const start = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) return setState("missing");
    setState("starting");
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" } },
      });
    } catch (failure) {
      const name = (failure as { name?: string }).name;
      return setState(
        name === "NotFoundError" || name === "OverconstrainedError"
          ? "missing"
          : "denied",
      );
    }
    const element = video.current;
    if (!element) return stop();
    element.srcObject = stream.current;
    await element.play().catch(() => {});
    setState("on");
  }, [stop]);

  // Reads frames while the camera's on, a few times a second.
  useEffect(() => {
    if (state !== "on") return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    void makeReader().then((read) => {
      const tick = async () => {
        if (stopped) return;
        const element = video.current;
        const text =
          element && element.readyState >= 2
            ? await read(element).catch(() => null)
            : null;
        const now = Date.now();
        if (
          text &&
          last.current?.text === text &&
          now - last.current.at < repeatMs
        )
          // Still in view: it counts once until it's been away a moment.
          last.current = { text, at: now };
        else if (text) {
          last.current = { text, at: now };
          navigator.vibrate?.(60);
          report.current(text);
        }
        if (!stopped) timer = setTimeout(tick, 150);
      };
      void tick();
    });
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [state]);

  // The camera goes off with the page, or when hidden (a locked phone).
  useEffect(() => {
    const hidden = () => {
      if (document.visibilityState === "hidden") stop();
    };
    document.addEventListener("visibilitychange", hidden);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      stop();
    };
  }, [stop]);

  useEffect(() => {
    if (disabled) stop();
  }, [disabled, stop]);

  const on = state === "on" || state === "starting";
  return (
    <div className="flex flex-col gap-3">
      <div
        className="relative aspect-square w-full overflow-hidden rounded-xl bg-black"
        data-camera={state}
      >
        <video
          ref={video}
          className="size-full object-cover"
          muted
          playsInline
          aria-label="The camera's view"
          hidden={!on}
        />
        {on && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-[18%] rounded-2xl border-2 border-white/80 shadow-[0_0_0_9999px_rgb(0_0_0/0.35)]"
          />
        )}
        {!on && (
          <div className="absolute inset-0 grid place-items-center p-6 text-center text-white/85">
            <div className="flex max-w-64 flex-col items-center gap-3">
              {state === "off" ? (
                <Camera className="size-8" aria-hidden />
              ) : (
                <CameraOff className="size-8" aria-hidden />
              )}
              <p className="text-[13px]">
                {state === "denied"
                  ? "The camera wasn't allowed. Allow it in the browser's settings for this site, or find people by name."
                  : state === "missing"
                    ? "This phone or browser has no camera to use. Find people by name or door code instead."
                    : disabled
                      ? "Scanning lets people in, which the demo can't do."
                      : "Point the camera at a ticket's QR code."}
              </p>
            </div>
          </div>
        )}
      </div>
      {on ? (
        <Button variant="outline" size="lg" block onClick={stop}>
          <CameraOff aria-hidden />
          Stop the camera
        </Button>
      ) : (
        <Button
          size="lg"
          block
          onClick={() => void start()}
          disabled={disabled || state === "missing"}
        >
          <Camera aria-hidden />
          {state === "denied" ? "Try the camera again" : "Start the camera"}
        </Button>
      )}
    </div>
  );
}
