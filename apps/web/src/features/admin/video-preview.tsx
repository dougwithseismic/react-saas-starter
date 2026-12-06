/*
 * The video itself in Admin → Analytics → Videos (PRD 132), so its curves
 * can be read against it. A library video plays with the browser's own
 * controls; YouTube and Vimeo show a poster until pressed, then load their
 * player with its own controls and their message API on, so the curves
 * follow the playhead and a click on them plays from there. Nothing here is
 * measured: an admin's plays never count.
 */
import {
  type VideoKey,
  type VideoSource,
  videoEmbedSrc,
  videoKeyHref,
  videoKeyParts,
  videoKeyProviders,
  videoPoster,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { Play } from "lucide-react";
import { useEffect, useState } from "react";
import { mediaManifestOptions } from "../media/queries";
import { EmbedMedia, type LessonMediaLike } from "../site/kit/lesson-media";

type Props = {
  video: VideoKey;
  title: string;
  /** The player, once there is one, for the curves' playhead and seeking. */
  onMedia: (media: LessonMediaLike | null) => void;
};

const frame = "aspect-video w-full overflow-hidden rounded-(--fr-radius)";

export function VideoPreview({ video, title, onMedia }: Props) {
  const { provider, id } = videoKeyParts(video);
  if (provider === "media")
    return <LibraryPreview key={id} id={id} title={title} onMedia={onMedia} />;
  return (
    <EmbedPreview
      key={video}
      source={{ provider, id }}
      href={videoKeyHref(video)}
      title={title}
      onMedia={onMedia}
    />
  );
}

function EmbedPreview({
  source,
  href,
  title,
  onMedia,
}: {
  source: Extract<VideoSource, { provider: "youtube" | "vimeo" }>;
  href: string | null;
  title: string;
  onMedia: Props["onMedia"];
}) {
  // Where the player starts, once pressed (or once the curves ask).
  const [start, setStart] = useState<number | null>(null);
  const { provider } = source;
  // One player per video: the report keys this by the video.
  const [media] = useState(() => new EmbedMedia(provider, setStart));
  useEffect(() => {
    onMedia(media);
    return () => onMedia(null);
  }, [media, onMedia]);
  const poster = videoPoster(source);
  if (start !== null)
    return (
      <iframe
        ref={media.attach}
        className={`${frame} bg-black`}
        src={videoEmbedSrc(source, { api: window.location.origin, start })}
        title={title}
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
      />
    );
  return (
    <div className={`${frame} relative grid place-items-center bg-black`}>
      {poster && (
        <img
          src={poster.src}
          alt=""
          className="absolute inset-0 size-full object-cover opacity-80"
        />
      )}
      <button
        type="button"
        onClick={() => void media.play()}
        className="relative grid size-14 place-items-center rounded-full bg-black/70 text-white transition-colors hover:bg-black/90 focus-visible:outline-2 focus-visible:outline-white"
        aria-label={`Play ${title}`}
      >
        <Play aria-hidden className="size-6 translate-x-px fill-current" />
      </button>
      {href && (
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          className="absolute right-2 bottom-2 rounded bg-black/70 px-2 py-1 text-[11px] text-white hover:bg-black/90"
        >
          Open on {videoKeyProviders[provider]}
        </a>
      )}
    </div>
  );
}

function LibraryPreview({
  id,
  title,
  onMedia,
}: {
  id: string;
  title: string;
  onMedia: Props["onMedia"];
}) {
  // The files the site plays it from, as the server picks them.
  const manifest = useQuery(mediaManifestOptions([id]));
  const player = manifest.data?.[id]?.video;
  if (!player)
    return (
      <div
        className={`${frame} grid place-items-center bg-(--fr-input) text-(--fr-text-muted)`}
      >
        {manifest.isError || manifest.data
          ? "This video isn't in the library any more."
          : null}
      </div>
    );
  return (
    // biome-ignore lint/a11y/useMediaCaption: captions are added when the video has them
    <video
      ref={onMedia}
      className={`${frame} bg-black`}
      controls
      preload="metadata"
      poster={player.poster ?? undefined}
      aria-label={title}
    >
      {player.sources.map((file) => (
        <source key={file.src} src={file.src} type={file.type} />
      ))}
      {player.captions && (
        <track kind="captions" src={player.captions} label="Captions" />
      )}
    </video>
  );
}
