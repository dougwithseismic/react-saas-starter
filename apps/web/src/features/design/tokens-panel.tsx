/*
 * The workshop's tokens panel (PRD 108, part B). Every CSS custom property
 * in the UI kit's tokens.css, grouped, and for a site block the site's
 * colour styles, each edited live: every frame on the view takes the
 * change at once. Colours get a picker, lengths and numbers a number box,
 * the rest a text box, all for the theme on show.
 *
 * Site colours save through the site styles' own flow (the draft the
 * editor's Styles tab publishes), and only for an account that may: the
 * demo account tries them and can't save. App tokens are never saved from
 * here, only copied as CSS, the changed lines alone, or sent to the admin's
 * agent in a design task (Explore, PRD 109): the browser never writes files.
 */
import {
  hexColorPattern,
  isReadOnly,
  type SiteStylesState,
} from "@repo/contracts";
import {
  Button,
  cn,
  Input,
  PanelSection,
  PropertyRow,
  SearchField,
  toast,
} from "@repo/ui";
import tokensCss from "@repo/ui/tokens.css?raw";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { sessionOptions } from "../auth/queries";
import { useSiteStylesDraft } from "../site-styles/queries";
import {
  type AppToken,
  changedTokensCss,
  editCount,
  editSide,
  editTarget,
  parseTokens,
  resolveValue,
  splitLength,
  type TokenEdits,
  themeValues,
  tidyTokenValue,
  tokenGroups,
  tokenKind,
  withSiteEdits,
} from "./tokens";

/** tokens.css, read once. */
export const appTokens: readonly AppToken[] = parseTokens(tokensCss);
const byName = new Map(
  appTokens.filter((token) => !token.theme).map((token) => [token.name, token]),
);
const groups = tokenGroups(appTokens);

export function TokensPanel({
  block,
  theme,
  edits,
  onEdits,
  tooLarge,
  onAsk,
}: {
  /** A site block: its site colours come first. */
  block: boolean;
  theme: "light" | "dark";
  edits: TokenEdits;
  onEdits: (edits: TokenEdits) => void;
  /** The edits are longer than the address keeps. */
  tooLarge: boolean;
  /** Ask your agent to make the changed app tokens code (PRD 109). */
  onAsk?: () => void;
}) {
  const count = editCount(edits);
  return (
    <div className="grid pb-4">
      <div className="flex min-h-12 items-center justify-between gap-2 pl-1.25">
        <p className="text-[11px] text-(--fr-text-muted)">
          {count
            ? `${count} changed, for the ${theme} theme where a token has two.`
            : `Changes show in every frame at once, for the ${theme} theme.`}
        </p>
        <Button
          variant="ghost"
          size="sm"
          disabled={!count}
          onClick={() => onEdits({})}
        >
          Reset
        </Button>
      </div>
      {tooLarge && (
        <p role="status" className="px-1.25 pb-2.5 text-[11px] text-warning">
          These edits are too long to keep in the address: they're shown here
          and will be gone on reload.
        </p>
      )}
      {block && <SiteColours theme={theme} edits={edits} onEdits={onEdits} />}
      <AppTokens theme={theme} edits={edits} onEdits={onEdits} onAsk={onAsk} />
    </div>
  );
}

/* Site colours ----------------------------------------------------------- */

