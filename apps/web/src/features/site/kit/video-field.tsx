/*
 * The Video block's source in the inspector (PRD 89): a YouTube, Vimeo or
 * Loom link, a video from the media library, or a feature's demo clip by
 * its key (PRD 91), which plays once it's published. A library video is chosen
 * or uploaded here (an upload gets a poster from its own frames), plays as
 * a normal video or as a clip, and its poster and captions can be set
 * without leaving the editor: they're kept with the video in Media, so
 * every page and doc that plays it shows them.
 *
 * The link's text field and the block's own poster come from fields.tsx,
 * as nodes, so this file doesn't import it back.
 */
import { useNode } from "@craftjs/core";
import {
  clipOptions,
  demoRecordCommand,
  type MediaAsset,
  mediaAcceptFor,
  mediaIdOf,
  videoOwnRatio,
} from "@repo/contracts";
import {
  Button,
  PropertyRow,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
} from "@repo/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Film, Images, Upload } from "lucide-react";
import { type ReactNode, useState } from "react";
import { MediaPicker } from "../../media/picker";
import { mediaAssetOptions, refreshMedia } from "../../media/queries";
import { FileButton, PendingTile } from "../../media/tiles";
import { useUploads } from "../../media/use-uploads";
import { CompanionRows } from "../../media/video-details";
import { getPath, setPath } from "./editable";

type Props = Record<string, unknown>;

/**
 * The library video's card: its poster and name, its own buttons
 * (`children`) right under it, then its poster and captions.
 */
function ChosenVideo({ id, children }: { id: string; children: ReactNode }) {
  const queryClient = useQueryClient();
  const asset = useQuery(mediaAssetOptions(id));
  if (asset.isPending)
    return (
      <>
        <Skeleton className="h-12 w-full rounded-(--fr-radius)" />
        {children}
      </>
    );
  if (!asset.data)
    return (
      <>
        <p className="text-destructive text-[11px]">
          This video isn't in the library any more. Choose another.
        </p>
        {children}
      </>
    );
  const video = asset.data;
  const poster = video.video?.poster;
  const saved = (next: MediaAsset) => {
    queryClient.setQueryData(mediaAssetOptions(id).queryKey, next);
    void refreshMedia(queryClient);
  };
  const extras = [
    video.video?.captions && "captions",
    video.video?.alternate &&
      (video.video.alternate.mime === "video/webm" ? "WebM" : "MP4"),
  ].filter(Boolean);
  return (
    <>
      <div className="flex min-w-0 items-center gap-2">
        {poster ? (
          <img
            src={poster.thumb}
            alt=""
            className="h-9 w-16 shrink-0 rounded-sm bg-black object-contain"
          />
        ) : (
          <span className="grid h-9 w-16 shrink-0 place-items-center rounded-sm bg-(--fr-input)">
            <Film className="size-4" aria-hidden />
          </span>
        )}
        <span className="grid min-w-0">
          <span className="truncate text-[11px] text-foreground">
            {video.filename}
          </span>
          <span className="truncate text-[11px] text-(--fr-text-muted)">
            {extras.length ? `With ${extras.join(" and ")}` : "On its own"}
          </span>
        </span>
        <a
          href={`/admin/media?selected=${encodeURIComponent(id)}`}
          target="_blank"
          rel="noreferrer"
          className="ml-auto shrink-0 rounded-(--fr-radius) p-1 text-(--fr-text-muted) hover:text-foreground"
          aria-label="Open this video in Media (new tab)"
          title="Open in Media"
        >
          <ExternalLink className="size-3.5" aria-hidden />
        </a>
      </div>
      {children}
      <CompanionRows
        asset={video}
        only={["poster", "captions"]}
        rowClassName="pt-1.5"
        onSaved={saved}
      />
    </>
  );
}

