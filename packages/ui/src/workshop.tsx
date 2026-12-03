/*
 * The workshop format (PRD 108). A component opts in with a colocated
 * `<name>.workshop.tsx` whose default export maps its exports to
 * `workshop(Component, { states })`: named prop sets typed against the
 * component's props, `default` always. Admin → Design's component view draws
 * each state alone, in a frame on the app's own origin, at a phone's, a
 * tablet's and a desktop's width.
 *
 * A state named `hover`, `focus` or `active` shows that pseudo-class forced:
 * the frame copies every rule that uses it so it also matches inside the
 * state's wrapper (`forcePseudoStates`), so no component needs a special
 * attribute for it. `force` forces them for other states too.
 */
import {
  type ComponentType,
  createElement,
  isValidElement,
  type ReactNode,
} from "react";

/** A phone's, a tablet's and a desktop's width, in CSS pixels. */
export const workshopWidths = [390, 768, 1280] as const;

/** What a state can force. `focus` covers :focus-visible and :focus-within. */
export type Pseudo = "hover" | "focus" | "active";
const pseudos: readonly string[] = ["hover", "focus", "active"];

/** Wraps a state in what it needs: providers, a trigger, a container. */
export type WorkshopFrame = (children: ReactNode, state: string) => ReactNode;

export type WorkshopOptions<P> = {
  /** Named prop sets: `default` always, then hover, focus, disabled, loading, empty, error or any name. */
  states: { default: P } & Record<string, P>;
  /** The file's other exports this one shows: a menu's items, a table's cells. */
  parts?: readonly string[];
  frame?: WorkshopFrame;
  /** Pseudo-classes forced per state, beyond the states named after them. */
  force?: Readonly<Record<string, readonly Pseudo[]>>;
  /** The widths it's drawn at, when not the usual three. */
  widths?: readonly number[];
  /** The frame's least height, for what draws outside the flow (a dialog). */
  minHeight?: number;
};

export type Workshop = {
  // The props are checked where the workshop is written; drawn, it's any props.
  component: ComponentType<Record<string, unknown>>;
  states: Readonly<Record<string, object>>;
  /** The states in order, `default` first. */
  stateNames: readonly string[];
  parts: readonly string[];
  frame?: WorkshopFrame;
  force: Readonly<Record<string, readonly Pseudo[]>>;
  widths: readonly number[];
  minHeight?: number;
};

/** A component's workshop entry. */
export function workshop<P extends object>(
  component: ComponentType<P>,
  options: WorkshopOptions<P>,
): Workshop {
  const names = Object.keys(options.states);
  return {
    component: component as unknown as Workshop["component"],
    states: options.states,
    stateNames: ["default", ...names.filter((name) => name !== "default")],
    parts: options.parts ?? [],
    frame: options.frame,
    force: options.force ?? {},
    widths: options.widths ?? workshopWidths,
    minHeight: options.minHeight,
  };
}

/**
 * The same workshop drawing another component with the same props: a code
 * variant an agent wrote beside it (PRD 109, part B), in every state, frame
 * and width the original has.
 */
export function withComponent<P extends object>(
  entry: Workshop,
  component: ComponentType<P>,
): Workshop {
  return {
    ...entry,
    component: component as unknown as Workshop["component"],
  };
}

/**
 * The same workshop with one of its parts (a card's header) drawn by
 * another component, wherever its states and frame place the original:
 * a code variant of the part (PRD 109, part B). The states' elements are
 * rebuilt with the part's type swapped; a render prop's output isn't.
 */
export function withPart<P extends object>(
  entry: Workshop,
  part: unknown,
  component: ComponentType<P>,
): Workshop {
  const swap = (value: unknown, depth: number): unknown => {
    if (depth > 40) return value;
    if (Array.isArray(value)) return value.map((each) => swap(each, depth + 1));
    if (!isValidElement(value)) return value;
    const { children, ...props } = swapProps(
      value.props as Record<string, unknown>,
      depth + 1,
    );
    const type = (value.type === part ? component : value.type) as
      | string
      | ComponentType<Record<string, unknown>>;
    const own = { ...props, key: value.key };
    // Children go back as arguments, so a static list stays static.
    return children === undefined
      ? createElement(type, own)
      : Array.isArray(children)
        ? createElement(type, own, ...(children as ReactNode[]))
        : createElement(type, own, children as ReactNode);
  };
  const swapProps = (props: Record<string, unknown>, depth: number) =>
    Object.fromEntries(
      Object.entries(props).map(([key, value]) => [key, swap(value, depth)]),
    );
  const frame = entry.frame;
  return {
    ...entry,
    states: Object.fromEntries(
      Object.entries(entry.states).map(([name, props]) => [
        name,
        swapProps(props as Record<string, unknown>, 0),
      ]),
    ),
    frame: frame
      ? (children, state) => swap(frame(children, state), 0) as ReactNode
      : undefined,
  };
}

/** The pseudo-classes a state forces. */
export function forcedPseudos(entry: Workshop, state: string): Pseudo[] {
  const given = entry.force[state];
  if (given) return [...given];
  return pseudos.includes(state) ? [state as Pseudo] : [];
}

/**
 * One state drawn: the component with the state's props (or `props`, the
 * seam for live edits), in its frame, inside a wrapper that forces the
 * state's pseudo-classes on everything in it.
 */
