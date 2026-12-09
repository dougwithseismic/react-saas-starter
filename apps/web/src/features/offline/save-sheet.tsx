/*
 * "Save for offline" in the player's syllabus (PRD 137): a button for the
 * whole course under its title, and one per module. It opens a sheet that
 * measures first (how many lessons, about how big, what's left out and
 * why, the space left), saves with progress and Cancel, and for something
 * saved already offers Update and Remove.
 */
import {
  formatBytes,
  lessonCount,
  offlineSpaceShare,
  offlineVideoCap,
  offlineVideoWarning,
  type PublicCourse,
} from "@repo/contracts";
import { Link } from "@tanstack/react-router";
import { CircleCheck, Download, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useOnline } from "../../lib/online";
import {
  bytesOf,
  type Prepared,
  prepareSave,
  problemOf,
  storeSave,
  updateSave,
} from "./save";
import { dayLabel, useOffline } from "./state";
import { type OfflineSave, removeSave, saveIdOf } from "./store";
import "./offline.css";

type Target = { id: string; title: string } | null;

type Step =
  | { kind: "measuring" }
  | { kind: "ready"; prepared: Prepared }
  | { kind: "saving"; prepared: Prepared; done: number; total: number }
  | { kind: "saved"; save: OfflineSave }
  | { kind: "manage"; save: OfflineSave }
  | { kind: "updating"; save: OfflineSave }
  | { kind: "failed"; message: string };

/** "1 lesson opens", "2 lessons open": the words for one and for more. */
const plural = (count: number, one: string, more: string) =>
  count === 1 ? one : more;

const everything = (
  <Link to="/account/offline" className="ol-link">
    Everything saved on this phone
  </Link>
);

/** The save that holds this course or module, if one does. */
function holding(saves: readonly OfflineSave[], slug: string, module: Target) {
  return (
    saves.find((one) => one.id === saveIdOf(slug, module?.id)) ??
    (module ? (saves.find((one) => one.id === slug) ?? null) : null)
  );
}

