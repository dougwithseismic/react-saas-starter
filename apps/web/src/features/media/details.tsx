/*
 * The selected file in Admin → Media: its preview with the focal point,
 * alt text, name and folder, where it's used, and replace, copy, download
 * and delete. A video also has its description, poster, captions and other
 * format (PRD 89, video-details.tsx). Delete waits until nothing uses the
 * file. Viewers can look, but not download originals (they keep a photo's
 * location).
 */
import {
  type MediaAsset,
  type MediaFocus,
  type MediaUpdate,
  mediaAcceptFor,
  mediaAssetSchema,
  mediaBulkRestoreResultSchema,
  mediaLimits,
} from "@repo/contracts";
import {
  Button,
  ConfirmAction,
  Input,
  PanelRow,
  PanelSection,
  Progress,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Copy, Download, ExternalLink, RefreshCw, Undo2 } from "lucide-react";
import {
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post, remove } from "../../lib/api";
import { Fact, Inspector } from "../admin/list";
import { formatDate } from "../billing/copy";
import { purgeDate } from "./bulk";
import { currentFile } from "./poster";
import { mediaAssetOptions, mediaKey, refreshMedia } from "./queries";
import { ReplaceEverywhere } from "./replace-uses";
import { AssetThumb, FileButton, typeLabel } from "./tiles";
import { uploadMedia } from "./upload";
import { UsageLink, usageIcon } from "./usage";
import { VideoCompanions } from "./video-details";

/** Copies the full address, for pasting anywhere. */
function copyAddress(asset: MediaAsset) {
  void navigator.clipboard
    .writeText(new URL(asset.url, window.location.origin).href)
    .then(() => toast.success("Address copied"))
    .catch(() => toast.error("Your browser didn't allow copying"));
}

const percent = (value: number) => Math.round(value * 100);
/** Between 0 and 1, to two places. */
const clamp = (value: number) =>
  Math.min(1, Math.max(0, Math.round(value * 100) / 100));

/**
 * Where the subject is: clicked on the preview, or moved with the arrow keys.
 * Pages crop around it when the frame's shape differs from the image's.
 */
function FocusPicker({
  asset,
  disabled,
  onChange,
}: {
  asset: MediaAsset;
  disabled: boolean;
  onChange: (focus: MediaFocus | null) => void;
}) {
  const [focus, setFocus] = useState<MediaFocus>(
    asset.focus ?? { x: 0.5, y: 0.5 },
  );
  useEffect(() => setFocus(asset.focus ?? { x: 0.5, y: 0.5 }), [asset.focus]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const commit = (next: MediaFocus, wait = 0) => {
    setFocus(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => onChange(next), wait);
  };
  const place = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    const box = event.currentTarget.getBoundingClientRect();
    commit({
      x: clamp((event.clientX - box.left) / box.width),
      y: clamp((event.clientY - box.top) / box.height),
    });
  };
  const nudge = (event: KeyboardEvent<HTMLButtonElement>) => {
    const step = event.shiftKey ? 0.1 : 0.05;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    commit({ x: clamp(focus.x + move[0]), y: clamp(focus.y + move[1]) }, 400);
  };
  const ratio =
    asset.width && asset.height ? `${asset.width} / ${asset.height}` : "1";
  return (
    <div className="grid gap-1.5">
      <div
        className="relative max-h-70 w-full overflow-hidden rounded-(--fr-radius) bg-(--fr-input)"
        style={{ aspectRatio: ratio }}
        onPointerDown={place}
      >
        <img
          src={asset.thumb}
          srcSet={`${asset.thumb} 320w, ${asset.src} ${asset.renditions.at(-1)?.width ?? asset.width ?? 640}w`}
          sizes="260px"
          alt=""
          className="size-full object-contain"
          draggable={false}
        />
        <button
          type="button"
          disabled={disabled}
          aria-label={`Focal point, ${percent(focus.x)}% across and ${percent(focus.y)}% down. Click the image or use the arrow keys to move it.`}
          onKeyDown={nudge}
          className="-translate-x-1/2 -translate-y-1/2 absolute size-5 rounded-full border-2 border-white bg-tint/60 shadow-[0_0_0_1px_#0006,0_2px_6px_#0005] outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-0"
          style={{ left: `${focus.x * 100}%`, top: `${focus.y * 100}%` }}
        />
      </div>
      <p className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
        {asset.focus
          ? `Focus ${percent(asset.focus.x)}% across, ${percent(asset.focus.y)}% down`
          : "Click the subject so crops keep it in frame."}
        {asset.focus && !disabled && (
          <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
            Centre
          </Button>
        )}
      </p>
    </div>
  );
}

