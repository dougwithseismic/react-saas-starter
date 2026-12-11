/*
 * Emails in the site's editor (PRD 146): a campaign, a template or an
 * automation's email opens on the same canvas, with the same Layers,
 * Style panel, drag, undo and shortcuts as a page. The email's own parts
 * come in through the editor's variant hooks: its blocks, its views, its
 * Insert, its subject line in the top bar, Checks, and its brand in Styles.
 */
import { ROOT_NODE, useEditor } from "@craftjs/core";
import {
  type EmailDesign,
  type EmailTree,
  type EmailTreeSlots,
  emailFooterSlot,
  emailNodeSlot,
  emailTreeCardKeys,
  fromAddress,
  type Page,
  type PageContent,
} from "@repo/contracts";
import {
  Badge,
  Button,
  cn,
  PanelSection,
  PropertyRow,
  Tooltip,
  toast,
} from "@repo/ui";
import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { ImageOff, Monitor, Moon, Send, Smartphone } from "lucide-react";
import {
  type ContextType,
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Loading, QueryError } from "../../components/query-state";
import {
  PanelTokenContext,
  TokenSuggest,
  type TokenSuggestion,
} from "../../components/token-suggest";
import { useReadOnly } from "../admin/export-link";
import {
  EditorShell,
  useVariantChrome,
  type VariantMode,
} from "../editor/editor";
import { emailDesignOptions } from "../email/queries";
import { sendingOptions } from "../newsletter/queries";
import { useSerial } from "./autosave";
import { emailPageLevel, emailResolver } from "./blocks";
import {
  EmailCardsContext,
  EmailFrameContext,
  type EmailFrameInfo,
  type EmailVariable,
  type EmailView,
  emailViews,
  firstNameVariable,
  useEmailCardsLookup,
  useEmailFrame,
  wordVariables,
} from "./canvas";
import {
  ChecksTab,
  type EmailCheck,
  emailChecks,
  useCanvasTree,
  useJumpToCheck,
} from "./checks";
import { EmailHistoryActions } from "./history";
import { EmailInsertTab } from "./insert";
import {
  EmailBrandContext,
  EmailSaved,
  EmailStylesGuard,
  EmailStylesTab,
} from "./styles";
import { EmailEnvelope, EnvelopeButton, InboxPreview } from "./top-bar";

export type EmailKind =
  | "campaign"
  | "post"
  | "template"
  | "automation"
  | "design"
  | "account"
  // A message to an event's attendees (PRD 147, part C2).
  | "event";

/** Kinds that greet each reader by their first name. */
const firstNamed = (kind: EmailKind) =>
  kind === "automation" || kind === "event";

/** What an email is made of, as the editor saves it. */
export type EmailDraft = {
  design: EmailTree;
  subject: string;
  preheader: string;
};

/** What its own page gives the editor: the email and how it saves. */
export type EmailEditorSpec = {
  kind: EmailKind;
  /** Unique among emails: the editor's key. */
  id: string;
  /** Its name, as lists show it. */
  name: string;
  initial: EmailDraft & { updatedAt: string };
  /** Why nothing on it changes (sent, on, a starter), or null. */
  readOnly: string | null;
  backLabel: string;
  back: () => Promise<void> | void;
  /** Saves what changed; a version clash throws CONFLICT. */
  save: (patch: Partial<EmailDraft>) => Promise<void>;
  reload?: () => Promise<EmailDraft & { updatedAt: string }>;
  conflict?: string;
  /** The email as the server draws it, to measure for Gmail's clip. */
  preview?: (draft: EmailDraft) => Promise<string>;
  /** Sends the saved email to the person editing: who it went to. */
  test?: () => Promise<string>;
  /** Why a test can't go now, or null. */
  testBlocked?: string | null;
  limits: { subject: number; preheader: number };
  /** Its subject line is edited here (all but the styles' sample). */
  envelope: boolean;
  /** Why they're getting it, and the footer's links, as sent. */
  footer: { reason: string; links: { href: string; label: string }[] };
  /** The right panel with nothing chosen: its settings. */
  settings?: ReactNode;
  /**
   * Who it goes from, in place of the newsletter's sender: account mail
   * goes from EMAIL_FROM, not Newsletter → Sending.
   */
  sending?: ReactNode;
  tabs?: VariantMode["tabs"];
  tab?: string;
  /** The top bar's last word: Schedule and Send, or Save. */
  primary?: (go: EmailGo) => ReactNode;
  /**
   * Its key among emails (`account:passwordReset`, `post:<id>`): it has
   * History, pinned comments and share links (PRD 146, part C).
   */
  emailKey?: string;
  /** The `{{name}}` values its words can hold, drawn as samples. */
  variables?: readonly EmailVariable[];
  /** What the message block draws (account mail). */
  message?: ReactNode;
  /** What it needs to send: Checks says when one's missing. */
  slots?: EmailTreeSlots;
  /** The footer's reason is a link (account mail). */
  reasonLink?: boolean;
  /** Post and product cards can go in it (not in account mail). */
  cards?: boolean;
  /** A link to it can be shared, to see it signed out. */
  share?: boolean;
  /** Over the canvas: the event an event's email is previewed with. */
  banner?: ReactNode;
};

