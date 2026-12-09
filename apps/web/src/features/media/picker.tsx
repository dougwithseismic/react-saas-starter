/*
 * Choosing an image from the library, for the editor's image fields and the
 * share image: search, pick (double-click picks at once), or upload one,
 * which is chosen as soon as it's in. With `kind`, another kind of file: a
 * video for the Video block, captions for a video (PRD 89). With `bundled`,
 * the template's own art is offered above the library (the sample store's
 * images, PRD 98).
 */
import {
  type MediaAsset,
  type MediaKind,
  mediaAcceptFor,
} from "@repo/contracts";
import {
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  EmptyState,
  SearchField,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Images, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { mediaListOptions } from "./queries";
import { DropZone, FileButton, PendingItems, Tile } from "./tiles";
import { useUploads } from "./use-uploads";

const pageSize = 40;

/** The words for each kind the picker offers. */
const words: Record<
  MediaKind,
  { one: string; many: string; use: string; empty: string }
> = {
  image: {
    one: "an image",
    many: "images",
    use: "Use image",
    empty: "Drop an image here or upload one. It's sized for every screen.",
  },
  video: {
    one: "a video",
    many: "videos",
    use: "Use video",
    empty:
      "Drop an MP4 or WebM here or upload one. Its poster is made from its frames.",
  },
  captions: {
    one: "captions",
    many: "captions",
    use: "Use captions",
    empty: "Drop a WebVTT (.vtt) file here or upload one.",
  },
  font: {
    one: "a font",
    many: "fonts",
    use: "Use font",
    empty: "Drop a WOFF2, WOFF, TTF or OTF file here or upload one.",
  },
  document: {
    one: "a document",
    many: "documents",
    use: "Use document",
    empty: "Drop a PDF here or upload one.",
  },
  audio: {
    one: "an audio file",
    many: "audio files",
    use: "Use audio",
    empty: "Drop an MP3 or M4A here or upload one.",
  },
  other: { one: "a file", many: "files", use: "Use file", empty: "" },
};

/** Art bundled with the template: an address and what it shows. */
export type BundledImage = { src: string; alt: string };

const bundledName = (src: string) =>
  src.slice(src.lastIndexOf("/") + 1).replace(/\.webp$/, "");

function PickerBody({
  kind,
  bundled = [],
  onPick,
  onPickBundled,
  onCancel,
  offer,
}: {
  kind: MediaKind;
  bundled?: readonly BundledImage[];
  onPick: (asset: MediaAsset) => void;
  onPickBundled?: (image: BundledImage) => void;
  onCancel: () => void;
  offer?: (asset: MediaAsset) => boolean;
}) {
  const word = words[kind];
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(text.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [text]);
  const list = useQuery(
    mediaListOptions({ q: q || undefined, kind, page }, pageSize),
  );
  const [chosen, setChosen] = useState<MediaAsset | null>(null);
  const [chosenArt, setChosenArt] = useState<BundledImage | null>(null);
  const choose = (asset: MediaAsset) => {
    setChosen(asset);
    setChosenArt(null);
  };
  const chooseArt = (image: BundledImage) => {
    setChosenArt(image);
    setChosen(null);
  };
  // A file of another kind dropped here goes to the library, unchosen.
  const uploads = useUploads({
    onUploaded: (asset) => asset.kind === kind && choose(asset),
  });
  const query = q.toLowerCase();
  const art = onPickBundled
    ? bundled.filter(
        (image) =>
          !query ||
          bundledName(image.src).includes(query) ||
          image.alt.toLowerCase().includes(query),
      )
    : [];
  const data = list.data;
  const pages = data ? Math.ceil(data.total / data.pageSize) : 1;
  // Uploads wait for a bucket or MEDIA_DIR in production; picking still works.
  const uploadsOff = data ? !data.storage.ready : false;
  return (
    <DropZone
      onFiles={uploads.add}
      disabled={uploadsOff}
      className="grid min-h-0 gap-3"
    >
      <div className="flex items-center gap-2">
        <SearchField
          aria-label={`Search ${word.many}`}
          placeholder="Search by name or alt text…"
          value={text}
          onChange={(event) => setText(event.target.value)}
          className="flex-1"
        />
        {!uploadsOff && (
          <FileButton
            variant="secondary"
            multiple
            accept={mediaAcceptFor(kind)}
            inputLabel={`${word.many[0]?.toUpperCase()}${word.many.slice(1)} to upload`}
            onFiles={uploads.add}
          >
            <Upload />
            Upload
          </FileButton>
        )}
      </div>
      <div className="h-[min(420px,55dvh)] overflow-auto rounded-(--fr-radius) bg-(--fr-input)/40 p-1.5">
        {art.length > 0 && (
          <section aria-label="Template art" className="mb-2 grid gap-1.5">
            <h3 className="px-1.5 pt-1 font-medium text-(--fr-text-muted) text-[11px]">
              Template art
            </h3>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-1">
              {art.map((image) => (
                <li key={image.src} className="min-w-0">
                  <ArtTile
                    image={image}
                    selected={chosenArt?.src === image.src}
                    onSelect={() => chooseArt(image)}
                    onDoubleClick={() => onPickBundled?.(image)}
                  />
                </li>
              ))}
            </ul>
            <h3 className="px-1.5 pt-2 font-medium text-(--fr-text-muted) text-[11px]">
              Media library
            </h3>
          </section>
        )}
        {list.isError ? (
          <QueryError error={list.error} retry={() => list.refetch()} />
        ) : !data ? (
          <Loading />
        ) : data.assets.length === 0 && uploads.pending.length === 0 ? (
          <EmptyState
            icon={<Images />}
            title={q ? `No ${word.many} match` : `No ${word.many} yet`}
            description={
              uploadsOff
                ? "Uploads are off until media storage is set up: see Admin → Setup."
                : q
                  ? `Try another word, or upload ${word.one}.`
                  : word.empty
            }
            className="border-0"
          />
        ) : (
          <ul
            aria-label={`${word.many[0]?.toUpperCase()}${word.many.slice(1)}`}
            className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-1"
          >
            <PendingItems uploads={uploads} />
            {data.assets
              .filter((asset) => !offer || offer(asset))
              .map((asset) => (
                <li key={asset.id} className="min-w-0">
                  <Tile
                    asset={asset}
                    selected={chosen?.id === asset.id}
                    onSelect={() => choose(asset)}
                    onDoubleClick={() => onPick(asset)}
                  />
                </li>
              ))}
          </ul>
        )}
      </div>
      <DialogFooter className="items-center">
        {pages > 1 && (
          <span className="mr-auto flex items-center gap-1 text-muted-foreground">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Previous page"
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            >
              <ChevronLeft />
            </Button>
            {page} of {pages}
            <Button
              variant="ghost"
              size="icon"
              aria-label="Next page"
              disabled={page >= pages}
              onClick={() => setPage(page + 1)}
            >
              <ChevronRight />
            </Button>
          </span>
        )}
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          disabled={!chosen && !chosenArt}
          onClick={() => {
            if (chosen) onPick(chosen);
            else if (chosenArt) onPickBundled?.(chosenArt);
          }}
        >
          {word.use}
        </Button>
      </DialogFooter>
    </DropZone>
  );
}

/** One piece of the template's art, as a tile like the library's. */
function ArtTile({
  image,
  selected,
  onSelect,
  onDoubleClick,
}: {
  image: BundledImage;
  selected: boolean;
  onSelect: () => void;
  onDoubleClick: () => void;
}) {
  const name = bundledName(image.src);
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={`${name}, template art`}
      title={image.alt}
      onClick={onSelect}
      onDoubleClick={onDoubleClick}
      className={cn(
        "group grid w-full min-w-0 content-start gap-1.5 rounded-[calc(var(--fr-radius)+4px)] p-1.5 text-left outline-none hover:bg-button focus-visible:ring-2 focus-visible:ring-ring",
        selected && "bg-tint-dimmed hover:bg-tint-dimmed",
      )}
    >
      <img
        src={image.src}
        alt=""
        loading="lazy"
        className={cn(
          "aspect-square w-full rounded-(--fr-radius) bg-muted object-cover",
          selected && "ring-2 ring-tint",
        )}
      />
      <span className="truncate text-[11px]">{name}</span>
    </button>
  );
}

