/*
 * Two Operator Stack sections for the top of the home page (2026-12-06):
 *
 * - TourFilm: the tour (the montage clip, PRD 91) at full width under the
 *   hero, playing muted while it's on screen, with Watch for sound, and
 *   the counters under it.
 * - UsePicker: "WithSeismic Starter is the operator stack for", then
 *   Everything and the uses (newsletters, communities, …) as badges like
 *   the features' that tick
 *   on and off, like checkboxes: an empty box on hover, a tick when on.
 *   Each ticked use shows its row: what it replaces (the comparison
 *   pages), a line, its features as badges, a link to try it on this site,
 *   and its clip. Several can be ticked; with none ticked, or Everything
 *   pressed, every row shows. The ones marked "Ticked at first" show
 *   before anyone presses, so the server render and hydration agree.
 *   A feature's badge opens it on the row's right, in place of the use's
 *   clip: its own clip, what it does, its points and a link to its page
 *   (the user, 2026-12-06: the badges looked like the ticks above them).
 *   In the editor the badges are text to edit and those rows show.
 */
import { clipOptions } from "@repo/contracts";
import { ArrowRight, Check } from "lucide-react";
import { Fragment, useEffect, useRef, useState } from "react";
import {
  ELink,
  EText,
  type LinkValue,
  SiteLink,
  useEditing,
} from "../../kit/editable";
import { ClipPlayer, useDemoClip } from "../../kit/feature-clip";
import type { Field } from "../../kit/fields";
import { FeatureIconView } from "../../kit/glyph";
import { Block, defineBlock } from "../../kit/ui";
import { anchorField, Heading, headingFields, linkField } from "./shared";
import "./uses.css";

const clipOf = (demo?: string) =>
  demo && demo !== "__none" ? demo : undefined;

const clipField: Field = {
  type: "choice",
  key: "demo",
  label: "Demo clip",
  options: clipOptions,
};

/* ---------- TourFilm ---------- */

export type TourFilmProps = {
  anchor?: string;
  eyebrow?: string;
  title?: string;
  text?: string;
  more?: LinkValue;
  demo?: string;
  stats?: { value?: string; label?: string }[];
};

function TourFilmView({ anchor, demo, title, stats = [] }: TourFilmProps) {
  const editing = useEditing();
  const key = clipOf(demo);
  return (
    <Block className="os os-section os-tour" id={anchor}>
      <div className="os-shell">
        <Heading />
        {key && (
          <ClipPlayer
            demo={key}
            title={title?.replace(/\n/g, " ")}
            editing={editing}
            className="os-tour-film"
            sizes="(min-width: 1280px) 1240px, 100vw"
            until="the heading and counters alone"
          />
        )}
        {stats.length > 0 && (
          <dl className="os-stats">
            {stats.map((_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: counters sit by position
              <div key={i}>
                <EText path={`stats.${i}.label`} as="dt" />
                <EText path={`stats.${i}.value`} as="dd" />
              </div>
            ))}
          </dl>
        )}
      </div>
    </Block>
  );
}

export const TourFilm = defineBlock(TourFilmView, {
  label: "Tour film",
  fields: [
    anchorField,
    ...headingFields,
    { ...clipField, label: "Clip" },
    {
      type: "list",
      key: "stats",
      label: "Counters",
      title: "label",
      fields: [
        { type: "text", key: "value", label: "Number" },
        { type: "text", key: "label", label: "Label" },
      ],
      make: () => ({ value: "10", label: "New counter" }),
      max: 4,
    },
  ],
});

/* ---------- UsePicker ---------- */

type Named = { label?: string; href?: string };
type Badge = Named & {
  icon?: string;
  /** What it does, in a line, when it's open. */
  text?: string;
  points?: { text?: string }[];
  demo?: string;
};

type Use = {
  /** Its badge, like "Newsletters". */
  word?: string;
  icon?: string;
  title?: string;
  text?: string;
  /** What it replaces: each a comparison page, or plain words. */
  instead?: Named[];
  features?: Badge[];
  primary?: LinkValue;
  secondary?: LinkValue;
  demo?: string;
  /** Shown before anyone presses. */
  on?: boolean;
};