/**
 * A text property saved when it loses focus or Enter is pressed, unless
 * `check` gives a reason not to (shown as a toast).
 */
function SavedText({
  label,
  value,
  multiline,
  maxLength,
  disabled,
  hint,
  placeholder,
  options,
  check,
  onSave,
}: {
  label: string;
  value: string;
  multiline?: boolean;
  maxLength: number;
  disabled: boolean;
  hint?: string;
  placeholder?: string;
  /** Values to suggest as it's typed. */
  options?: string[];
  check?: (value: string) => string | null;
  onSave: (value: string) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const save = () => {
    const next = draft.trim();
    if (next === value) return;
    const problem = check?.(next);
    if (problem) toast.error(problem);
    else onSave(next);
  };
  const Control = multiline ? Textarea : Input;
  return (
    <div className="grid gap-1 px-2.5 pb-2.5">
      <label htmlFor={id} className="text-label">
        {label}
      </label>
      <Control
        id={id}
        value={draft}
        placeholder={placeholder}
        list={options ? `${id}-options` : undefined}
        maxLength={maxLength}
        disabled={disabled}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (!multiline || event.metaKey)) {
            event.preventDefault();
            save();
          }
          if (event.key === "Escape") setDraft(value);
        }}
      />
      {options && (
        <datalist id={`${id}-options`}>
          {options.map((option) => (
            <option key={option} value={option} />
          ))}
        </datalist>
      )}
      {hint && (
        <p id={`${id}-hint`} className="text-[11px] text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}

export function MediaDetails({
  id,
  placeholder,
  folders,
  readOnly,
  storageReady = true,
  onClose,
}: {
  id: string;
  /** The row from the list, shown while the full file loads. */
  placeholder?: MediaAsset;
  folders: string[];
  readOnly: boolean;
  /** False while uploads are off (no bucket or MEDIA_DIR in production). */
  storageReady?: boolean;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const asset = useQuery({
    ...mediaAssetOptions(id),
    placeholderData: placeholder,
  });
  const [replacing, setReplacing] = useState<number | null>(null);
  const preview = useRef<HTMLVideoElement | null>(null);
  const refresh = () => refreshMedia(queryClient);
  const saved = (asset: MediaAsset) => {
    queryClient.setQueryData(mediaAssetOptions(id).queryKey, asset);
    void refresh();
  };
  const update = useMutation({
    mutationFn: (change: MediaUpdate) =>
      post(
        `/api/admin/media/${encodeURIComponent(id)}`,
        mediaAssetSchema,
        change,
        "PATCH",
      ),
    onSuccess: (saved) => {
      queryClient.setQueryData(mediaAssetOptions(id).queryKey, saved);
      void refresh();
    },
    onError: (error) => toast.error(error.message),
  });
  const replace = useMutation({
    mutationFn: (file: File) =>
      uploadMedia(file, { replace: id, onProgress: setReplacing }),
    onSuccess: (saved) => {
      queryClient.setQueryData(mediaAssetOptions(id).queryKey, saved);
      void refresh();
      toast.success("Replaced. Pages show the new file now.");
    },
    onError: (error) => toast.error(error.message),
    onSettled: () => setReplacing(null),
  });
  const restore = useMutation({
    mutationFn: () =>
      post("/api/admin/media/bulk/restore", mediaBulkRestoreResultSchema, {
        ids: [id],
      }),
    onSuccess: ({ restored }) => {
      toast.success(
        restored.length > 1
          ? `Restored, with ${restored.length - 1} that ${restored.length === 2 ? "goes" : "go"} with it`
          : "Restored",
      );
      onClose();
      void queryClient.invalidateQueries({ queryKey: mediaKey });
    },
    onError: (error) => toast.error(error.message),
  });
  const destroy = useMutation({
    mutationFn: () => remove(`/api/admin/media/${encodeURIComponent(id)}`),
    onSuccess: () => {
      toast.success("Deleted");
      onClose();
      void refresh();
    },
    onError: (error) => toast.error(error.message),
  });
  const data = asset.data;
  return (
    <Inspector title={data?.filename ?? "File"} onClose={onClose}>
      {asset.isError && !data ? (
        <div className="p-2.5">
          <QueryError error={asset.error} retry={() => asset.refetch()} />
        </div>
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <div className="px-2.5 pb-2.5">
            {data.kind === "image" && data.renditions.length ? (
              <FocusPicker
                key={data.revision}
                asset={data}
                disabled={readOnly}
                onChange={(focus) => update.mutate({ focus })}
              />
            ) : data.kind === "video" ? (
              // biome-ignore lint/a11y/useMediaCaption: captions show when the video has them
              <video
                ref={preview}
                // Same origin as the admin, so a frame can be used as the poster.
                src={currentFile(data)}
                poster={data.video?.poster?.src}
                controls
                preload="metadata"
                playsInline
                className="max-h-60 w-full rounded-(--fr-radius) bg-black"
              >
                {data.video?.captions && (
                  <track
                    kind="captions"
                    src={data.video.captions.src}
                    label="Captions"
                    default
                  />
                )}
              </video>
            ) : data.kind === "audio" && !readOnly ? (
              // Podcast audio (PRD 122) isn't served at /media: an admin
              // hears the original.
              // biome-ignore lint/a11y/useMediaCaption: an episode's audio, with its notes on the post
              <audio
                src={`/api/admin/media/${encodeURIComponent(id)}/original`}
                controls
                preload="metadata"
                className="w-full"
              />
            ) : (
              <AssetThumb
                asset={data}
                className="aspect-video w-full rounded-(--fr-radius)"
              />
            )}
            {replacing !== null && (
              <div className="mt-2 grid gap-1">
                <Progress label="Replacing the file" value={replacing * 100} />
                <span className="text-[11px] text-muted-foreground">
                  {replacing >= 1 ? "Making sizes…" : "Uploading the new file…"}
                </span>
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5 px-2.5 pb-2.5">
            {/* Audio has no public address: episodes' feeds and pages
                check who may listen (PRD 122). */}
            {data.kind !== "audio" && (
              <>
                <Button variant="secondary" onClick={() => copyAddress(data)}>
                  <Copy />
                  Copy address
                </Button>
                <Button
                  asChild
                  variant="ghost"
                  size="icon"
                  aria-label="Open the file in a new tab"
                >
                  <a href={data.src} target="_blank" rel="noreferrer">
                    <ExternalLink />
                  </a>
                </Button>
              </>
            )}
            {!readOnly && (
              <Button
                asChild
                variant="ghost"
                size="icon"
                aria-label="Download the original"
              >
                <a
                  href={`/api/admin/media/${encodeURIComponent(id)}/original`}
                  download
                >
                  <Download />
                </a>
              </Button>
            )}
          </div>
          {data.deletedAt && (
            <div className="grid gap-2 border-border border-b p-2.5">
              <p className="font-[550] text-foreground">In the bin</p>
              <p className="text-[11px] text-muted-foreground">
                It still works wherever it's used. It will be removed for good
                on {purgeDate(data.deletedAt)}, unless you restore it first. If
                something is using it on that day, it isn't removed: it's put
                back in the library instead.
              </p>
              {!readOnly && (
                <Button
                  variant="secondary"
                  loading={restore.isPending}
                  onClick={() => restore.mutate()}
                >
                  <Undo2 />
                  Restore
                </Button>
              )}
            </div>
          )}
          <PanelSection title="Details">
            {data.kind === "image" && (
              <SavedText
                label="Alt text"
                multiline
                value={data.alt}
                maxLength={mediaLimits.alt}
                disabled={readOnly || update.isPending}
                hint={
                  data.alt
                    ? "Pages show this unless an image sets its own."
                    : "Say what the image shows, for people who can't see it. Leave it empty only for decoration."
                }
                onSave={(alt) => update.mutate({ alt })}
              />
            )}
            {data.kind === "video" && (
              <SavedText
                label="Description"
                multiline
                value={data.alt}
                maxLength={mediaLimits.alt}
                disabled={readOnly || update.isPending}
                hint="What the video shows, in a sentence: its name for screen readers and in search results, unless a block names it."
                onSave={(alt) => update.mutate({ alt })}
              />
            )}
            <SavedText
              label="Name"
              value={data.filename}
              maxLength={mediaLimits.filename}
              disabled={readOnly || update.isPending}
              check={(filename) => (filename ? null : "Give the file a name")}
              onSave={(filename) => update.mutate({ filename })}
            />
            <SavedText
              label="Folder"
              value={data.folder}
              placeholder="No folder"
              options={folders}
              maxLength={mediaLimits.folder}
              disabled={readOnly || update.isPending}
              check={(folder) =>
                folder.includes("/")
                  ? "Folder names can't contain slashes"
                  : null
              }
              onSave={(folder) => update.mutate({ folder })}
            />
            <Fact label="Type">{typeLabel(data)}</Fact>
            <Fact label="Size">
              {data.width && data.height
                ? `${data.width} × ${data.height} px`
                : "—"}
            </Fact>
            {data.renditions.length > 0 && (
              <Fact label="Sizes">
                <span
                  title={`WebP widths pages choose from: ${data.renditions.map((each) => each.width).join(", ")}`}
                >
                  {data.renditions.length} WebP,{" "}
                  {data.renditions.length > 1
                    ? `${data.renditions[0]?.width}–${data.renditions.at(-1)?.width}px`
                    : `${data.renditions[0]?.width}px`}
                </span>
              </Fact>
            )}
            <Fact label="Uploaded">{formatDate(data.createdAt)}</Fact>
            {data.uploadedBy && (
              <Fact label="By">
                <span title={data.uploadedBy.name}>{data.uploadedBy.name}</span>
              </Fact>
            )}
          </PanelSection>
          {data.kind === "video" && (
            <VideoCompanions
              asset={data}
              preview={preview}
              readOnly={readOnly}
              storageReady={storageReady}
              onSaved={saved}
            />
          )}
          <PanelSection
            title={`Used on${data.usedOn.length ? ` (${data.usedOn.length})` : ""}`}
          >
            {data.usedOn.length === 0 ? (
              <p className="px-2.5 text-muted-foreground">
                Not on any page yet. Pick it from an image field in the editor,
                or paste its address.
              </p>
            ) : (
              data.usedOn.map((usage) => {
                const Icon = usageIcon[usage.type];
                return (
                  <PanelRow
                    key={`${usage.type}-${usage.id}`}
                    asChild
                    icon={<Icon />}
                    label={usage.title}
                    trailing={usage.path}
                  >
                    <UsageLink usage={usage} />
                  </PanelRow>
                );
              })
            )}
          </PanelSection>
          {!readOnly && !data.deletedAt && (
            <div className="grid gap-2 border-border border-t p-2.5">
              {storageReady ? (
                <>
                  <FileButton
                    variant="secondary"
                    accept={mediaAcceptFor(data.kind)}
                    inputLabel="Replacement file"
                    loading={replace.isPending}
                    onFiles={([file]) => file && replace.mutate(file)}
                  >
                    <RefreshCw />
                    Replace file
                  </FileButton>
                  <p className="text-[11px] text-muted-foreground">
                    Keeps the address, so every page shows the new file.
                  </p>
                </>
              ) : (
                <p className="text-[11px] text-muted-foreground">
                  Replacing is off until media storage is set up.
                </p>
              )}
              {data.usedOn.length > 0 && <ReplaceEverywhere asset={data} />}
              {data.usedOn.length ? (
                <p className="text-[11px] text-muted-foreground">
                  To delete it, take it off the{" "}
                  {data.usedOn.every((usage) => usage.type === "page")
                    ? "page"
                    : "place"}
                  {data.usedOn.length === 1 ? "" : "s"} above first.
                </p>
              ) : (
                <ConfirmAction
                  title={`Delete ${data.filename}?`}
                  description="It's removed from the library and its address stops working. This can't be undone."
                  confirmLabel="Delete"
                  disabled={destroy.isPending}
                  onConfirm={() => destroy.mutate()}
                >
                  Delete file
                </ConfirmAction>
              )}
            </div>
          )}
          <div className="p-2.5">
            <Button asChild variant="ghost" className="w-full justify-start">
              <Link to="/admin/audit" search={{ targetId: id }}>
                Changes to this file
              </Link>
            </Button>
          </div>
        </>
      )}
    </Inspector>
  );
}
