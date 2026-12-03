/*
 * Explore (PRD 109): asking the admin's own agent for variants of the
 * component in view, and the tasks asked. The server keeps the task and
 * calls no model; the agent picks it up over MCP. With no agent connected
 * the task waits, and the panel shows the prompt to paste and the command
 * that connects Claude Code.
 */
import {
  codeVariantSlug,
  type DesignTask,
  type DesignTaskAskPreset,
  type DesignTaskFile,
  type DesignTaskView,
  designTaskAskPresets,
  designTaskImagePresets,
  designTaskImageTypes,
  designTaskLimits,
  designTaskPresetLabels,
  designTaskPrompt,
  designTaskStatusLabels,
  isOpenDesignTask,
  isReadOnly,
  isVariantFile,
  reviewBoardPath,
} from "@repo/contracts";
import {
  Badge,
  Button,
  CheckboxField,
  Field,
  PanelSection,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  toast,
} from "@repo/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ImagePlus, X } from "lucide-react";
import { type ReactNode, useId, useRef, useState } from "react";
import { relativeTime } from "../../account/shared";
import {
  AgentPrompt,
  AgentToolMode,
  ConnectClaudeCode,
  useAgentTool,
} from "../../agent-tools/agent-handoff";
import { sessionOptions } from "../../auth/queries";
import { PathLink } from "../annotate/panel";
import { plural } from "../layout";
import { designManifestOptions } from "../queries";
import { PullRequestLink } from "../ship/pull-request";
import {
  createDesignTask,
  designTasksOptions,
  setDesignTaskStatus,
  type TaskScreenshot,
} from "./queries";

const saveTool = "save_component_variants";
const statusTool = "update_design_task";

const statusBadge = {
  open: "neutral",
  in_progress: "tint",
  needs_input: "warning",
  done: "success",
  cancelled: "label",
} as const;

const presetHints: Record<DesignTaskAskPreset, string> = {
  alternatives: "Different takes on it, side by side with Current.",
  polish: "Spacing, type, alignment and states, keeping what it does.",
  screenshot: "Match an image you add.",
  figma: "Match a frame exported from Figma.",
  states: "Every state it's missing: empty, loading, error, long text.",
  feature: "Something it doesn't do yet. Say what below.",
};