export function VideoSourceField({
  path,
  link,
  poster,
}: {
  /** Where the block's url, src and clip are; "" for its own props. */
  path: string;
  /** The link's text field. */
  link: ReactNode;
  /** The block's own poster, for a link. */
  poster: ReactNode;
}) {
  const at = (key: string) => (path ? `${path}.${key}` : key);
  const { src, clip, demo, actions } = useNode((node) => ({
    src: getPath(node.data.props, path ? `${path}.src` : "src") as
      | string
      | undefined,
    clip: getPath(node.data.props, path ? `${path}.clip` : "clip") === true,
    demo: getPath(node.data.props, path ? `${path}.demo` : "demo") as
      | string
      | undefined,
  }));
  const id = mediaIdOf(src);
  const [mode, setMode] = useState<"link" | "library" | "demo">(
    demo ? "demo" : id ? "library" : "link",
  );
  const [picking, setPicking] = useState(false);
  const source = demo ? "demo" : id ? "library" : mode;
  // One source at a time; a video's own poster replaces the block's, and its
  // own shape the default one.
  const choose = (asset: MediaAsset) => {
    actions.setProp((props: Props) => {
      setPath(props, at("src"), asset.url);
      setPath(props, at("url"), "");
      setPath(props, at("demo"), undefined);
      setPath(props, at("poster"), undefined);
      const ratio = getPath(props, at("ratio"));
      if (ratio === undefined || ratio === "16 / 9")
        setPath(props, at("ratio"), videoOwnRatio);
    }, 0);
    setMode("library");
  };
  // A demo clip plays as a clip unless it's set otherwise, in its own shape.
  const chooseDemo = (key: string) => {
    actions.setProp((props: Props) => {
      setPath(props, at("demo"), key);
      setPath(props, at("src"), undefined);
      setPath(props, at("url"), "");
      setPath(props, at("poster"), undefined);
      if (!demo) setPath(props, at("clip"), true);
      const ratio = getPath(props, at("ratio"));
      if (ratio === undefined || ratio === "16 / 9")
        setPath(props, at("ratio"), videoOwnRatio);
    }, 0);
    setMode("demo");
  };
  const uploads = useUploads({ onUploaded: choose });
  const toLink = () => {
    actions.setProp((props: Props) => {
      setPath(props, at("src"), undefined);
      setPath(props, at("demo"), undefined);
      setPath(props, at("clip"), undefined);
      if (getPath(props, at("ratio")) === videoOwnRatio)
        setPath(props, at("ratio"), "16 / 9");
    }, 0);
    setMode("link");
  };
  const toLibrary = () => {
    if (demo)
      actions.setProp(
        (props: Props) => setPath(props, at("demo"), undefined),
        0,
      );
    setMode("library");
    if (!id) setPicking(true);
  };
  // The video's own Upload and Replace, kept right under it, above its
  // poster and captions.
  const buttons = (
    <>
      <div className="flex gap-1.5">
        <FileButton
          size="sm"
          variant="secondary"
          className="flex-1"
          accept={mediaAcceptFor("video")}
          inputLabel="Video file"
          aria-label="Upload a video"
          loading={uploads.pending.some((upload) => !upload.error)}
          onFiles={uploads.add}
        >
          <Upload />
          Upload
        </FileButton>
        <Button
          size="sm"
          variant="secondary"
          className="flex-1"
          aria-label="Choose a video from the library"
          onClick={() => setPicking(true)}
        >
          <Images />
          {id ? "Replace" : "Library"}
        </Button>
      </div>
      {uploads.pending.map((upload) => (
        <PendingTile
          key={upload.key}
          compact
          upload={upload}
          uploads={uploads}
        />
      ))}
    </>
  );
  return (
    <>
      <PropertyRow label="Source">
        <Segmented
          type="single"
          aria-label="Video source"
          value={source}
          onValueChange={(next) => {
            if (next === "link") toLink();
            else if (next === "library") toLibrary();
            else if (next === "demo") setMode("demo");
          }}
        >
          <SegmentedItem value="link" className="text-[11px]">
            Link
          </SegmentedItem>
          <SegmentedItem value="library" className="text-[11px]">
            Library
          </SegmentedItem>
          <SegmentedItem value="demo" className="text-[11px]">
            Demo clip
          </SegmentedItem>
        </Segmented>
      </PropertyRow>
      {source === "link" ? (
        <>
          {link}
          {poster}
        </>
      ) : source === "demo" ? (
        <>
          <PropertyRow label="Clip">
            <Select
              value={demo ?? ""}
              onValueChange={(next) => next && chooseDemo(next)}
            >
              <SelectTrigger aria-label="Demo clip">
                <SelectValue placeholder="Choose a clip" />
              </SelectTrigger>
              <SelectContent>
                {clipOptions
                  .filter(([key]) => key !== "__none")
                  .map(([key, name]) => (
                    <SelectItem key={key} value={key}>
                      {name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </PropertyRow>
          <p className="pb-1.25 pl-2.5 text-[11px] text-(--fr-text-muted)">
            {demo
              ? `It plays once it's published: ${demoRecordCommand(demo)}, then pnpm demos:publish. Until then visitors see nothing here.`
              : "A feature's demo clip, by its name. Pages show it once it's recorded and published."}
          </p>
          {demo && (
            <PropertyRow label="Plays">
              <Segmented
                type="single"
                aria-label="Plays"
                value={clip ? "clip" : "video"}
                onValueChange={(next) =>
                  next &&
                  actions.setProp(
                    (props: Props) =>
                      setPath(
                        props,
                        at("clip"),
                        next === "clip" ? true : undefined,
                      ),
                    0,
                  )
                }
              >
                <SegmentedItem value="video" className="text-[11px]">
                  On press
                </SegmentedItem>
                <SegmentedItem value="clip" className="text-[11px]">
                  As a clip
                </SegmentedItem>
              </Segmented>
            </PropertyRow>
          )}
        </>
      ) : (
        <>
          <div className="grid gap-1.5 py-1.25 pl-2.5">
            {id ? (
              <ChosenVideo id={id}>{buttons}</ChosenVideo>
            ) : (
              <>
                <p className="text-[11px] text-(--fr-text-muted)">
                  An MP4 or WebM from the media library, played from this site's
                  own storage.
                </p>
                {buttons}
              </>
            )}
          </div>
          {id && (
            <PropertyRow label="Plays">
              <Segmented
                type="single"
                aria-label="Plays"
                value={clip ? "clip" : "video"}
                onValueChange={(next) =>
                  next &&
                  actions.setProp(
                    (props: Props) =>
                      setPath(
                        props,
                        at("clip"),
                        next === "clip" ? true : undefined,
                      ),
                    0,
                  )
                }
              >
                <SegmentedItem value="video" className="text-[11px]">
                  On press
                </SegmentedItem>
                <SegmentedItem value="clip" className="text-[11px]">
                  As a clip
                </SegmentedItem>
              </Segmented>
            </PropertyRow>
          )}
          {id && (
            <p className="pb-1.25 pl-2.5 text-[11px] text-(--fr-text-muted)">
              {clip
                ? "Muted and looping while it's on screen, with a pause button. With reduced motion it waits on its poster."
                : "Waits on its poster, then plays with sound and the browser's controls."}
            </p>
          )}
        </>
      )}
      <MediaPicker
        open={picking}
        onOpenChange={setPicking}
        kind="video"
        onPick={choose}
      />
    </>
  );
}
