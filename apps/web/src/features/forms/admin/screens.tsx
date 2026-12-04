/*
 * The Build tab's screen editor (PRD 87, part A): a form's Thank you, Error
 * or Closed screen open in the page editor's own pieces (Craft.js, the
 * Insert panel, layers, the Style panel and breakpoints), drawn in the
 * form's column on a page at each breakpoint's width. A screen nobody has
 * designed opens as its default, from the form's wording; the first edit
 * stores it, and it saves with the draft like the fields do.
 */
import { Editor, Frame, ROOT_NODE, useEditor } from "@craftjs/core";
import {
  defaultFormScreen,
  type FormScreenKind,
  type FormSettings,
  formScreenActionLabels,
  formScreenActionsFor,
  formScreenHelp,
  formScreenLabels,
  lockBlockNames,
  type PageContent,
} from "@repo/contracts";
import {
  Button,
  PanelSection,
  PropertyRow,
  Segmented,
  SegmentedItem,
  SidePanel,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Tooltip,
} from "@repo/ui";
import { Link } from "@tanstack/react-router";
import { Moon, Redo2, RotateCcw, Sun, Trash2, Undo2 } from "lucide-react";
import {
  createElement,
  type ReactNode,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type Changes, inOverlay, isTyping } from "../../editor/autosave";
import { sectionInsertables } from "../../editor/blocks";
import { Canvas, InsertTab } from "../../editor/editor";
import { Breadcrumb, LayersTab } from "../../editor/layers";
import { BreakpointContext, PaletteContext } from "../../editor/layout-panel";
import { RenderNode } from "../../editor/overlay";
import { resolver } from "../../editor/panels";
import { StyleStateProvider } from "../../editor/style-state";
import { type ViewportId, viewports } from "../../editor/viewports";
import { EditorMedia } from "../../media/editor-media";
import { CanvasEditorsProvider } from "../../site/kit/canvas-text";
import { SiteContext } from "../../site/kit/editable";
import { primitives, upgradeContent } from "../../site/primitives";
import "../../site/kit/site.css";
import "../forms.css";
import { formPalette } from "../tokens";

// A screen sits in the form's column: it takes text, buttons, images,
// columns and embeds, not page sections (another form among them) or a
// split test.
const hidden: ReadonlySet<string> = new Set([
  "Section",
  ...sectionInsertables,
  "SplitTest",
  ...lockBlockNames,
]);

type Props = {
  /** The screen on show; the others stay open, hidden, keeping their undo. */
  active: boolean;
  formId: string;
  kind: FormScreenKind;
  /** The draft's settings: the defaults' wording. */
  settings: FormSettings;
  /** The designed screen, if there is one yet. */
  screen: PageContent | undefined;
  /** The stored design couldn't be read, so the default shows. */
  unreadable: boolean;
  /** Why the latest change can't be saved, if it can't. */
  problem: string | undefined;
  readOnly: boolean;
  /** The Screens switcher, at the start of the toolbar. */
  switcher: ReactNode;
  onChange: (kind: FormScreenKind, content: PageContent) => void;
  onReset: (kind: FormScreenKind) => void;
};

export default function ScreenEditor(props: Props) {
  const { kind, settings, screen, readOnly } = props;
  const [tone, setTone] = useState<"light" | "dark">("light");
  const [viewportId, setViewportId] = useState<ViewportId>("desktop");
  // A reset loads the default again, in a fresh editor.
  const [round, setRound] = useState(0);
  const changes = useRef<Changes | null>(null);
  // The tree the editor opened with; later edits don't reload it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: per screen and reset
  const content = useMemo(
    () => screen ?? defaultFormScreen(kind, settings),
    [kind, round],
  );
  return (
    <SiteContext.Provider value={{ nav: "light", part: false, screen: kind }}>
      <EditorMedia>
        <CanvasEditorsProvider>
          <Editor
            key={`${kind}:${round}`}
            resolver={resolver}
            enabled={!readOnly}
            onRender={RenderNode}
            indicator={{ success: "#0099ff", error: "#f24a58", thickness: 2 }}
            onNodesChange={(query) =>
              changes.current?.(() => query.serialize())
            }
          >
            <ScreenChrome
              {...props}
              content={content}
              changes={changes}
              tone={tone}
              setTone={setTone}
              viewportId={viewportId}
              setViewportId={setViewportId}
              onReset={(which) => {
                props.onReset(which);
                setRound((value) => value + 1);
              }}
            />
          </Editor>
        </CanvasEditorsProvider>
      </EditorMedia>
    </SiteContext.Provider>
  );
}

