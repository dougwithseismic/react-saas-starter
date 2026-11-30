/*
 * Files on their way to the library, shown as tiles before the server has
 * them: a local preview, progress, and the reason if one fails (with a
 * retry). Three go at a time; the rest wait their turn.
 */
import type { MediaAsset } from "@repo/contracts";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { makePoster } from "./poster";
import { mediaListsKey } from "./queries";
import { uploadMedia } from "./upload";

export type PendingUpload = {
  key: string;
  name: string;
  size: number;
  /** A local address for an image's preview. */
  preview: string | null;
  /** 0 to 1; null while it waits its turn. */
  progress: number | null;
  error: string | null;
};

const atOnce = 3;

export function useUploads({
  folder,
  onUploaded,
}: {
  folder?: string;
  onUploaded?: (asset: MediaAsset) => void;
} = {}) {
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<PendingUpload[]>([]);
  const files = useRef(new Map<string, { file: File; folder?: string }>());
  const queue = useRef<string[]>([]);
  const active = useRef(0);
  const uploaded = useRef(onUploaded);
  uploaded.current = onUploaded;

  const patch = useCallback(
    (key: string, change: Partial<PendingUpload>) =>
      setPending((list) =>
        list.map((item) => (item.key === key ? { ...item, ...change } : item)),
      ),
    [],
  );
  const drop = useCallback((key: string) => {
    files.current.delete(key);
    setPending((list) => {
      const gone = list.find((item) => item.key === key);
      if (gone?.preview) URL.revokeObjectURL(gone.preview);
      return list.filter((item) => item.key !== key);
    });
  }, []);

  const pump = useCallback(() => {
    while (active.current < atOnce && queue.current.length) {
      const key = queue.current.shift() as string;
      const entry = files.current.get(key);
      if (!entry) continue;
      active.current += 1;
      patch(key, { progress: 0, error: null });
      uploadMedia(entry.file, {
        folder: entry.folder,
        onProgress: (progress) => patch(key, { progress }),
      })
        .then(async (uploadedAsset) => {
          // A video gets a poster from its own frames (PRD 89), drawn here
          // from the file: the server has no way to. One that can't be
          // drawn (a format this browser can't play) goes without.
          const asset =
            uploadedAsset.kind === "video" && !uploadedAsset.video?.poster
              ? ((await makePoster(uploadedAsset, entry.file).catch(
                  () => null,
                )) ?? uploadedAsset)
              : uploadedAsset;
          // The tile stays until the list that holds the new file arrives.
          await queryClient.invalidateQueries({ queryKey: mediaListsKey });
          drop(key);
          uploaded.current?.(asset);
        })
        .catch((error: Error) =>
          patch(key, { progress: null, error: error.message }),
        )
        .finally(() => {
          active.current -= 1;
          pump();
        });
    }
  }, [patch, drop, queryClient]);

  const add = useCallback(
    (list: Iterable<File>) => {
      const added: PendingUpload[] = [];
      for (const file of list) {
        const key = crypto.randomUUID();
        files.current.set(key, { file, folder });
        queue.current.push(key);
        added.push({
          key,
          name: file.name,
          size: file.size,
          preview: file.type.startsWith("image/")
            ? URL.createObjectURL(file)
            : null,
          progress: null,
          error: null,
        });
      }
      if (!added.length) return;
      setPending((current) => [...added, ...current]);
      pump();
    },
    [folder, pump],
  );

  const retry = useCallback(
    (key: string) => {
      if (!files.current.has(key)) return;
      patch(key, { error: null });
      queue.current.push(key);
      pump();
    },
    [patch, pump],
  );

  // Local previews are let go with the screen that made them.
  const latest = useRef(pending);
  latest.current = pending;
  useEffect(
    () => () => {
      for (const item of latest.current)
        if (item.preview) URL.revokeObjectURL(item.preview);
    },
    [],
  );

  return { pending, add, retry, dismiss: drop };
}
export type Uploads = ReturnType<typeof useUploads>;
