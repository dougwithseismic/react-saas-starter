/*
 * The pieces Admin → Media, the picker and image fields share: a file's
 * thumbnail and tile, a tile for a file still uploading, the button that
 * opens the file chooser and the area files can be dropped on.
 */
import { formatBytes, type MediaAsset, mediaTypes } from "@repo/contracts";
import {
  Badge,
  Button,
  type ButtonProps,
  Checkbox,
  cn,
  Progress,
} from "@repo/ui";
import {
  AudioLines,
  Captions,
  FileText,
  Film,
  ImageIcon,
  Play,
  RotateCcw,
  Type as TypeIcon,
  Upload,
  X,
} from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import type { PendingUpload, Uploads } from "./use-uploads";

/** "JPEG", "PDF": the type as people know it. */
export const typeLabel = (asset: Pick<MediaAsset, "mime">) =>
  mediaTypes[asset.mime as keyof typeof mediaTypes]?.label ?? asset.mime;

/** "2400 × 1600 · 820 KB", or just the size for files without pixels. */
export const assetSummary = (asset: MediaAsset) =>
  [
    asset.width && asset.height ? `${asset.width} × ${asset.height}` : null,
    formatBytes(asset.bytes),
  ]
    .filter(Boolean)
    .join(" · ");

const checkerboard =
  "bg-[repeating-conic-gradient(#8881_0_25%,transparent_0_50%)] bg-size-[12px_12px]";

export function AssetThumb({
  asset,
  className,
}: {
  asset: MediaAsset;
  className?: string;
}) {
  const Icon =
    asset.kind === "video"
      ? Film
      : asset.kind === "document"
        ? FileText
        : asset.kind === "captions"
          ? Captions
          : asset.kind === "font"
            ? TypeIcon
            : asset.kind === "audio"
              ? AudioLines
              : ImageIcon;
  // A video shows its poster (PRD 89), marked as a video.
  const poster = asset.kind === "video" ? asset.video?.poster : null;
  return (
    <span
      className={cn(
        "relative flex items-center justify-center overflow-hidden bg-(--fr-input)",
        asset.kind === "image" && !asset.placeholder && checkerboard,
        className,
      )}
      style={
        asset.color && asset.kind === "image"
          ? { backgroundColor: asset.color }
          : undefined
      }
    >
      {asset.kind === "image" ? (
        <img
          src={asset.thumb}
          alt=""
          loading="lazy"
          decoding="async"
          className={cn(
            "size-full",
            asset.placeholder ? "object-cover" : "object-contain",
          )}
        />
      ) : poster ? (
        <>
          <img
            src={poster.thumb}
            alt=""
            loading="lazy"
            decoding="async"
            className="size-full bg-black object-contain"
          />
          <span className="absolute right-1.5 bottom-1.5 grid size-5 place-items-center rounded-full bg-black/65 text-white">
            <Play className="size-2.5 fill-current" aria-hidden />
          </span>
        </>
      ) : (
        <span className="grid justify-items-center gap-1 text-muted-foreground">
          <Icon className="size-5" aria-hidden />
          <span className="font-[550] text-[10px] uppercase">
            {typeLabel(asset)}
          </span>
        </span>
      )}
    </span>
  );
}

/**
 * A library file to pick: its thumbnail, name and size, with "In use" and
 * "No alt". With `onTick` it can also be ticked, to act on several files
 * at once (PRD 131): by its tick box, a ⌘/Ctrl-click, or a ⇧-click for
 * every file from the last one ticked to this one.
 */
export function Tile({
  asset,
  selected,
  onSelect,
  onDoubleClick,
  ticked = false,
  ticking = false,
  onTick,
  note,
  noteTitle,
  action,
}: {
  asset: MediaAsset;
  selected: boolean;
  onSelect: () => void;
  onDoubleClick?: () => void;
  ticked?: boolean;
  /** Some file is ticked: every tile shows its tick box. */
  ticking?: boolean;
  onTick?: (range: boolean) => void;
  /** Said under the name instead of the size: when a binned file goes. */
  note?: string;
  /** More on the note, on hover. */
  noteTitle?: string;
  /** One thing to do with this file without ticking it: Restore, in the bin. */
  action?: { label: string; icon: ReactNode; onAction: () => void };
}) {
  const missingAlt = asset.kind === "image" && !asset.alt;
  const inUse = asset.usedOn.length > 0;
  const tile = (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={`${asset.filename}, ${typeLabel(asset)}, ${assetSummary(asset)}${inUse ? ", in use" : ""}${missingAlt ? ", missing alt text" : ""}`}
      onClick={(event) => {
        if (onTick && (event.metaKey || event.ctrlKey || event.shiftKey)) {
          // Not a text selection across the tiles.
          window.getSelection()?.removeAllRanges();
          onTick(event.shiftKey);
        } else onSelect();
      }}
      onDoubleClick={onDoubleClick}
      className={cn(
        "group grid w-full min-w-0 content-start gap-1.5 rounded-[calc(var(--fr-radius)+4px)] p-1.5 text-left outline-none hover:bg-button focus-visible:ring-2 focus-visible:ring-ring",
        (selected || ticked) && "bg-tint-dimmed hover:bg-tint-dimmed",
      )}
    >
      <span className="relative">
        <AssetThumb
          asset={asset}
          className={cn(
            "aspect-square w-full rounded-(--fr-radius)",
            (selected || ticked) && "ring-2 ring-tint",
          )}
        />
        {(inUse || missingAlt) && (
          <span className="absolute top-1.5 left-1.5 grid justify-items-start gap-1">
            {inUse && (
              <Badge
                variant="neutral"
                className="bg-panel text-foreground shadow-card"
                title={`Used on ${asset.usedOn.map((usage) => usage.title).join(", ")}`}
              >
                In use
              </Badge>
            )}
            {missingAlt && (
              <Badge variant="warning" className="bg-panel shadow-card">
                No alt
              </Badge>
            )}
          </span>
        )}
      </span>
      <span className="truncate font-[550] text-foreground">
        {asset.filename}
      </span>
      <span
        className="truncate text-[11px] text-muted-foreground"
        title={note ? noteTitle : undefined}
      >
        {note ?? assetSummary(asset)}
      </span>
    </button>
  );
  if (!onTick && !action) return tile;
  return (
    <div className="group/tile relative min-w-0">
      {tile}
      {onTick && (
        <Checkbox
          checked={ticked}
          aria-label={`Select ${asset.filename}`}
          className={cn(
            "absolute top-3 right-3 bg-panel shadow-card focus-visible:opacity-100 group-hover/tile:opacity-100 [@media(hover:none)]:opacity-100",
            !ticked && !ticking && "opacity-0",
          )}
          onClick={(event) => {
            // Ticked here, so a click and a ⇧-click agree.
            event.preventDefault();
            onTick(event.shiftKey);
          }}
        />
      )}
      {action && (
        <Button
          size="icon-sm"
          variant="secondary"
          aria-label={`${action.label} ${asset.filename}`}
          title={action.label}
          className={cn(
            "absolute top-3 bg-panel opacity-0 shadow-card focus-visible:opacity-100 group-hover/tile:opacity-100 [@media(hover:none)]:opacity-100",
            // Beside the tick box, clear of the marks on the left.
            onTick ? "right-10" : "right-3",
          )}
          onClick={action.onAction}
        >
          {action.icon}
        </Button>
      )}
    </div>
  );
}

