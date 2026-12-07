/*
 * A lesson's controls (PRD 128), under its video: back and forward 15
 * seconds, play and pause, the time, the speed (0.75–2×, kept for the next
 * lesson), Listen for a library video, and the lesson's chapters. Keys: J
 * and L skip, K plays and pauses, < and > change the speed.
 *
 * Listen plays the video's own files in an <audio>, which keeps going with
 * the screen off; with Media Session the lock screen shows the lesson and
 * its course, and its buttons skip 15 seconds or a chapter. A YouTube or
 * Vimeo video gets the same controls, through their player, but neither
 * plays as audio nor reaches the lock screen.
 *
 * The chapters are links (`?t=135`) in the first HTML. Pressed before the
 * video started, a chapter or skip starts it there; the lesson player
 * (player.tsx) takes the second from `start` on the first play.
 */
import { type CourseWords, chapterAt, lessonSpeeds } from "@repo/contracts";
import {
  ChevronDown,
  Headphones,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
} from "lucide-react";
import {
  createContext,
  type MouseEvent,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { useUiStore } from "../../stores/ui-store";
import {
  begun,
  type LessonDeckProps,
  type LessonMediaLike,
} from "../site/kit/lesson-media";
import { clock } from "./offer";

const skip = 15;

/** What the player tells the controls: the lesson, its words, its chapters. */
export type DeckLesson = {
  title: string;
  course: string;
  chapters: { at: number; title: string }[];
  words: CourseWords;
  /** The second the next first play starts at (lesson-media's `start`). */
  start: { current: number | null };
};

export const DeckLessonContext = createContext<DeckLesson | null>(null);

/** Whether a key press is someone typing, not a command for the video. */
function typing(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    !!target.closest("input, textarea, select, [role=dialog]")
  );
}

