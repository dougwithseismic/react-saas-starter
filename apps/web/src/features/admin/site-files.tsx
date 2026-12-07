/*
 * Admin → Site settings → Files (PRD 80, part E): small text files at the
 * addresses outside services read them from, such as /ads.txt for ad
 * networks and /.well-known/security.txt for security researchers.
 */
import {
  cleanFilePath,
  fileContentType,
  filePresets,
  isReadOnly,
  type SiteFileInput,
  type SiteFileSummary,
  siteFileInputSchema,
  siteFileLimits,
  siteFileSchema,
} from "@repo/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Input,
  SettingsCard,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ExternalLink,
  FileText,
  Pencil,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import { useId, useRef, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { api, post, remove } from "../../lib/api";
import { relativeTime } from "../account/shared";
import { sessionOptions } from "../auth/queries";
import { count } from "../experiments/queries";
import { siteFilesOptions } from "./queries";

/** The files the site makes itself, which a file here can't replace. */
const madeBySite = [
  "/robots.txt",
  "/sitemap.xml",
  "/llms.txt",
  "/llms-full.txt",
];

const one = (path: string) =>
  `/api/admin/site/files/one?path=${encodeURIComponent(path)}`;
const at = (path: string) =>
  `/api/admin/site/files?path=${encodeURIComponent(path)}`;
const size = (bytes: number) =>
  bytes < 1024 ? `${count(bytes)} bytes` : `${(bytes / 1024).toFixed(1)} KB`;
const kind = (contentType: string) => contentType.split(";")[0];

function useRefreshFiles() {
  const queryClient = useQueryClient();
  return () =>
    void queryClient.invalidateQueries({ queryKey: siteFilesOptions.queryKey });
}

/** Adds or edits one file: where it goes and what it says. */
function FileDialog({
  editing,
  onClose,
}: {
  /** The file being edited, or null for a new one. */
  editing: { path: string; content: string } | null;
  onClose: () => void;
}) {
  const refresh = useRefreshFiles();
  const ids = { path: useId(), content: useId() };
  const [draft, setDraft] = useState<SiteFileInput>(
    () => editing ?? { path: "", content: "" },
  );
  const [tried, setTried] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const parsed = siteFileInputSchema.safeParse(draft);
  const errors: Partial<Record<"path" | "content", string>> = {};
  if (!parsed.success)
    for (const issue of parsed.error.issues) {
      const field = issue.path[0] as "path" | "content";
      errors[field] ??= issue.message;
    }
  const path = cleanFilePath(draft.path);
  const show = (field: "path" | "content") =>
    (tried || draft[field] !== "") && errors[field];
  const save = useMutation({
    mutationFn: () =>
      post(
        "/api/admin/site/files",
        siteFileSchema,
        { ...draft, previousPath: editing?.path },
        "PUT",
      ),
    onSuccess: (saved) => {
      refresh();
      toast.success(`${saved.path} is live`, {
        action: {
          label: "Open",
          onClick: () => window.open(saved.path, "_blank", "noopener"),
        },
      });
      onClose();
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <Dialog open onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent className="w-[min(640px,calc(100%-32px))]">
        <DialogTitle>
          {editing ? `Edit ${editing.path}` : "Add a file"}
        </DialogTitle>
        <DialogDescription>
          Paste the text a service gave you, or choose the file. It's live at
          its address as soon as you save.
        </DialogDescription>
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            setTried(true);
            if (parsed.success) save.mutate();
          }}
        >
          {!editing && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-(--fr-text-muted) text-xs">Start from</span>
              {filePresets.map((preset) => (
                <Button
                  key={preset.path}
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setDraft({ path: preset.path, content: preset.content })
                  }
                >
                  {preset.label}
                </Button>
              ))}
            </div>
          )}
          <Field
            label="Address"
            htmlFor={ids.path}
            hint="At the top level, like /ads.txt, or under /.well-known/."
            error={show("path") || null}
          >
            <Input
              id={ids.path}
              value={draft.path}
              placeholder="/ads.txt"
              spellCheck={false}
              autoCapitalize="off"
              autoFocus={!editing}
              className="font-mono text-[12px]"
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  path: event.target.value,
                }))
              }
            />
          </Field>
          <Field
            label="Contents"
            htmlFor={ids.content}
            labelAction={
              <span
                className={
                  draft.content.length > siteFileLimits.content
                    ? "text-destructive tabular-nums"
                    : "text-(--fr-text-muted) tabular-nums"
                }
              >
                {count(draft.content.length)} / {count(siteFileLimits.content)}
              </span>
            }
            hint={
              draft.path && !errors.path
                ? `Sent as ${kind(fileContentType(path, draft.content))}.`
                : undefined
            }
            error={show("content") || null}
          >
            <Textarea
              id={ids.content}
              value={draft.content}
              rows={10}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              className="font-mono text-[12px] leading-relaxed"
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  content: event.target.value,
                }))
              }
            />
          </Field>
          <DialogFooter className="items-center">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="mr-auto"
              onClick={() => picker.current?.click()}
            >
              <Upload className="size-3.5" />
              Choose a file
            </Button>
            <input
              ref={picker}
              type="file"
              accept=".txt,.json,.xml,.html,.webmanifest,text/*,application/json"
              className="hidden"
              onChange={(event) => {
                const picked = event.target.files?.[0];
                event.target.value = "";
                if (!picked) return;
                if (picked.size > siteFileLimits.content * 4) {
                  toast.error(
                    "That file is too big: up to 100,000 characters.",
                  );
                  return;
                }
                void picked.text().then((content) =>
                  setDraft((current) => ({
                    // A new file takes its name; an edited one keeps its address.
                    path: current.path || `/${picked.name}`,
                    content,
                  })),
                );
              }}
            />
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              {editing ? "Save" : "Add file"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function FileRow({
  file,
  readOnly,
  onEdit,
}: {
  file: SiteFileSummary;
  readOnly: boolean;
  onEdit: (path: string) => void;
}) {
  const refresh = useRefreshFiles();
  // Deleting keeps the contents, so Undo puts the file back as it was.
  const drop = useMutation({
    mutationFn: async () => {
      const kept = await api(one(file.path), siteFileSchema);
      await remove(at(file.path));
      return kept;
    },
    onSuccess: (kept) => {
      refresh();
      toast.success(`${file.path} deleted`, {
        action: {
          label: "Undo",
          onClick: () =>
            void post(
              "/api/admin/site/files",
              siteFileSchema,
              { path: kept.path, content: kept.content },
              "PUT",
            )
              .then(refresh)
              .catch((error: Error) => toast.error(error.message)),
        },
      });
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <li className="flex items-center gap-3 border-(--fr-card-border) border-b px-3.25 py-2.5 last:border-b-0">
      <FileText className="size-3.5 shrink-0 text-(--fr-text-muted)" />
      <span className="grid min-w-0 flex-1 gap-0.5">
        <a
          href={file.path}
          target="_blank"
          rel="noreferrer"
          title="Open the live file"
          className="inline-flex min-w-0 items-center gap-1 truncate font-mono text-[12px]"
        >
          {file.path}
          <ExternalLink className="size-3 shrink-0" />
        </a>
        <span className="text-(--fr-text-muted)">
          {kind(file.contentType)} · {size(file.size)} · changed{" "}
          {relativeTime(file.updatedAt)}
        </span>
      </span>
      {!readOnly && (
        <span className="flex shrink-0 gap-0.5">
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Edit ${file.path}`}
            onClick={() => onEdit(file.path)}
          >
            <Pencil className="size-3.5" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Delete ${file.path}`}
            loading={drop.isPending}
            onClick={() => drop.mutate()}
          >
            <Trash2 className="size-3.5" />
          </Button>
        </span>
      )}
    </li>
  );
}

export function FilesCard() {
  const list = useQuery(siteFilesOptions);
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const [dialog, setDialog] = useState<
    { path: string; content: string } | "new" | null
  >(null);
  const open = useMutation({
    mutationFn: (path: string) => api(one(path), siteFileSchema),
    onSuccess: (file) => setDialog({ path: file.path, content: file.content }),
    onError: (error) => toast.error(error.message),
  });
  const files = list.data?.files ?? [];
  const full = files.length >= siteFileLimits.files;
  return (
    <div id="files" className="scroll-mt-4">
      <SettingsCard
        find="files"
        title="Files"
        description="Put a file where a service looks for it: ads.txt for ad networks, security.txt for security researchers, app links for your mobile app, or a verification file."
        className="gap-0 p-0"
      >
        {!readOnly && (
          <div className="flex items-center gap-2 border-(--fr-card-border) border-b px-3.25 py-2">
            <span className="text-(--fr-text-muted) text-xs">
              {count(files.length)} of {count(siteFileLimits.files)}
            </span>
            <span className="flex-1" />
            <Button
              size="sm"
              disabled={full || list.isPending}
              title={full ? "Delete a file to add another" : undefined}
              onClick={() => setDialog("new")}
            >
              <Plus className="size-3.5" />
              Add a file
            </Button>
          </div>
        )}
        {list.isPending ? (
          <div className="p-3.25">
            <Loading />
          </div>
        ) : list.isError ? (
          <div className="p-3.25">
            <QueryError error={list.error} retry={() => list.refetch()} />
          </div>
        ) : files.length === 0 ? (
          <p className="p-3.25 text-muted-foreground">
            No files yet. Add one when a service asks you to put a file on your
            site.
          </p>
        ) : (
          <ul className="m-0 grid list-none p-0">
            {files.map((file) => (
              <FileRow
                key={file.path}
                file={file}
                readOnly={readOnly}
                onEdit={(path) => open.mutate(path)}
              />
            ))}
          </ul>
        )}
        <p className="border-(--fr-card-border) border-t px-3.25 py-2 text-(--fr-text-muted) text-xs">
          The site makes{" "}
          {madeBySite.map((path, index) => (
            <span key={path}>
              {index > 0 && ", "}
              <a
                href={path}
                target="_blank"
                rel="noreferrer"
                className="font-mono"
              >
                {path}
              </a>
            </span>
          ))}{" "}
          itself, from your pages and Site settings.
        </p>
      </SettingsCard>
      {dialog && (
        <FileDialog
          editing={dialog === "new" ? null : dialog}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}
