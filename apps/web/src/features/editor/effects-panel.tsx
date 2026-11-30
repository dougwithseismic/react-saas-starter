/*
 * The Style panel's motion (PRD 79): how a layer moves into its Hover and
 * Pressed states (its transition), and what it does while the page scrolls
 * (a move, scale, turn or fade across its pass through the screen, or a
 * parallax drift). Both are saved in the layer's styles; the canvas plays
 * them on the selected layer without saving anything.
 */
import { useEditor, useNode } from "@craftjs/core";
import {
  breakpoints,
  defaultParallaxSpeed,
  defaultTransition,
  numberIn,
  type ScrollEffect,
  type ScrollPose,
  type ScrollRange,
  type Styles,
  scrollLimits,
  scrollPreviewSeconds,
  scrollRanges,
  type Transition,
  type TransitionEasing,
  transitionEasings,
  transitionLimits,
} from "@repo/contracts";
import {
  Button,
  Input,
  PanelSection,
  PropertyRow,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@repo/ui";
import { Play } from "lucide-react";
import { type ReactNode, useEffect, useId, useState } from "react";
import { useStyleState } from "./style-state";

type Props = Record<string, unknown>;
type Range = { readonly min: number; readonly max: number };

/** The selected layer's styles, and a change made to them in place. */
export function useLayerStyles() {
  const { styles, actions } = useNode((node) => ({
    styles: (node.data.props as Props).style as Styles | undefined,
  }));
  function update(change: (styles: Styles) => void) {
    actions.setProp((props: Props) => {
      // props is an immer draft: change the styles in place, then drop
      // what was emptied (a bucket, the transition).
      props.style ??= {};
      const next = props.style as Styles;
      change(next);
      for (const key of Object.keys(next) as (keyof Styles)[])
        if (Object.keys(next[key] ?? {}).length === 0) delete next[key];
    }, 300);
  }
  return { styles, update };
}

/** A line of help under a section's rows. */
export function Note({ children }: { children: ReactNode }) {
  return (
    <p className="px-2.5 pt-1 text-[11px] text-muted-foreground leading-snug">
      {children}
    </p>
  );
}

/**
 * A number that may be unset: empty shows the placeholder (what it is
 * without one), a value out of range is brought into it, and the arrow keys
 * nudge it by `step` (ten steps with Shift).
 */
export function NumberInput({
  value,
  onChange,
  range,
  step = 1,
  placeholder,
  label,
  id,
}: {
  value: number | undefined;
  onChange: (value: number | undefined) => void;
  range: Range;
  step?: number;
  placeholder: string;
  label: string;
  id?: string;
}) {
  const shown = value === undefined ? "" : String(value);
  const [draft, setDraft] = useState(shown);
  useEffect(() => setDraft(shown), [shown]);
  function commit(text: string) {
    const trimmed = text.trim();
    if (trimmed === "") {
      if (value !== undefined) onChange(undefined);
      return;
    }
    const number = Number(trimmed);
    if (!Number.isFinite(number)) {
      setDraft(shown);
      return;
    }
    const next = Math.round(numberIn(number, range, number) * 1000) / 1000;
    setDraft(String(next));
    if (next !== value) onChange(next);
  }
  return (
    <Input
      id={id}
      aria-label={label}
      inputMode="decimal"
      value={draft}
      placeholder={placeholder}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={(event) => commit(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") commit(event.currentTarget.value);
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        event.preventDefault();
        const base = Number(draft.trim() || placeholder);
        if (!Number.isFinite(base)) return;
        const sign = event.key === "ArrowUp" ? 1 : -1;
        commit(String(base + sign * step * (event.shiftKey ? 10 : 1)));
      }}
      className="min-w-0 flex-1 tabular-nums"
    />
  );
}

/** One of a short list, by name, in the panel's select. */
function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  names,
}: {
  label: string;
  value: T;
  options: readonly T[];
  onChange: (value: T) => void;
  names: Record<T, string>;
}) {
  return (
    <PropertyRow label={label}>
      <Select value={value} onValueChange={(next) => onChange(next as T)}>
        <SelectTrigger aria-label={label} className="min-w-0 flex-1">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option} value={option}>
              {names[option]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </PropertyRow>
  );
}

function ReplayButton({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      aria-label={label}
      onClick={onClick}
      className="mr-0.5"
    >
      <Play />
      Preview
    </Button>
  );
}

export const easingNames: Record<TransitionEasing, string> = {
  "ease-out": "Ease out",
  "ease-in-out": "Ease in and out",
  "ease-in": "Ease in",
  linear: "Linear",
  spring: "Spring",
  bouncy: "Bouncy spring",
};

