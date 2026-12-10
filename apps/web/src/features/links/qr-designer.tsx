/*
 * A link's QR code designer (PRD 148): colour (the site's ink unless
 * picked), background, module and eye styles, the site's mark or an image
 * in the middle and a call to action in a frame. The preview is drawn by
 * the server as the downloads are, and says why a design won't scan; one
 * that won't isn't saved. Downloads are the saved design.
 */
import {
  type QrDesign,
  type QrDotStyle,
  type QrEyeStyle,
  type QrLogoMode,
  qrDotLabels,
  qrDotStyles,
  qrEyeLabels,
  qrEyeStyles,
  qrLogoLabels,
  qrLogoModes,
  qrPngSizes,
  qrSheetSizeIds,
  qrSheetSizes,
} from "@repo/contracts";
import {
  Alert,
  Button,
  cn,
  Field,
  Input,
  Segmented,
  SegmentedItem,
  Spinner,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Download, ImageIcon, Printer } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { siteSettingsOptions } from "../admin/queries";
import { MediaPicker } from "../media/picker";
import { useSettled } from "../newsletter/admin/shared";
import { qrFile, qrPreviewOptions } from "./queries";

const hex = /^#[0-9a-f]{6}$/i;

/** A hex colour: a swatch that opens the browser's picker, and its text. */
function ColourInput({
  id,
  label,
  value,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <div className="flex h-7.5 min-w-0 items-center gap-2 rounded-md bg-input pr-2 pl-1.5">
      <label
        className="relative size-5 shrink-0 overflow-hidden rounded-sm"
        style={{
          background: hex.test(value) ? value : "#000000",
          boxShadow: "inset 0 0 0 1px #8888884d",
        }}
      >
        <span className="sr-only">Pick {label.toLowerCase()}</span>
        <input
          type="color"
          value={hex.test(value) ? value : "#000000"}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          className="absolute inset-0 cursor-pointer opacity-0"
        />
      </label>
      <input
        id={id}
        value={text}
        disabled={disabled}
        spellCheck={false}
        autoCapitalize="none"
        maxLength={7}
        className="min-w-0 flex-1 bg-transparent font-mono text-(--fr-input-text) text-[12px] outline-none"
        onChange={(event) => {
          const next = event.target.value.trim();
          setText(next);
          const full = next.startsWith("#") ? next : `#${next}`;
          if (hex.test(full)) onChange(full.toLowerCase());
        }}
        onBlur={() => setText(value)}
      />
    </div>
  );
}

