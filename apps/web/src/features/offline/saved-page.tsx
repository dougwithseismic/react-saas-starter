/*
 * /account/offline (PRD 137): what's saved on this phone, each with its
 * size and date, to open, update or remove. It works with no connection
 * and no session (the service worker opens it when a page isn't saved),
 * so it reads only the device; Update asks the server.
 */
import "../site/kit/site.css";
import "../audience/audience.css";
import "./offline.css";
import { CloudDownload } from "lucide-react";
import { useState } from "react";
import { ApiError } from "../../lib/auth-client";
import { Mark, Shell, Text, Title } from "../audience/landing-kit";
import { waitingLabel } from "./queue";
import { OfflineSaveError, refreshSave } from "./save";
import { dayLabel, sizeLabel, useOffline, useOnline } from "./state";
import { type OfflineSave, removeSave, supported } from "./store";

function problemOf(error: unknown) {
  if (error instanceof OfflineSaveError) return error.message;
  if (error instanceof ApiError && error.status === 401)
    return "Sign in again to update it.";
  return "It couldn't be updated. Try again.";
}

function Saved({ save, online }: { save: OfflineSave; online: boolean }) {
  const [busy, setBusy] = useState<"update" | "remove" | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const first = save.lessons[0];
  const title = save.module
    ? `${save.module.title} · ${save.course.title}`
    : save.course.title;
  async function update() {
    setBusy("update");
    setSaid(null);
    try {
      const result = await refreshSave(save, { force: true });
      if (result === "removed")
        setSaid(
          "It isn't open to your account any more, so it was removed from this phone.",
        );
    } catch (error) {
      setSaid(problemOf(error));
    } finally {
      setBusy(null);
    }
  }
  return (
    <li className="ol-item">
      <div className="ol-item-head">
        <h2 className="t-h6">{title}</h2>
        <p className="t-sm ol-muted">
          {save.lessons.length}{" "}
          {save.lessons.length === 1 ? "lesson" : "lessons"} ·{" "}
          {sizeLabel(save.bytes)} · saved {dayLabel(save.savedAt)}
          {save.videos ? " · with videos" : ""}
        </p>
      </div>
      <div className="ol-actions">
        {first && (
          <a href={first.path} className="site-btn">
            Open
          </a>
        )}
        <button
          type="button"
          className="site-btn"
          data-variant="outline-dark"
          disabled={!online || busy !== null}
          onClick={() => void update()}
        >
          {busy === "update" ? "Updating…" : "Update"}
        </button>
        <button
          type="button"
          className="site-btn"
          data-variant="outline-dark"
          disabled={busy !== null}
          onClick={() => {
            setBusy("remove");
            void removeSave(save.id).finally(() => setBusy(null));
          }}
        >
          Remove
        </button>
      </div>
      {said && (
        <p className="t-sm ol-problem" role="alert">
          {said}
        </p>
      )}
    </li>
  );
}

export default function SavedPage() {
  const { saves, queue, ready } = useOffline();
  const online = useOnline();
  const sorted = [...saves].sort((a, b) => b.savedAt - a.savedAt);
  const total = saves.reduce((sum, save) => sum + save.bytes, 0);
  return (
    <Shell live={false}>
      <Mark icon={<CloudDownload size={18} />} fill="var(--mint)" />
      <Title>Saved on this phone</Title>
      <Text>
        Lessons you save open here with no connection. What you do in them
        offline is sent when you're back online.
      </Text>
      {!online && (
        <p className="t-sm ol-muted" role="status">
          You're offline. Saved lessons still open.
        </p>
      )}
      {queue.length > 0 && (
        <p className="t-sm" role="status">
          {waitingLabel(queue.length)}
          {online ? "" : ": they're sent when you're back online."}
        </p>
      )}
      {!supported() ? (
        <Text>This browser can't save lessons for offline.</Text>
      ) : !ready ? null : sorted.length === 0 ? (
        <Text>
          Nothing saved yet. Open a course you're enrolled in and choose Save
          for offline in its syllabus.
        </Text>
      ) : (
        <>
          <ul className="ol-list">
            {sorted.map((save) => (
              <Saved key={save.id} save={save} online={online} />
            ))}
          </ul>
          <p className="t-sm ol-muted">{sizeLabel(total)} in all.</p>
        </>
      )}
    </Shell>
  );
}
