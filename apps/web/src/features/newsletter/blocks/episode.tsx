/*
 * A podcast episode on its post's page (PRD 122, part A): the player (play,
 * back 15 seconds, on 30, seek, speed), what the episode is (its number,
 * season, length), and "Listen in your podcast app": the show's public
 * feed, and for a signed-in member their private feed, which carries the
 * paid episodes their plan opens. A paid episode the reader can't open
 * shows the player locked; the paywall under the break says what opens it.
 */
import {
  episodeLength,
  episodeTypeLabels,
  playerTime,
  podcastAppLinks,
  podcastPrivateFeedSchema,
  podcastPublicSchema,
  type SiteEpisode,
} from "@repo/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Check,
  Copy,
  Lock,
  Pause,
  Play,
  Podcast,
  RotateCcw,
  RotateCw,
} from "lucide-react";
import { useId, useRef, useState } from "react";
import { analytics } from "../../../lib/analytics";
import { api, post, problemOf } from "../../../lib/api";
import { sessionOptions } from "../../auth/queries";
import { signInHref } from "../../site/paywall/actions";
import { joined } from "./shared";

const speeds = [1, 1.25, 1.5, 2] as const;

/** "Episode 4 · Season 2 · 45 min · Explicit". */
function facts(episode: SiteEpisode) {
  return [
    episode.type !== "full" && episodeTypeLabels[episode.type],
    episode.number && `Episode ${episode.number}`,
    episode.season && `Season ${episode.season}`,
    episodeLength(episode.duration),
    episode.explicit && "Explicit",
  ].filter(Boolean) as string[];
}

function Player({
  audio,
  title,
  duration,
}: {
  audio: NonNullable<SiteEpisode["audio"]>;
  title: string;
  duration: number;
}) {
  const element = useRef<HTMLAudioElement | null>(null);
  const trackedPlay = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const [length, setLength] = useState(duration);
  const [speed, setSpeed] = useState<(typeof speeds)[number]>(1);
  const [failed, setFailed] = useState(false);
  const changeSpeed = () => {
    const next = speeds[(speeds.indexOf(speed) + 1) % speeds.length] ?? 1;
    setSpeed(next);
    if (element.current) element.current.playbackRate = next;
  };
  const seek = (seconds: number) => {
    const audioElement = element.current;
    if (!audioElement) return;
    audioElement.currentTime = Math.min(Math.max(0, seconds), length);
    setAt(Math.floor(audioElement.currentTime));
  };
  const toggle = () => {
    const audioElement = element.current;
    if (!audioElement) return;
    // A pause while it's still loading interrupts play: that's no failure.
    if (audioElement.paused)
      audioElement.play().catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === "AbortError"))
          setFailed(true);
      });
    else audioElement.pause();
  };
  return (
    <div className="nl-ep-player">
      {/* biome-ignore lint/a11y/useMediaCaption: the episode's notes are the post itself */}
      <audio
        ref={element}
        preload="metadata"
        onPlay={() => {
          setPlaying(true);
          setFailed(false);
          if (!trackedPlay.current) {
            trackedPlay.current = true;
            analytics.track("newsletter_podcast_played", {
              post: title.slice(0, 120),
            });
          }
        }}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        // Whole seconds, so the slider and the time redraw once a second.
        onTimeUpdate={(event) =>
          setAt(Math.floor(event.currentTarget.currentTime))
        }
        onLoadedMetadata={(event) => {
          const seconds = event.currentTarget.duration;
          if (Number.isFinite(seconds) && seconds > 0) setLength(seconds);
          event.currentTarget.playbackRate = speed;
        }}
        onError={() => setFailed(true)}
      >
        <source src={audio.src} type={audio.mime} />
      </audio>
      <button
        type="button"
        className="nl-ep-play"
        aria-label={playing ? `Pause ${title}` : `Play ${title}`}
        onClick={toggle}
      >
        {playing ? (
          <Pause size={22} aria-hidden="true" />
        ) : (
          <Play size={22} aria-hidden="true" />
        )}
      </button>
      <div className="nl-ep-track">
        <input
          type="range"
          className="nl-ep-seek"
          aria-label="Position"
          aria-valuetext={`${playerTime(at)} of ${playerTime(length)}`}
          min={0}
          max={Math.max(1, Math.floor(length))}
          step={1}
          value={at}
          onChange={(event) => seek(Number(event.target.value))}
          style={{
            backgroundSize: `${length ? (at / length) * 100 : 0}% 100%`,
          }}
        />
        <div className="nl-ep-controls">
          <span className="nl-ep-time t-sm">
            {playerTime(at)} / {playerTime(length)}
          </span>
          <button
            type="button"
            className="nl-ep-tool"
            aria-label="Back 15 seconds"
            onClick={() => seek(at - 15)}
          >
            <RotateCcw size={16} aria-hidden="true" />
            15
          </button>
          <button
            type="button"
            className="nl-ep-tool"
            aria-label="Forward 30 seconds"
            onClick={() => seek(at + 30)}
          >
            <RotateCw size={16} aria-hidden="true" />
            30
          </button>
          <button
            type="button"
            className="nl-ep-tool"
            aria-label={`Speed: ${speed} times. Change it`}
            onClick={changeSpeed}
          >
            {speed}×
          </button>
        </div>
        {failed && (
          <p role="alert" className="nl-ep-problem t-sm">
            The episode didn't play. Check your connection and try again.
          </p>
        )}
      </div>
    </div>
  );
}