export function WorkshopState({
  entry,
  state,
  props,
}: {
  entry: Workshop;
  state: string;
  props?: object;
}) {
  const Component = entry.component;
  const values = (props ?? entry.states[state] ?? entry.states.default) as
    | Record<string, unknown>
    | undefined;
  const drawn = <Component {...values} />;
  const forced = forcedPseudos(entry, state);
  return (
    <div
      data-workshop-state={state}
      data-workshop-force={forced.length ? forced.join(" ") : undefined}
    >
      {entry.frame ? entry.frame(drawn, state) : drawn}
    </div>
  );
}

/* Forced pseudo-classes ------------------------------------------------ */

const pseudoClass =
  /(?<!\\):(hover|focus-visible|focus-within|focus|active)(?![\w-])/;
const pseudoClasses = new RegExp(pseudoClass.source, "g");
const forcedBy: Record<string, Pseudo> = {
  hover: "hover",
  focus: "focus",
  "focus-visible": "focus",
  "focus-within": "focus",
  active: "active",
};

/** `.button:hover` → `.button:is([data-workshop-force~="hover"] *)`: same specificity. */
export function forcedSelector(selector: string) {
  return selector.replace(
    pseudoClasses,
    (_, name: string) => `:is([data-workshop-force~="${forcedBy[name]}"] *)`,
  );
}

/** A nested rule's selector, made whole. */
function nested(selector: string, parent: string) {
  return selector.includes("&")
    ? selector.replaceAll("&", `:is(${parent})`)
    : `:is(${parent}) ${selector}`;
}

/** The at-rule a grouping rule opens, to wrap a copy in the same place. */
function opening(rule: CSSRule): string | null {
  if ("selectorText" in rule) return null;
  if (rule.constructor.name === "CSSLayerBlockRule")
    return `@layer ${(rule as CSSLayerBlockRule).name}`;
  if ("media" in rule) {
    const media = (rule as CSSMediaRule).media.mediaText;
    // Hover styles wait for a mouse; forced, they show on a phone too.
    return /^\(hover:\s*hover\)$/.test(media) ? "" : `@media ${media}`;
  }
  const text = rule.cssText;
  return text.slice(0, text.indexOf("{")).trim();
}

/** A sheet's rules, or null for another origin's sheet: nothing of ours. */
function rulesOf(sheet: CSSStyleSheet | null) {
  try {
    return sheet?.cssRules ?? null;
  } catch {
    return null;
  }
}

function collect(
  rules: CSSRuleList,
  wrappers: string[],
  parent: string | null,
  out: string[],
) {
  for (const rule of Array.from(rules)) {
    if (rule.constructor.name === "CSSKeyframesRule") continue;
    if ("selectorText" in rule) {
      const style = rule as CSSStyleRule;
      const selector = parent
        ? nested(style.selectorText, parent)
        : style.selectorText;
      if (style.style.length && pseudoClass.test(selector)) {
        const copy = `${forcedSelector(selector)}{${style.style.cssText}}`;
        out.push(
          wrappers.reduceRight((inner, open) => `${open}{${inner}}`, copy),
        );
      }
      if (style.cssRules?.length)
        collect(style.cssRules, wrappers, selector, out);
      continue;
    }
    if ("styleSheet" in rule) {
      const imported = rule as CSSImportRule;
      const sheetRules = rulesOf(imported.styleSheet);
      if (sheetRules)
        collect(
          sheetRules,
          imported.layerName === null || imported.layerName === undefined
            ? wrappers
            : [...wrappers, `@layer ${imported.layerName}`],
          parent,
          out,
        );
      continue;
    }
    if (!("cssRules" in rule)) continue;
    const open = opening(rule);
    if (open === null) continue;
    collect(
      (rule as CSSGroupingRule).cssRules,
      open ? [...wrappers, open] : wrappers,
      parent,
      out,
    );
  }
}

/** Every rule in the document that uses a forceable pseudo-class, copied to match a state's wrapper. */
export function forcedRules(doc: Document, skip?: Element) {
  const out: string[] = [];
  for (const sheet of Array.from(doc.styleSheets)) {
    if (skip && sheet.ownerNode === skip) continue;
    const rules = rulesOf(sheet);
    if (rules) collect(rules, [], null, out);
  }
  return out.join("\n");
}

/**
 * Keeps a style sheet of forced copies at the end of the head, written
 * again whenever the document's styles change. Returns the cleanup.
 */
export function forcePseudoStates(doc: Document = document) {
  const sheet = doc.createElement("style");
  sheet.dataset.workshopForced = "";
  let frame = 0;
  const write = () => {
    frame = 0;
    const text = forcedRules(doc, sheet);
    if (sheet.textContent !== text) sheet.textContent = text;
    if (sheet.parentNode !== doc.head || sheet !== doc.head.lastElementChild)
      doc.head.append(sheet);
  };
  const soon = () => {
    if (!frame) frame = requestAnimationFrame(write);
  };
  const observer = new MutationObserver((records) => {
    if (records.every((record) => sheet.contains(record.target))) return;
    soon();
  });
  observer.observe(doc.head, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  // A <link> sheet has rules only once it loads.
  doc.head.addEventListener("load", soon, true);
  write();
  return () => {
    observer.disconnect();
    doc.head.removeEventListener("load", soon, true);
    if (frame) cancelAnimationFrame(frame);
    sheet.remove();
  };
}