/** Hands each edit up once the tree has loaded (Craft normalises it first). */
function useScreenChanges(
  content: PageContent,
  changes: RefObject<Changes | null>,
  onChange: (content: PageContent) => void,
) {
  const { query } = useEditor();
  const baseline = useRef<string | null>(null);
  useEffect(() => {
    const complete = (json: string) =>
      Object.keys(JSON.parse(json) as object).length >=
      Object.keys(content).length;
    if (baseline.current === null) {
      const loaded = query.serialize();
      if (complete(loaded)) baseline.current = loaded;
    }
    changes.current = (serialize) => {
      const json = serialize();
      if (baseline.current === null) {
        if (complete(json)) baseline.current = json;
        return;
      }
      if (json === baseline.current) return;
      baseline.current = json;
      onChange(JSON.parse(json) as PageContent);
    };
    return () => {
      changes.current = null;
    };
  }, [changes, content, onChange, query]);
}

function ScreenChrome({
  active,
  formId,
  kind,
  settings,
  screen,
  unreadable,
  problem,
  readOnly,
  switcher,
  onChange,
  onReset,
  content,
  changes,
  tone,
  setTone,
  viewportId,
  setViewportId,
}: Props & {
  content: PageContent;
  changes: RefObject<Changes | null>;
  tone: "light" | "dark";
  setTone: (tone: "light" | "dark") => void;
  viewportId: ViewportId;
  setViewportId: (id: ViewportId) => void;
}) {
  const { actions, query, canUndo, canRedo } = useEditor((_, q) => ({
    canUndo: q.history.canUndo(),
    canRedo: q.history.canRedo(),
  }));
  const [tab, setTab] = useState("layers");
  const viewport =
    viewports.find((item) => item.id === viewportId) ?? viewports[0];
  const data = useMemo(
    () => JSON.stringify(upgradeContent(content)),
    [content],
  );
  const handOn = useRef(onChange);
  handOn.current = onChange;
  const edited = useMemo(
    () => (next: PageContent) => handOn.current(kind, next),
    [kind],
  );
  useScreenChanges(content, changes, edited);

  // The page editor's keys: undo, redo, delete, and Esc to the parent.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (
        !active ||
        readOnly ||
        inOverlay(event.target) ||
        isTyping(event.target)
      )
        return;
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) actions.history.redo();
        else actions.history.undo();
        return;
      }
      const [selected] = query.getEvent("selected").all();
      if (!selected) return;
      if (
        (event.key === "Backspace" || event.key === "Delete") &&
        query.node(selected).isDeletable()
      ) {
        event.preventDefault();
        actions.delete(selected);
      }
      if (event.key === "Escape") {
        const parent = query.node(selected).get().data.parent;
        actions.selectNode(parent && parent !== ROOT_NODE ? parent : undefined);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const redirect = kind === "success" ? settings.redirectUrl : undefined;
  return (
    <StyleStateProvider>
      <div className={active ? "flex min-h-0 min-w-0 flex-1" : "hidden"}>
        <SidePanel
          aria-label="Layers and blocks"
          className="max-[809px]:hidden"
        >
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList className="py-2.5">
              <TabsTrigger value="layers">Layers</TabsTrigger>
              {!readOnly && <TabsTrigger value="insert">Insert</TabsTrigger>}
            </TabsList>
            <TabsContent value="layers">
              <LayersTab />
            </TabsContent>
            {!readOnly && (
              <TabsContent value="insert">
                <InsertTab hide={hidden} />
              </TabsContent>
            )}
          </Tabs>
        </SidePanel>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {/* On a narrow canvas the controls wrap under the switcher. */}
          <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-2 border-border border-b bg-panel px-2.5 py-1.5">
            {switcher}
            <div className="ml-auto flex items-center gap-2">
              <Segmented
                type="single"
                aria-label="Preview colour"
                className="w-auto shrink-0"
                value={tone}
                onValueChange={(value) =>
                  value && setTone(value as "light" | "dark")
                }
              >
                <SegmentedItem
                  value="light"
                  className="w-8 flex-none"
                  aria-label="Light section"
                >
                  <Sun className="size-3.5" />
                </SegmentedItem>
                <SegmentedItem
                  value="dark"
                  className="w-8 flex-none"
                  aria-label="Dark section"
                >
                  <Moon className="size-3.5" />
                </SegmentedItem>
              </Segmented>
              <Segmented
                type="single"
                aria-label="Breakpoint"
                className="w-auto shrink-0"
                value={viewportId}
                onValueChange={(value) =>
                  value && setViewportId(value as ViewportId)
                }
              >
                {viewports.map((item) => (
                  <SegmentedItem
                    key={item.id}
                    value={item.id}
                    className="w-8 flex-none"
                    aria-label={`${item.label} width`}
                  >
                    <item.icon className="size-3.5" />
                  </SegmentedItem>
                ))}
              </Segmented>
              {!readOnly && (
                <>
                  <Tooltip content="Undo (⌘Z)">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Undo"
                      disabled={!canUndo}
                      onClick={() => actions.history.undo()}
                    >
                      <Undo2 />
                    </Button>
                  </Tooltip>
                  <Tooltip content="Redo (⇧⌘Z)">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Redo"
                      disabled={!canRedo}
                      onClick={() => actions.history.redo()}
                    >
                      <Redo2 />
                    </Button>
                  </Tooltip>
                </>
              )}
            </div>
          </div>
          {problem && (
            <p
              role="alert"
              className="shrink-0 border-border border-b bg-destructive/8 px-3 py-2 text-foreground"
            >
              {problem}, so this change isn't saved. Undo it to carry on; the
              last saved version is kept.
            </p>
          )}
          {redirect && (
            <p className="shrink-0 border-border border-b bg-(--fr-warning)/8 px-3 py-2 text-foreground">
              Visitors go to {redirect} after sending, so they don't see this
              screen.{" "}
              <Link
                to="/admin/forms/$formId"
                params={{ formId }}
                search={{ tab: "settings" }}
                className="underline underline-offset-2"
              >
                Change it in Settings
              </Link>
            </p>
          )}
          <Canvas
            page={{ title: `${formScreenLabels[kind]} screen` }}
            viewport={viewport}
            zoom="fit"
            preview={readOnly}
          >
            {/* The page around the form: breakpoints follow its width. */}
            <div
              className="site @container/page"
              style={{
                background: tone === "dark" ? "var(--secondary)" : "#fff",
              }}
            >
              <div
                className="fm fm-screen mx-auto px-5 py-16"
                data-tone={tone}
                style={{ maxWidth: 600 }}
              >
                <Frame data={data} />
              </div>
            </div>
          </Canvas>
        </div>
        <BreakpointContext.Provider value={viewportId}>
          <PaletteContext.Provider value={formPalette}>
            <ScreenPanel
              kind={kind}
              designed={Boolean(screen)}
              unreadable={unreadable}
              readOnly={readOnly}
              onReset={() => onReset(kind)}
            />
          </PaletteContext.Provider>
        </BreakpointContext.Provider>
      </div>
    </StyleStateProvider>
  );
}