export function QrDesigner({
  linkId,
  linkKey,
  design,
  onChange,
  unsaved,
  readOnly,
}: {
  linkId: string;
  linkKey: string;
  design: QrDesign;
  onChange: (design: QrDesign) => void;
  /** The design differs from the saved one, which downloads draw. */
  unsaved: boolean;
  readOnly: boolean;
}) {
  const ids = {
    color: useId(),
    background: useId(),
    frame: useId(),
  };
  const [picking, setPicking] = useState(false);
  const settled = useSettled(design, 250);
  const preview = useQuery(qrPreviewOptions(linkKey, settled));
  // The site's mark is its app icon, else its favicon.
  const site = useQuery({
    ...siteSettingsOptions,
    enabled: design.logo === "mark",
  });
  const noMark =
    design.logo === "mark" &&
    site.data !== undefined &&
    !site.data.appIcon &&
    !site.data.favicon;
  const problems = preview.data?.problems ?? [];
  const set = <K extends keyof QrDesign>(key: K, value: QrDesign[K]) =>
    onChange({ ...design, [key]: value });
  const drawing = preview.isFetching || settled !== design;
  return (
    <div className="grid grid-cols-[minmax(0,15rem)_minmax(0,1fr)] items-start gap-6 max-md:grid-cols-1">
      <div className="grid gap-3 md:sticky md:top-4">
        <figure
          aria-label="Preview"
          className={cn(
            "relative grid aspect-square place-items-center overflow-hidden rounded-(--fr-radius-card) border border-(--fr-card-border) p-3 max-md:mx-auto max-md:w-60",
            problems.length > 0 && "border-destructive",
          )}
          style={{ background: design.background }}
        >
          {preview.data ? (
            <img
              data-qr-preview=""
              src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(preview.data.svg)}`}
              alt={`QR code preview for /go/${linkKey}`}
              className={cn(
                "size-full object-contain transition-opacity",
                drawing && "opacity-70",
              )}
            />
          ) : preview.isError ? (
            <span className="text-muted-foreground">
              The preview didn't load.
            </span>
          ) : (
            <Spinner />
          )}
        </figure>
        {problems.length > 0 ? (
          <Alert tone="danger" title="Won't scan">
            {problems.join(" ")}
          </Alert>
        ) : (
          preview.data && (
            <p className="text-(--fr-text-muted)">
              Checked: phones read this design.
            </p>
          )
        )}
      </div>
      <div className="grid gap-4">
        <Field label="Colour" htmlFor={ids.color}>
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              type="single"
              aria-label="Colour"
              value={design.color ? "custom" : "ink"}
              disabled={readOnly}
              className="w-auto"
              onValueChange={(value) =>
                value &&
                set("color", value === "ink" ? "" : design.color || "#141b33")
              }
            >
              <SegmentedItem value="ink" className="flex-none px-2.5">
                Site's ink
              </SegmentedItem>
              <SegmentedItem value="custom" className="flex-none px-2.5">
                Pick one
              </SegmentedItem>
            </Segmented>
            {design.color && (
              <div className="w-32">
                <ColourInput
                  id={ids.color}
                  label="Colour"
                  value={design.color}
                  disabled={readOnly}
                  onChange={(value) => set("color", value)}
                />
              </div>
            )}
          </div>
        </Field>
        <Field
          label="Background"
          htmlFor={ids.background}
          hint="Dark codes on light backgrounds scan best."
        >
          <div className="w-32">
            <ColourInput
              id={ids.background}
              label="Background"
              value={design.background}
              disabled={readOnly}
              onChange={(value) => set("background", value)}
            />
          </div>
        </Field>
        <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
          <Field label="Modules">
            <Segmented
              type="single"
              aria-label="Modules"
              value={design.dots}
              disabled={readOnly}
              className="w-full"
              onValueChange={(value) =>
                value && set("dots", value as QrDotStyle)
              }
            >
              {qrDotStyles.map((style) => (
                <SegmentedItem key={style} value={style}>
                  {qrDotLabels[style]}
                </SegmentedItem>
              ))}
            </Segmented>
          </Field>
          <Field label="Corners">
            <Segmented
              type="single"
              aria-label="Corners"
              value={design.eyes}
              disabled={readOnly}
              className="w-full"
              onValueChange={(value) =>
                value && set("eyes", value as QrEyeStyle)
              }
            >
              {qrEyeStyles.map((style) => (
                <SegmentedItem key={style} value={style}>
                  {qrEyeLabels[style]}
                </SegmentedItem>
              ))}
            </Segmented>
          </Field>
        </div>
        <Field
          label="In the middle"
          hint={
            noMark ? (
              <>
                The site has no icon yet, so the middle stays clear. Add one in{" "}
                <Link
                  to="/admin/site"
                  search={{ find: "site.appIcon" }}
                  className="underline underline-offset-2"
                >
                  Site settings
                </Link>
                .
              </>
            ) : design.logo === "mark" ? (
              "The site's app icon, else its favicon."
            ) : undefined
          }
        >
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              type="single"
              aria-label="In the middle"
              value={design.logo}
              disabled={readOnly}
              className="w-auto"
              onValueChange={(value) => {
                if (!value) return;
                set("logo", value as QrLogoMode);
                if (value === "custom" && !design.logoSrc) setPicking(true);
              }}
            >
              {qrLogoModes.map((mode) => (
                <SegmentedItem
                  key={mode}
                  value={mode}
                  className="flex-none px-2.5"
                >
                  {qrLogoLabels[mode]}
                </SegmentedItem>
              ))}
            </Segmented>
            {design.logo === "custom" && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={readOnly}
                onClick={() => setPicking(true)}
              >
                {design.logoSrc ? (
                  <img
                    src={design.logoSrc}
                    alt=""
                    className="size-4 rounded-xs object-cover"
                  />
                ) : (
                  <ImageIcon />
                )}
                {design.logoSrc ? "Change image" : "Choose image"}
              </Button>
            )}
          </div>
        </Field>
        <Field
          label="Frame"
          htmlFor={ids.frame}
          hint="A call to action under the code, such as “Scan to book”. Blank for none."
        >
          <Input
            id={ids.frame}
            value={design.frame}
            maxLength={32}
            disabled={readOnly}
            placeholder="Scan to book"
            onChange={(event) => set("frame", event.target.value)}
          />
        </Field>
        <QrDownloads
          linkId={linkId}
          unsaved={unsaved}
          className="border-(--fr-card-border) border-t pt-4"
        />
      </div>
      <MediaPicker
        open={picking}
        onOpenChange={setPicking}
        onPick={(asset) => {
          onChange({ ...design, logo: "custom", logoSrc: asset.url });
          setPicking(false);
        }}
      />
    </div>
  );
}

/**
 * A link's QR code in its saved design, to download: the SVG, PNGs and
 * print sheets. An affiliate's link (part C2) has these alone.
 */
export function QrDownloads({
  linkId,
  unsaved = false,
  className,
}: {
  linkId: string;
  /** The design differs from the saved one, which downloads draw. */
  unsaved?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("grid gap-2", className)}>
      <span className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-[550] text-foreground">Download</span>
        {unsaved && (
          <span className="text-(--fr-warning)">
            Save to download this design.
          </span>
        )}
      </span>
      <div className="flex flex-wrap items-center gap-1.5">
        <DownloadLink
          href={qrFile(linkId, "qr.svg", { download: true })}
          disabled={unsaved}
        >
          <Download />
          SVG
        </DownloadLink>
        {qrPngSizes.map((size) => (
          <DownloadLink
            key={size}
            href={qrFile(linkId, "qr.png", { size })}
            disabled={unsaved}
          >
            {size === qrPngSizes[0] && <Download />}
            PNG {size}
          </DownloadLink>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {qrSheetSizeIds.map((paper) => (
          <DownloadLink
            key={paper}
            href={qrFile(linkId, "qr.pdf", { paper })}
            disabled={unsaved}
          >
            {paper === qrSheetSizeIds[0] && <Printer />}
            Print sheet {qrSheetSizes[paper].label}
          </DownloadLink>
        ))}
      </div>
      <p className="text-(--fr-text-muted)">
        The print sheet is a PDF with the code and the short link under it, at
        300 dpi.
      </p>
    </div>
  );
}

function DownloadLink({
  href,
  disabled,
  children,
}: {
  href: string;
  disabled: boolean;
  children: React.ReactNode;
}) {
  if (disabled)
    return (
      <Button type="button" variant="secondary" size="sm" disabled>
        {children}
      </Button>
    );
  return (
    <Button asChild variant="secondary" size="sm">
      <a href={href} download>
        {children}
      </a>
    </Button>
  );
}
