/*
 * Files in support chat (PRD 140, part B2): what a message is about to
 * send. Each file uploads as soon as it's picked or pasted (the
 * customer's route, or the team's), and the message then sends the ids
 * that came back. A file the browser already knows can't go is refused
 * here with the reason; the server checks its bytes again.
 */
import {
  type SupportUpload,
  supportFileLimits,
  supportFileProblem,
  supportUploadSchema,
} from "@repo/contracts";
import {
  type ClipboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { upload } from "../../lib/api";

/**
 * Runs `most` jobs at once and the rest in turn, in the order they came.
 * A finished job hands its place straight to the next one waiting.
 */
export function inTurn(most: number) {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async <T>(job: () => Promise<T>): Promise<T> => {
    if (running < most) running++;
    else await new Promise<void>((go) => waiting.push(go));
    try {
      return await job();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  };
}

// The server takes a customer's files a few at a time; the rest wait here.
const uploads = inTurn(supportFileLimits.atOnce);

/** Uploads one file; the team's route for a teammate (it asks for a passkey). */
function uploadSupportFile(file: File, team: boolean) {
  const path = team
    ? "/api/admin/support/attachments"
    : "/api/support/attachments";
  const name = encodeURIComponent(file.name || "file");
  return uploads(() =>
    upload(`${path}?name=${name}`, supportUploadSchema, file, "POST"),
  );
}

/** A message's files as it sends them: nothing at all when there are none. */
export const attachmentsOf = (ids: string[]) =>
  ids.length ? { attachments: ids } : {};

type PendingFile = {
  key: string;
  name: string;
  size: number;
  /** A picture of an image while it's picked, from the browser's copy. */
  preview: string | null;
  state: "uploading" | "ready" | "failed";
  upload: SupportUpload | null;
  problem: string | null;
};

const problemOf = (error: unknown) =>
  error instanceof Error && error.message
    ? error.message
    : "That file didn't upload. Try again.";

/**
 * The files a message is about to send: `add` uploads them, `ids` are the
 * ones ready to go, `sent` takes off the ones a message took (any picked
 * while it went stay), and `clear` empties the list.
 */
export function usePendingFiles(team: boolean) {
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [refused, setRefused] = useState<string | null>(null);
  const previews = useRef(new Set<string>());

  const forget = useCallback((preview: string | null) => {
    if (!preview) return;
    URL.revokeObjectURL(preview);
    previews.current.delete(preview);
  }, []);

  useEffect(
    () => () => {
      for (const preview of previews.current) URL.revokeObjectURL(preview);
      previews.current.clear();
    },
    [],
  );

  const update = useCallback(
    (key: string, change: Partial<PendingFile>) =>
      setFiles((list) =>
        list.map((file) => (file.key === key ? { ...file, ...change } : file)),
      ),
    [],
  );

  const add = useCallback(
    (picked: Iterable<File>) => {
      const room = supportFileLimits.perMessage - files.length;
      const all = [...picked];
      const problems: string[] = [];
      if (all.length > room)
        problems.push(
          `Send up to ${supportFileLimits.perMessage} files with a message.`,
        );
      const going: PendingFile[] = [];
      for (const file of all.slice(0, Math.max(room, 0))) {
        const problem = supportFileProblem(file);
        if (problem) {
          problems.push(problem);
          continue;
        }
        const preview = file.type.startsWith("image/")
          ? URL.createObjectURL(file)
          : null;
        if (preview) previews.current.add(preview);
        const pending: PendingFile = {
          key: crypto.randomUUID(),
          name: file.name || "file",
          size: file.size,
          preview,
          state: "uploading",
          upload: null,
          problem: null,
        };
        going.push(pending);
        uploadSupportFile(file, team).then(
          (done) => update(pending.key, { state: "ready", upload: done }),
          (error: unknown) =>
            update(pending.key, { state: "failed", problem: problemOf(error) }),
        );
      }
      setRefused(problems[0] ?? null);
      if (going.length) setFiles((list) => [...list, ...going]);
    },
    [files.length, team, update],
  );

  const remove = useCallback(
    (key: string) => {
      setFiles((list) => {
        forget(list.find((file) => file.key === key)?.preview ?? null);
        return list.filter((file) => file.key !== key);
      });
      setRefused(null);
    },
    [forget],
  );

  const clear = useCallback(() => {
    setFiles((list) => {
      for (const file of list) forget(file.preview);
      return [];
    });
    setRefused(null);
  }, [forget]);

  const sent = useCallback(
    (ids: string[]) => {
      const gone = new Set(ids);
      setFiles((list) =>
        list.filter((file) => {
          if (!file.upload || !gone.has(file.upload.id)) return true;
          forget(file.preview);
          return false;
        }),
      );
      setRefused(null);
    },
    [forget],
  );

  const ids = files.flatMap((file) => (file.upload ? [file.upload.id] : []));
  /**
   * Not ready to send: uploading, or one failed (taken off or picked
   * again, it can go), so no file is left behind without a word.
   */
  const holding = files.some((file) => file.state !== "ready");
  return {
    files,
    ids,
    holding,
    /** Whether a message with these words can go: words or files, all ready. */
    sendable: (text: string) => (!!text.trim() || ids.length > 0) && !holding,
    /**
     * A textarea's paste: files it carried are added instead of pasted,
     * unless the message is on its way (they'd be cleared unsent).
     */
    paste: (event: ClipboardEvent, busy: boolean) => {
      const pasted = pastedFiles(event.clipboardData);
      if (!pasted.length || busy) return;
      event.preventDefault();
      add(pasted);
    },
    /** Why the last files picked didn't all go. */
    refused,
    full: files.length >= supportFileLimits.perMessage,
    add,
    remove,
    sent,
    clear,
  };
}
export type PendingFiles = ReturnType<typeof usePendingFiles>;

/**
 * The files a paste carried: a screenshot, or files copied in the file
 * manager. None when it carried words too: a spreadsheet's cells come with
 * a picture of themselves, and the words are what was meant.
 */
function pastedFiles(data: DataTransfer | null) {
  if (!data || data.types.includes("text/plain")) return [];
  return [...data.files];
}