/** The right panel: the selected block's style, or what the screen is for. */
function ScreenPanel({
  kind,
  designed,
  unreadable,
  readOnly,
  onReset,
}: {
  kind: FormScreenKind;
  designed: boolean;
  unreadable: boolean;
  readOnly: boolean;
  onReset: () => void;
}) {
  const { actions, selected } = useEditor((state, query) => {
    const [id] = state.events.selected;
    if (!id || !state.nodes[id] || id === ROOT_NODE) return { selected: null };
    const node = state.nodes[id];
    return {
      selected: {
        id,
        name:
          (node.data.custom?.displayName as string | undefined) ??
          node.data.displayName,
        settings: node.related?.settings,
        deletable: query.node(id).isDeletable(),
        hidden: node.data.hidden,
        primitive: node.data.name in primitives,
      },
    };
  });
  return (
    <SidePanel side="right" aria-label="Style" className="max-[1023px]:hidden">
      <div className="flex h-12.75 shrink-0 items-center justify-between pl-1.25">
        <span className="font-[550] text-foreground">
          {selected ? selected.name : `${formScreenLabels[kind]} screen`}
        </span>
        {selected?.deletable && !readOnly && (
          <Tooltip content="Delete (⌫)">
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Delete ${selected.name}`}
              onClick={() => actions.delete(selected.id)}
            >
              <Trash2 />
            </Button>
          </Tooltip>
        )}
      </div>
      {selected ? (
        <>
          <Breadcrumb id={selected.id} />
          {!selected.primitive && (
            <PanelSection title="Visibility">
              <PropertyRow label="Visible">
                <Switch
                  aria-label="Visible"
                  checked={!selected.hidden}
                  disabled={readOnly}
                  onCheckedChange={(on) => actions.setHidden(selected.id, !on)}
                />
              </PropertyRow>
            </PanelSection>
          )}
          {selected.settings ? createElement(selected.settings) : null}
        </>
      ) : (
        <div className="grid gap-3 px-2.5 leading-[1.6]">
          <p className="text-foreground">{formScreenHelp[kind]}</p>
          {unreadable && (
            <p role="alert" className="text-destructive">
              This screen's saved design couldn't be read, so it shows the
              default. Change anything to replace it; the other screens are
              kept.
            </p>
          )}
          <p className="text-(--fr-text-muted)">
            {designed
              ? "It goes live with the form's next Publish."
              : "This is the default, in the form's own words. Change anything and it becomes this form's design."}
          </p>
          {formScreenActionsFor[kind].length > 0 && (
            <p className="text-(--fr-text-muted)">
              A button or link can act on the form: set its link to "Act on the
              form", then{" "}
              {formScreenActionsFor[kind]
                .map((action) => formScreenActionLabels[action])
                .join(" or ")}
              .
            </p>
          )}
          {designed && !readOnly && (
            <Button
              variant="secondary"
              className="justify-self-start"
              onClick={onReset}
            >
              <RotateCcw />
              Reset to default
            </Button>
          )}
        </div>
      )}
    </SidePanel>
  );
}