export type UsePickerProps = {
  anchor?: string;
  eyebrow?: string;
  lead?: string;
  /** The badge that shows every use, on while none is ticked. */
  allLabel?: string;
  hint?: string;
  insteadLabel?: string;
  /** The open feature's link to its page. */
  moreLabel?: string;
  uses?: Use[];
};

// The discs behind the badges' icons, as in the features' marquee.
const tones = ["#ffe270", "#a9d0ff", "#fff3b0", "#cfe2ff"];

function Instead({
  path,
  items,
  label,
}: {
  path: string;
  items: Named[];
  label?: string;
}) {
  if (!items.length) return null;
  return (
    <p className="os-use-instead">
      {label !== undefined && (
        <>
          <EText path="insteadLabel" />{" "}
        </>
      )}
      {items.map((item, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: names sit by position
        <Fragment key={i}>
          {i > 0 && (i === items.length - 1 ? " or " : ", ")}
          {item.href ? (
            <SiteLink href={item.href}>
              <EText path={`${path}.${i}.label`} />
            </SiteLink>
          ) : (
            <EText path={`${path}.${i}.label`} />
          )}
        </Fragment>
      ))}
    </p>
  );
}

/**
 * A feature opened from its badge: its clip, what it does, its page, the
 * words as wide as the clip. Its badge again, or Escape, closes it.
 */
function FeatureMore({
  id,
  badge,
  tone,
  moreLabel,
}: {
  id: string;
  badge: Badge;
  tone: string;
  moreLabel?: string;
}) {
  const demo = clipOf(badge.demo);
  const clip = useDemoClip(demo);
  const points = (badge.points ?? []).filter((point) => point.text);
  const panel = useRef<HTMLElement | null>(null);
  // Under the words on a phone: brought up to where it opened.
  useEffect(() => {
    const element = panel.current;
    if (!element) return;
    const { top } = element.getBoundingClientRect();
    if (top > window.innerHeight - 120)
      element.scrollIntoView({
        block: "nearest",
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
      });
  }, []);
  return (
    <section
      ref={panel}
      className="os-use-more"
      id={id}
      aria-label={badge.label}
    >
      {demo && clip.published && (
        <ClipPlayer
          demo={demo}
          title={badge.label}
          className="os-use-film"
          sizes="(min-width: 992px) 640px, 100vw"
        />
      )}
      <div className="os-use-more-copy">
        <div className="os-use-more-head">
          <span
            className="os-tag-icon"
            aria-hidden="true"
            style={{ background: tone }}
          >
            <FeatureIconView name={badge.icon ?? "sparkles"} size={13} />
          </span>
          <h4>{badge.label}</h4>
        </div>
        {badge.text && <p className="os-use-more-pitch">{badge.text}</p>}
        {points.length > 0 && (
          <ul className="os-use-more-points">
            {points.map((point, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: points sit by position
              <li key={i}>
                <Check size={14} strokeWidth={2.5} aria-hidden="true" />
                {point.text}
              </li>
            ))}
          </ul>
        )}
        {badge.href && (
          <SiteLink
            className="os-use-more-link"
            href={badge.href}
            aria-label={`${moreLabel || "See more"}: ${badge.label}`}
          >
            {moreLabel || "See more"}
            <ArrowRight size={16} aria-hidden="true" />
          </SiteLink>
        )}
      </div>
    </section>
  );
}

