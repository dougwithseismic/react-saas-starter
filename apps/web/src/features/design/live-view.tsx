/*
 * What part B adds to a component's view (PRD 108): props and tokens edited
 * live, kept in the address until Reset, the inspector that edits them and
 * the code dock. The view puts these in its toolbar and beside its frames,
 * and hands its frames `live`. Explore (PRD 109) is the inspector's third
 * tab: asking the admin's agent for variants of what's in view.
 */
import { type DesignRecord, designTaskLimits } from "@repo/contracts";
import { Button } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { FileCode, GitCompareArrows } from "lucide-react";
import {
  lazy,
  type ReactNode,
  type RefObject,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { sessionOptions } from "../auth/queries";
import { siteStylesOptions } from "../site-styles/queries";
import { designMainOptions } from "./compare/queries";
import { comparePath } from "./compare/search";
import { captureFrames } from "./explore/capture";
import { ExplorePanel } from "./explore/explore-panel";
import { Inspector, panelLabels, useWide } from "./inspector";
import {
  decodeEdits,
  editsParam,
  type Json,
  livePatch,
  stateAllowed,
} from "./live-edits";
import { PropsPanel, propFields } from "./props-panel";
import { designManifestOptions } from "./queries";
import {
  type WorkshopPanel,
  type WorkshopSearch,
  workshopPanels,
} from "./search";
import {
  changedTokensCss,
  compactEdits,
  liveTokens,
  readTokenEdits,
  type TokenEdits,
  withSiteEdits,
} from "./tokens";
import { appTokens, TokensPanel } from "./tokens-panel";
import type { LiveMessage, WorkshopEntry } from "./workshop";

/** What a frame is told as things are edited. */
export type LiveEdits = Omit<LiveMessage, "source" | "type">;

// A development build only: production has neither the dock nor its route.
const CodeDock = import.meta.env.DEV ? lazy(() => import("./code-dock")) : null;

/**
 * Edits held here as they're made and written to the address a moment
 * later (replacing, not adding, history). A change to the address from
 * elsewhere (back, a link) is read again; `version` counts those and
 * resets, for a panel that reads the edits once.
 */
function useKeptEdits(
  param: string | undefined,
  keep: (param: string | undefined) => void,
) {
  const [value, setValue] = useState<Json | null>(() => decodeEdits(param));
  const [version, setVersion] = useState(0);
  const written = useRef(param);
  const held = useRef(value);
  held.current = value;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const keeping = useRef(keep);
  keeping.current = keep;
  useEffect(() => {
    if (param === written.current) return;
    clearTimeout(timer.current);
    written.current = param;
    setValue(decodeEdits(param));
    setVersion((count) => count + 1);
  }, [param]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const change = useCallback((given: Json | null, reset = false) => {
    const next = given && Object.keys(given).length ? given : null;
    if (reset) setVersion((count) => count + 1);
    // The same edits again (an editor reporting what it was given) change
    // nothing.
    if (JSON.stringify(next) === JSON.stringify(held.current)) return;
    held.current = next;
    setValue(next);
    const encoded = editsParam(next).param;
    written.current = encoded;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => keeping.current(encoded), 150);
  }, []);
  return {
    value,
    change,
    version,
    tooLarge: editsParam(value).tooLarge,
  };
}

export function useLiveView({
  entry,
  record,
  search,
  set,
  state,
  theme,
  bg,
  widths,
  stage,
  notes,
}: {
  entry: WorkshopEntry;
  record: DesignRecord | undefined;
  search: WorkshopSearch;
  set: (patch: Partial<WorkshopSearch>, replace?: boolean) => void;
  /** The focused state, if one is. */
  state: string | undefined;
  theme: "light" | "dark";
  bg: string | undefined;
  /** The widths in view, and where their frames are, for Explore. */
  widths: readonly number[];
  stage: RefObject<HTMLElement | null>;
  /** The Notes tab (PRD 111). */
  notes: ReactNode;
}): {
  live: LiveEdits;
  buttons: ReactNode;
  inspector: ReactNode;
  dock: ReactNode;
} {
  const block = entry.kind === "block";
  const wide = useWide();
  const manifest = useQuery(designManifestOptions);
  const siteState = useQuery({ ...siteStylesOptions, enabled: block });
  const session = useQuery(sessionOptions);

  const props = useKeptEdits(search.props, (param) =>
    set({ props: param }, true),
  );
  const tokensKept = useKeptEdits(search.tokens, (param) =>
    set({ tokens: param }, true),
  );
  const tokens = useMemo(
    () => readTokenEdits(tokensKept.value),
    [tokensKept.value],
  );
  const onTokens = (next: TokenEdits) =>
    tokensKept.change(compactEdits(next) as Json | null);

  // Props belong to a state: another state starts from its own.
  const shownState = useRef(state);
  const changeProps = props.change;
  useEffect(() => {
    if (shownState.current === state) return;
    shownState.current = state;
    changeProps(null, true);
  }, [state, changeProps]);

  const site = useMemo(
    () =>
      block && siteState.data
        ? withSiteEdits(siteState.data.draft, tokens.s)
        : null,
    [block, siteState.data, tokens.s],
  );
  // The props the component declares: a part's are its owner's.
  const owner = entry.owner ? `${entry.kind}:${entry.owner}` : entry.id;
  const declared = useMemo(
    () => manifest.data?.records.find((item) => item.id === owner)?.props ?? [],
    [manifest.data, owner],
  );
  // What the panel edits beyond the state's own props: a frame applies
  // nothing else, and neither does the panel, as the edit may be a link's.
  // (A block's frame and panel keep to its schema's fields.)
  const own = useMemo(
    () => ((state && entry.workshop?.states[state]) ?? {}) as Json,
    [state, entry],
  );
  const fields = useMemo(
    () =>
      propFields(own, declared)
        .filter((field) => field.kind !== "fixed")
        .map((field) => field.name),
    [own, declared],
  );
  const patch = useMemo(
    () =>
      props.value && !block
        ? livePatch(props.value, stateAllowed(own, fields))
        : props.value,
    [props.value, block, own, fields],
  );
  const live = useMemo<LiveEdits>(
    () => ({
      props:
        state && patch
          ? { state, patch, fields: block ? undefined : fields }
          : undefined,
      tokens: liveTokens(appTokens, tokens),
      site: site ?? undefined,
    }),
    [state, patch, block, fields, tokens, site],
  );
  const panel = search.panel;
  const openPanel = (next: WorkshopPanel) => set({ panel: next }, true);
  // The app tokens changed, which Explore can send the agent (PRD 108's
  // "Ask your agent").
  const changedCss = useMemo(
    () => changedTokensCss(appTokens, tokens),
    [tokens],
  );

  const inspector = (
    <Inspector
      className="col-start-2 row-span-2 row-start-2 min-h-0"
      wide={wide}
      panel={panel}
      onPanel={openPanel}
      onClose={() => set({ panel: undefined }, true)}
      tabs={{
        props: (
          <PropsPanel
            entry={entry}
            state={state}
            states={entry.states}
            patch={patch ?? {}}
            onPatch={(next) => props.change(next)}
            onReset={() => props.change(null, true)}
            onPickState={(name) => set({ state: name })}
            declared={declared}
            background={bg ?? "#ffffff"}
            styles={site}
            tooLarge={props.tooLarge}
            resetKey={props.version}
          />
        ),
        tokens: (
          <TokensPanel
            block={block}
            theme={theme}
            edits={tokens}
            onEdits={onTokens}
            tooLarge={tokensKept.tooLarge}
            onAsk={() => openPanel("explore")}
          />
        ),
        explore: (
          <ExplorePanel
            target={entry.id}
            name={entry.name}
            view={{
              widths: widths.slice(0, designTaskLimits.widths),
              state: state ?? null,
              states: entry.states.slice(0, 60),
              theme,
            }}
            capture={() => captureFrames(stage.current)}
            extra={
              changedCss
                ? { label: "Token changes", text: changedCss }
                : undefined
            }
          />
        ),
        notes,
      }}
    />
  );

  // The dock reads source on this machine, for an admin only.
  const source =
    import.meta.env.DEV && record && session.data?.user.role === "admin"
      ? record
      : undefined;
  // This branch against main (PRD 110), on this machine only, once
  // `pnpm design:main` has built main.
  const mainBuilt = useQuery({
    ...designMainOptions,
    enabled: import.meta.env.DEV && session.data?.user.role === "admin",
  }).isSuccess;
  const buttons = (
    <>
      {!wide &&
        workshopPanels.map((name) => (
          <Button
            key={name}
            size="sm"
            variant={panel === name ? "tinted" : "secondary"}
            aria-pressed={panel === name}
            onClick={() =>
              set({ panel: panel === name ? undefined : name }, true)
            }
          >
            {panelLabels[name]}
          </Button>
        ))}
      {source && (
        <Button
          size="sm"
          variant={search.code ? "tinted" : "ghost"}
          aria-pressed={Boolean(search.code)}
          onClick={() => set({ code: search.code ? undefined : true }, true)}
        >
          <FileCode />
          Source
        </Button>
      )}
      {mainBuilt && (
        <Button asChild size="sm" variant="ghost">
          <Link to={comparePath} search={{ component: entry.id }}>
            <GitCompareArrows />
            Compare with main
          </Link>
        </Button>
      )}
    </>
  );

  const dock =
    CodeDock && source && search.code ? (
      <div className="col-start-1 row-start-3 min-w-0">
        <Suspense fallback={null}>
          <CodeDock
            file={source.file}
            line={source.line}
            onClose={() => set({ code: undefined }, true)}
          />
        </Suspense>
      </div>
    ) : null;

  return { live, buttons, inspector, dock };
}