export function MediaPicker({
  open,
  onOpenChange,
  onPick,
  kind = "image",
  bundled,
  onPickBundled,
  offer,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (asset: MediaAsset) => void;
  /** What to choose: an image unless told. */
  kind?: MediaKind;
  /** The template's own art, offered above the library. */
  bundled?: readonly BundledImage[];
  onPickBundled?: (image: BundledImage) => void;
  /** Which of the library's files to offer: all of them, unless told. */
  offer?: (asset: MediaAsset) => boolean;
}) {
  // Opened from state, with no trigger: what had the focus gets it back.
  const opener = useRef<HTMLElement | null>(null);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="w-[min(760px,calc(100%-32px))]"
        onOpenAutoFocus={() => {
          opener.current = document.activeElement as HTMLElement | null;
        }}
        onCloseAutoFocus={(event) => {
          if (!opener.current?.isConnected) return;
          event.preventDefault();
          opener.current.focus();
        }}
      >
        <div className="grid gap-1 pr-8">
          <DialogTitle>Choose {words[kind].one}</DialogTitle>
          <DialogDescription>
            From the media library, or upload a new one.
          </DialogDescription>
        </div>
        {open && (
          <PickerBody
            kind={kind}
            bundled={bundled}
            offer={offer}
            onPick={(asset) => {
              onPick(asset);
              onOpenChange(false);
            }}
            onPickBundled={
              onPickBundled &&
              ((image) => {
                onPickBundled(image);
                onOpenChange(false);
              })
            }
            onCancel={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
