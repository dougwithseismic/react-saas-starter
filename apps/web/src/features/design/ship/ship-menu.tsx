/*
 * Ship (PRD 112): one button at the top right of Admin → Design. Submit for
 * review puts some of what's changed on a review board; Publish sends it
 * live through each part's own publish, unless the site publishes only
 * approved boards (part B); Open a pull request hands the code changes to
 * the admin's agent (part B). The demo viewer can open the boards but not
 * submit, publish or ask (the server refuses it too).
 */
import {
  isReadOnly,
  reviewBoardPath,
  type ShipChange,
  type ShipContentKind,
  shipContentKinds,
  shipLimits,
} from "@repo/contracts";
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Feedback,
  Field,
  Input,
  Textarea,
  toast,
} from "@repo/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { GitPullRequest, Rocket } from "lucide-react";
import { useMemo, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { sessionOptions } from "../../auth/queries";
import { plural } from "../layout";
import { PullRequestDialog } from "./pull-request";
import {
  createReviewBoard,
  shipChangesOptions,
  shipPublish,
  shipSettingsOptions,
} from "./queries";
import { ShipSides } from "./sides";
import { message, scheduledNote, toastPublished } from "./state";

type Intent = "review" | "publish" | "pull-request";

/** A menu item's second line. */
function Hint({ children }: { children: string }) {
  return <span className="text-[11px] text-muted-foreground">{children}</span>;
}

export function ShipMenu() {
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const changes = useQuery(shipChangesOptions);
  const settings = useQuery(shipSettingsOptions);
  const count = changes.data?.content.length ?? 0;
  const code = changes.data?.code.length ?? 0;
  const needsApproval = settings.data?.requireApproval === true;
  const [intent, setIntent] = useState<Intent | null>(null);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" data-ship-count={count} className="tabular-nums">
            <Rocket />
            Ship
            {count > 0 && (
              <span className="rounded-sm bg-white/20 px-1 text-[10px]">
                {count}
              </span>
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuItem
            disabled={readOnly}
            onSelect={() => setIntent("review")}
          >
            Submit for review…
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={readOnly || needsApproval}
            onSelect={() => setIntent("publish")}
          >
            <span className="grid">
              <span>Publish…</span>
              {needsApproval && (
                <Hint>Needs an approved review: publish from its board</Hint>
              )}
            </span>
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={readOnly || code === 0}
            onSelect={() => setIntent("pull-request")}
          >
            <GitPullRequest />
            <span className="grid">
              <span>Open a pull request…</span>
              <Hint>
                {!changes.data
                  ? "Through your agent"
                  : code
                    ? `${plural(code, "code change")}, through your agent`
                    : "No code changes since the last ship"}
              </Hint>
            </span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link to="/admin/design" search={{ view: "reviews" }}>
              Review boards
            </Link>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {intent === "pull-request" ? (
        <PullRequestDialog code={code} onClose={() => setIntent(null)} />
      ) : intent ? (
        <ShipDialog intent={intent} onClose={() => setIntent(null)} />
      ) : null}
    </>
  );
}

const groupTitles: Record<ShipContentKind, string> = {
  styles: "Site styles",
  component: "Components",
  page: "Pages",
};

function ShipDialog({
  intent,
  onClose,
}: {
  intent: "review" | "publish";
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const router = useRouter();
  // The badge's count can be a little behind; what's picked from can't.
  const changes = useQuery({ ...shipChangesOptions, refetchOnMount: "always" });
  const content = changes.data?.content ?? [];
  const review = intent === "review";
  const most = review ? shipLimits.changes : shipLimits.publish;
  // Everything is picked to begin with, up to what a board holds.
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const selected = useMemo(
    () => picked ?? new Set(content.slice(0, most).map((change) => change.ref)),
    [picked, content, most],
  );
  const [focused, setFocused] = useState<string | null>(null);
  const shown =
    content.find((change) => change.ref === focused) ?? content[0] ?? null;
  const [title, setTitle] = useState("");
  const [brief, setBrief] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = (ref: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(ref);
    else next.delete(ref);
    setPicked(next);
  };
  const chosen = content.filter((change) => selected.has(change.ref));
  const scheduled = scheduledNote(chosen);
  const placeholder =
    chosen.length === 1
      ? (chosen[0]?.label ?? "")
      : `${plural(chosen.length, "change")} to the site`;

  const submit = async () => {
    setPending(true);
    setError(null);
    try {
      const refs = chosen.map((change) => change.ref);
      if (review) {
        const board = await createReviewBoard(queryClient, {
          title: title.trim() || placeholder,
          brief: brief.trim(),
          changes: refs,
        });
        onClose();
        toast.success("Sent for review", {
          id: "ship",
          description: "Screenshots are being taken on the board.",
        });
        void router.navigate({
          href: `${reviewBoardPath(board.id)}?shoot=true`,
        });
      } else {
        const result = await shipPublish(queryClient, {
          changes: refs,
          ...(title.trim() ? { title: title.trim() } : {}),
        });
        onClose();
        toastPublished(result, "ship", {
          label: "Open",
          onClick: () =>
            void router.navigate({ href: reviewBoardPath(result.board.id) }),
        });
      }
    } catch (cause) {
      setError(
        message(cause, review ? "It wasn't sent" : "Nothing was published"),
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(opened) => {
        if (!opened && !pending) onClose();
      }}
    >
      <DialogContent
        data-ship-dialog={intent}
        className="max-h-[92dvh] w-[min(1080px,calc(100%-24px))] grid-rows-[auto_minmax(0,1fr)_auto] gap-4"
      >
        <div className="grid gap-1">
          <DialogTitle>
            {review ? "Submit for review" : "Publish changes"}
          </DialogTitle>
          <DialogDescription>
            {review
              ? `What's changed since the last ship. A board shows each before and after, with screenshots at three widths, for an admin to approve. Up to ${shipLimits.changes} changes.`
              : "What's changed since the last ship. Each change goes live through its own publish, with a version to restore."}
          </DialogDescription>
        </div>

        {changes.isPending ? (
          <Loading />
        ) : changes.isError ? (
          <QueryError error={changes.error} retry={() => changes.refetch()} />
        ) : content.length === 0 ? (
          <p className="rounded-lg bg-input p-4 text-muted-foreground">
            Nothing to ship: every page, component and the site's styles are
            published.
          </p>
        ) : (
          <div className="grid min-h-0 gap-4 overflow-y-auto md:grid-cols-[minmax(0,320px)_minmax(0,1fr)] md:overflow-visible">
            <div className="grid min-h-0 content-start gap-3 md:overflow-y-auto">
              {shipContentKinds.map((kind) => {
                const group = content.filter((change) => change.kind === kind);
                if (!group.length) return null;
                return (
                  <fieldset key={kind} className="grid gap-1">
                    <legend className="mb-1 font-[550] text-[11px] text-muted-foreground">
                      {groupTitles[kind]}
                    </legend>
                    {group.map((change) => (
                      <ChangeRow
                        key={change.ref}
                        change={change}
                        checked={selected.has(change.ref)}
                        disabled={
                          !selected.has(change.ref) && selected.size >= most
                        }
                        focused={shown?.ref === change.ref}
                        onCheck={(on) => toggle(change.ref, on)}
                        onFocus={() => setFocused(change.ref)}
                      />
                    ))}
                  </fieldset>
                );
              })}
              <CodeAndNotes
                code={changes.data.code.length}
                notes={changes.data.notes.length}
                review={review}
              />
            </div>
            <div className="grid min-h-0 content-start gap-3 md:overflow-y-auto">
              {shown && (
                <section
                  aria-label={`${shown.label}, before and after`}
                  className="grid gap-2"
                >
                  <p className="text-[12px] text-muted-foreground">
                    <span className="font-[550] text-foreground">
                      {shown.label}
                    </span>
                    {` · ${shown.detail}`}
                  </p>
                  <ShipSides
                    key={shown.ref}
                    change={shown}
                    width={1280}
                    compact
                  />
                </section>
              )}
              <Field label={review ? "Title" : "Name it"} optional={!review}>
                <Input
                  value={title}
                  placeholder={placeholder}
                  maxLength={shipLimits.title}
                  onChange={(event) => setTitle(event.target.value)}
                />
              </Field>
              {review && (
                <Field
                  label="Brief"
                  optional
                  hint="What changed and why, for whoever reviews it."
                >
                  <Textarea
                    value={brief}
                    rows={4}
                    maxLength={shipLimits.brief}
                    onChange={(event) => setBrief(event.target.value)}
                  />
                </Field>
              )}
              {!review && scheduled && (
                <Alert tone="warning">{scheduled}</Alert>
              )}
            </div>
          </div>
        )}

        <div className="grid gap-2">
          {error && <Feedback error={error} />}
          <DialogFooter>
            <Button variant="secondary" disabled={pending} onClick={onClose}>
              Cancel
            </Button>
            <Button
              loading={pending}
              disabled={chosen.length === 0}
              onClick={() => void submit()}
            >
              {review
                ? `Submit ${plural(chosen.length, "change")}`
                : `Publish ${plural(chosen.length, "change")}`}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ChangeRow({
  change,
  checked,
  disabled,
  focused,
  onCheck,
  onFocus,
}: {
  change: ShipChange;
  checked: boolean;
  disabled: boolean;
  focused: boolean;
  onCheck: (on: boolean) => void;
  onFocus: () => void;
}) {
  return (
    <div
      data-ship-change={change.ref}
      className={cn(
        "flex items-center gap-2 rounded-md px-2 py-1.5",
        focused ? "bg-tint-dimmed" : "bg-input",
      )}
    >
      <Checkbox
        checked={checked}
        disabled={disabled}
        aria-label={`Include ${change.label}`}
        onCheckedChange={(value) => onCheck(value === true)}
      />
      <button
        type="button"
        onClick={onFocus}
        aria-pressed={focused}
        className="grid min-w-0 flex-1 text-left"
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-foreground">{change.label}</span>
          {!change.live && (
            <Badge variant="tint" className="shrink-0">
              New
            </Badge>
          )}
        </span>
        <span className="truncate text-[11px] text-muted-foreground">
          {change.scheduledAt ? `Scheduled · ${change.detail}` : change.detail}
        </span>
      </button>
    </div>
  );
}

function CodeAndNotes({
  code,
  notes,
  review,
}: {
  code: number;
  notes: number;
  review: boolean;
}) {
  if (!code && !notes) return null;
  return (
    <div className="grid gap-1 rounded-md bg-input px-2.5 py-2 text-[12px] text-muted-foreground">
      {code > 0 && (
        <p>
          {`${plural(code, "code change")} from your agent ${code === 1 ? "lives" : "live"} in its branch: ${review ? "the board lists them" : "Publish doesn't send them"}.`}
        </p>
      )}
      {notes > 0 && (
        <p>
          {`${plural(notes, "note")} resolved since the last ship${review ? " go on the board" : ""}.`}
        </p>
      )}
    </div>
  );
}
