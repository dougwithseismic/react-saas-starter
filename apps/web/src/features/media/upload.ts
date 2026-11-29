/*
 * Uploads send the file itself as the request body, through XMLHttpRequest
 * because fetch can't report upload progress. A passkey step-up refusal is
 * handled like every other admin change (lib/step-up.ts): ask, then send
 * once more.
 */
import {
  formatBytes,
  type MediaAsset,
  type MediaMime,
  mediaAssetSchema,
  mediaLimits,
  mediaSizeProblem,
  mediaTypes,
} from "@repo/contracts";
import { ApiError } from "../../lib/auth-client";
import { requestStepUp, stepUpCode } from "../../lib/step-up";

type Sent = { status: number; text: string };

function send(
  url: string,
  method: "POST" | "PUT",
  file: File,
  onProgress?: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<Sent> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    xhr.withCredentials = true;
    xhr.setRequestHeader("Accept", "application/json");
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    // Whole percents only, so a big file doesn't re-render its screen
    // on every event.
    let shown = -1;
    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable) return;
      const percent = Math.floor((event.loaded / event.total) * 100);
      if (percent === shown) return;
      shown = percent;
      onProgress?.(percent / 100);
    };
    xhr.onload = () => resolve({ status: xhr.status, text: xhr.responseText });
    xhr.onerror = () =>
      reject(
        new ApiError(
          "The upload didn't reach the server. Check your connection and try again.",
          0,
        ),
      );
    xhr.onabort = () =>
      reject(new DOMException("The upload was cancelled", "AbortError"));
    signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(file);
  });
}

/** Refuses what the server would, before sending it: the wrong size. */
function uploadProblem(file: File): string | null {
  if (file.size === 0) return `${file.name} is empty.`;
  if (file.size > mediaLimits.uploadBytes)
    return `Files can be up to ${formatBytes(mediaLimits.uploadBytes)}; ${file.name} is ${formatBytes(file.size)}.`;
  if (file.type in mediaTypes)
    return mediaSizeProblem(file.type as MediaMime, file.size);
  return null;
}

export async function uploadMedia(
  file: File,
  {
    folder,
    replace,
    onProgress,
    signal,
  }: {
    folder?: string;
    /** Replaces this asset's file, keeping its address. */
    replace?: string;
    onProgress?: (fraction: number) => void;
    signal?: AbortSignal;
  } = {},
): Promise<MediaAsset> {
  const problem = uploadProblem(file);
  if (problem) throw new ApiError(problem, 413);
  const params = new URLSearchParams({ filename: file.name });
  if (folder && !replace) params.set("folder", folder);
  const url = replace
    ? `/api/admin/media/${encodeURIComponent(replace)}/file?${params}`
    : `/api/admin/media?${params}`;
  const method = replace ? "PUT" : "POST";
  let sent = await send(url, method, file, onProgress, signal);
  const code =
    sent.status === 403
      ? await stepUpCode(new Response(sent.text, { status: 403 }))
      : null;
  if (code && (await requestStepUp(code))) {
    onProgress?.(0);
    sent = await send(url, method, file, onProgress, signal);
  }
  const body: unknown = (() => {
    try {
      return JSON.parse(sent.text);
    } catch {
      return null;
    }
  })();
  if (sent.status < 200 || sent.status >= 300) {
    const error = (body as { error?: { message?: string; code?: string } })
      ?.error;
    throw new ApiError(
      error?.message ??
        (sent.status === 413
          ? `${file.name} is too large to upload.`
          : `${file.name} couldn't be uploaded (status ${sent.status}). Try again.`),
      sent.status,
      error?.code,
    );
  }
  return mediaAssetSchema.parse(body);
}
