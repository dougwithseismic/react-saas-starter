/*
 * A product's images (PRD 93, part A): chosen from the media library or the
 * sample store's art (PRD 98), or uploaded, put in order with buttons (so it works from the keyboard), and
 * the first is the cover. Each has its alt text.
 */
import {
  imageAccept,
  type ProductMedia,
  storeArt,
  storeLimits,
} from "@repo/contracts";
import { Badge, Button, Input } from "@repo/ui";
import {
  ArrowLeft,
  ArrowRight,
  Images,
  Star,
  Trash2,
  Upload,
} from "lucide-react";
import { useState } from "react";
import { MediaPicker } from "../../media/picker";
import { FileButton, PendingTile } from "../../media/tiles";
import { useUploads } from "../../media/use-uploads";

type Update = (change: (media: ProductMedia[]) => ProductMedia[]) => void;

const moved = (list: ProductMedia[], from: number, to: number) => {
  const next = [...list];
  const [item] = next.splice(from, 1);
  if (item) next.splice(to, 0, item);
  return next;
};

export function MediaEditor({
  media,
  onChange,
  disabled,
  error,
}: {
  media: ProductMedia[];
  onChange: Update;
  disabled?: boolean;
  error?: string | null;
}) {
  const [picking, setPicking] = useState(false);
  const [said, setSaid] = useState("");
  const add = (item: ProductMedia) =>
    onChange((list) =>
      list.length >= storeLimits.media ||
      list.some((each) => each.src === item.src)
        ? list
        : [...list, item],
    );
  const uploads = useUploads({
    onUploaded: (asset) => add({ src: asset.url, alt: asset.alt }),
  });
  const full = media.length + uploads.pending.length >= storeLimits.media;
  const move = (from: number, to: number) => {
    onChange((list) => moved(list, from, to));
    setSaid(
      to === 0
        ? `Image ${from + 1} is now the cover`
        : `Moved image ${from + 1} to position ${to + 1}`,
    );
  };
  return (
    <div className="grid gap-3">
      {media.length === 0 && uploads.pending.length === 0 ? (
        <p className="rounded-lg border border-(--fr-card-border) border-dashed px-3 py-5 text-center text-muted-foreground leading-[1.6]">
          No images yet. The first one is the cover: it shows in product grids
          and when the page is shared. A product needs one before it can go on
          sale.
        </p>
      ) : (
        <ol
          aria-label="Images, the first is the cover"
          className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3"
        >
          {media.map((item, index) => (
            <li key={item.src} className="grid min-w-0 content-start gap-1.5">
              <span className="relative block aspect-square overflow-hidden rounded-(--fr-radius) border border-(--fr-card-border) bg-muted">
                <img
                  src={item.src}
                  alt=""
                  className="size-full object-cover"
                  loading="lazy"
                />
                {index === 0 && (
                  <Badge variant="tint" className="absolute top-1.5 left-1.5">
                    Cover
                  </Badge>
                )}
              </span>
              <Input
                aria-label={`Alt text for image ${index + 1}`}
                placeholder="Describe the image"
                maxLength={300}
                value={item.alt}
                disabled={disabled}
                onChange={(event) => {
                  const alt = event.target.value;
                  onChange((list) =>
                    list.map((each, at) =>
                      at === index ? { ...each, alt } : each,
                    ),
                  );
                }}
              />
              {!disabled && (
                <span className="flex items-center gap-0.5">
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Move image ${index + 1} earlier`}
                    disabled={index === 0}
                    onClick={() => move(index, index - 1)}
                  >
                    <ArrowLeft />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Move image ${index + 1} later`}
                    disabled={index === media.length - 1}
                    onClick={() => move(index, index + 1)}
                  >
                    <ArrowRight />
                  </Button>
                  {index > 0 && (
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Make image ${index + 1} the cover`}
                      onClick={() => move(index, 0)}
                    >
                      <Star />
                    </Button>
                  )}
                  <span className="flex-1" />
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Remove image ${index + 1}`}
                    onClick={() => {
                      onChange((list) => list.filter((_, at) => at !== index));
                      setSaid(`Removed image ${index + 1}`);
                    }}
                  >
                    <Trash2 />
                  </Button>
                </span>
              )}
            </li>
          ))}
          {uploads.pending.map((upload) => (
            <li key={upload.key}>
              <PendingTile upload={upload} uploads={uploads} />
            </li>
          ))}
        </ol>
      )}
      <span className="sr-only" aria-live="polite">
        {said}
      </span>
      {error && (
        <p role="alert" className="text-[11px] text-destructive">
          {error}
        </p>
      )}
      {!disabled && (
        <span className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={full}
            onClick={() => setPicking(true)}
          >
            <Images />
            Choose from library
          </Button>
          <FileButton
            variant="secondary"
            size="sm"
            accept={imageAccept}
            multiple
            disabled={full}
            inputLabel="Upload product images"
            onFiles={(files) =>
              uploads.add(
                files.slice(
                  0,
                  storeLimits.media - media.length - uploads.pending.length,
                ),
              )
            }
          >
            <Upload />
            Upload
          </FileButton>
          <span className="text-(--fr-text-muted) text-[11px]">
            {media.length} of {storeLimits.media}
          </span>
        </span>
      )}
      <MediaPicker
        open={picking}
        onOpenChange={setPicking}
        onPick={(asset) => add({ src: asset.url, alt: asset.alt })}
        bundled={storeArt}
        onPickBundled={add}
      />
    </div>
  );
}
