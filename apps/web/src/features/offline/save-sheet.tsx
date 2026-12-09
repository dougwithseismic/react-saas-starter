/*
 * "Save for offline" in the player's syllabus (PRD 137): a button for the
 * whole course under its title, and one per module. It opens a sheet that
 * measures first (how many lessons, about how big, what's left out and
 * why, the space left), saves with progress and Cancel, and for something
 * saved already offers Update and Remove.
 */
import {
  offlineSpaceShare,
  offlineVideoCap,
  offlineVideoWarning,
  type PublicCourse,
} from "@repo/contracts";
import { Link } from "@tanstack/react-router";
import { CircleCheck, Download, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ApiError } from "../../lib/auth-client";
import {
  bytesOf,
  OfflineSaveError,
  type Prepared,
  prepareSave,
  refreshSave,
  storeSave,
} from "./save";
import { dayLabel, sizeLabel, useOffline, useOnline } from "./state";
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

const lessonsWord = (count: number) =>
  `${count} ${count === 1 ? "lesson" : "lessons"}`;

function problemOf(error: unknown) {
  if (error instanceof OfflineSaveError) return error.message;
  if (error instanceof ApiError) {
    if (error.status === 401) return "Sign in again to save this.";
    if (error.status === 403) return "This course isn't open to your account.";
    if (error.status === 404) return "This course isn't available any more.";
  }
  if (error instanceof DOMException && error.name === "QuotaExceededError")
    return "There isn't enough space on this phone. Free some up, or save one module at a time.";
  return "It couldn't be saved. Check your connection and try again.";
}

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
    try {
      const result = await refreshSave(current, { force: true });
      if (result === "removed")
        setStep({
          kind: "failed",
          message:
            "This course isn't open to your account any more, so it was removed from this phone.",
        });
      else onClose();
    } catch (error) {
      setStep({ kind: "failed", message: problemOf(error) });
    }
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
      onClose={onClose}
      onClick={(event) => {
        if (event.target === ref.current && step.kind !== "saving") onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <div className="ol-sheet-box">
        <div className="ol-sheet-top">
          <h2 id="ol-sheet-title" className="t-h5">
            {step.kind === "manage" || step.kind === "updating"
              ? "Saved on this phone"
              : `Save ${name} for offline`}
          </h2>
          <button
            type="button"
            className="ol-icon-btn"
            aria-label="Close"
            onClick={() => ref.current?.close()}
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
            onCancel={() => ref.current?.close()}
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
                Saved: {lessonsWord(step.save.lessons.length)},{" "}
                {sizeLabel(step.save.bytes)}. They open on this phone with no
                connection, and your progress is sent when you're back online.
              </span>
            </p>
            <div className="ol-actions">
              <button
                type="button"
                className="site-btn"
                onClick={() => ref.current?.close()}
              >
                Done
              </button>
              <Link to="/account/offline" className="ol-link">
                Everything saved on this phone
              </Link>
            </div>
          </div>
        ) : step.kind === "manage" || step.kind === "updating" ? (
          <div className="ol-sheet-body">
            <p className="t-body">
              {step.save.module ? `“${step.save.module.title}”` : "The course"}:{" "}
              {lessonsWord(step.save.lessons.length)},{" "}
              {sizeLabel(step.save.bytes)}, saved {dayLabel(step.save.savedAt)}.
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
              <Link to="/account/offline" className="ol-link">
                Everything saved on this phone
              </Link>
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
                onClick={() => ref.current?.close()}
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
  const kept = prepared.videos.filter((one) => one.kept);
  const videoBytes = kept.reduce((total, one) => total + one.bytes, 0);
  const lessons = prepared.pages.length - 1;
  const tooBig =
    prepared.free !== null && bytes > prepared.free * offlineSpaceShare;
  const later = prepared.plan.timed.length;
  const notes = [
    later > 0 &&
      `${lessonsWord(later)} ${later === 1 ? "opens" : "open"} later, so ${later === 1 ? "it isn't" : "they aren't"} saved yet. Update this save once ${later === 1 ? "it opens" : "they open"}.`,
    prepared.sealed.length > 0 &&
      `${lessonsWord(prepared.sealed.length)} ${prepared.sealed.length === 1 ? "isn't" : "aren't"} open to you, so ${prepared.sealed.length === 1 ? "it isn't" : "they aren't"} saved.`,
    prepared.elsewhere > 0 &&
      `${prepared.elsewhere} ${prepared.elsewhere === 1 ? "video plays" : "videos play"} from YouTube, Vimeo or Loom and ${prepared.elsewhere === 1 ? "needs" : "need"} a connection.`,
    videos &&
      kept.length < prepared.videos.length &&
      `Videos are saved up to ${sizeLabel(offlineVideoCap)} in all; the rest need a connection.`,
  ].filter((note): note is string => Boolean(note));
  if (lessons === 0)
    return (
      <div className="ol-sheet-body">
        <p className="t-body">
          No lessons here are open to you yet, so there's nothing to save.
        </p>
        {notes.length > 0 && (
          <ul className="ol-notes t-sm">
            {notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}
      </div>
    );
  return (
    <div className="ol-sheet-body">
      <p className="ol-size">
        <span className="t-h4">{lessonsWord(lessons)}</span>
        <span className="t-body ol-muted">about {sizeLabel(bytes)}</span>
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
              ({prepared.videos.length}, {sizeLabel(videoBytes)})
            </span>
          </span>
        </label>
      )}
      {videos && videoBytes >= offlineVideoWarning && (
        <p className="t-sm ol-warn">That's a lot of data. Save on Wi-Fi.</p>
      )}
      {notes.length > 0 && (
        <ul className="ol-notes t-sm">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
      {prepared.free !== null && (
        <p className={`t-sm ${tooBig ? "ol-problem" : "ol-muted"}`}>
          {tooBig
            ? `There isn't enough space on this phone: ${sizeLabel(prepared.free)} free. Free some up, or save one module at a time.`
            : `${sizeLabel(prepared.free)} free on this phone.`}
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
