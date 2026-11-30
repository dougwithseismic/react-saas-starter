/*
 * A form's page (PRD 73): Build, Settings, Connect, Submissions and Results under one
 * header that names the form, says whether every change is saved, and
 * publishes the draft. Edits save themselves; visitors keep the published
 * version until Publish. Build opens the form in the page editor's canvas
 * (PRD 87, part B), with its own undo; its Screens switcher opens the Thank
 * you, Error and Closed screens there too (part A). The layout, the screens
 * and the definition save and publish together.
 */
import {
  type FormDefinition,
  type FormDetail,
  type FormLayout,
  type FormScreenKind,
  type FormScreens,
  formLayoutIssues,
  formLayoutSchema,
  formScreenSchema,
  isReadOnly,
  layoutFromDefinition,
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
  Trash2,
  TriangleAlert,
  Upload,
} from "lucide-react";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { sessionOptions } from "../../auth/queries";
import { formOptions } from "../api";
import { type FormTab, formTabs } from "../search";
import { useFormActions } from "./actions";
import type { CanvasRequest } from "./canvas";
import { ConnectTab } from "./connect";
import { draftProblems } from "./draft";
import { DeleteFormDialog, FormStatusBadge } from "./list";
import { FormResults } from "./results";
import { useFormSave } from "./save";
import { type BuildScreen, ScreenSwitcher } from "./screen-switcher";
import { FormSettingsTab } from "./settings";
import { Submissions } from "./submissions";

// The canvas and the screen editor bring the page editor, so they load
// when first opened.
const FormCanvas = lazy(() => import("./canvas"));
const ScreenEditor = lazy(() => import("./screens"));

const tabLabels: Record<FormTab, string> = {
  build: "Build",
  settings: "Settings",
  connect: "Connect",
  submissions: "Submissions",
  results: "Results",
};