function SiteColours({
  theme,
  edits,
  onEdits,
}: {
  theme: "light" | "dark";
  edits: TokenEdits;
  onEdits: (edits: TokenEdits) => void;
}) {
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const draft = useSiteStylesDraft();
  const state: SiteStylesState | undefined = draft.state;
  // The draft is saved a moment after Save, as the editor's Styles tab
  // saves it: say so once that save is done.
  const [waiting, setWaiting] = useState(false);
  const wasSaving = useRef(false);
  useEffect(() => {
    if (draft.saving) wasSaving.current = true;
    else if (wasSaving.current) {
      wasSaving.current = false;
      if (!waiting) return;
      setWaiting(false);
      if (!draft.saveError) toast.success("Saved to the site's draft styles");
    }
  }, [draft.saving, draft.saveError, waiting]);
  if (draft.loadError)
    return (
      <PanelSection title="Site colours">
        <p className="px-1.25 text-[11px] text-(--fr-text-muted)">
          The site's styles couldn't be loaded.
        </p>
      </PanelSection>
    );
  if (!state) return null;
  const styles = state.draft;
  // A colour's dark value, only where the site has a dark mode.
  const side = styles.dark && theme === "dark" ? "d" : "l";
  const site = edits.s ?? {};
  const changed = Object.values(site).some(
    (value) => value.l !== undefined || value.d !== undefined,
  );
  const save = () => {
    draft.update(withSiteEdits(styles, site));
    setWaiting(true);
    const { s: _saved, ...rest } = edits;
    onEdits(rest);
  };
  return (
    <PanelSection
      title="Site colours"
      action={
        readOnly ? undefined : (
          <Button
            size="sm"
            variant="secondary"
            disabled={!changed || waiting}
            onClick={save}
          >
            {waiting ? "Saving…" : "Save"}
          </Button>
        )
      }
    >
      <p className="px-1.25 pb-1.5 text-[11px] text-(--fr-text-muted)">
        {readOnly
          ? "The demo account can try colours here; it can't save them."
          : "Save puts them in the site's draft styles, to publish from the editor's Styles tab."}
      </p>
      {draft.saveError && (
        <p role="alert" className="px-1.25 pb-1.5 text-[11px] text-destructive">
          {draft.saveError}
        </p>
      )}
      {styles.colors.map((color) => {
        const own = side === "d" ? color.dark || color.light : color.light;
        const edit = site[color.id]?.[side];
        return (
          <TokenRow
            key={color.id}
            label={color.name}
            hint={`--${color.id}`}
            edited={edit !== undefined}
          >
            <ColorInput
              label={`${color.name} colour`}
              value={edit ?? own}
              resolved={edit ?? own}
              hexOnly
              onChange={(next) =>
                onEdits({
                  ...edits,
                  s: {
                    ...site,
                    [color.id]: {
                      ...site[color.id],
                      [side]:
                        next.toLowerCase() === own.toLowerCase()
                          ? undefined
                          : next,
                    },
                  },
                })
              }
            />
          </TokenRow>
        );
      })}
    </PanelSection>
  );
}

/* App tokens ------------------------------------------------------------- */

function AppTokens({
  theme,
  edits,
  onEdits,
  onAsk,
}: {
  theme: "light" | "dark";
  edits: TokenEdits;
  onEdits: (edits: TokenEdits) => void;
  onAsk?: () => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const values = useMemo(
    () => themeValues(appTokens, theme, edits),
    [theme, edits],
  );
  const css = useMemo(() => changedTokensCss(appTokens, edits), [edits]);
  const q = query.trim().toLowerCase();
  const shown = groups
    .map((group) => ({
      ...group,
      tokens: q
        ? group.tokens.filter(
            (token) =>
              token.name.toLowerCase().includes(q) ||
              token.group.toLowerCase().includes(q),
          )
        : group.tokens,
    }))
    .filter((group) => group.tokens.length);

  const set = (token: AppToken, value: string) => {
    const side = editSide(token, theme);
    const own = theme === "dark" ? (token.dark ?? token.light) : token.light;
    const next = { ...edits[side] };
    if (value.trim() === own || !value.trim()) delete next[token.name];
    else next[token.name] = value.trim();
    onEdits({ ...edits, [side]: next });
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(css);
      toast.success("Copied the changed lines");
    } catch {
      toast.error("Couldn't copy: select the lines below instead");
    }
  };

  return (
    <PanelSection
      title="App tokens"
      action={
        <span className="flex gap-1.5">
          {onAsk && (
            <Button size="sm" variant="ghost" disabled={!css} onClick={onAsk}>
              Ask your agent
            </Button>
          )}
          <Button
            size="sm"
            variant="secondary"
            disabled={!css}
            onClick={() => void copy()}
          >
            Copy as CSS
          </Button>
        </span>
      }
    >
      <p className="px-1.25 pb-2 text-[11px] text-(--fr-text-muted)">
        From the UI kit's tokens.css. They aren't saved here: copy the changed
        lines into it, or ask your agent to.
      </p>
      {css && (
        <section aria-label="Changed lines" className="px-1.25 pb-2.5">
          <pre className="max-h-40 overflow-auto rounded-md bg-input p-2 font-mono text-(--fr-input-text) text-[11px]">
            {css}
          </pre>
        </section>
      )}
      <SearchField
        aria-label="Search tokens"
        placeholder="Search tokens"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        className="mb-1.5"
      />
      {shown.length === 0 && (
        <p className="px-1.25 py-2 text-[11px] text-(--fr-text-muted)">
          No token matches “{query}”.
        </p>
      )}
      {shown.map((group) => {
        const changed = group.tokens.filter((token) => {
          const target = editTarget(token, byName);
          return (
            target &&
            edits[editSide(target, theme)]?.[target.name] !== undefined
          );
        }).length;
        const expanded = Boolean(q) || open.has(group.name);
        return (
          <div key={group.name} className="grid">
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() =>
                setOpen((prev) => {
                  const next = new Set(prev);
                  if (next.has(group.name)) next.delete(group.name);
                  else next.add(group.name);
                  return next;
                })
              }
              className="flex h-8 items-center gap-1.5 rounded-md pl-1.25 text-left text-foreground hover:bg-muted"
            >
              <ChevronRight
                className={cn(
                  "size-3 shrink-0 text-(--fr-text-muted) transition-transform",
                  expanded && "rotate-90",
                )}
              />
              <span className="min-w-0 flex-1 truncate">{group.name}</span>
              <span className="pr-2 text-[11px] text-(--fr-text-muted) tabular-nums">
                {changed ? `${changed} changed · ` : ""}
                {group.tokens.length}
              </span>
            </button>
            {expanded &&
              group.tokens.map((token) => (
                <AppTokenRow
                  key={`${token.theme ? "theme:" : ""}${token.name}`}
                  token={token}
                  theme={theme}
                  edits={edits}
                  values={values}
                  onChange={set}
                />
              ))}
          </div>
        );
      })}
    </PanelSection>
  );
}

