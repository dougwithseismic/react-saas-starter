/*
 * A link's share card (PRD 148, part B): the title, description and image
 * social apps and chats show when the link is pasted. Empty fields are the
 * destination's own: a page of the site's title, description and share
 * card; an address elsewhere says what it says. The card on the left is
 * how it will look.
 */
import {
  isOnSite,
  type LinkPreview,
  linkPreviewLimits,
  shareCardPath,
} from "@repo/contracts";
import { Button, Field, Input, Textarea } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { ImageIcon, X } from "lucide-react";
import { useId, useState } from "react";
import { MediaPicker } from "../media/picker";
import { linkDestinationsOptions } from "./queries";

export function PreviewCard({
  preview,
  onChange,
  destination,
  origin,
  readOnly,
  error,
}: {
  preview: LinkPreview;
  onChange: (preview: LinkPreview) => void;
  /** Where the link goes now (the draft's). */
  destination: string;
  origin: string;
  readOnly?: boolean;
  error?: (field: keyof LinkPreview) => string | null;
}) {
  const id = useId();
  const [picking, setPicking] = useState(false);
  const destinations = useQuery(linkDestinationsOptions);
  const onSite = isOnSite(destination);
  const path = onSite
    ? new URL(destination, "https://site.invalid").pathname
    : null;
  const page = path
    ? destinations.data?.destinations.find((each) => each.path === path)
    : undefined;
  const fallbackTitle = page?.title ?? "";
  const fallbackDescription = page?.description ?? "";
  const fallbackImage = path ? shareCardPath(path) : "";
  const shown = {
    title: preview.title || fallbackTitle,
    description: preview.description || fallbackDescription,
    image: preview.image || fallbackImage,
  };
  const set = <K extends keyof LinkPreview>(key: K, value: LinkPreview[K]) =>
    onChange({ ...preview, [key]: value });
  const host = new URL(origin).host;

  return (
    <div className="grid grid-cols-[minmax(0,17rem)_minmax(0,1fr)] items-start gap-5 max-md:grid-cols-1">
      <figure
        data-share-card=""
        aria-label="How the card looks"
        className="overflow-hidden rounded-lg border border-border bg-panel"
      >
        {shown.image ? (
          <img
            src={shown.image}
            alt=""
            className="aspect-[1.91/1] w-full bg-(--fr-input) object-cover"
          />
        ) : (
          <div className="grid aspect-[1.91/1] w-full place-items-center bg-(--fr-input) text-(--fr-text-muted)">
            <ImageIcon aria-hidden className="size-5" />
          </div>
        )}
        <figcaption className="grid gap-0.5 px-3 py-2.5">
          <span className="text-(--fr-text-muted) text-[11px] uppercase">
            {host}
          </span>
          <span className="line-clamp-2 font-[550] text-foreground">
            {shown.title ||
              (onSite ? "The page's title" : "The address's own title")}
          </span>
          {(shown.description || !onSite) && (
            <span className="line-clamp-2 text-muted-foreground">
              {shown.description || "Its own description"}
            </span>
          )}
        </figcaption>
      </figure>
      <div className="grid gap-3">
        <Field
          label="Title"
          htmlFor={`${id}-title`}
          optional
          error={error?.("title")}
        >
          <Input
            id={`${id}-title`}
            value={preview.title}
            maxLength={linkPreviewLimits.title}
            placeholder={fallbackTitle || "The destination's own"}
            disabled={readOnly}
            onChange={(event) => set("title", event.target.value)}
          />
        </Field>
        <Field
          label="Description"
          htmlFor={`${id}-description`}
          optional
          error={error?.("description")}
        >
          <Textarea
            id={`${id}-description`}
            value={preview.description}
            rows={2}
            maxLength={linkPreviewLimits.description}
            placeholder={fallbackDescription || "The destination's own"}
            disabled={readOnly}
            onChange={(event) => set("description", event.target.value)}
          />
        </Field>
        <Field
          label="Image"
          optional
          hint={
            onSite
              ? "Without one, the page's own share card."
              : "1200 × 630 works everywhere."
          }
          error={error?.("image")}
        >
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={readOnly}
              onClick={() => setPicking(true)}
            >
              {preview.image ? (
                <img
                  src={preview.image}
                  alt=""
                  className="size-4 rounded-xs object-cover"
                />
              ) : (
                <ImageIcon />
              )}
              {preview.image ? "Change image" : "Choose image"}
            </Button>
            {preview.image && !readOnly && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => set("image", "")}
              >
                <X />
                Remove
              </Button>
            )}
          </div>
        </Field>
      </div>
      <MediaPicker
        open={picking}
        onOpenChange={setPicking}
        onPick={(asset) => {
          set("image", asset.url);
          setPicking(false);
        }}
      />
    </div>
  );
}