export function SaveButton({
  course,
  module = null,
  userId,
}: {
  course: PublicCourse;
  /** A module of it; the whole course without one. */
  module?: Target;
  userId: string;
}) {
  const { saves, ready } = useOffline();
  const [open, setOpen] = useState(false);
  const save = holding(saves, course.slug, module);
  const label = module
    ? save
      ? `“${module.title}” is saved on this phone`
      : `Save “${module.title}” for offline`
    : undefined;
  return (
    <>
      <button
        type="button"
        className="ol-save"
        data-variant={module ? "module" : "course"}
        data-saved={save ? "" : undefined}
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        disabled={!ready}
        onClick={() => setOpen(true)}
      >
        {save ? (
          <CircleCheck aria-hidden="true" />
        ) : (
          <Download aria-hidden="true" />
        )}
        {!module && (save ? "Saved on this phone" : "Save for offline")}
      </button>
      {open && (
        <SaveSheet
          course={course}
          module={save && save.module === null ? null : module}
          userId={userId}
          save={save}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function SaveSheet({
  course,
  module,
  userId,
  save,
  onClose,
}: {
  course: PublicCourse;
  module: Target;
  userId: string;
  save: OfflineSave | null;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const online = useOnline();
  const [step, setStep] = useState<Step>(
    save ? { kind: "manage", save } : { kind: "measuring" },
  );
  const [videos, setVideos] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const work = useRef<AbortController | null>(null);
  const name = module ? `“${module.title}”` : `“${course.title}”`;
  const managing = step.kind === "manage" || step.kind === "updating";
  const close = () => ref.current?.close();

  useEffect(() => {
    ref.current?.showModal();
    return () => work.current?.abort();
  }, []);

  // Measures what a save would hold, again on Try again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: measured once per try
  useEffect(() => {
    if (save || !online) return;
    const controller = new AbortController();
    work.current = controller;
    setStep({ kind: "measuring" });
    prepareSave(course.slug, module?.id ?? null, { signal: controller.signal })
      .then((prepared) => setStep({ kind: "ready", prepared }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setStep({ kind: "failed", message: problemOf(error) });
      });
    return () => controller.abort();
  }, [attempt, online]);

  async function start(prepared: Prepared) {
    const controller = new AbortController();
    work.current = controller;
    setStep({ kind: "saving", prepared, done: 0, total: 1 });
    try {
      const saved = await storeSave(prepared, {
        videos,
        userId,
        signal: controller.signal,
        onProgress: (done, total) =>
          setStep({ kind: "saving", prepared, done, total }),
      });
      setStep({ kind: "saved", save: saved });
    } catch (error) {
      if (controller.signal.aborted) setStep({ kind: "ready", prepared });
      else setStep({ kind: "failed", message: problemOf(error) });
    }
  }

  async function update(current: OfflineSave) {
    setStep({ kind: "updating", save: current });
    const problem = await updateSave(current);
    if (problem) setStep({ kind: "failed", message: problem });
    else onClose();
  }

  async function remove(current: OfflineSave) {
    await removeSave(current.id).catch(() => undefined);
    onClose();
  }

  return (
    <dialog
      ref={ref}
      className="ol-sheet"
      aria-labelledby="ol-sheet-title"
      // On a phone it opens inside the syllabus sheet: React passes a
      // dialog's close (and Escape) up to the dialogs around it, which
      // would shut the syllabus too.
      onClose={(event) => {
        event.stopPropagation();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === ref.current && step.kind !== "saving") onClose();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        onClose();
      }}
    >
      <div className="ol-sheet-box">
        <div className="ol-sheet-top">
          <h2 id="ol-sheet-title" className="t-h5">
            {managing ? "Saved on this phone" : `Save ${name} for offline`}
          </h2>
          <button
            type="button"
            className="ol-icon-btn"
            aria-label="Close"
            onClick={close}
          >
            <X aria-hidden="true" />
          </button>
        </div>
        {!online && step.kind !== "manage" ? (
          <p className="t-body ol-muted">
            You're offline. Save this when you're back online.
          </p>
        ) : step.kind === "measuring" ? (
          <p className="t-body ol-muted" role="status" aria-busy="true">
            Working out the size…
          </p>
        ) : step.kind === "ready" ? (
          <Ready
            prepared={step.prepared}
            videos={videos}
            onVideos={setVideos}
            onSave={() => void start(step.prepared)}
            onCancel={close}
          />
        ) : step.kind === "saving" ? (
          <div className="ol-sheet-body">
            <p className="t-body" role="status">
              Saving {Math.min(step.done, step.total)} of {step.total} files
            </p>
            <progress
              className="ol-progress"
              max={step.total}
              value={step.done}
              aria-label="Saving"
            />
            <div className="ol-actions">
              <button
                type="button"
                className="site-btn"
                data-variant="outline-dark"
                onClick={() => work.current?.abort()}
              >
                Cancel
              </button>
            </div>
          </div>
        ) : step.kind === "saved" ? (
          <div className="ol-sheet-body">
            <p className="ol-done t-body" role="status">
              <CircleCheck aria-hidden="true" />
              <span>
                Saved: {lessonCount(step.save.lessons.length)},{" "}
                {formatBytes(step.save.bytes)}. They open on this phone with no
                connection, and your progress is sent when you're back online.
              </span>
            </p>
            <div className="ol-actions">
              <button type="button" className="site-btn" onClick={close}>
                Done
              </button>
              {everything}
            </div>
          </div>
        ) : managing ? (
          <div className="ol-sheet-body">
            <p className="t-body">
              {step.save.module ? `“${step.save.module.title}”` : "The course"}:{" "}
              {lessonCount(step.save.lessons.length)},{" "}
              {formatBytes(step.save.bytes)}, saved{" "}
              {dayLabel(step.save.savedAt)}.
            </p>
            {!online && (
              <p className="t-sm ol-muted">
                You're offline: Update works once you're back online.
              </p>
            )}
            <div className="ol-actions">
              <button
                type="button"
                className="site-btn"
                disabled={!online || step.kind === "updating"}
                onClick={() => void update(step.save)}
              >
                {step.kind === "updating" ? "Updating…" : "Update"}
              </button>
              <button
                type="button"
                className="site-btn"
                data-variant="outline-dark"
                disabled={step.kind === "updating"}
                onClick={() => void remove(step.save)}
              >
                Remove
              </button>
              {everything}
            </div>
          </div>
        ) : (
          <div className="ol-sheet-body">
            <p className="t-body ol-problem" role="alert">
              {step.message}
            </p>
            <div className="ol-actions">
              <button
                type="button"
                className="site-btn"
                onClick={() => setAttempt((count) => count + 1)}
              >
                Try again
              </button>
              <button
                type="button"
                className="site-btn"
                data-variant="outline-dark"
                onClick={close}
              >
                Close
              </button>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}

function Ready({
  prepared,
  videos,
  onVideos,
  onSave,
  onCancel,
}: {
  prepared: Prepared;
  videos: boolean;
  onVideos: (on: boolean) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const bytes = bytesOf(prepared, videos);
  const { videoBytes } = prepared;
  const lessons = prepared.pages.length - 1;
  const tooBig =
    prepared.free !== null && bytes > prepared.free * offlineSpaceShare;
  const later = prepared.plan.timed.length;
  const sealed = prepared.sealed.length;
  const { elsewhere } = prepared;
  const notes = [
    later > 0 &&
      `${lessonCount(later)} ${plural(later, "opens later, so it isn't saved yet. Update this save once it opens.", "open later, so they aren't saved yet. Update this save once they open.")}`,
    sealed > 0 &&
      `${lessonCount(sealed)} ${plural(sealed, "isn't open to you, so it isn't saved.", "aren't open to you, so they aren't saved.")}`,
    elsewhere > 0 &&
      `${elsewhere} ${plural(elsewhere, "video plays from YouTube, Vimeo or Loom and needs", "videos play from YouTube, Vimeo or Loom and need")} a connection.`,
    videos &&
      prepared.videos.some((one) => !one.kept) &&
      `Videos are saved up to ${formatBytes(offlineVideoCap)} in all; the rest need a connection.`,
  ].filter((note): note is string => Boolean(note));
  const noteList = notes.length > 0 && (
    <ul className="ol-notes t-sm">
      {notes.map((note) => (
        <li key={note}>{note}</li>
      ))}
    </ul>
  );
  if (lessons === 0)
    return (
      <div className="ol-sheet-body">
        <p className="t-body">
          No lessons here are open to you yet, so there's nothing to save.
        </p>
        {noteList}
      </div>
    );
  return (
    <div className="ol-sheet-body">
      <p className="ol-size">
        <span className="t-h4">{lessonCount(lessons)}</span>
        <span className="t-body ol-muted">about {formatBytes(bytes)}</span>
      </p>
      {prepared.videos.length > 0 && (
        <label className="ol-check t-body">
          <input
            type="checkbox"
            checked={videos}
            onChange={(event) => onVideos(event.target.checked)}
          />
          <span>
            Include videos
            <span className="ol-muted">
              {" "}
              ({prepared.videos.length}, {formatBytes(videoBytes)})
            </span>
          </span>
        </label>
      )}
      {videos && videoBytes >= offlineVideoWarning && (
        <p className="t-sm ol-warn">That's a lot of data. Save on Wi-Fi.</p>
      )}
      {noteList}
      {prepared.free !== null && (
        <p className={`t-sm ${tooBig ? "ol-problem" : "ol-muted"}`}>
          {tooBig
            ? `There isn't enough space on this phone: ${formatBytes(prepared.free)} free. Free some up, or save one module at a time.`
            : `${formatBytes(prepared.free)} free on this phone.`}
        </p>
      )}
      <div className="ol-actions">
        <button
          type="button"
          className="site-btn"
          disabled={tooBig}
          onClick={onSave}
        >
          Save
        </button>
        <button
          type="button"
          className="site-btn"
          data-variant="outline-dark"
          onClick={onCancel}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
