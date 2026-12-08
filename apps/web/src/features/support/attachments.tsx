/*
 * Files in support chat (PRD 140, part B2), as the customer's panel, the
 * app's Support page and Admin → Support show them: a message's files (an
 * image as a picture that opens full size, a PDF as a named card that
 * opens it), the button that picks files, and the files a message is
 * about to send. Each place brings its own colours through the
 * `--support-*` properties; files.css falls back to the page's own.
 */
import {
  formatBytes,
  type SupportAttachment,
  supportFileAccept,
  supportFileLimits,
} from "@repo/contracts";
import { FileText, LoaderCircle, Paperclip, X } from "lucide-react";
import { useRef } from "react";
import type { PendingFiles } from "./files";
import "./files.css";

/** A message's files. */
export function MessageFiles({ files }: { files: SupportAttachment[] }) {
  if (!files.length) return null;
  return (
    <ul className="support-files" aria-label="Files">
      {files.map((file) => (
        <li key={file.id}>
          {file.kind === "image" && file.thumb ? (
            <a
              className="support-file-image"
              href={file.url}
              target="_blank"
              rel="noopener"
              title={file.name}
            >
              <img
                src={file.thumb}
                alt={file.name}
                width={file.width ?? undefined}
                height={file.height ?? undefined}
                loading="lazy"
                decoding="async"
              />
            </a>
          ) : (
            <a
              className="support-file-card"
              href={file.url}
              target="_blank"
              rel="noopener"
            >
              <FileText aria-hidden="true" />
              <span className="support-file-text">
                <span className="support-file-name">{file.name}</span>
                <span className="support-file-size">
                  {file.kind === "pdf" ? "PDF" : "File"},{" "}
                  {formatBytes(file.size)}
                </span>
              </span>
            </a>
          )}
        </li>
      ))}
    </ul>
  );
}

/** The paperclip: picks images and PDFs for the message. */
export function AttachButton({
  pending,
  disabled,
  className,
}: {
  pending: PendingFiles;
  disabled?: boolean;
  className?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const full = pending.full;
  const limit = `Up to ${supportFileLimits.perMessage} files a message`;
  return (
    <>
      <input
        ref={input}
        type="file"
        accept={supportFileAccept}
        multiple
        hidden
        tabIndex={-1}
        onChange={(event) => {
          const picked = event.currentTarget.files;
          if (picked?.length) pending.add(picked);
          event.currentTarget.value = "";
        }}
      />
      <button
        type="button"
        className={className ?? "support-attach"}
        aria-label={full ? limit : "Attach a file"}
        title={full ? limit : "Attach an image or a PDF"}
        disabled={disabled || full}
        onClick={() => input.current?.click()}
      >
        <Paperclip aria-hidden="true" />
      </button>
    </>
  );
}

/** The files a message is about to send, each with a way to take it off. */
export function PendingFileList({ pending }: { pending: PendingFiles }) {
  if (!pending.files.length && !pending.refused) return null;
  return (
    <div className="support-pending">
      {pending.files.length > 0 && (
        <ul className="support-pending-list" aria-label="Files to send">
          {pending.files.map((file) => (
            <li
              key={file.key}
              className="support-pending-file"
              data-state={file.state}
            >
              {file.preview ? (
                <img src={file.preview} alt="" />
              ) : (
                <FileText aria-hidden="true" />
              )}
              <span className="support-file-text">
                <span className="support-file-name">{file.name}</span>
                <span className="support-file-size">
                  {file.state === "uploading" ? (
                    <>
                      <LoaderCircle
                        className="support-pending-spin"
                        aria-hidden="true"
                      />
                      Uploading…
                    </>
                  ) : file.state === "failed" ? (
                    <span role="alert">{file.problem}</span>
                  ) : (
                    formatBytes(file.size)
                  )}
                </span>
              </span>
              <button
                type="button"
                className="support-pending-remove"
                aria-label={`Remove ${file.name}`}
                onClick={() => pending.remove(file.key)}
              >
                <X aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {pending.refused && (
        <p className="support-pending-problem" role="alert">
          {pending.refused}
        </p>
      )}
    </div>
  );
}
