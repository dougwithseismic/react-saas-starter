/*
 * A form's file upload field (PRD 75, part B). Files upload as soon as
 * they're picked or dropped, each with its progress, so sending the form
 * is instant; the answer is the uploaded files' ids. The builder's preview
 * runs the same checks without uploading anything.
 */
import {
  type FormField,
  type FormFileMime,
  formatBytes,
  formFileHint,
  formFileRules,
  formFileSchema,
  formFileTypes,
} from "@repo/contracts";
import { FileText, Image as ImageIcon, Upload, X } from "lucide-react";
import {
  type DragEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import type { FormMode } from "./renderer";

export type FileItem = {
  local: string;
  name: string;
  size: number;
  status: "uploading" | "done" | "failed";
  progress: number;
  id?: string;
  error?: string;
  abort?: () => void;
};

const newId = () => crypto.randomUUID().replaceAll("-", "");

/** Uploads one file to the form, reporting progress; returns a cancel. */
function upload(
  formId: string,
  field: string,
  file: File,
  on: {
    progress: (share: number) => void;
    done: (id: string, name: string) => void;
    failed: (message: string) => void;
  },
) {
  const request = new XMLHttpRequest();
  const query = new URLSearchParams({ field, name: file.name.slice(0, 200) });
  request.open(
    "POST",
    `/api/forms/${encodeURIComponent(formId)}/files?${query}`,
  );
  request.withCredentials = true;
  request.setRequestHeader("Content-Type", "application/octet-stream");
  request.upload.onprogress = (event) => {
    if (event.lengthComputable) on.progress(event.loaded / event.total);
  };
  request.onload = () => {
    let body: unknown = null;
    try {
      body = JSON.parse(request.responseText);
    } catch {}
    const file = formFileSchema.safeParse(body);
    if (request.status === 200 && file.success)
      on.done(file.data.id, file.data.name);
    else
      on.failed(
        (body as { error?: { message?: string } } | null)?.error?.message ??
          "This file didn't upload. Try again.",
      );
  };
  request.onerror = () =>
    on.failed("This file didn't upload. Check your connection and try again.");
  request.send(file);
  return () => request.abort();
}

export function FileField({
  id,
  field,
  formId,
  mode,
  disabled,
  invalid,
  describedBy,
  label,
  after,
  saved,
  onSave,
  onChange,
  onBusy,
}: {
  id: string;
  field: FormField;
  formId?: string;
  mode: FormMode;
  disabled: boolean;
  invalid: boolean;
  describedBy?: string;
  label: ReactNode;
  after: ReactNode;
  /** What this field held before its step was left, so going back keeps it. */
  saved?: FileItem[];
  onSave: (items: FileItem[]) => void;
  onChange: (ids: string[] | undefined) => void;
  onBusy: (busy: boolean) => void;
}) {
  const rules = formFileRules(field);
  const hintId = `${id}-hint`;
  const labelId = `${id}-label`;
  const [items, setItems] = useState<FileItem[]>(saved ?? []);
  const [note, setNote] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const current = useRef<FileItem[]>(saved ?? []);
  const answered = useRef("");
  // Uploads finish after later renders, so they report through the latest
  // callbacks rather than the ones they started with.
  const report = useRef({ onChange, onBusy, onSave });
  report.current = { onChange, onBusy, onSave };
  const input = useRef<HTMLInputElement>(null);
  // What a screen reader hears: an upload starting, ending or failing, not
  // every progress tick.
  const [announce, setAnnounce] = useState("");
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  // Removing a file can bring the drop zone back, so focus moves once it's
  // rendered.
  const refocus = useRef(false);
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    input.current?.focus();
  });

  // Hidden mid-upload (a rule hid the field, or the form went): the uploads
  // stop and the form isn't left waiting on them.
  useEffect(
    () => () => {
      for (const timer of timers.current) clearTimeout(timer);
      timers.current.clear();
      const list = current.current;
      if (!list.some((item) => item.status === "uploading")) return;
      for (const item of list) if (item.status === "uploading") item.abort?.();
      const kept = list.filter((item) => item.status !== "uploading");
      current.current = kept;
      report.current.onSave(kept);
      report.current.onBusy(false);
    },
    [],
  );

  // One place changes the list, so the answer and "still uploading" follow.
  function commit(change: (items: FileItem[]) => FileItem[]) {
    const next = change(current.current);
    current.current = next;
    setItems(next);
    report.current.onSave(next);
    const ids = next.flatMap((item) =>
      item.status === "done" && item.id ? [item.id] : [],
    );
    // Progress ticks don't change the answer, so they don't re-render the form.
    if (ids.join() !== answered.current) {
      answered.current = ids.join();
      report.current.onChange(ids.length ? ids : undefined);
    }
    report.current.onBusy(next.some((item) => item.status === "uploading"));
  }
  const patch = (local: string, change: Partial<FileItem>) =>
    commit((list) =>
      list.map((item) =>
        item.local === local ? { ...item, ...change } : item,
      ),
    );

  function problemWith(file: File) {
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    const types = rules.mimes.map((mime) => formFileTypes[mime]);
    const known =
      rules.mimes.includes(file.type as FormFileMime) ||
      types.some(
        (type) => type.ext === ext || (type.ext === "jpg" && ext === "jpeg"),
      );
    if (!known)
      return `This form doesn't take this type of file. ${formFileHint(field)}`;
    if (file.size > rules.maxBytes)
      return `This file is ${formatBytes(file.size)}; files can be up to ${rules.maxBytes / 1024 / 1024} MB.`;
    if (file.size === 0) return "This file is empty.";
    return null;
  }

  function add(files: File[]) {
    if (disabled || !files.length) return;
    const kept = current.current.filter((item) => item.status !== "failed");
    const room = rules.count - kept.length;
    setNote(
      files.length > room
        ? rules.count === 1
          ? "This field takes one file: remove it to choose another."
          : `This field takes up to ${rules.count} files.`
        : null,
    );
    const added: FileItem[] = files.slice(0, Math.max(room, 0)).map((file) => {
      const problem = problemWith(file);
      return {
        local: newId(),
        name: file.name,
        size: file.size,
        status: problem ? "failed" : "uploading",
        progress: 0,
        ...(problem ? { error: problem } : {}),
      };
    });
    // A file that failed its checks makes way for the next pick.
    commit(() => [...kept, ...added]);
    const starting = added.filter((item) => item.status === "uploading");
    setAnnounce(
      [
        ...added.flatMap((item) =>
          item.error ? [`${item.name} wasn't added: ${item.error}`] : [],
        ),
        starting.length === 1
          ? `Uploading ${starting[0]?.name}.`
          : starting.length
            ? `Uploading ${starting.length} files.`
            : "",
      ].join(" "),
    );
    const finished = (name: string) => setAnnounce(`${name} uploaded.`);
    added.forEach((item, at) => {
      const file = files[at];
      if (item.status !== "uploading" || !file) return;
      if (mode !== "live" || !formId) {
        // The builder's preview: nothing is sent.
        const timer = setTimeout(() => {
          timers.current.delete(timer);
          patch(item.local, { status: "done", progress: 1, id: newId() });
          finished(item.name);
        }, 350);
        timers.current.add(timer);
        return;
      }
      const abort = upload(formId, field.key, file, {
        progress: (share) => patch(item.local, { progress: share }),
        done: (fileId, name) => {
          patch(item.local, { status: "done", progress: 1, id: fileId, name });
          finished(name);
        },
        failed: (message) => {
          patch(item.local, { status: "failed", error: message });
          setAnnounce(`${item.name} didn't upload: ${message}`);
        },
      });
      patch(item.local, { abort });
    });
  }

  function drop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    add([...event.dataTransfer.files]);
  }

  const full =
    items.filter((item) => item.status !== "failed").length >= rules.count;
  return (
    <div className="flex flex-col">
      <span id={labelId}>{label}</span>
      {!full && (
        <label
          className="fm-drop t-sm"
          data-dragging={dragging || undefined}
          data-invalid={invalid || undefined}
          data-disabled={disabled || undefined}
          onDragOver={(event) => {
            if (disabled) return;
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={drop}
        >
          <input
            ref={input}
            id={id}
            type="file"
            className="sr-only"
            accept={rules.accept}
            multiple={rules.count > 1}
            disabled={disabled}
            aria-labelledby={labelId}
            aria-invalid={invalid || undefined}
            aria-describedby={[hintId, describedBy].filter(Boolean).join(" ")}
            required={field.required}
            onChange={(event) => {
              add([...(event.target.files ?? [])]);
              event.target.value = "";
            }}
          />
          <Upload aria-hidden="true" className="fm-drop-icon" />
          <span>
            <span className="fm-drop-cta">
              {rules.count > 1 ? "Choose files" : "Choose a file"}
            </span>{" "}
            or drop {rules.count > 1 ? "them" : "it"} here
          </span>
          <span id={hintId} className="fm-help">
            {formFileHint(field)}
          </span>
        </label>
      )}
      {items.length > 0 && (
        <ul className="fm-files">
          {items.map((item) => (
            <li
              key={item.local}
              className="fm-file t-sm aud-in"
              data-status={item.status}
            >
              {/\.(jpe?g|png|webp|gif|avif|heic)$/i.test(item.name) ? (
                <ImageIcon aria-hidden="true" />
              ) : (
                <FileText aria-hidden="true" />
              )}
              <span className="fm-file-body">
                <span className="fm-file-name">{item.name}</span>
                <span className="fm-file-meta">
                  {item.status === "failed"
                    ? item.error
                    : item.status === "uploading"
                      ? `Uploading… ${Math.round(item.progress * 100)}%`
                      : formatBytes(item.size)}
                </span>
                {item.status === "uploading" && (
                  <span
                    className="fm-file-bar"
                    role="progressbar"
                    aria-label={`Uploading ${item.name}`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(item.progress * 100)}
                  >
                    <span
                      className="fm-file-fill"
                      style={{ width: `${item.progress * 100}%` }}
                    />
                  </span>
                )}
              </span>
              <button
                type="button"
                className="fm-file-remove"
                aria-label={`Remove ${item.name}`}
                disabled={disabled}
                onClick={() => {
                  item.abort?.();
                  setNote(null);
                  commit((list) =>
                    list.filter((each) => each.local !== item.local),
                  );
                  setAnnounce(`${item.name} removed.`);
                  refocus.current = true;
                }}
              >
                <X aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {note && <span className="fm-help t-sm">{note}</span>}
      <span className="sr-only" aria-live="polite">
        {announce}
      </span>
      {after}
    </div>
  );
}