export function ExplorePanel({
  target,
  name,
  view,
  capture,
  extra,
}: {
  /** The component view's id, or null to ask for a new component. */
  target: string | null;
  name: string;
  /** What's in view, sent with the task. */
  view: DesignTaskView;
  /** Screenshots of the frames in view, when the view has them. */
  capture?: () => Promise<TaskScreenshot[]>;
  /** Something else to send, as the tokens changed in the tokens panel. */
  extra?: { label: string; text: string };
}) {
  const queryClient = useQueryClient();
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const tasks = useQuery(designTasksOptions(target ?? undefined));
  // A new component (no target) is only ever a new feature.
  const [preset, setPreset] = useState<DesignTaskAskPreset>(
    target ? "alternatives" : "feature",
  );
  const [count, setCount] = useState<number>(designTaskLimits.count.default);
  const [text, setText] = useState("");
  const [image, setImage] = useState<File | null>(null);
  const [shots, setShots] = useState(true);
  const [withExtra, setWithExtra] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textId = useId();
  const needsImage = designTaskImagePresets.includes(preset);

  const ask = async () => {
    setError(null);
    if (needsImage && !image) {
      setError("Add the image for the agent to match.");
      return;
    }
    setSending(true);
    try {
      const screenshots = shots && capture ? await capture() : [];
      const words = [
        text.trim(),
        withExtra && extra ? `${extra.label}:\n${extra.text}` : "",
      ]
        .filter(Boolean)
        .join("\n\n")
        .slice(0, designTaskLimits.text);
      await createDesignTask(
        queryClient,
        {
          target,
          preset,
          ...(preset === "alternatives" ? { count } : {}),
          text: words,
          view,
        },
        { image: needsImage ? image : null, screenshots },
      );
      setText("");
      setImage(null);
      toast.success(
        screenshots.length
          ? `Asked your agent, with ${plural(screenshots.length, "screenshot")}`
          : "Asked your agent",
      );
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "The task couldn't be sent",
      );
    } finally {
      setSending(false);
    }
  };

  const list = tasks.data?.tasks ?? [];
  const waiting = list.find((task) => isOpenDesignTask(task.status));
  return (
    <div className="grid pb-4" data-testid="explore-panel">
      <PanelSection title="Ask your agent">
        <div className="grid gap-3 px-1.25">
          <p className="text-[11px] text-(--fr-text-muted) leading-[1.6]">
            {target
              ? `Your coding agent makes variants of ${name}. They show beside Current, and nothing on the site changes until you apply and publish one.`
              : "Your coding agent makes a new component in the repo, with a workshop file beside it."}
          </p>
          {target && (
            <Field label="What to try">
              <Select
                value={preset}
                onValueChange={(value) =>
                  setPreset(value as DesignTaskAskPreset)
                }
              >
                <SelectTrigger aria-label="What to try">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {designTaskAskPresets.map((each) => (
                    <SelectItem key={each} value={each}>
                      {designTaskPresetLabels[each]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          <p className="-mt-1 text-[11px] text-(--fr-text-muted)">
            {presetHints[preset]}
          </p>
          {preset === "alternatives" && (
            <Field label="How many">
              <Select
                value={String(count)}
                onValueChange={(value) => setCount(Number(value))}
              >
                <SelectTrigger aria-label="How many">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Array.from(
                    { length: designTaskLimits.count.most },
                    (_, index) => index + 1,
                  ).map((value) => (
                    <SelectItem key={value} value={String(value)}>
                      {value}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          <Field
            label={target ? "Anything else" : "What it should do"}
            htmlFor={textId}
            optional={Boolean(target)}
          >
            <Textarea
              id={textId}
              value={text}
              maxLength={designTaskLimits.text}
              onChange={(event) => setText(event.target.value)}
              placeholder={
                target
                  ? "Calmer, for the comparison table"
                  : "A pricing toggle for monthly and yearly"
              }
            />
          </Field>
          {needsImage && (
            <ImageInput
              image={image}
              onImage={setImage}
              label={preset === "figma" ? "Figma frame" : "Image to match"}
            />
          )}
          {capture && (
            <CheckboxField
              label="Send screenshots of what's in view"
              checked={shots}
              onCheckedChange={(value) => setShots(value === true)}
            />
          )}
          {extra && (
            <div className="grid gap-1.5">
              <CheckboxField
                label={`Send the ${extra.label.toLowerCase()}`}
                checked={withExtra}
                onCheckedChange={(value) => setWithExtra(value === true)}
              />
              <pre className="max-h-24 overflow-auto rounded-md bg-input p-1.5 font-mono text-[10px] text-(--fr-input-text)">
                {extra.text}
              </pre>
            </div>
          )}
          {error && (
            <p role="alert" className="text-[11px] text-destructive">
              {error}
            </p>
          )}
          <Button
            onClick={() => void ask()}
            disabled={sending || readOnly || (!target && !text.trim())}
          >
            {sending ? "Asking…" : "Ask your agent"}
          </Button>
          {readOnly && (
            <p className="text-[11px] text-(--fr-text-muted)">
              The demo account can look around but not ask.
            </p>
          )}
        </div>
      </PanelSection>
      {waiting && <Handoff task={waiting} />}
      <PanelSection title={target ? "Asked here" : "Asked"}>
        <TaskList
          tasks={list}
          loading={tasks.isPending}
          readOnly={readOnly}
          linked={!target}
        />
      </PanelSection>
    </div>
  );
}

/** While a task waits: the prompt to paste, and how to connect an agent. */
function Handoff({ task }: { task: DesignTask }) {
  const save = useAgentTool(saveTool);
  const status = useAgentTool(statusTool);
  return (
    <PanelSection title="Waiting for your agent">
      <div className="grid gap-2.5 px-1.25 text-[11px]">
        <p className="text-(--fr-text-muted) leading-[1.6]">
          A connected agent picks it up with list_design_tasks. Or paste this
          into one; the task stays open until it's done.
        </p>
        <AgentPrompt prompt={designTaskPrompt(task)} />
        <ConnectClaudeCode endpoint={save.endpoint} />
        <AgentToolMode
          name={saveTool}
          mode={save.mode}
          does="save the variants it makes"
        />
        <AgentToolMode
          name={statusTool}
          mode={status.mode}
          does="say how the task is going"
        />
      </div>
    </PanelSection>
  );
}

function ImageInput({
  image,
  onImage,
  label,
}: {
  image: File | null;
  onImage: (file: File | null) => void;
  label: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <Field label={label} hint="PNG, JPEG, WebP, AVIF or GIF. No SVG.">
      <div className="flex min-w-0 items-center gap-2">
        <input
          ref={input}
          type="file"
          accept={designTaskImageTypes.join(",")}
          aria-label={label}
          required
          className="sr-only"
          onChange={(event) => {
            onImage(event.target.files?.[0] ?? null);
            event.target.value = "";
          }}
        />
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => input.current?.click()}
        >
          <ImagePlus />
          {image ? "Change" : "Add an image"}
        </Button>
        {image && (
          <>
            <span className="min-w-0 truncate text-[11px] text-muted-foreground">
              {image.name}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Remove the image"
              onClick={() => onImage(null)}
            >
              <X />
            </Button>
          </>
        )}
      </div>
    </Field>
  );
}

/** The tasks asked, newest first, with what the agent said and did. */
export function TaskList({
  tasks,
  loading,
  readOnly,
  linked,
}: {
  tasks: DesignTask[];
  loading: boolean;
  readOnly: boolean;
  /** Each links to its component's view (the list of every task). */
  linked: boolean;
}) {
  if (loading)
    return (
      <p className="px-1.25 text-[11px] text-(--fr-text-muted)">Loading…</p>
    );
  if (!tasks.length)
    return (
      <p className="px-1.25 text-[11px] text-(--fr-text-muted)">
        Nothing asked yet.
      </p>
    );
  return (
    <ul className="grid gap-2 px-1.25">
      {tasks.map((task) => (
        <li key={task.id}>
          <TaskCard task={task} readOnly={readOnly} linked={linked} />
        </li>
      ))}
    </ul>
  );
}

function TaskCard({
  task,
  readOnly,
  linked,
}: {
  task: DesignTask;
  readOnly: boolean;
  linked: boolean;
}) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const open = isOpenDesignTask(task.status);
  const set = async (status: "open" | "done" | "cancelled") => {
    setBusy(true);
    try {
      await setDesignTaskStatus(queryClient, task.id, status);
    } catch (caught) {
      toast.error(
        caught instanceof Error ? caught.message : "The task wasn't changed",
      );
    } finally {
      setBusy(false);
    }
  };
  const images = [...(task.image ? [task.image] : []), ...task.screenshots];
  const title: ReactNode =
    linked && task.target ? (
      <Link
        to="/admin/design/c/$id"
        params={{ id: task.target }}
        search={{ panel: "explore" }}
        className="hover:underline"
      >
        {task.targetName}
      </Link>
    ) : linked && task.board ? (
      // An Open a pull request task's review board (PRD 112, part B).
      <PathLink href={reviewBoardPath(task.board)} className="hover:underline">
        {task.targetName}
      </PathLink>
    ) : (
      task.targetName || "New component"
    );
  return (
    <article
      aria-label={`${designTaskPresetLabels[task.preset]}: ${task.targetName || "New component"}`}
      className="grid gap-1.5 rounded-md bg-input p-2 text-[11px]"
    >
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span className="min-w-0 truncate font-[550] text-foreground">
          {designTaskPresetLabels[task.preset]}
          {task.preset === "alternatives" && ` · ${task.count}`}
          {linked && <> · {title}</>}
        </span>
        <Badge variant={statusBadge[task.status]} className="shrink-0">
          {designTaskStatusLabels[task.status]}
        </Badge>
      </div>
      {task.text && (
        <p className="line-clamp-3 whitespace-pre-line text-muted-foreground">
          {task.text}
        </p>
      )}
      {task.note && (
        <p
          className={
            task.status === "needs_input"
              ? "rounded-sm bg-(--fr-warning)/10 p-1.5 text-foreground"
              : "text-foreground"
          }
        >
          <span className="text-(--fr-text-muted)">Agent: </span>
          {task.note}
        </p>
      )}
      {images.length > 0 && (
        <div className="flex gap-1.5 overflow-x-auto">
          {images.map((each) => (
            <a
              key={each.url}
              href={each.url}
              target="_blank"
              rel="noreferrer"
              title={each.label}
              className="shrink-0"
            >
              <img
                src={each.url}
                alt={each.label}
                className="h-10 w-auto rounded-sm ring-1 ring-(--fr-card-border)"
                loading="lazy"
              />
            </a>
          ))}
        </div>
      )}
      {task.variants.length > 0 && (
        <p className="text-muted-foreground">
          {task.variants.length} variant
          {task.variants.length === 1 ? "" : "s"} saved as drafts.
        </p>
      )}
      {task.applyFrom && (
        <p className="truncate font-mono text-(--fr-text-muted)">
          {task.applyFrom}
        </p>
      )}
      {task.prUrl && <PullRequestLink url={task.prUrl} />}
      {task.files.length > 0 && (
        <ul className="grid gap-1">
          {task.files.map((file) => (
            <TaskFile key={file.path} task={task} file={file} />
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="text-(--fr-text-muted)">
          {task.createdBy?.name ? `${task.createdBy.name}, ` : ""}
          {relativeTime(task.createdAt)}
        </span>
        {!readOnly && (
          <span className="flex gap-1">
            {open ? (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void set("done")}
                >
                  Mark done
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void set("cancelled")}
                >
                  Cancel
                </Button>
              </>
            ) : (
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => void set("open")}
              >
                Ask again
              </Button>
            )}
          </span>
        )}
      </div>
    </article>
  );
}

/**
 * A file the agent attached (PRD 109, part B): a code variant opens in its
 * component's view; a new component's file opens its workshop entry once
 * the design manifest has it, that is once this build has the file.
 */
function TaskFile({ task, file }: { task: DesignTask; file: DesignTaskFile }) {
  const variant = isVariantFile(file.path);
  const manifest = useQuery({ ...designManifestOptions, enabled: !variant });
  const record = variant
    ? undefined
    : manifest.data?.records.find(
        (each) => each.file === file.path && each.name === file.name,
      );
  const discarded = task.discarded.includes(file.path);
  const link =
    variant && task.target ? (
      <Link
        to="/admin/design/c/$id"
        params={{ id: task.target }}
        search={{ variant: codeVariantSlug(file.path) }}
        className="text-foreground hover:underline"
      >
        {file.name}
      </Link>
    ) : record ? (
      <Link
        to="/admin/design/c/$id"
        params={{ id: record.id }}
        className="text-foreground hover:underline"
      >
        {file.name}
      </Link>
    ) : (
      <span className="text-foreground">{file.name}</span>
    );
  return (
    <li className="grid">
      <span className="flex min-w-0 items-center gap-1.5">
        {link}
        {discarded && <Badge variant="neutral">Discarded</Badge>}
        {!variant && !record && manifest.isSuccess && (
          <span className="text-(--fr-text-muted)">Not in this build yet</span>
        )}
      </span>
      <span className="truncate font-mono text-(--fr-text-muted)">
        {file.path}
      </span>
      {file.note && <span className="text-muted-foreground">{file.note}</span>}
    </li>
  );
}