/** The same JSON, whatever order its keys were written in. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [
          key,
          canonical((value as Record<string, unknown>)[key]),
        ]),
    );
  return value;
}
const same = (a: unknown, b: unknown) =>
  JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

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
  const { save, flush, run, state, error } = useFormSave(form);
  const [draft, setDraft] = useState(form.draft);
  // The Form screen's layout as last derived (PRD 87, part B): none until
  // the canvas changes something, which draws the definition.
  const [layout, setLayout] = useState<FormLayout | null>(form.layout);
  // A good layout the canvas made while the draft had a problem, so not
  // sent yet: it goes with the next draft that saves, from the canvas or
  // the Settings tab.
  const unsent = useRef<FormLayout | null>(null);
  // Why the canvas's latest layout can't be saved, if it can't.
  const [layoutProblem, setLayoutProblem] = useState<string>();
  const [screens, setScreens] = useState<FormScreens>(form.screens);
  const screensNow = useRef(form.screens);
  // A screen edit not saved yet: Publish must offer it.
  const [screensDirty, setScreensDirty] = useState(false);
  useEffect(() => {
    if (state === "saved") setScreensDirty(false);
  }, [state]);
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const [request, setRequest] = useState<CanvasRequest | null>(null);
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

  // Settings change the draft, and send the canvas's last good layout if
  // it's waiting; otherwise the stored layout stays, in step on read.
  const change = useCallback(
    (next: FormDefinition) => {
      setDraft(next);
      if (draftProblems(next).length) return;
      const waiting = unsent.current;
      if (waiting && !formLayoutIssues(waiting, next).length) {
        unsent.current = null;
        save({ draft: next, layout: waiting });
      } else save({ draft: next });
    },
    [save],
  );
  // The canvas hands up the definition and layout its tree gives. A
  // layout the server would refuse (too many blocks, a link it can't
  // take) isn't sent: the canvas says why, and the last good one stays.
  const changeCanvas = useCallback(
    (next: FormDefinition, nextLayout: FormLayout) => {
      setDraft(next);
      const check = formLayoutSchema.safeParse(nextLayout);
      const problem = check.success
        ? formLayoutIssues(check.data, next)[0]
        : check.error.issues[0]?.message;
      setLayoutProblem(problem);
      if (problem) return;
      setLayout(nextLayout);
      if (draftProblems(next).length) {
        unsent.current = nextLayout;
        return;
      }
      unsent.current = null;
      save({ draft: next, layout: nextLayout });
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
  // The canvas stays open once opened, keeping its undo history, and so
  // does each screen's editor.
  const building = tab === "build" && !screen;
  const [canvasOpened, setCanvasOpened] = useState(building);
  useEffect(() => {
    if (building) setCanvasOpened(true);
  }, [building]);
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

  // Compared on draft changes only, not on every render, whatever order
  // keys come in (Postgres orders them). Screens compare as the server
  // stored them, and one still saving counts as a change. No layout reads
  // as the plain one its definition gives, as on the server.
  const changed = useMemo(
    () =>
      !form.published ||
      !same(draft, form.published) ||
      JSON.stringify(form.screens) !==
        JSON.stringify(form.publishedScreens ?? {}) ||
      screensDirty ||
      !same(
        layout ?? layoutFromDefinition(draft),
        form.publishedLayout ?? layoutFromDefinition(form.published),
      ),
    [
      draft,
      layout,
      form.published,
      form.publishedLayout,
      form.screens,
      form.publishedScreens,
      screensDirty,
    ],
  );
  // A change that didn't save would publish the version before it.
  const unsaved =
    state === "failed" ||
    Object.values(screenProblems).some(Boolean) ||
    Boolean(layoutProblem);
  // A layout that can't be read would go live as the fields alone.
  const lostLayout = Boolean(form.unreadableLayout);
  const publishable =
    !problems.length && state !== "conflict" && !unsaved && !lostLayout;
  // Publish, close and reopen go in turn with the saves.
  const perform = (action: "publish" | "close" | "reopen") =>
    void run(() => act.mutateAsync({ id: form.id, action }), {
      needsSaved: action === "publish",
    });
  const firstProblem = () => {
    const problem = problems[0];
    if (!problem) return;
    if (!building && (problem.fieldId || problem.stepId))
      void navigate({
        search: (prev) => ({ ...prev, tab: undefined, screen: undefined }),
      });
    if (problem.fieldId)
      setRequest({ kind: "field", id: problem.fieldId, at: Date.now() });
    else if (problem.stepId)
      setRequest({ kind: "step", id: problem.stepId, at: Date.now() });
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
              <DropdownMenuItem onSelect={() => perform("close")}>
                <Lock />
                Close form
              </DropdownMenuItem>
            )}
            {form.status === "closed" && (
              <DropdownMenuItem onSelect={() => perform("reopen")}>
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
                : lostLayout
                  ? "This form's layout can't be read. Start a new one in Build, then publish."
                  : !changed && form.status !== "draft"
                    ? "Visitors already see this version"
                    : undefined
          }
          onClick={() => perform("publish")}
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
      {canvasOpened && (
        <Suspense fallback={building ? <Loading /> : null}>
          <FormCanvas
            active={building}
            definition={draft}
            layout={form.layout}
            unreadable={Boolean(form.unreadableLayout)}
            problems={problems}
            problem={layoutProblem}
            keyFollowsLabel={!form.published}
            readOnly={readOnly}
            screens={screens}
            switcher={<ScreenSwitcher value="form" onChange={pick} />}
            request={request}
            onChange={changeCanvas}
          />
        </Suspense>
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
  // The builder opens on a fresh copy: a cached one gone stale waits for
  // its refetch, since a newer version arriving once it's open stops
  // saving (someone else changed the form). Once open, it stays.
  const opened = useRef<string | null>(null);
  if (
    query.data &&
    (!query.isStale || query.isFetchedAfterMount || !query.isFetching)
  )
    opened.current = formId;
  if (query.isPending || (query.data && opened.current !== formId))
    return <Loading />;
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
