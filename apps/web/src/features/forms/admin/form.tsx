/*
 * A form's page (PRD 73): Build, Settings, Connect, Submissions and Results under one
 * header that names the form, says whether every change is saved, and
 * publishes the draft. Edits save themselves; visitors keep the published
 * version until Publish. ⌘Z and ⇧⌘Z undo and redo while building. Build's
 * Screens switcher opens the Thank you, Error and Closed screens in the
 * page editor (PRD 87, part A); they save and publish with the draft.
 */
import {
  type FormDefinition,
  type FormDetail,
  type FormScreenKind,
  type FormScreens,
  formScreenSchema,
  isReadOnly,
  type PageContent,
} from "@repo/contracts";
import {
  Badge,
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Spinner,
  Tooltip,
  TooltipProvider,
  tabTriggerClass,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import {
  Link,
  useNavigate,
  useParams,
  useSearch,
} from "@tanstack/react-router";
import {
  ArrowLeft,
  Check,
  CloudOff,
  Copy,
  ExternalLink,
  Lock,
  LockOpen,
  MoreHorizontal,
  Redo2,
  Trash2,
  TriangleAlert,
  Undo2,
  Upload,
} from "lucide-react";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { sessionOptions } from "../../auth/queries";
import { isTyping } from "../../editor/autosave";
import { formOptions } from "../api";
import { type FormTab, formTabs } from "../search";
import { useFormActions } from "./actions";
import { Builder, type Selection } from "./builder";
import { ConnectTab } from "./connect";
import { draftProblems } from "./draft";
import { DeleteFormDialog, FormStatusBadge } from "./list";
import { FormResults } from "./results";
import { useFormSave } from "./save";
import { type BuildScreen, ScreenSwitcher } from "./screen-switcher";
import { FormSettingsTab } from "./settings";
import { Submissions } from "./submissions";

// The screen editor brings the page editor, so it loads when first opened.
const ScreenEditor = lazy(() => import("./screens"));

const tabLabels: Record<FormTab, string> = {
  build: "Build",
  settings: "Settings",
  connect: "Connect",
  submissions: "Submissions",
  results: "Results",
};

/** Undo and redo over the draft; typing into one field counts as one step. */
function useHistory(initial: FormDefinition) {
  const present = useRef(initial);
  const past = useRef<FormDefinition[]>([]);
  const future = useRef<FormDefinition[]>([]);
  const last = useRef<{ key?: string; at: number }>({ at: 0 });
  const [, render] = useReducer((count: number) => count + 1, 0);
  const set = useCallback((next: FormDefinition, coalesce?: string) => {
    const now = Date.now();
    const merge =
      coalesce && last.current.key === coalesce && now - last.current.at < 1000;
    if (!merge) past.current = [...past.current.slice(-99), present.current];
    last.current = { key: coalesce, at: now };
    future.current = [];
    present.current = next;
    render();
  }, []);
  const move = useCallback((direction: "undo" | "redo") => {
    const from = direction === "undo" ? past : future;
    const to = direction === "undo" ? future : past;
    const target = from.current.at(-1);
    if (!target) return null;
    from.current = from.current.slice(0, -1);
    to.current = [...to.current, present.current];
    present.current = target;
    last.current = { at: 0 };
    render();
    return target;
  }, []);
  const undo = useCallback(() => move("undo"), [move]);
  const redo = useCallback(() => move("redo"), [move]);
  return {
    present: present.current,
    set,
    undo,
    redo,
    canUndo: past.current.length > 0,
    canRedo: future.current.length > 0,
  };
}

function SaveState({
  state,
  error,
  problems,
  onProblem,
}: {
  state: ReturnType<typeof useFormSave>["state"];
  error: string | null;
  problems: number;
  onProblem: () => void;
}) {
  if (problems)
    return (
      <button
        type="button"
        onClick={onProblem}
        className="flex items-center gap-1 text-(--fr-warning) hover:underline"
      >
        <TriangleAlert className="size-3.5" aria-hidden="true" />
        {problems === 1
          ? "Fix 1 problem to save"
          : `Fix ${problems} problems to save`}
      </button>
    );
  if (state === "conflict")
    return (
      <span className="flex items-center gap-1.5 text-destructive">
        <CloudOff className="size-3.5" aria-hidden="true" />
        {error}
        <Button
          size="sm"
          variant="secondary"
          onClick={() => window.location.reload()}
        >
          Reload
        </Button>
      </span>
    );
  if (state === "failed")
    return (
      <span className="flex items-center gap-1 text-destructive" role="alert">
        <CloudOff className="size-3.5" aria-hidden="true" />
        {error ?? "Not saved"} Retrying with your next change.
      </span>
    );
  if (state === "saving" || state === "waiting")
    return (
      <span className="flex items-center gap-1.5 text-(--fr-text-muted)">
        <Spinner className="size-3" />
        Saving…
      </span>
    );
  return (
    <span className="flex items-center gap-1 text-(--fr-text-muted)">
      <Check className="size-3.5" aria-hidden="true" />
      Saved
    </span>
  );
}

function FormName({
  name,
  onSave,
}: {
  name: string;
  onSave: (name: string) => void;
}) {
  const [value, setValue] = useState(name);
  useEffect(() => setValue(name), [name]);
  const commit = () => {
    const next = value.trim();
    if (!next) return setValue(name);
    if (next !== name) onSave(next);
  };
  return (
    <input
      aria-label="Form name"
      value={value}
      maxLength={120}
      size={Math.max(8, Math.min(value.length + 1, 40))}
      onChange={(event) => setValue(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          setValue(name);
          requestAnimationFrame(() =>
            (event.target as HTMLInputElement).blur(),
          );
        }
      }}
      className="min-w-0 truncate rounded-md bg-transparent px-1.5 py-1 font-[550] text-[12px] text-foreground outline-none hover:bg-button focus:bg-input"
    />
  );
}