function AppTokenRow({
  token,
  theme,
  edits,
  values,
  onChange,
}: {
  token: AppToken;
  theme: "light" | "dark";
  edits: TokenEdits;
  values: ReadonlyMap<string, string>;
  onChange: (token: AppToken, value: string) => void;
}) {
  const target = editTarget(token, byName);
  // Tailwind writes this one into its utilities: there's nothing to edit.
  if (!target)
    return (
      <TokenRow label={token.name} hint="Written into Tailwind's utilities">
        <span className="truncate font-mono text-(--fr-text-muted) text-[11px]">
          {token.light}
        </span>
      </TokenRow>
    );
  const own = values.get(target.name) ?? target.light;
  const resolved = resolveValue(own, values);
  const kind = tokenKind(resolved);
  const edited = edits[editSide(target, theme)]?.[target.name] !== undefined;
  const hint =
    target === token
      ? token.dark !== undefined
        ? `Its ${theme} value`
        : undefined
      : `Tailwind's alias: edits ${target.name}`;
  const change = (value: string) => onChange(target, value);
  return (
    <TokenRow label={token.name} hint={hint} edited={edited}>
      {kind === "color" ? (
        <ColorInput
          label={token.name}
          value={own}
          resolved={resolved}
          onChange={change}
        />
      ) : kind === "length" || kind === "number" ? (
        <NumberInput
          label={token.name}
          value={own}
          resolved={resolved}
          onChange={change}
        />
      ) : (
        <TextInput label={token.name} value={own} onChange={change} />
      )}
    </TokenRow>
  );
}

/* Rows and inputs ---------------------------------------------------------- */

function TokenRow({
  label,
  hint,
  edited,
  children,
}: {
  label: string;
  hint?: string;
  edited?: boolean;
  children: React.ReactNode;
}) {
  return (
    <PropertyRow
      label={
        <span
          title={hint ? `${label}: ${hint}` : label}
          className="flex min-w-0 items-center gap-1.5"
        >
          {edited && (
            <span
              role="img"
              aria-label="Changed"
              className="size-1.5 shrink-0 rounded-full bg-tint"
            />
          )}
          <span
            className={cn(
              // A token's name wraps rather than hide the part that tells
              // it from its neighbours.
              label.startsWith("--")
                ? "font-mono text-[11px] leading-tight whitespace-normal wrap-anywhere"
                : "truncate",
            )}
          >
            {label}
          </span>
        </span>
      }
    >
      {children}
    </PropertyRow>
  );
}

type Tidy = (typed: string) => ReturnType<typeof tidyTokenValue>;

/** A site colour: a hex colour only. */
const tidyHex: Tidy = (typed) => {
  const value = typed.trim().replace(/[\s;]+$/, "");
  return hexColorPattern.test(value)
    ? { value }
    : { error: "A hex colour, like #3b82f6" };
};

/**
 * A text box that changes on Enter or when it's left, with what's typed
 * tidied first. What `tidy` refuses stays in the box, with the reason
 * under it, and changes nothing.
 */