/** What a primary action reaches: the checks, and getting it ready. */
export type EmailGo = {
  /** The first error that holds it, or null. */
  blocked: EmailCheck | null;
  /**
   * Saves everything, then checks: the first error is named, shown in
   * Checks and its block chosen, and false comes back.
   */
  ready: () => Promise<boolean>;
  /** Everything saved, with no check. */
  flush: () => Promise<void>;
};

/* State outside the canvas --------------------------------------------- */

type DraftState = {
  subject: string;
  preheader: string;
  setSubject: (value: string) => void;
  setPreheader: (value: string) => void;
  /** Waits for the subject line's save, if one is due. */
  flush: () => Promise<void>;
  /** The last save of the subject line failed: it's still waiting. */
  unsaved: boolean;
  /** Puts the server's copy in, unsaved edits and all. */
  adopt: (draft: { subject: string; preheader: string }) => void;
  from: string;
};
const DraftContext = createContext<DraftState | null>(null);
export const useEmailDraft = () => useContext(DraftContext) as DraftState;

type Report = {
  checks: EmailCheck[];
  bytes: number | null;
  drawing: boolean;
  cards: string;
};
const ReportContext = createContext<{
  report: Report;
  setReport: (report: Report) => void;
} | null>(null);
const useReport = () =>
  useContext(ReportContext) as NonNullable<ContextType<typeof ReportContext>>;

const ViewContext = createContext<{
  view: EmailView;
  setView: (view: EmailView) => void;
} | null>(null);
const useView = () =>
  useContext(ViewContext) as NonNullable<ContextType<typeof ViewContext>>;

const SpecContext = createContext<EmailEditorSpec | null>(null);
export const useEmailSpec = () => useContext(SpecContext) as EmailEditorSpec;

const footerReason =
  "The footer stays on every email: it says why they're getting it and holds the unsubscribe link.";

/** Why a slot's layer stays: it's what the email is for. */
const slotReasons = {
  url: "The action button stays: it carries the email's link (resetting the password, confirming the address).",
  body: "The message stays: it's where the email's words go as it sends.",
} as const;

type CraftQuery = ReturnType<typeof useEditor>["query"];

/** Hands the canvas's query out, for what's decided outside it. */
function QueryBridge({ into }: { into: { current: CraftQuery | null } }) {
  const { query } = useEditor();
  into.current = query;
  return null;
}

/**
 * Why a layer stays: the footer, a slot's layer, or a section or column
 * holding one (removing it would take the slot too).
 */
function keptLayer(
  query: CraftQuery | null,
  id: string,
  footerId: string | undefined,
): string | null {
  if (id === footerId) return footerReason;
  if (!query) return null;
  try {
    const own = emailNodeSlot(query.node(id).get()?.data);
    if (own) return slotReasons[own];
    for (const inner of query.node(id).descendants(true)) {
      const slot = emailNodeSlot(query.node(inner).get()?.data);
      if (slot)
        return `It holds ${slot === "url" ? "the action button" : "the message"}, which stays: move that out first.`;
    }
  } catch {
    // A layer that's gone keeps nothing.
  }
  return null;
}

/* The editor ------------------------------------------------------------- */

