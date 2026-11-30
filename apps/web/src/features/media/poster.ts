/*
 * A video's poster and captions (PRD 89), made and linked in the browser:
 * there's no ffmpeg on the server, so a frame is drawn from the video into
 * a canvas here, uploaded as a JPEG of its own and set as the video's
 * poster. Uploading a video does it with a frame about a second in;
 * Media → a video's details can use any frame.
 */
import {
  type MediaAsset,
  type MediaUpdate,
  mediaAssetSchema,
} from "@repo/contracts";
import { post } from "../../lib/api";
import { uploadMedia } from "./upload";

const widest = 1920;

/**
 * The file's own address with its revision, as pages load it: same origin
 * (so a frame can be drawn from it), and never a copy of the file it
 * replaced.
 */
export const currentFile = (asset: Pick<MediaAsset, "url" | "revision">) =>
  `${asset.url}?v=${asset.revision}`;

function once(target: EventTarget, event: string, ms = 15_000) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`No ${event} in time`)),
      ms,
    );
    target.addEventListener(
      event,
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
    target.addEventListener(
      "error",
      () => {
        clearTimeout(timer);
        reject(new Error("The video couldn't be read"));
      },
      { once: true },
    );
  });
}

/**
 * A frame of a video (a file, or an address on this site) as a JPEG: at
 * `at` seconds, else a second in (a tenth of the way into a short one).
 * Null when this browser can't decode the video (a WebM in older Safari).
 */
export async function captureFrame(
  source: File | string,
  { at }: { at?: number } = {},
): Promise<Blob | null> {
  const video = document.createElement("video");
  const address =
    typeof source === "string" ? source : URL.createObjectURL(source);
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = address;
  try {
    await once(video, "loadeddata");
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    const time = Math.min(at ?? Math.min(1, duration * 0.1), duration);
    if (time > 0 && Math.abs(video.currentTime - time) > 0.01) {
      video.currentTime = time;
      await once(video, "seeked");
    }
    const scale = Math.min(1, widest / (video.videoWidth || widest));
    const width = Math.round(video.videoWidth * scale);
    const height = Math.round(video.videoHeight * scale);
    if (!width || !height) return null;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.getContext("2d")?.drawImage(video, 0, 0, width, height);
    return await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.86),
    );
  } catch {
    return null;
  } finally {
    video.removeAttribute("src");
    video.load();
    if (typeof source !== "string") URL.revokeObjectURL(address);
  }
}

/** Sets a video's poster, captions or other format, by the file's id. */
export const linkToVideo = (videoId: string, change: MediaUpdate) =>
  post(
    `/api/admin/media/${encodeURIComponent(videoId)}`,
    mediaAssetSchema,
    change,
    "PATCH",
  );

const baseName = (filename: string) => filename.replace(/\.[^.]+$/, "");

/**
 * A frame of the video uploaded as its poster, in the video's folder: the
 * video as it is now, or as it was when the frame couldn't be made.
 */
export async function makePoster(
  video: MediaAsset,
  source: File | string,
  { at }: { at?: number } = {},
): Promise<MediaAsset | null> {
  const frame = await captureFrame(source, { at });
  if (!frame) return null;
  const poster = await uploadMedia(
    new File([frame], `${baseName(video.filename)}-poster.jpg`, {
      type: "image/jpeg",
    }),
    { folder: video.folder || undefined },
  );
  return linkToVideo(video.id, { poster: poster.id });
}