/**
 * How the layer moves between Default, Hover and Pressed, both ways. Preview
 * takes the selected layer back to Default and into the state again.
 */
export function TransitionSection() {
  const id = useId();
  const { styles, update } = useLayerStyles();
  const { play } = useStyleState();
  const transition: Transition = styles?.transition ?? {};
  function set<K extends keyof Transition>(key: K, value: Transition[K]) {
    update((next) => {
      const changed = { ...next.transition, [key]: value };
      if (value === undefined) delete changed[key];
      next.transition = changed;
    });
  }
  const seconds =
    (transition.duration ?? defaultTransition.duration) +
    (transition.delay ?? defaultTransition.delay);
  return (
    <PanelSection
      title="Transition"
      action={
        <ReplayButton
          label="Preview the transition"
          onClick={() => play("rest", seconds * 1000 + 200)}
        />
      }
    >
      <PropertyRow label="Duration (s)" htmlFor={`${id}-d`}>
        <NumberInput
          id={`${id}-d`}
          label="Duration in seconds"
          value={transition.duration}
          onChange={(value) => set("duration", value)}
          range={transitionLimits}
          step={0.05}
          placeholder={String(defaultTransition.duration)}
        />
      </PropertyRow>
      <Choice
        label="Easing"
        value={transition.easing ?? defaultTransition.easing}
        options={transitionEasings}
        names={easingNames}
        onChange={(value) => set("easing", value)}
      />
      <PropertyRow label="Delay (s)" htmlFor={`${id}-w`}>
        <NumberInput
          id={`${id}-w`}
          label="Delay in seconds"
          value={transition.delay}
          onChange={(value) => set("delay", value)}
          range={transitionLimits}
          step={0.05}
          placeholder="0"
        />
      </PropertyRow>
      <Note>
        Into Hover and Pressed and back. Visitors who reduce motion get the
        colour changes only.
      </Note>
    </PanelSection>
  );
}

const rangeNames: Record<ScrollRange, string> = {
  pass: "While on screen",
  enter: "While entering",
  exit: "While leaving",
  center: "Until centred",
};
const poseRows: [
  key: keyof ScrollPose,
  label: string,
  rest: number,
  step: number,
][] = [
  ["y", "Move Y (px)", 0, 1],
  ["x", "Move X (px)", 0, 1],
  ["scale", "Scale", 1, 0.05],
  ["rotate", "Rotate (°)", 0, 1],
  ["opacity", "Opacity", 1, 0.05],
];
const speeds: [speed: number, label: string, name: string][] = [
  [0.6, "0.6×", "Much slower than the page"],
  [0.8, "0.8×", "Slower than the page"],
  [1.2, "1.2×", "Faster than the page"],
  [1.4, "1.4×", "Much faster than the page"],
];
// What a new effect starts as: rising and fading in as it enters, or a
// background drifting slower than the page.
const starters: Record<ScrollEffect["type"], ScrollEffect> = {
  transform: { type: "transform", from: { y: 80, opacity: 0 }, range: "enter" },
  parallax: { type: "parallax", speed: defaultParallaxSpeed },
};
const previewMs = scrollPreviewSeconds * 1000 + 200;
const effects: [value: string, text: string, label?: string][] = [
  ["none", "None"],
  ["transform", "Move", "Transform"],
  ["parallax", "Parallax"],
];

const scrollsOverflow = /\b(hidden|auto|scroll)\b/;
// Containers that clip or scroll their items themselves (a question's
// answer opens in a clipping box, slides sit in a sideways scroller).
const clippingContainers = new Set(["Accordion", "Slideshow"]);

/**
 * The nearest layer around this one that clips with `overflow: hidden` or
 * scrolls, at some size. A scroll effect follows the nearest scroll
 * container, and that one never scrolls up and down, so the effect stays
 * put. `fixable` when it's the layer's own Overflow, which Clip (writing
 * `overflow: clip`) fixes.
 */
function useClippingParent(id: string) {
  return useEditor((state) => {
    let at = state.nodes[id]?.data.parent;
    while (at) {
      const node = state.nodes[at];
      if (!node) break;
      const styles = (node.data.props as Props).style as Styles | undefined;
      const fixable = breakpoints.some((bp) =>
        scrollsOverflow.test(String(styles?.[bp]?.overflow ?? "")),
      );
      if (fixable || clippingContainers.has(node.data.name))
        return {
          clipper: {
            name: String(
              node.data.custom?.displayName ||
                node.data.displayName ||
                "A layer",
            ),
            fixable,
          },
        };
      at = node.data.parent;
    }
    return { clipper: null };
  }).clipper;
}