export function EmailEditor({ spec }: { spec: EmailEditorSpec }) {
  const brand = useQuery(emailDesignOptions);
  const sending = useQuery(sendingOptions);
  // The From line waits for the sending settings; the email styles' sample
  // has none, and draws without them.
  if (brand.isPending || (spec.envelope && sending.isPending))
    return <Loading page />;
  if (brand.error || !brand.data)
    return (
      <main
        id="main-content"
        className="grid h-dvh place-content-center gap-2.5 bg-panel"
      >
        <QueryError error={brand.error} retry={() => brand.refetch()} />
      </main>
    );
  return (
    <EmailState spec={spec}>
      <EmailShell spec={spec} />
    </EmailState>
  );
}

/** The state the email's own controls share; the canvas re-draws from it. */
function EmailState({
  spec,
  children,
}: {
  spec: EmailEditorSpec;
  children: ReactNode;
}) {
  const brand = useQuery(emailDesignOptions);
  const sending = useQuery(sendingOptions);
  const viewer = useReadOnly();
  const serial = useSerial();
  const state = brand.data as NonNullable<typeof brand.data>;
  const [design, setDesign] = useState<EmailDesign>(state.design);
  // A save elsewhere (another tab, an agent) shows unless it's being edited.
  const shown = useRef(state.design);
  if (shown.current !== state.design) {
    const untouched = JSON.stringify(design) === JSON.stringify(shown.current);
    shown.current = state.design;
    if (untouched) setDesign(state.design);
  }
  const [view, setView] = useState<EmailView>("desktop");
  const [subject, setSubjectState] = useState(spec.initial.subject);
  const [preheader, setPreheaderState] = useState(spec.initial.preheader);
  const [report, setReport] = useState<Report>({
    checks: [],
    bytes: null,
    drawing: false,
    cards: "",
  });
  const cards = useEmailCardsLookup(report.cards);

  // The subject line saves a moment after typing stops, after any canvas
  // save before it.
  const due = useRef<{ subject: string; preheader: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pending = useRef<Promise<void>>(Promise.resolve());
  const [unsaved, setUnsaved] = useState(false);
  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    const patch = due.current;
    due.current = null;
    if (patch)
      pending.current = serial(() => spec.save(patch)).then(
        () => setUnsaved(false),
        (error: Error) => {
          // Still waiting, unless typed over: leaving asks first, and the
          // next change or Publish tries again.
          due.current ??= patch;
          setUnsaved(true);
          toast.error(error.message);
          throw error;
        },
      );
    await pending.current;
  }, [serial, spec]);
  const schedule = (patch: { subject: string; preheader: string }) => {
    due.current = patch;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush().catch(() => undefined), 700);
  };
  // A change still waiting goes when the editor closes, and leaving the
  // page while one waits asks first.
  const flushNow = useRef(flush);
  flushNow.current = flush;
  useEffect(() => {
    const leaving = (event: BeforeUnloadEvent) => {
      if (!due.current) return;
      event.preventDefault();
      void flushNow.current().catch(() => undefined);
    };
    window.addEventListener("beforeunload", leaving);
    return () => {
      window.removeEventListener("beforeunload", leaving);
      if (due.current) void flushNow.current().catch(() => undefined);
      else clearTimeout(timer.current);
    };
  }, []);
  const latest = useRef({ subject, preheader });
  latest.current = { subject, preheader };

  const settings = sending.data?.settings;
  const siteName = sending.data?.siteName ?? "";
  const from = settings?.domain
    ? fromAddress(settings, siteName)
    : `${settings?.fromName || siteName || "Your site"} (choose a sending domain in Newsletter → Sending)`;

  const adopt = useCallback((next: { subject: string; preheader: string }) => {
    clearTimeout(timer.current);
    due.current = null;
    setUnsaved(false);
    setSubjectState(next.subject);
    setPreheaderState(next.preheader);
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: schedule reads refs
  const draft = useMemo<DraftState>(
    () => ({
      subject,
      preheader,
      setSubject: (value) => {
        setSubjectState(value);
        schedule({ subject: value, preheader: latest.current.preheader });
      },
      setPreheader: (value) => {
        setPreheaderState(value);
        schedule({ subject: latest.current.subject, preheader: value });
      },
      flush,
      unsaved,
      adopt,
      from,
    }),
    [subject, preheader, flush, unsaved, adopt, from],
  );
  const frame = useMemo<EmailFrameInfo>(
    () => ({
      view,
      design,
      origin: typeof window === "undefined" ? "" : window.location.origin,
      siteName,
      reason: spec.footer.reason,
      links: spec.footer.links,
      postalAddress: design.footer.postalAddress,
      variables:
        spec.variables ?? (firstNamed(spec.kind) ? [firstNameVariable] : []),
      message: spec.message,
      reasonLink: spec.reasonLink,
    }),
    [
      view,
      design,
      siteName,
      spec.footer,
      spec.kind,
      spec.variables,
      spec.message,
      spec.reasonLink,
    ],
  );
  const brandValue = useMemo(
    () => ({
      state,
      draft: design,
      setDraft: (next: (current: EmailDesign) => EmailDesign) =>
        setDesign((current) => next(current)),
      readOnly: viewer,
    }),
    [state, design, viewer],
  );
  return (
    <SpecContext.Provider value={spec}>
      <ViewContext.Provider value={useMemo(() => ({ view, setView }), [view])}>
        <EmailBrandContext.Provider value={brandValue}>
          <EmailFrameContext.Provider value={frame}>
            <EmailCardsContext.Provider value={cards}>
              <DraftContext.Provider value={draft}>
                <ReportContext.Provider
                  value={useMemo(() => ({ report, setReport }), [report])}
                >
                  <PersistContext.Provider value={serial}>
                    <AdoptContext.Provider value={adopt}>
                      {children}
                      <EmailStylesGuard />
                    </AdoptContext.Provider>
                  </PersistContext.Provider>
                </ReportContext.Provider>
              </DraftContext.Provider>
            </EmailCardsContext.Provider>
          </EmailFrameContext.Provider>
        </EmailBrandContext.Provider>
      </ViewContext.Provider>
    </SpecContext.Provider>
  );
}

/** Puts the server's subject line in, after a reload. */
const AdoptContext = createContext<
  (draft: { subject: string; preheader: string }) => void
>(() => undefined);

const PersistContext = createContext<<T>(run: () => Promise<T>) => Promise<T>>(
  (run) => run(),
);

/** The page editor in email mode. */
function EmailShell({ spec }: { spec: EmailEditorSpec }) {
  const { view } = useView();
  const serial = useContext(PersistContext);
  const adopt = useContext(AdoptContext);
  const viewer = useReadOnly();
  const readOnly = viewer || !!spec.readOnly;
  const { flush } = useEmailDraft();
  const footerId =
    spec.initial.design[ROOT_NODE]?.linkedNodes?.[emailFooterSlot];
  const query = useRef<CraftQuery | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: read once
  const page = useMemo<Page>(
    () => ({
      id: `email-${spec.kind}-${spec.id}`,
      slug: `email-${spec.id}`,
      title: spec.name,
      description: "",
      status: "draft",
      hasUnpublishedChanges: true,
      publishedAt: null,
      updatedAt: spec.initial.updatedAt,
      updatedBy: null,
      draftedByAgent: false,
      passwordProtected: false,
      passwordFolder: null,
      importedFrom: null,
      headCode: "",
      shareImage: "",
      noindex: false,
      inSiteSearch: true,
      content: spec.initial.design as unknown as PageContent,
    }),
    // The canvas reads its content once, as it starts.
    [spec.kind, spec.id],
  );
  const viewport =
    emailViews.find((each) => each.id === view) ??
    (emailViews[0] as (typeof emailViews)[number]);
  const variant = useMemo<VariantMode>(
    () => ({
      title: spec.name,
      backLabel: spec.backLabel,
      // The subject line's change still waiting goes first.
      back: async () => {
        await flush().catch(() => undefined);
        await spec.back();
      },
      persist: (content) =>
        readOnly
          ? Promise.resolve()
          : serial(() =>
              spec.save({ design: content as unknown as EmailTree }),
            ),
      reload: spec.reload
        ? async () => {
            const next = await (
              spec.reload as NonNullable<typeof spec.reload>
            )();
            adopt(next);
            return {
              content: next.design as unknown as PageContent,
              updatedAt: next.updatedAt,
            };
          }
        : undefined,
      conflict:
        spec.conflict ??
        "This email changed elsewhere (an agent or another tab may have saved it).",
      saved: <EnvelopeSaved />,
      resolver: emailResolver,
      pageLevel: emailPageLevel,
      rootLabel: "Email",
      components: false,
      noGroup:
        "Blocks in an email aren't grouped: put them in a section, or in columns.",
      kept: (id) => keptLayer(query.current, id, footerId),
      comments: spec.emailKey,
      readOnly,
      done: false,
      canvas: {
        viewport: { width: viewport.width, icon: viewIcons[viewport.id] },
        toolbar: <ViewToolbar />,
        title: spec.name,
        banner: spec.banner,
        note: spec.readOnly ? (
          <span className="text-muted-foreground">{spec.readOnly}</span>
        ) : undefined,
      },
      center: spec.envelope ? <EmailEnvelope /> : <ShellTitle />,
      styles: <EmailStylesTab />,
      tabs: [
        ...(spec.envelope
          ? [{ value: "checks", label: <ChecksLabel />, content: <Checks /> }]
          : []),
        ...(spec.tabs ?? []),
      ],
      tab: spec.tab,
      insert: readOnly ? <ReadOnlyInsert /> : <EmailInsert />,
      panels: { title: "Email", page: <EmailPagePanel /> },
      actions: <EmailActions />,
      inside: (
        <>
          <QueryBridge into={query} />
          <EmailWatcher />
          <OpenOnTab />
          {!readOnly && <EmailVariableSuggest />}
        </>
      ),
    }),
    [spec, readOnly, serial, adopt, viewport, footerId, flush],
  );
  // The Style panel's words take the email's values as they're typed.
  const { variables } = useEmailFrame();
  const typed = !readOnly && wordVariables(variables).length > 0;
  return (
    <PanelTokenContext.Provider value={typed ? "{{" : null}>
      <EditorShell key={page.id} page={page} variant={variant} />
    </PanelTokenContext.Provider>
  );
}

/**
 * Typing "{{" in the email's words (the canvas, the Style panel, the
 * subject line and preview text) lists its values, each with its sample,
 * as Personalise does.
 */
function EmailVariableSuggest() {
  const { variables } = useEmailFrame();
  const suggestions = useMemo<TokenSuggestion[]>(
    () =>
      wordVariables(variables).map((variable) => ({
        token: `{{${variable.name}}}`,
        label: variable.label,
        group: variable.group,
        value: variable.sample,
        keywords: variable.keywords,
      })),
    [variables],
  );
  return (
    <TokenSuggest
      suggestions={suggestions}
      trigger="{{"
      within="[data-email-root]"
      title="Personalise: filled in for each reader as it sends"
      emptyValue="Filled in as it sends"
    />
  );
}

/* The canvas's views ------------------------------------------------------- */

const viewIcons: Record<EmailView, typeof Monitor> = {
  desktop: Monitor,
  phone: Smartphone,
  dark: Moon,
  images: ImageOff,
};

function ViewToolbar() {
  const { view, setView } = useView();
  return (
    <>
      {emailViews.map((each) => {
        const Icon = viewIcons[each.id];
        return (
          <Tooltip key={each.id} content={each.hint} side="top">
            <Button
              variant="ghost"
              size="icon"
              aria-label={each.label}
              aria-pressed={each.id === view}
              data-state={each.id === view ? "on" : undefined}
              onClick={() => setView(each.id)}
            >
              <Icon />
            </Button>
          </Tooltip>
        );
      })}
    </>
  );
}

/* What watches the canvas ------------------------------------------------- */

/** Reads the canvas as it changes: the checks, the size, the cards to draw. */
/** Opened on a tab (the email styles), a phone shows it as it opens. */
function OpenOnTab() {
  const spec = useEmailSpec();
  const { sheet } = useVariantChrome();
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, as it opens
  useEffect(() => {
    if (spec.tab) sheet("left");
  }, []);
  return null;
}

/** The top bar's word once saved: a failed subject line says so first. */
function EnvelopeSaved() {
  const { unsaved } = useEmailDraft();
  return unsaved ? "Subject line not saved" : <EmailSaved />;
}

function EmailWatcher() {
  const spec = useEmailSpec();
  const tree = useCanvasTree();
  const { subject, preheader } = useEmailDraft();
  const brand = useContext(EmailBrandContext);
  const { setReport } = useReport();
  const [settled, setSettled] = useState({ tree, subject, preheader });
  const key = JSON.stringify({ tree, subject, preheader });
  // biome-ignore lint/correctness/useExhaustiveDependencies: compared by value
  useEffect(() => {
    const timer = setTimeout(
      () => setSettled({ tree, subject, preheader }),
      900,
    );
    return () => clearTimeout(timer);
  }, [key]);
  const drawn = useQuery({
    queryKey: [
      "email-editor",
      spec.kind,
      spec.id,
      "size",
      settled,
      brand?.state.updatedAt ?? "",
      // An event's email is drawn with the previewed event's values: a
      // new event draws it again (PRD 155, part E).
      spec.variables?.map((variable) => variable.sample) ?? [],
    ],
    queryFn: () =>
      (spec.preview as NonNullable<typeof spec.preview>)({
        design: settled.tree,
        subject: settled.subject,
        preheader: settled.preheader,
      }),
    // Not before the canvas has its tree: an empty design has no root.
    enabled: !!spec.preview && spec.envelope && "ROOT" in settled.tree,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    retry: false,
  });
  const bytes = drawn.data ? new TextEncoder().encode(drawn.data).length : null;
  const design = brand?.draft;
  const checks = useMemo(
    () =>
      design
        ? emailChecks({
            tree,
            subject,
            preheader,
            design,
            bytes,
            needsSubject: spec.envelope,
            slots: spec.slots,
          })
        : [],
    [tree, subject, preheader, design, bytes, spec.envelope, spec.slots],
  );
  const cards = emailTreeCardKeys(tree).join("\n");
  const drawing = drawn.isFetching;
  const reportKey = JSON.stringify({ checks, bytes, drawing, cards });
  // biome-ignore lint/correctness/useExhaustiveDependencies: compared by value
  useEffect(() => {
    setReport({ checks, bytes, drawing, cards });
  }, [reportKey]);
  return null;
}

/* Tabs and panels ----------------------------------------------------------- */

function ChecksLabel() {
  const { report } = useReport();
  const errors = report.checks.filter((check) => check.level === "error");
  return (
    <span className="inline-flex items-center gap-1.5">
      Checks
      {errors.length > 0 && (
        <span
          role="img"
          aria-label={`${errors.length} to fix`}
          className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 font-[600] text-[10px] text-white leading-none"
        >
          {errors.length}
        </span>
      )}
    </span>
  );
}

function Checks() {
  const { report } = useReport();
  const chrome = useVariantChrome();
  const jump = useJumpToCheck(chrome);
  return (
    <ChecksTab checks={report.checks} drawing={report.drawing} jump={jump} />
  );
}

function EmailInsert() {
  const spec = useEmailSpec();
  const { actions, query } = useEditor();
  const chrome = useVariantChrome();
  return (
    <EmailInsertTab
      variables={
        spec.variables ?? (firstNamed(spec.kind) ? [firstNameVariable] : [])
      }
      cards={spec.cards ?? true}
      paywallBreak={spec.kind === "post"}
      selectFooter={() => {
        const id = query.node(ROOT_NODE).get().data.linkedNodes[
          emailFooterSlot
        ];
        if (!id) return;
        actions.selectNode(id);
        chrome.sheet("right");
      }}
    />
  );
}

function ReadOnlyInsert() {
  const spec = useEmailSpec();
  return (
    <p className="px-2.5 py-3 text-(--fr-text-muted) leading-[1.6]">
      {spec.readOnly ?? "This account can look but not change anything."}
    </p>
  );
}

/** The right panel with nothing chosen: the email itself. */
function EmailPagePanel() {
  const spec = useEmailSpec();
  const { from } = useEmailDraft();
  const { tab, setTab, sheet } = useVariantChrome();
  return (
    <>
      {spec.settings}
      {spec.envelope && spec.sending}
      {spec.envelope && !spec.sending && (
        <PanelSection title="Sending">
          <PropertyRow label="From">
            <span
              className="block min-w-0 truncate text-foreground"
              title={from}
            >
              {from}
            </span>
          </PropertyRow>
          <p className="px-2.5 pt-1 text-(--fr-text-muted) leading-[1.6]">
            Set in Newsletter → Sending.
          </p>
        </PanelSection>
      )}
      <PanelSection title="Look">
        <p className="px-2.5 text-(--fr-text-muted) leading-[1.6]">
          Colours, fonts, the logo and the footer's address are your email
          styles, shared by every email.
        </p>
        <div
          className={cn(
            "px-2.5 pt-2",
            // Beside the canvas, Styles is already open on the left; a phone
            // shows one panel at a time, so it keeps the way there.
            tab === "styles" && "min-[810px]:hidden",
          )}
        >
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setTab("styles");
              sheet("left");
              // Beside the canvas this button goes as Styles opens: the
              // focus moves to the Styles tab (a phone's sheet takes it).
              setTimeout(() => {
                if (document.activeElement?.checkVisibility()) return;
                document
                  .querySelector<HTMLElement>(
                    '[role=tab][id$="-trigger-styles"]',
                  )
                  ?.focus();
              });
            }}
          >
            Open Styles
          </Button>
        </div>
      </PanelSection>
    </>
  );
}