function useDraft(
  value: string,
  onChange: (value: string) => void,
  tidy: Tidy = tidyTokenValue,
) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();
  useEffect(() => {
    setDraft(value);
    setError(null);
  }, [value]);
  const commit = () => {
    if (draft === value) return setError(null);
    const tidied = tidy(draft);
    if (tidied.error !== undefined) return setError(tidied.error);
    setError(null);
    setDraft(tidied.value || value);
    onChange(tidied.value);
  };
  return {
    error: error && (
      <p
        id={errorId}
        role="alert"
        className="text-[11px] text-destructive leading-tight"
      >
        {error}
      </p>
    ),
    input: {
      value: draft,
      "aria-invalid": error ? true : undefined,
      "aria-describedby": error ? errorId : undefined,
      onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
        setDraft(event.target.value);
        setError(null);
      },
      onBlur: commit,
      onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => {
        if (event.key === "Enter") commit();
      },
    },
  };
}

const sixDigits = (value: string) => {
  const match = /^#([0-9a-f]{3,8})$/i.exec(value);
  if (!match) return { hex: "#000000", alpha: "" };
  let digits = match[1] as string;
  if (digits.length <= 4)
    digits = [...digits].map((digit) => digit + digit).join("");
  return {
    hex: `#${digits.slice(0, 6).toLowerCase()}`,
    alpha: digits.length === 8 ? digits.slice(6) : "",
  };
};

/** A swatch to pick from and the value typed exactly, alpha and all. */
function ColorInput({
  label,
  value,
  resolved,
  hexOnly,
  onChange,
}: {
  label: string;
  value: string;
  resolved: string;
  /** Only a hex colour can be typed (a site colour). */
  hexOnly?: boolean;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const picked = sixDigits(resolved);
  const draft = useDraft(value, onChange, hexOnly ? tidyHex : tidyTokenValue);
  return (
    <div className="grid w-full min-w-0 gap-1">
      <div className="flex h-7.5 w-full min-w-0 items-center gap-1.5 rounded-md bg-input pl-1.25">
        <label
          className="relative size-5 shrink-0 overflow-hidden rounded-sm"
          style={{
            background: resolved,
            boxShadow: "inset 0 0 0 1px #0000001a",
          }}
        >
          <span className="sr-only">Pick {label}</span>
          <input
            type="color"
            value={picked.hex}
            onChange={(event) => onChange(event.target.value + picked.alpha)}
            className="absolute inset-0 cursor-pointer opacity-0"
          />
        </label>
        <input
          id={id}
          aria-label={label}
          spellCheck={false}
          {...draft.input}
          className="h-full w-full min-w-0 border-0 bg-transparent pr-1.5 font-mono text-(--fr-input-text) text-[11px] outline-none"
        />
      </div>
      {draft.error}
    </div>
  );
}

/** A number and its unit; a value that isn't one is typed as text. */
function NumberInput({
  label,
  value,
  resolved,
  onChange,
}: {
  label: string;
  value: string;
  resolved: string;
  onChange: (value: string) => void;
}) {
  const length = splitLength(resolved);
  const unit = length?.unit ?? "";
  const amount = length ? length.amount : Number(resolved);
  const [draft, setDraft] = useState(String(amount));
  // What's typed stays while it says the same number ("1." is 1).
  useEffect(
    () =>
      setDraft((prev) =>
        Number.parseFloat(prev) === amount ? prev : String(amount),
      ),
    [amount],
  );
  // An alias (`var(--fr-radius)`) shows what it comes to; typing a number
  // gives the token that number of its own.
  return (
    <div className="flex w-full min-w-0 items-center gap-1.5">
      <Input
        type="number"
        aria-label={label}
        value={draft}
        step={unit === "px" || unit === "ms" || !unit ? 1 : 0.05}
        title={value === resolved ? undefined : value}
        onChange={(event) => {
          setDraft(event.target.value);
          const next = Number.parseFloat(event.target.value);
          if (Number.isFinite(next)) onChange(`${next}${unit}`);
        }}
        className="min-w-0 flex-1 tabular-nums"
      />
      {unit && (
        <span className="w-6 shrink-0 font-mono text-(--fr-text-muted) text-[11px]">
          {unit}
        </span>
      )}
    </div>
  );
}

function TextInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const draft = useDraft(value, onChange);
  return (
    <div className="grid w-full min-w-0 gap-1">
      <Input
        aria-label={label}
        spellCheck={false}
        title={value}
        {...draft.input}
        className="min-w-0 font-mono text-[11px]"
      />
      {draft.error}
    </div>
  );
}