/** A file still on its way: its preview, progress, or what went wrong. */
export function PendingTile({
  upload,
  uploads,
  compact,
}: {
  upload: PendingUpload;
  uploads: Pick<Uploads, "retry" | "dismiss">;
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        "grid min-w-0 content-start gap-1.5",
        upload.error && "text-destructive",
      )}
    >
      {!compact && (
        <span className="relative flex aspect-square items-center justify-center overflow-hidden rounded-(--fr-radius) bg-(--fr-input)">
          {upload.preview ? (
            <img
              src={upload.preview}
              alt=""
              className={cn(
                "size-full object-cover",
                !upload.error && "opacity-60",
              )}
            />
          ) : (
            <Upload className="size-5 text-muted-foreground" aria-hidden />
          )}
        </span>
      )}
      <span className="truncate font-[550] text-foreground">{upload.name}</span>
      {upload.error ? (
        <div className="grid gap-1.5">
          <p role="alert" className="text-[11px] text-destructive leading-snug">
            {upload.error}
          </p>
          <span className="flex gap-1">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => uploads.retry(upload.key)}
            >
              <RotateCcw />
              Retry
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Dismiss ${upload.name}`}
              onClick={() => uploads.dismiss(upload.key)}
            >
              <X />
            </Button>
          </span>
        </div>
      ) : (
        <>
          <Progress
            label={`Uploading ${upload.name}`}
            value={upload.progress === null ? undefined : upload.progress * 100}
          />
          <span className="text-[11px] text-muted-foreground">
            {upload.progress === null
              ? "Waiting…"
              : upload.progress >= 1
                ? "Making sizes…"
                : `${Math.round(upload.progress * 100)}% of ${formatBytes(upload.size)}`}
          </span>
        </>
      )}
    </div>
  );
}

/** The files on their way, as grid items ahead of the library's own. */
export function PendingItems({ uploads }: { uploads: Uploads }) {
  return uploads.pending.map((upload) => (
    <li key={upload.key} className="p-1.5">
      <PendingTile upload={upload} uploads={uploads} />
    </li>
  ));
}

/**
 * A button that opens the file chooser. `inputLabel` names the hidden input
 * (tests hand it files).
 */
export function FileButton({
  accept,
  multiple,
  inputLabel,
  onFiles,
  ...button
}: Omit<ButtonProps, "onClick"> & {
  accept: string;
  multiple?: boolean;
  inputLabel: string;
  onFiles: (files: File[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        hidden
        multiple={multiple}
        accept={accept}
        aria-label={inputLabel}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (files.length) onFiles(files);
        }}
      />
      <Button {...button} onClick={() => input.current?.click()} />
    </>
  );
}

/** Whether a drag holds files (rather than text or a layer). */
export const holdsFiles = (data: DataTransfer | null) =>
  Array.from(data?.types ?? []).includes("Files");

/** Takes files dropped anywhere on it, with a frame while they're held over. */
export function DropZone({
  onFiles,
  disabled,
  className,
  children,
}: {
  onFiles: (files: File[]) => void;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  if (disabled) return <div className={className}>{children}</div>;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: dropping is a shortcut; the Upload button does the same
    <div
      className={cn("relative", className)}
      onDragEnter={(event) => {
        if (!holdsFiles(event.dataTransfer)) return;
        event.preventDefault();
        depth.current += 1;
        setOver(true);
      }}
      onDragOver={(event) => {
        if (!holdsFiles(event.dataTransfer)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1);
        if (!depth.current) setOver(false);
      }}
      onDrop={(event) => {
        if (!holdsFiles(event.dataTransfer)) return;
        event.preventDefault();
        depth.current = 0;
        setOver(false);
        onFiles(Array.from(event.dataTransfer.files));
      }}
    >
      {children}
      {over && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-2 z-30 flex items-center justify-center rounded-xl border-2 border-tint border-dashed bg-tint/10 font-[550] text-[13px] text-foreground"
        >
          Drop to upload
        </div>
      )}
    </div>
  );
}