function ShellTitle() {
  const spec = useEmailSpec();
  return <span className="truncate font-[550] max-md:hidden">{spec.name}</span>;
}

/* The top bar's actions ------------------------------------------------------ */

function EmailActions() {
  const spec = useEmailSpec();
  const chrome = useVariantChrome();
  const { report } = useReport();
  const draft = useEmailDraft();
  const jump = useJumpToCheck(chrome);
  const viewer = useReadOnly();
  const blocked =
    report.checks.find((check) => check.level === "error") ?? null;
  const flush = useCallback(async () => {
    await draft.flush();
    await chrome.save();
  }, [draft, chrome]);
  const go: EmailGo = {
    blocked,
    flush,
    ready: async () => {
      try {
        await flush();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "It didn't save. Try again.",
        );
        return false;
      }
      if (blocked) {
        toast.error(`Fix this first: ${blocked.message}`, {
          id: "email-check",
        });
        chrome.setTab("checks");
        jump(blocked);
        return false;
      }
      return true;
    },
  };
  const test = useMutation({
    mutationFn: async () => {
      await flush();
      return (spec.test as NonNullable<typeof spec.test>)();
    },
    onSuccess: (to) => toast.success(`Sent to ${to}. It may take a minute.`),
    onError: (error) => toast.error(error.message),
  });
  const { query } = useEditor();
  const preview = spec.preview;
  return (
    <>
      {spec.emailKey && (
        <EmailHistoryActions
          emailKey={spec.emailKey}
          readOnly={viewer || !!spec.readOnly}
          canShare={!!spec.share}
          now={
            preview
              ? () =>
                  preview({
                    design: query.getSerializedNodes() as unknown as EmailTree,
                    subject: draft.subject,
                    preheader: draft.preheader,
                  })
              : undefined
          }
        />
      )}
      {spec.envelope && <EnvelopeButton />}
      {spec.envelope && <InboxPreview />}
      {spec.envelope && spec.test && !viewer && (
        <Tooltip
          content={
            spec.testBlocked ??
            "Sends it as it is now to your own address, with “Test” in the subject"
          }
        >
          <span className="max-md:hidden">
            {/* Its words from 1280: below, the bar's middle needs the room. */}
            <Button
              variant="ghost"
              disabled={!!spec.testBlocked || test.isPending}
              onClick={() => test.mutate()}
              className="max-xl:w-7.5 max-xl:px-0"
            >
              <Send />
              <span className="max-xl:sr-only">
                {test.isPending ? "Sending…" : "Send me a test"}
              </span>
            </Button>
          </span>
        </Tooltip>
      )}
      {/* The styles' sample is shut, but its Styles tab isn't. */}
      {spec.readOnly && spec.envelope && (
        <Badge variant="outline" className="h-7 px-2 max-md:hidden">
          View only
        </Badge>
      )}
      {!viewer && spec.primary?.(go)}
    </>
  );
}