/**
 * "While scrolling": the layer's scroll effect. Each change plays it once on
 * the canvas, as a pass through the screen would.
 */
export function ScrollSection() {
  const id = useId();
  const { styles, update } = useLayerStyles();
  const { motion, id: layer } = useNode((node) => ({
    motion: (node.data.props as { motion?: { type?: string } }).motion?.type,
  }));
  const clipper = useClippingParent(layer);
  const { play } = useStyleState();
  const effect = styles?.scroll;
  function change(next: ScrollEffect | undefined) {
    update((draft) => {
      if (next) draft.scroll = next;
      else delete draft.scroll;
    });
    if (next) play("scroll", previewMs);
  }
  function setPose(end: "from" | "to", key: keyof ScrollPose, value?: number) {
    if (effect?.type !== "transform") return;
    const pose = { ...effect[end], [key]: value };
    if (value === undefined) delete pose[key];
    const next = { ...effect, [end]: pose };
    if (Object.keys(pose).length === 0) delete next[end];
    change(next);
  }
  return (
    <PanelSection
      title="While scrolling"
      action={
        effect && (
          <ReplayButton
            label="Preview the scroll effect"
            onClick={() => play("scroll", previewMs)}
          />
        )
      }
    >
      <PropertyRow label="Effect">
        <Segmented
          type="single"
          aria-label="Scroll effect"
          value={effect?.type ?? "none"}
          onValueChange={(next) => {
            if (!next || next === (effect?.type ?? "none")) return;
            change(
              next === "none"
                ? undefined
                : starters[next as ScrollEffect["type"]],
            );
          }}
        >
          {effects.map(([value, text, label]) => (
            <SegmentedItem
              key={value}
              value={value}
              aria-label={label}
              className="flex-auto px-1.5 text-[11px]"
            >
              {text}
            </SegmentedItem>
          ))}
        </Segmented>
      </PropertyRow>
      {effect?.type === "transform" && (
        <>
          <Choice
            label="When"
            value={effect.range ?? "pass"}
            options={scrollRanges}
            names={rangeNames}
            onChange={(range) => change({ ...effect, range })}
          />
          <div className="grid grid-cols-[1fr_135px] gap-2.5 pt-1 pl-2.5 text-[11px] text-muted-foreground">
            <span />
            <span className="grid grid-cols-2 gap-1">
              <span>Start</span>
              <span>End</span>
            </span>
          </div>
          {poseRows.map(([key, label, rest, step]) => (
            <PropertyRow key={key} label={label} htmlFor={`${id}-${key}`}>
              <div className="grid w-full grid-cols-2 gap-1">
                {(["from", "to"] as const).map((end) => (
                  <NumberInput
                    key={end}
                    id={end === "from" ? `${id}-${key}` : undefined}
                    label={`${label} at the ${end === "from" ? "start" : "end"}`}
                    value={effect[end]?.[key]}
                    onChange={(value) => setPose(end, key, value)}
                    range={scrollLimits[key]}
                    step={step}
                    placeholder={String(rest)}
                  />
                ))}
              </div>
            </PropertyRow>
          ))}
        </>
      )}
      {effect?.type === "parallax" && (
        <>
          <PropertyRow label="Speed">
            <Segmented
              type="single"
              aria-label="Parallax speed"
              value={String(effect.speed ?? defaultParallaxSpeed)}
              onValueChange={(next) =>
                next && change({ ...effect, speed: Number(next) })
              }
            >
              {speeds.map(([speed, text, name]) => (
                <SegmentedItem
                  key={speed}
                  value={String(speed)}
                  aria-label={name}
                  className="text-[11px] tabular-nums"
                >
                  {text}
                </SegmentedItem>
              ))}
            </Segmented>
          </PropertyRow>
          <Note>
            Below 1× the layer drifts slower than the page, like a background;
            above, faster.
          </Note>
        </>
      )}
      {effect && clipper && (
        <Note>
          {clipper.name}, around this layer,{" "}
          {clipper.fixable
            ? "hides or scrolls its overflow, which stops scroll effects inside it. Set its Overflow to Clip."
            : "clips or scrolls what's in it, which stops scroll effects inside it."}
        </Note>
      )}
      {effect && (
        <Note>
          {motion && "It takes over from the layer's Motion. "}
          Visitors who reduce motion, and browsers without scroll-driven
          animations, see the layer at rest.
        </Note>
      )}
    </PanelSection>
  );
}