function UseRow({
  index,
  use,
  insteadLabel,
  moreLabel,
  hidden,
}: {
  index: number;
  use: Use;
  insteadLabel?: string;
  moreLabel?: string;
  hidden: boolean;
}) {
  const editing = useEditing();
  const path = `uses.${index}`;
  const demo = clipOf(use.demo);
  // Visitors see a clip only once it's published; until then the words
  // take the row.
  const clip = useDemoClip(demo);
  const film = Boolean(demo && (clip.published || editing));
  const features = use.features ?? [];
  // The feature opened from its badge, on the row's right.
  const [open, setOpen] = useState<number | null>(null);
  const opened = editing || open === null ? undefined : features[open];
  const badgeId = (i: number) => `use-${index}-feature-${i}`;
  const moreId = `use-${index}-more`;
  const close = () => {
    const was = open;
    setOpen(null);
    if (was !== null) document.getElementById(badgeId(was))?.focus();
  };
  return (
    <article
      className="os-use"
      id={`use-${index}`}
      hidden={hidden || undefined}
      data-clip={film || opened ? "" : undefined}
      // Escape from its badge or from inside it closes the open feature.
      onKeyDown={(event) => {
        if (event.key === "Escape" && open !== null) close();
      }}
    >
      <div className="os-use-copy">
        <Instead
          path={`${path}.instead`}
          items={use.instead ?? []}
          label={insteadLabel}
        />
        <EText path={`${path}.title`} as="h3" multiline placeholder="Heading" />
        <EText path={`${path}.text`} as="p" multiline className="os-body-sm" />
        {features.length > 0 && (
          <ul className="os-use-tags" aria-label="Its features">
            {features.map((badge, i) => {
              const face = (
                <>
                  <span
                    className="os-tag-icon"
                    aria-hidden="true"
                    style={{ background: tones[i % tones.length] }}
                  >
                    <FeatureIconView
                      name={badge.icon ?? "sparkles"}
                      size={13}
                    />
                  </span>
                  <EText path={`${path}.features.${i}.label`} />
                </>
              );
              return (
                // biome-ignore lint/suspicious/noArrayIndexKey: badges sit by position
                <li key={i}>
                  {editing ? (
                    <span className="os-tag">{face}</span>
                  ) : (
                    <button
                      type="button"
                      id={badgeId(i)}
                      className="os-tag os-use-feature"
                      aria-expanded={open === i}
                      aria-controls={moreId}
                      onClick={() => setOpen(open === i ? null : i)}
                    >
                      {face}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <div className="os-buttons">
          <ELink path={`${path}.primary`} variant="dark" />
          <ELink path={`${path}.secondary`} variant="outline-dark" />
        </div>
      </div>
      {opened && open !== null ? (
        <FeatureMore
          // A new feature, a new panel: its clip and scroll start afresh.
          key={open}
          id={moreId}
          badge={opened}
          tone={tones[open % tones.length] ?? ""}
          moreLabel={moreLabel}
        />
      ) : (
        film &&
        demo && (
          <ClipPlayer
            demo={demo}
            title={use.title?.replace(/\n/g, " ")}
            editing={editing}
            className="os-use-film"
            sizes="(min-width: 992px) 640px, 100vw"
          />
        )
      )}
    </article>
  );
}

/** A use's badge, or Everything's: a tick in its disc when it's on. */
function Pick({
  label,
  path,
  icon,
  tone,
  on,
  controls,
  onPress,
}: {
  label?: string;
  path: string;
  icon?: string;
  tone: string;
  on: boolean;
  controls: string;
  onPress: () => void;
}) {
  const editing = useEditing();
  const face = (
    <>
      {/* Like a checkbox: its icon, an empty box on hover, a tick when on. */}
      <span
        className="os-tag-icon"
        aria-hidden="true"
        style={on ? undefined : { background: tone }}
      >
        {on ? (
          <Check size={13} strokeWidth={3} />
        ) : (
          <>
            <span className="os-use-glyph">
              <FeatureIconView name={icon ?? "sparkles"} size={13} />
            </span>
            <span className="os-use-box" />
          </>
        )}
      </span>
      {editing ? <EText path={path} /> : label}
    </>
  );
  return editing ? (
    <span className="os-tag os-use-pick" data-on={on || undefined}>
      {face}
    </span>
  ) : (
    <button
      type="button"
      className="os-tag os-use-pick"
      aria-pressed={on}
      aria-controls={controls}
      data-on={on || undefined}
      onClick={onPress}
    >
      {face}
    </button>
  );
}

function UsePickerView({
  anchor,
  lead,
  allLabel,
  insteadLabel,
  moreLabel,
  uses = [],
}: UsePickerProps) {
  const editing = useEditing();
  const [picked, setPicked] = useState<boolean[]>(() =>
    uses.map((use) => Boolean(use.on)),
  );
  // In the editor the rows follow "Ticked at first", as the page loads.
  const ticked = editing ? uses.map((use) => Boolean(use.on)) : picked;
  // Nothing ticked, or every one, is Everything.
  const all = !ticked.some(Boolean) || ticked.every(Boolean);
  const toggle = (index: number) =>
    setPicked((now) => uses.map((_, i) => (i === index ? !now[i] : !!now[i])));
  const rows = uses.map((_, i) => `use-${i}`).join(" ");
  return (
    <Block className="os os-section os-uses-pick" id={anchor}>
      <div className="os-shell">
        <EText
          path="eyebrow"
          as="p"
          className="os-eyebrow"
          placeholder="Label"
        />
        {lead !== undefined && (
          <EText
            path="lead"
            as="h2"
            className="os-use-lead"
            placeholder="Heading"
          />
        )}
        {/* The uses as the features' badges, after Everything. */}
        <ul className="os-use-picks" aria-label={lead}>
          {allLabel !== undefined && (
            <li>
              <Pick
                label={allLabel}
                path="allLabel"
                icon="sparkles"
                tone={tones[0] ?? ""}
                on={all}
                controls={rows}
                onPress={() => setPicked(uses.map(() => false))}
              />
            </li>
          )}
          {uses.map((use, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: uses sit by position
            <li key={i}>
              <Pick
                label={use.word}
                path={`uses.${i}.word`}
                icon={use.icon}
                tone={tones[(i + 1) % tones.length] ?? ""}
                on={!!ticked[i]}
                controls={`use-${i}`}
                onPress={() => toggle(i)}
              />
            </li>
          ))}
        </ul>
        <EText path="hint" as="p" className="os-use-hint" />
        <div className="os-use-rows">
          {uses.map((use, i) => (
            <UseRow
              // biome-ignore lint/suspicious/noArrayIndexKey: rows sit by position
              key={i}
              index={i}
              use={use}
              insteadLabel={insteadLabel}
              moreLabel={moreLabel}
              hidden={!all && !ticked[i]}
            />
          ))}
        </div>
      </div>
    </Block>
  );
}

export const UsePicker = defineBlock(UsePickerView, {
  label: "Uses picker",
  fields: [
    anchorField,
    { type: "text", key: "eyebrow", label: "Label" },
    { type: "text", key: "lead", label: "Heading" },
    { type: "text", key: "allLabel", label: "Badge for every use" },
    { type: "text", key: "hint", label: "Line under it" },
    { type: "text", key: "insteadLabel", label: "Before what it replaces" },
    { type: "text", key: "moreLabel", label: "An open feature's link" },
    {
      type: "list",
      key: "uses",
      label: "Uses",
      title: "word",
      fields: [
        { type: "text", key: "word", label: "Badge" },
        { type: "icon", key: "icon", label: "Icon" },
        { type: "toggle", key: "on", label: "Ticked at first" },
        { type: "text", key: "title", label: "Heading", multiline: true },
        { type: "text", key: "text", label: "Text", multiline: true },
        {
          type: "list",
          key: "instead",
          label: "Instead of",
          title: "label",
          fields: [
            { type: "text", key: "label", label: "Name" },
            { type: "href", key: "href", label: "Link" },
          ],
          make: () => ({ label: "Another platform", href: "/compare" }),
          max: 4,
        },
        {
          type: "list",
          key: "features",
          label: "Features",
          title: "label",
          fields: [
            { type: "text", key: "label", label: "Label" },
            { type: "href", key: "href", label: "Link" },
            { type: "icon", key: "icon", label: "Icon" },
            {
              type: "text",
              key: "text",
              label: "What it does, when it's open",
              multiline: true,
            },
            {
              type: "list",
              key: "points",
              label: "Points",
              title: "text",
              fields: [
                { type: "text", key: "text", label: "Point", multiline: true },
              ],
              make: () => ({ text: "What it does for you." }),
              max: 4,
            },
            clipField,
          ],
          make: () => ({
            label: "New feature",
            href: "/features",
            icon: "sparkles",
            text: "",
            points: [],
          }),
          max: 12,
        },
        linkField("primary", "Main button"),
        linkField("secondary", "Second button"),
        clipField,
      ],
      make: () => ({
        word: "something new",
        title: "",
        text: "",
        instead: [],
        features: [],
      }),
      max: 8,
    },
  ],
});