function FormEditor({ form }: { form: FormDetail }) {
  const search = useSearch({ from: "/admin/forms/$formId" });
  const navigate = useNavigate({ from: "/admin/forms/$formId" });
  const tab = search.tab ?? "build";
  // On Build: the fields, or one of the screens shown instead of them.
  const screen = tab === "build" ? search.screen : undefined;
  const { save, flush, state, error } = useFormSave(form);
  const history = useHistory(form.draft);
  const draft = history.present;
  const [screens, setScreens] = useState<FormScreens>(form.screens);
  const screensNow = useRef(form.screens);
  // A screen edit not saved yet: Publish must offer it.
  const [screensDirty, setScreensDirty] = useState(false);
  useEffect(() => {
    if (state === "saved") setScreensDirty(false);
  }, [state]);
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const [selection, setSelection] = useState<Selection>(null);
  const [deleting, setDeleting] = useState(false);
  const problems = useMemo(() => draftProblems(draft), [draft]);
  const { act } = useFormActions({
    onDuplicated: (copy) =>
      void navigate({
        to: "/admin/forms/$formId",
        params: { formId: copy.id },
        search: {},
      }),
  });

  const change = useCallback(
    (next: FormDefinition, coalesce?: string) => {
      history.set(next, coalesce);
      if (!draftProblems(next).length) save({ draft: next });
    },
    [history.set, save],
  );
  const restore = useCallback(
    (target: FormDefinition | null) => {
      if (target && !draftProblems(target).length) save({ draft: target });
    },
    [save],
  );
  // Screens save whole, with the draft's other changes.
  const putScreens = useCallback(
    (next: FormScreens) => {
      screensNow.current = next;
      setScreens(next);
      setScreensDirty(true);
      save({ screens: next });
    },
    [save],
  );
  // A screen the server would refuse (too many elements, a block it can't
  // hold) isn't sent: the editor says why, and the last good one stays.
  const [screenProblems, setScreenProblems] = useState<
    Partial<Record<FormScreenKind, string>>
  >({});
  const changeScreen = useCallback(
    (kind: FormScreenKind, content: PageContent) => {
      const check = formScreenSchema.safeParse(content);
      setScreenProblems(({ [kind]: _old, ...rest }) =>
        check.success
          ? rest
          : { ...rest, [kind]: check.error.issues[0]?.message ?? "" },
      );
      if (check.success) putScreens({ ...screensNow.current, [kind]: content });
    },
    [putScreens],
  );
  const resetScreen = useCallback(
    (kind: FormScreenKind) => {
      const { [kind]: _gone, ...rest } = screensNow.current;
      setScreenProblems(({ [kind]: _old, ...others }) => others);
      putScreens(rest);
    },
    [putScreens],
  );
  // Each screen's editor stays open once opened, keeping its undo history.
  const [opened, setOpened] = useState<FormScreenKind[]>([]);
  const editors =
    screen && !opened.includes(screen) ? [...opened, screen] : opened;
  useEffect(() => {
    if (screen)
      setOpened((now) => (now.includes(screen) ? now : [...now, screen]));
  }, [screen]);
  const pick = (next: BuildScreen) =>
    void navigate({
      search: (prev) => ({
        ...prev,
        screen: next === "form" ? undefined : next,
      }),
    });

  // ⌘Z / ⇧⌘Z, except while typing (inputs keep their own undo). A screen's
  // editor has its own history.
  useEffect(() => {
    if (tab !== "build" || screen) return;
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z")
        return;
      if (isTyping(event.target)) return;
      event.preventDefault();
      restore(event.shiftKey ? history.redo() : history.undo());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tab, screen, history.undo, history.redo, restore]);

  // Compared on draft changes only, not on every render. Screens compare as
  // the server stored them (Postgres orders their keys), and one still
  // saving counts as a change.
  const changed = useMemo(
    () =>
      !form.published ||
      JSON.stringify(draft) !== JSON.stringify(form.published) ||
      JSON.stringify(form.screens) !==
        JSON.stringify(form.publishedScreens ?? {}) ||
      screensDirty,
    [draft, form.published, form.screens, form.publishedScreens, screensDirty],
  );
  // A change that didn't save would publish the version before it.
  const unsaved =
    state === "failed" || Object.values(screenProblems).some(Boolean);
  const publishable = !problems.length && state !== "conflict" && !unsaved;
  const publish = async () => {
    if (!(await flush())) return;
    act.mutate({ id: form.id, action: "publish" });
  };
  const firstProblem = () => {
    const problem = problems[0];
    if (!problem) return;
    if (tab !== "build" && (problem.fieldId || problem.stepId))
      void navigate({ search: (prev) => ({ ...prev, tab: undefined }) });
    if (problem.fieldId) setSelection({ kind: "field", id: problem.fieldId });
    else if (problem.stepId) setSelection({ kind: "step", id: problem.stepId });
    else void navigate({ search: (prev) => ({ ...prev, tab: "settings" }) });
  };
  // The first page with an address: an overlay (PRD 79, part C) has none.
  const page = form.pages.find((item) => item.path.startsWith("/"));

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-12.75 shrink-0 items-center gap-1.5 border-border border-b px-2.5">
        <Button asChild variant="ghost" size="icon" aria-label="All forms">
          <Link to="/admin/forms">
            <ArrowLeft />
          </Link>
        </Button>
        <FormName name={form.name} onSave={(name) => save({ name }, 0)} />
        <FormStatusBadge status={form.status} />
        <nav
          aria-label="Form sections"
          className="ml-3 flex items-center gap-0.5 max-md:hidden"
        >
          {formTabs.map((item) => (
            <Link
              key={item}
              to="/admin/forms/$formId"
              params={{ formId: form.id }}
              search={{ tab: item === "build" ? undefined : item }}
              activeOptions={{ explicitUndefined: true }}
              aria-current={tab === item ? "page" : undefined}
              className={tabTriggerClass}
            >
              {tabLabels[item]}
              {item === "submissions" && form.newSubmissions > 0 && (
                <Badge variant="tint">{form.newSubmissions}</Badge>
              )}
            </Link>
          ))}
        </nav>
        <span className="flex-1" />
        <span className="max-lg:hidden">
          <SaveState
            state={state}
            error={error}
            problems={problems.length}
            onProblem={firstProblem}
          />
        </span>
        {tab === "build" && !screen && (
          <>
            <Tooltip content="Undo (⌘Z)">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Undo"
                disabled={!history.canUndo}
                onClick={() => restore(history.undo())}
              >
                <Undo2 />
              </Button>
            </Tooltip>
            <Tooltip content="Redo (⇧⌘Z)">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Redo"
                disabled={!history.canRedo}
                onClick={() => restore(history.redo())}
              >
                <Redo2 />
              </Button>
            </Tooltip>
          </>
        )}
        {page && (
          <Tooltip content={`Open ${page.path}`}>
            <Button
              asChild
              variant="ghost"
              size="icon"
              aria-label={`Open ${page.title}`}
            >
              <a href={page.path} target="_blank" rel="noreferrer">
                <ExternalLink />
              </a>
            </Button>
          </Tooltip>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Form actions">
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-48">
            <DropdownMenuItem
              onSelect={async () => {
                await flush();
                act.mutate({ id: form.id, action: "duplicate" });
              }}
            >
              <Copy />
              Duplicate
            </DropdownMenuItem>
            {form.status === "live" && (
              <DropdownMenuItem
                onSelect={() => act.mutate({ id: form.id, action: "close" })}
              >
                <Lock />
                Close form
              </DropdownMenuItem>
            )}
            {form.status === "closed" && (
              <DropdownMenuItem
                onSelect={() => act.mutate({ id: form.id, action: "reopen" })}
              >
                <LockOpen />
                Reopen form
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => setDeleting(true)}
            >
              <Trash2 />
              Delete…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          disabled={
            !publishable ||
            (!changed && form.status !== "draft") ||
            act.isPending
          }
          title={
            problems.length
              ? "Fix the problems first"
              : unsaved
                ? "Your last change isn't saved. Fix it or undo it, then publish."
                : !changed && form.status !== "draft"
                  ? "Visitors already see this version"
                  : undefined
          }
          onClick={() => void publish()}
        >
          {act.isPending && act.variables?.action === "publish" ? (
            <Spinner className="size-3" />
          ) : (
            <Upload />
          )}
          {form.status === "draft"
            ? "Publish"
            : changed
              ? "Publish changes"
              : "Published"}
        </Button>
      </div>
      <nav
        aria-label="Form sections"
        className="flex h-10 shrink-0 items-center gap-0.5 overflow-x-auto border-border border-b px-2.5 md:hidden"
      >
        {formTabs.map((item) => (
          <Link
            key={item}
            to="/admin/forms/$formId"
            params={{ formId: form.id }}
            search={{ tab: item === "build" ? undefined : item }}
            activeOptions={{ explicitUndefined: true }}
            aria-current={tab === item ? "page" : undefined}
            className={cn(tabTriggerClass, "flex-none")}
          >
            {tabLabels[item]}
          </Link>
        ))}
      </nav>
      {tab === "build" && !screen && (
        <Builder
          definition={draft}
          onChange={change}
          problems={problems}
          keyFollowsLabel={!form.published}
          selection={selection}
          onSelect={setSelection}
          screens={screens}
          switcher={<ScreenSwitcher value="form" onChange={pick} />}
        />
      )}
      {editors.length > 0 && (
        <Suspense fallback={screen ? <Loading /> : null}>
          {editors.map((kind) => (
            <ScreenEditor
              key={kind}
              active={kind === screen}
              formId={form.id}
              kind={kind}
              settings={draft.settings}
              screen={screens[kind]}
              unreadable={
                !screens[kind] &&
                Boolean(form.unreadableScreens?.includes(kind))
              }
              problem={screenProblems[kind]}
              readOnly={readOnly}
              switcher={<ScreenSwitcher value={kind} onChange={pick} />}
              onChange={changeScreen}
              onReset={resetScreen}
            />
          ))}
        </Suspense>
      )}
      {tab === "settings" && (
        <FormSettingsTab
          form={form}
          definition={draft}
          problems={problems}
          onChange={change}
          onSave={save}
          saveError={error}
        />
      )}
      {tab === "connect" && <ConnectTab form={form} />}
      {tab === "submissions" && <Submissions form={form} />}
      {tab === "results" && <FormResults form={form} definition={draft} />}
      <DeleteFormDialog
        form={deleting ? form : null}
        onClose={() => setDeleting(false)}
        onDeleted={() => void navigate({ to: "/admin/forms" })}
      />
    </div>
  );
}

export default function FormPage() {
  const { formId } = useParams({ from: "/admin/forms/$formId" });
  const query = useQuery(formOptions(formId));
  if (query.isPending) return <Loading />;
  if (query.isError || !query.data)
    return (
      <div className="p-5">
        <QueryError error={query.error} retry={() => query.refetch()} />
      </div>
    );
  // Full screen, outside the admin shell, so it brings its own tooltips.
  return (
    <TooltipProvider delayDuration={300}>
      <FormEditor key={formId} form={query.data} />
    </TooltipProvider>
  );
}