export function LessonDeck({ media, start, file }: LessonDeckProps) {
  const lesson = useContext(DeckLessonContext);
  const speed = useUiStore((state) => state.lessonSpeed);
  const setSpeed = useUiStore((state) => state.setLessonSpeed);
  const [sound, setSound] = useState<HTMLAudioElement | null>(null);
  const [listening, setListening] = useState(false);
  const [time, setTime] = useState(0);
  const [length, setLength] = useState(Number.NaN);
  const [paused, setPaused] = useState(true);
  const [rate, setRate] = useState(1);
  // What the controls drive: the video, or its audio while listening. Read
  // in the same render as the press, so the lock screen never drives the
  // one that stopped.
  const active: LessonMediaLike | null = listening ? sound : media;

  // The speed this browser keeps, on whatever plays.
  useEffect(() => {
    if (!active) return;
    if (active instanceof HTMLMediaElement) active.defaultPlaybackRate = speed;
    active.playbackRate = speed;
  }, [active, speed]);

  // What shows follows what plays, however it was driven.
  useEffect(() => {
    if (!active) return;
    const read = () => {
      setTime(active.currentTime);
      setLength(active.duration);
      setPaused(active.paused);
      setRate(active.playbackRate);
    };
    read();
    const kinds = [
      "timeupdate",
      "durationchange",
      "loadedmetadata",
      "play",
      "pause",
      "ended",
      "ratechange",
      "seeked",
    ];
    for (const kind of kinds) active.addEventListener(kind, read);
    return () => {
      for (const kind of kinds) active.removeEventListener(kind, read);
    };
  }, [active]);

  const chapters = lesson?.chapters ?? [];
  const current = chapterAt(chapters, time);

  const play = (target: LessonMediaLike) => {
    // A library video's press puts its files in first.
    if (target === media && start && !begun(target)) start();
    else void target.play().catch(() => {});
  };
  const seekTo = (seconds: number) => {
    if (!active) {
      if (lesson) lesson.start.current = seconds;
      return;
    }
    const top = Number.isFinite(active.duration) ? active.duration : seconds;
    const to = Math.max(0, Math.min(seconds, top));
    if (begun(active)) active.currentTime = to;
    else {
      if (lesson) lesson.start.current = to;
      play(active);
    }
  };
  const toggle = () => {
    if (!active) return;
    if (active.paused) play(active);
    else active.pause();
  };
  const by = (seconds: number) => seekTo((active?.currentTime ?? 0) + seconds);
  const step = (by: number) => {
    // From the speed it plays at now: `rate` waits for the next render.
    const now = active?.playbackRate ?? rate;
    const at = lessonSpeeds.findIndex((one) => one >= now - 0.001);
    const next = lessonSpeeds[Math.max(0, at) + by];
    if (next !== undefined) setSpeed(next);
  };

  // Listen: the same lesson, from the same second, as audio. Played inside
  // the press, as phones only allow it there.
  const listen = () => {
    if (!sound || !media) return;
    const [from, to] = listening ? [sound, media] : [media, sound];
    const going = !from.paused;
    if (begun(from)) {
      if (begun(to)) to.currentTime = from.currentTime;
      else if (lesson) lesson.start.current = from.currentTime;
    }
    from.pause();
    // At this browser's speed from its first second.
    if (to instanceof HTMLMediaElement) to.defaultPlaybackRate = speed;
    to.playbackRate = speed;
    setListening(!listening);
    if (going || !listening) play(to);
  };

  // The lock screen and the headset's buttons, for what plays here.
  // What the lock screen and the keys run: this render's.
  const latest = useRef({ play, seekTo, chapters, current, toggle, by, step });
  latest.current = { play, seekTo, chapters, current, toggle, by, step };
  const poster = file?.poster;
  useEffect(() => {
    if (!(active instanceof HTMLMediaElement) || !lesson) return;
    if (typeof navigator === "undefined" || !("mediaSession" in navigator))
      return;
    const session = navigator.mediaSession;
    const handle = (
      action: MediaSessionAction,
      run: MediaSessionActionHandler | null,
    ) => {
      try {
        session.setActionHandler(action, run);
      } catch {
        // This browser doesn't know the action.
      }
    };
    const position = () => {
      if (!Number.isFinite(active.duration) || active.duration <= 0) return;
      try {
        session.setPositionState({
          duration: active.duration,
          position: Math.min(active.currentTime, active.duration),
          playbackRate: active.playbackRate || 1,
        });
      } catch {
        // A position the browser refuses: it guesses instead.
      }
    };
    const claim = () => {
      session.metadata = new MediaMetadata({
        title: lesson.title,
        artist: lesson.course,
        artwork: poster ? [{ src: new URL(poster, location.href).href }] : [],
      });
      session.playbackState = active.paused ? "paused" : "playing";
      handle("play", () => latest.current.play(active));
      handle("pause", () => active.pause());
      handle("seekbackward", (details) =>
        latest.current.seekTo(
          active.currentTime - (details.seekOffset ?? skip),
        ),
      );
      handle("seekforward", (details) =>
        latest.current.seekTo(
          active.currentTime + (details.seekOffset ?? skip),
        ),
      );
      handle("seekto", (details) => {
        if (details.seekTime !== undefined)
          latest.current.seekTo(details.seekTime);
      });
      const { chapters: marks } = latest.current;
      handle(
        "previoustrack",
        marks.length
          ? () => {
              const { chapters: list, current: at } = latest.current;
              // Back to this chapter's start, or the one before near it.
              const here = list[at];
              const back =
                here && active.currentTime - here.at > 3 ? at : at - 1;
              latest.current.seekTo(list[Math.max(0, back)]?.at ?? 0);
            }
          : null,
      );
      handle(
        "nexttrack",
        marks.length
          ? () => {
              const { chapters: list, current: at } = latest.current;
              const next = list[at + 1];
              if (next) latest.current.seekTo(next.at);
            }
          : null,
      );
      position();
    };
    const state = () => {
      session.playbackState = active.paused ? "paused" : "playing";
      position();
    };
    active.addEventListener("play", claim);
    active.addEventListener("pause", state);
    active.addEventListener("ratechange", position);
    active.addEventListener("seeked", position);
    active.addEventListener("durationchange", position);
    if (!active.paused) claim();
    return () => {
      active.removeEventListener("play", claim);
      active.removeEventListener("pause", state);
      active.removeEventListener("ratechange", position);
      active.removeEventListener("seeked", position);
      active.removeEventListener("durationchange", position);
      for (const action of [
        "play",
        "pause",
        "seekbackward",
        "seekforward",
        "seekto",
        "previoustrack",
        "nexttrack",
      ] as MediaSessionAction[])
        handle(action, null);
      session.metadata = null;
      session.playbackState = "none";
    };
  }, [active, lesson, poster]);

  // Keys, anywhere on the lesson but a field.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.defaultPrevented || typing(event.target)) return;
      const { toggle, by, step } = latest.current;
      const key = event.key;
      if (key === "k" || key === "K") toggle();
      else if (key === "j" || key === "J") by(-skip);
      else if (key === "l" || key === "L") by(skip);
      else if (key === "<") step(-1);
      else if (key === ">") step(1);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!lesson) return null;
  const { words } = lesson;
  const choices: readonly number[] = lessonSpeeds.includes(
    rate as (typeof lessonSpeeds)[number],
  )
    ? lessonSpeeds
    : [...lessonSpeeds, rate].sort((a, b) => a - b);
  const jump = (event: MouseEvent<HTMLAnchorElement>, at: number) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0)
      return;
    event.preventDefault();
    seekTo(at);
  };

  return (
    <div className="co-deck" data-listening={listening || undefined}>
      <fieldset className="co-deck-bar">
        <legend className="co-sr">{words.lessonControls}</legend>
        <div className="co-deck-group co-deck-transport">
          <button
            type="button"
            className="co-deck-btn"
            aria-label={words.back15}
            aria-keyshortcuts="J"
            title={`${words.back15} (J)`}
            onClick={() => by(-skip)}
          >
            <RotateCcw aria-hidden="true" />
            <span className="co-deck-skip" aria-hidden="true">
              {skip}
            </span>
          </button>
          <button
            type="button"
            className="co-deck-btn co-deck-play"
            aria-label={paused ? words.play : words.pause}
            aria-keyshortcuts="K"
            title={`${paused ? words.play : words.pause} (K)`}
            onClick={toggle}
          >
            {paused ? (
              <Play aria-hidden="true" />
            ) : (
              <Pause aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            className="co-deck-btn"
            aria-label={words.forward15}
            aria-keyshortcuts="L"
            title={`${words.forward15} (L)`}
            onClick={() => by(skip)}
          >
            <RotateCw aria-hidden="true" />
            <span className="co-deck-skip" aria-hidden="true">
              {skip}
            </span>
          </button>
          <span className="co-deck-time">
            {clock(time)}
            {Number.isFinite(length) && length > 0 ? ` / ${clock(length)}` : ""}
          </span>
        </div>
        <div className="co-deck-group">
          <label className="co-deck-speed" title={`${words.speed} (< >)`}>
            <span className="co-sr">{words.speed}</span>
            <select
              value={String(rate)}
              aria-keyshortcuts="Shift+Comma Shift+Period"
              onChange={(event) => setSpeed(Number(event.target.value))}
            >
              {choices.map((one) => (
                <option key={one} value={String(one)}>
                  {one}×
                </option>
              ))}
            </select>
            <ChevronDown aria-hidden="true" />
          </label>
          {file && (
            <button
              type="button"
              className="co-deck-btn co-deck-listen"
              aria-pressed={listening}
              onClick={listen}
            >
              <Headphones aria-hidden="true" />
              <span>{words.listen}</span>
            </button>
          )}
        </div>
      </fieldset>
      {listening && (
        <p className="co-deck-note t-sm co-muted" role="status">
          {words.listening}
        </p>
      )}
      {file && (
        // biome-ignore lint/a11y/useMediaCaption: the video above has the captions; this is its sound alone.
        <audio ref={setSound} preload="none" hidden>
          {file.sources.map((source) => (
            <source key={source.src} src={source.src} type={source.type} />
          ))}
        </audio>
      )}
      {chapters.length > 0 && (
        <nav className="co-chapters" aria-label={words.chapters}>
          <p className="t-sm co-chapters-title">{words.chapters}</p>
          <ol>
            {chapters.map((chapter, index) => (
              <li key={chapter.at}>
                <a
                  href={`?t=${chapter.at}`}
                  className="co-chapter"
                  aria-current={index === current ? "true" : undefined}
                  onClick={(event) => jump(event, chapter.at)}
                >
                  <span className="co-chapter-at">{clock(chapter.at)}</span>{" "}
                  <span className="co-chapter-title">{chapter.title}</span>
                </a>
              </li>
            ))}
          </ol>
        </nav>
      )}
    </div>
  );
}
