/*
 * A video's companions in Media → its details (PRD 89): the poster shown
 * before it plays (a frame of it, or any image), its WebVTT captions, and
 * the same video in the other format (a WebM beside an MP4). Each is a
 * library file of its own, kept with the video, so every page and doc that
 * plays it gets them. The Video block's inspector shows the poster and
 * captions rows too (site/kit/video-field.tsx).
 */
import {
  type MediaAsset,
  type MediaKind,
  type MediaLinked,
  type MediaUpdate,
  type MediaVideoLink,
  mediaAcceptFor,
} from "@repo/contracts";
import { Button, cn, PanelSection, toast } from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Camera, Captions, Film, Images, Upload, X } from "lucide-react";
import { type RefObject, useState } from "react";
import { MediaPicker } from "./picker";
import { currentFile, linkToVideo, makePoster } from "./poster";
import { FileButton } from "./tiles";
import { uploadMedia } from "./upload";

const rows: {
  link: MediaVideoLink;
  label: string;
  kind: MediaKind;
  none: string;
  hint: string;
  /** Where there's no preview to pause (the Video block's inspector). */
  posterHint?: string;
}[] = [
  {
    link: "poster",
    label: "Poster",
    kind: "image",
    none: "No poster: it shows as a dark card until it plays.",
    hint: "Shown before it plays. Pause the preview on a frame and use it, or choose an image.",
    posterHint:
      "Shown before it plays, wherever the video is. Made from a frame a second in, or choose an image.",
  },
  {
    link: "captions",
    label: "Captions",
    kind: "captions",
    none: "No captions.",
    hint: "A WebVTT (.vtt) file, shown over the video.",
  },
  {
    link: "alternate",
    label: "Other format",
    kind: "video",
    none: "None.",
    hint: "The same video as WebM (or MP4): browsers play the smaller one they can.",
  },
];

function Companion({ file, icon }: { file: MediaLinked; icon: typeof Film }) {
  const Icon = icon;
  return (
    <Link
      to="/admin/media"
      search={(prev) => ({ ...prev, selected: file.id })}
      className="flex min-w-0 items-center gap-2 rounded-(--fr-radius) py-1 hover:text-foreground"
    >
      {file.kind === "image" ? (
        <img
          src={file.thumb}
          alt=""
          className="h-7 w-12 shrink-0 rounded-sm bg-black object-contain"
        />
      ) : (
        <span className="grid h-7 w-12 shrink-0 place-items-center rounded-sm bg-(--fr-input)">
          <Icon className="size-3.5" aria-hidden />
        </span>
      )}
      <span className="truncate">{file.filename}</span>
    </Link>
  );
}

type CompanionProps = {
  asset: MediaAsset;
  /**
   * A preview of the video, whose current frame "Use this frame" takes.
   * Without one, "Make one" takes a frame a second in.
   */
  preview?: RefObject<HTMLVideoElement | null>;
  readOnly?: boolean;
  storageReady?: boolean;
  onSaved: (asset: MediaAsset) => void;
};

/** The details' section. */
export function VideoCompanions(props: CompanionProps) {
  return (
    <PanelSection title="Plays with">
      <CompanionRows {...props} />
    </PanelSection>
  );
}

/** The rows, each to see, choose, upload or remove one companion. */
export function CompanionRows({
  asset,
  preview,
  readOnly = false,
  storageReady = true,
  onSaved,
  only,
  rowClassName = "px-2.5 pb-2.5",
}: CompanionProps & {
  /** These rows alone, as in the Video block's inspector. */
  only?: MediaVideoLink[];
  rowClassName?: string;
}) {
  const [picking, setPicking] = useState<MediaVideoLink | null>(null);
  const link = useMutation({
    mutationFn: (change: MediaUpdate) => linkToVideo(asset.id, change),
    onSuccess: onSaved,
    onError: (error) => toast.error(error.message),
  });
  // An uploaded file, then linked: the upload's errors say what was wrong.
  const upload = useMutation({
    mutationFn: async ({
      link,
      file,
    }: {
      link: MediaVideoLink;
      file: File;
    }) => {
      const uploaded = await uploadMedia(file, {
        folder: asset.folder || undefined,
      });
      return linkToVideo(asset.id, { [link]: uploaded.id });
    },
    onSuccess: onSaved,
    onError: (error) => toast.error(error.message),
  });
  const frame = useMutation({
    mutationFn: async () => {
      const at = preview?.current?.currentTime;
      const saved = await makePoster(asset, currentFile(asset), { at });
      if (!saved)
        throw new Error(
          "This browser can't read frames from this video. Choose an image instead.",
        );
      return saved;
    },
    onSuccess: (saved) => {
      onSaved(saved);
      toast.success("Poster set from this frame");
    },
    onError: (error) => toast.error(error.message),
  });
  const video = asset.video;
  if (!video) return null;
  const busy = link.isPending || upload.isPending || frame.isPending;
  const icons = { poster: Images, captions: Captions, alternate: Film };
  return (
    <>
      {rows
        .filter((row) => !only || only.includes(row.link))
        .map((row) => {
          const file = video[row.link];
          // The other format is the type this video isn't.
          const accept =
            row.link === "alternate"
              ? asset.mime === "video/webm"
                ? "video/mp4"
                : "video/webm"
              : mediaAcceptFor(row.kind);
          return (
            <div key={row.link} className={cn("grid gap-1", rowClassName)}>
              <span className="text-label">{row.label}</span>
              {file ? (
                <Companion file={file} icon={icons[row.link]} />
              ) : (
                <span className="text-[11px] text-muted-foreground">
                  {row.none}
                </span>
              )}
              {!readOnly && (
                <div className="flex flex-wrap gap-1">
                  {row.link === "poster" && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      loading={frame.isPending}
                      onClick={() => frame.mutate()}
                    >
                      <Camera />
                      {preview
                        ? "Use this frame"
                        : file
                          ? "New from video"
                          : "Make from video"}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    aria-label={`Choose the ${row.label.toLowerCase()} from the library`}
                    onClick={() => setPicking(row.link)}
                  >
                    <Images />
                    Choose
                  </Button>
                  {storageReady && (
                    <FileButton
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      loading={
                        upload.isPending && upload.variables?.link === row.link
                      }
                      accept={accept}
                      inputLabel={`${row.label} file`}
                      aria-label={`Upload the ${row.label.toLowerCase()}`}
                      onFiles={([chosen]) =>
                        chosen &&
                        upload.mutate({ link: row.link, file: chosen })
                      }
                    >
                      <Upload />
                      Upload
                    </FileButton>
                  )}
                  {file && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      aria-label={`Take the ${row.label.toLowerCase()} off this video`}
                      onClick={() => link.mutate({ [row.link]: null })}
                    >
                      <X />
                      Remove
                    </Button>
                  )}
                </div>
              )}
              <p className="text-[11px] text-muted-foreground">
                {preview || row.link !== "poster" ? row.hint : row.posterHint}
              </p>
            </div>
          );
        })}
      <MediaPicker
        open={picking !== null}
        onOpenChange={(open) => !open && setPicking(null)}
        kind={rows.find((row) => row.link === picking)?.kind ?? "image"}
        onPick={(chosen) => picking && link.mutate({ [picking]: chosen.id })}
      />
    </>
  );
}