/** An address to copy, with links that open it in the common apps. */
function FeedAddress({ label, url }: { label: string; url: string }) {
  const id = useId();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      document.getElementById(id)?.focus();
    }
  };
  return (
    <div className="nl-ep-feed">
      <label htmlFor={id} className="t-sm nl-ep-label">
        {label}
      </label>
      <div className="nl-ep-copy">
        <input
          id={id}
          className="nl-ep-input"
          readOnly
          value={url}
          onFocus={(event) => event.target.select()}
        />
        <button
          type="button"
          className="nl-ep-tool"
          onClick={() => void copy()}
        >
          {copied ? (
            <Check size={16} aria-hidden="true" />
          ) : (
            <Copy size={16} aria-hidden="true" />
          )}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <p className="nl-ep-apps t-sm">
        Open in{" "}
        {joined(
          podcastAppLinks(url),
          (link) => (
            <a href={link.href}>{link.app}</a>
          ),
          " or ",
        )}
        , or paste it into any podcast app.
      </p>
    </div>
  );
}

/** The member's own feed: made when asked for, and reset if it's shared. */
function PrivateFeed() {
  const [asking, setAsking] = useState(false);
  const feed = useMutation({
    mutationFn: (reset: boolean) =>
      post("/api/newsletter/podcast/feed", podcastPrivateFeedSchema, { reset }),
  });
  return (
    <div className="nl-ep-private">
      {feed.data ? (
        <>
          <FeedAddress
            key={feed.data.url}
            label="Your private feed"
            url={feed.data.url}
          />
          <p className="t-sm nl-ep-muted">
            It's yours alone: it carries the members' episodes your plan opens,
            for as long as it does. Don't share it.
          </p>
          {asking ? (
            <fieldset className="nl-ep-confirm">
              <legend className="t-sm">
                The old address stops working, and apps subscribed to it stop
                getting episodes.
              </legend>
              <button
                type="button"
                className="nl-ep-tool"
                data-tone="danger"
                disabled={feed.isPending}
                onClick={() => {
                  setAsking(false);
                  feed.mutate(true);
                }}
              >
                Make a new address
              </button>
              <button
                type="button"
                className="nl-ep-tool"
                onClick={() => setAsking(false)}
              >
                Keep it
              </button>
            </fieldset>
          ) : (
            <button
              type="button"
              className="nl-ep-link t-sm"
              onClick={() => setAsking(true)}
            >
              Make a new address
            </button>
          )}
        </>
      ) : (
        <button
          type="button"
          className="site-btn"
          data-variant="outline-dark"
          disabled={feed.isPending}
          onClick={() => feed.mutate(false)}
        >
          Show my private feed
        </button>
      )}
      {feed.isError && (
        <p role="alert" className="nl-ep-problem t-sm">
          {problemOf(feed.error)}
        </p>
      )}
    </div>
  );
}

function ListenPanel({ id, paid }: { id: string; paid: boolean }) {
  const info = useQuery({
    // Under the site's prefix, so an admin's save clears it in this tab.
    queryKey: ["newsletter-site", "podcast"],
    queryFn: ({ signal }) =>
      api("/api/newsletter/podcast", podcastPublicSchema, signal),
    staleTime: 5 * 60_000,
  });
  const session = useQuery(sessionOptions);
  const signedIn = !!session.data?.user;
  const members = paid || !!info.data?.paidEpisodes;
  const follow = [
    { app: "Apple Podcasts", href: info.data?.appleUrl },
    { app: "Spotify", href: info.data?.spotifyUrl },
  ].filter((link): link is { app: string; href: string } => !!link.href);
  return (
    <div id={id} className="nl-ep-panel">
      {info.isError ? (
        <p role="alert" className="nl-ep-problem t-sm">
          {problemOf(info.error)}
        </p>
      ) : !info.data ? (
        <p className="t-sm nl-ep-muted">Loading…</p>
      ) : (
        <>
          {members &&
            (signedIn ? (
              <PrivateFeed />
            ) : (
              <p className="t-sm">
                Members' episodes come in a private feed of your own.{" "}
                <a href={signInHref(window.location.pathname)}>
                  Sign in to get it
                </a>
                .
              </p>
            ))}
          {follow.length > 0 && (
            <p className="nl-ep-apps t-sm">
              Follow on{" "}
              {joined(
                follow,
                (link) => (
                  <a href={link.href} rel="noreferrer" target="_blank">
                    {link.app}
                  </a>
                ),
                " or ",
              )}
              .
            </p>
          )}
          <FeedAddress
            label={members ? "The free episodes' feed" : "The podcast's feed"}
            url={info.data.feedUrl}
          />
        </>
      )}
    </div>
  );
}

export function EpisodeCard({
  episode,
  title,
  editing,
}: {
  episode: SiteEpisode;
  title: string;
  /** In the page editor: the player draws, the feeds aren't fetched. */
  editing?: boolean;
}) {
  const panel = useId();
  const [listening, setListening] = useState(false);
  return (
    <section className="nl-ep" aria-label="Episode">
      {episode.audio ? (
        <Player
          key={episode.audio.src}
          audio={episode.audio}
          title={title}
          duration={episode.duration}
        />
      ) : (
        <div className="nl-ep-player" data-locked="">
          <span className="nl-ep-play" aria-hidden="true">
            <Lock size={20} />
          </span>
          <p className="nl-ep-locked t-sm">
            This episode is for members. What opens it is below.
          </p>
        </div>
      )}
      <div className="nl-ep-foot">
        <p className="nl-ep-facts t-sm">{facts(episode).join(" · ")}</p>
        {!editing && (
          <button
            type="button"
            className="nl-ep-link t-sm"
            aria-expanded={listening}
            aria-controls={panel}
            onClick={() => setListening(!listening)}
          >
            <Podcast size={16} aria-hidden="true" />
            Listen in your podcast app
          </button>
        )}
      </div>
      {listening && !editing && <ListenPanel id={panel} paid={episode.paid} />}
    </section>
  );
}
