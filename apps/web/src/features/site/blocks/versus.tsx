/*
 * The comparison pages against named platforms (PRD 115): the two names
 * facing each other over the one-line answer (VersusHero), what you rent
 * there and own here, topic by topic (OwnVsRent), and an example Claude Code
 * session played in a terminal window, with the line that connects an agent
 * to the site's own tools (AgentSession). The cost chart is CostCurve
 * (cost-curve.tsx). Names are plain text, never logos. Motion runs once, on
 * the published page only; reduced motion and still previews show the end.
 */
import { isOwnTopic, type OwnTopic, ownTopicLabels } from "@repo/contracts";
import { Check, Copy } from "lucide-react";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import {
  ELink,
  EText,
  type ImageValue,
  Reveal,
  useEditing,
} from "../kit/editable";
import { FeatureIconView } from "../kit/glyph";
import { prefersReducedMotion, useStill } from "../kit/motion";
import { Block, defineBlock, Kicker } from "../kit/ui";
import { Section } from "./pages/shared";
import { MarketingHead } from "./solutions";
import "./marketing.css";
import "./versus.css";

type Link = { label?: string; href?: string };

/* ------------------------------------------------------------ VersusHero */

export type VersusHeroProps = {
  kicker?: string;
  us?: string;
  them?: string;
  title?: string;
  text?: string;
  stats?: { value?: string; label?: string }[];
  primary?: Link;
  secondary?: Link;
  /**
   * A photograph behind it: the Operator Stack look (PRD 133, part B), the
   * names in white at the bottom left, the figures on the right.
   */
  image?: ImageValue;
  /** The photograph's smaller copy, for narrow screens. */
  small?: string;
};

/**
 * The hero on a photograph, as the Operator Stack pages open (PhotoHero's
 * inner-page fold): the label and the two names over the answer, the
 * buttons, and up to three figures as cards beside them.
 */
function VersusPhotoHero({
  stats = [],
  image,
  small,
}: Pick<VersusHeroProps, "stats" | "image" | "small">) {
  const editing = useEditing();
  // A photograph swapped in the Style panel has no smaller copy of its own.
  const smaller =
    small && image?.src && small.startsWith(image.src.replace(/\.\w+$/, ""))
      ? small
      : undefined;
  return (
    <Block className="os os-fold os-fold--page vs-fold">
      <div className="os-hero">
        <div className="os-hero-bg" aria-hidden="true">
          <div className="os-hero-slide is-active">
            <img
              src={image?.src}
              srcSet={
                smaller ? `${smaller} 1200w, ${image?.src} 2400w` : undefined
              }
              sizes={smaller ? "100vw" : undefined}
              alt=""
              width={2400}
              height={1350}
              loading="eager"
              fetchPriority="high"
            />
          </div>
        </div>
        <div className="os-hero-shade" aria-hidden="true" />
        <div className="os-shell os-hero-inner vs-fold-inner">
          <header className="os-hero-copy vs-fold-copy">
            <EText path="kicker" as="p" className="os-eyebrow vs-fold-kicker" />
            {/* "Operator Stack vs Kajabi" is the page's h1. */}
            <h1 className="vs-fold-names">
              <EText path="us" placeholder="Us" />{" "}
              <span className="vs-fold-vs">vs</span>{" "}
              <EText path="them" placeholder="Them" />
            </h1>
            <EText
              path="title"
              as="p"
              multiline
              className="os-hero-desc vs-fold-answer"
            />
            <EText path="text" as="p" multiline className="os-hero-desc" />
            <div className="os-hero-foot">
              <div className="os-buttons">
                <ELink path="primary" variant="accent" />
                <ELink path="secondary" variant="outline-light" />
              </div>
            </div>
          </header>
          {(stats.length > 0 || editing) && (
            <dl className="vs-fold-stats">
              {stats.slice(0, 3).map((_, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: stats have no ids
                <div key={i} className="vs-fold-stat">
                  <EText path={`stats.${i}.value`} as="dt" />
                  <EText path={`stats.${i}.label`} as="dd" multiline />
                </div>
              ))}
            </dl>
          )}
        </div>
      </div>
    </Block>
  );
}

function VersusHeroView({ stats = [], image, small }: VersusHeroProps) {
  const editing = useEditing();
  if (image?.src)
    return <VersusPhotoHero stats={stats} image={image} small={small} />;
  return (
    <Section className="pages-hero vs-hero">
      <div className="site-wrap">
        <div className="vs-hero-wrap">
          <Kicker path="kicker" tone="light" className="site-appear" />
          {/* The names face each other: "The starter vs Kajabi" is the h1. */}
          <h1 className="vs-faceoff">
            <EText
              path="us"
              placeholder="Us"
              className="vs-name"
              attributes={{ "data-side": "us" }}
            />{" "}
            {/* Spaces around it, so the heading reads as words. */}
            <span className="vs-badge">vs</span>{" "}
            <EText
              path="them"
              placeholder="Them"
              className="vs-name"
              attributes={{ "data-side": "them" }}
            />
          </h1>
          <EText
            path="title"
            as="p"
            multiline
            className="t-h4 vs-hero-answer site-appear"
          />
          <EText
            path="text"
            as="p"
            multiline
            className="t-lg mk-hero-text site-appear"
          />
          <div className="mk-hero-actions site-appear">
            <ELink path="primary" variant="accent" className="pages-hero-btn" />
            <ELink
              path="secondary"
              variant="outline-dark"
              className="pages-hero-btn"
            />
          </div>
          {(stats.length > 0 || editing) && (
            <dl className="vs-stats" data-count={Math.min(stats.length, 3)}>
              {stats.slice(0, 3).map((_, i) => (
                <div
                  // biome-ignore lint/suspicious/noArrayIndexKey: stats have no ids
                  key={i}
                  className="vs-stat site-appear"
                  style={
                    {
                      "--appear-delay": `${0.45 + i * 0.12}s`,
                    } as CSSProperties
                  }
                >
                  <EText
                    path={`stats.${i}.value`}
                    as="dt"
                    effect="count"
                    className="t-stat vs-stat-value"
                  />
                  <EText
                    path={`stats.${i}.label`}
                    as="dd"
                    multiline
                    className="t-body vs-stat-label"
                  />
                </div>
              ))}
            </dl>
          )}
        </div>
      </div>
    </Section>
  );
}

export const VersusHero = defineBlock(VersusHeroView, {
  label: "Versus hero",
  fields: [
    { type: "text", key: "kicker", label: "Label" },
    { type: "text", key: "us", label: "Our name" },
    { type: "text", key: "them", label: "Their name" },
    { type: "text", key: "title", label: "The answer", multiline: true },
    { type: "text", key: "text", label: "Text", multiline: true },
    {
      type: "list",
      key: "stats",
      label: "Stats",
      title: "value",
      fields: [
        { type: "text", key: "value", label: "Figure" },
        {
          type: "text",
          key: "label",
          label: "What it counts",
          multiline: true,
        },
      ],
      make: () => ({ value: "100%", label: "of the code in your name" }),
      max: 3,
    },
    { type: "link", key: "primary", label: "Main button" },
    { type: "link", key: "secondary", label: "Second button" },
    // The Operator Stack look (PRD 133): with a photograph it opens like
    // the other selling pages, the names in white over it.
    { type: "image", key: "image", label: "Photograph" },
  ],
});

/* ------------------------------------------------------------- OwnVsRent */

const topicIcons: Record<OwnTopic, string> = {
  code: "code",
  members: "users",
  payments: "card",
  domain: "globe",
  roadmap: "workflow",
  design: "pen",
  leaving: "key",
};

type OwnItem = { topic?: string; label?: string; them?: string; us?: string };
export type OwnVsRentProps = {
  kicker?: string;
  title?: string;
  text?: string;
  them?: string;
  items?: OwnItem[];
};

function OwnVsRentView({ them = "", items = [] }: OwnVsRentProps) {
  const editing = useEditing();
  const rent = `On ${them.trim() || "their platform"} you rent…`;
  const own = "Here you own…";
  return (
    <Section className="mk-section bg-white">
      <div className="site-wrap">
        <MarketingHead />
        <div className="vs-own">
          <div aria-hidden="true" className="vs-own-head">
            <span />
            <span className="t-h6" data-side="them">
              {rent}
            </span>
            <span className="t-h6" data-side="us">
              {own}
            </span>
          </div>
          <ul className="vs-own-rows">
            {items.map((item, i) => {
              const topic = isOwnTopic(item.topic) ? item.topic : "code";
              return (
                <Reveal
                  as="li"
                  // biome-ignore lint/suspicious/noArrayIndexKey: items have no ids
                  key={i}
                  delay={0.06 * i}
                  className="vs-own-row"
                >
                  <h3 className="vs-own-topic">
                    <span className="vs-own-icon">
                      <FeatureIconView name={topicIcons[topic]} size={20} />
                    </span>
                    {editing || item.label ? (
                      <EText
                        path={`items.${i}.label`}
                        className="t-h6"
                        placeholder={ownTopicLabels[topic]}
                      />
                    ) : (
                      <span className="t-h6">{ownTopicLabels[topic]}</span>
                    )}
                  </h3>
                  <div className="vs-own-cell" data-side="them">
                    <span className="vs-own-tag t-tag">{rent}</span>
                    <EText
                      path={`items.${i}.them`}
                      as="p"
                      multiline
                      className="t-body"
                    />
                  </div>
                  <div className="vs-own-cell" data-side="us">
                    <span className="vs-own-tag t-tag">{own}</span>
                    <EText
                      path={`items.${i}.us`}
                      as="p"
                      multiline
                      className="t-body"
                    />
                  </div>
                </Reveal>
              );
            })}
          </ul>
        </div>
      </div>
    </Section>
  );
}

export const OwnVsRent = defineBlock(OwnVsRentView, {
  label: "Own vs rent",
  fields: [
    { type: "text", key: "kicker", label: "Label" },
    { type: "text", key: "title", label: "Heading", multiline: true },
    { type: "text", key: "text", label: "Text", multiline: true },
    { type: "text", key: "them", label: "Their name" },
    {
      type: "list",
      key: "items",
      label: "Topics",
      title: "label",
      fields: [
        {
          type: "choice",
          key: "topic",
          label: "Topic",
          options: Object.entries(ownTopicLabels),
        },
        { type: "text", key: "label", label: "Topic name" },
        { type: "text", key: "them", label: "What you rent", multiline: true },
        { type: "text", key: "us", label: "What you own", multiline: true },
      ],
      make: () => ({
        topic: "code",
        label: ownTopicLabels.code,
        them: "What their platform keeps.",
        us: "What you keep here.",
      }),
      max: 7,
    },
  ],
});

/* ---------------------------------------------------------- AgentSession */

export type AgentSessionProps = {
  kicker?: string;
  title?: string;
  text?: string;
  /** Says it's an example, on the window's bar. */
  label?: string;
  ask?: string;
  steps?: { text?: string }[];
  result?: string;
  /** The connect line for the site's agent tools. */
  command?: string;
};

/** Where the session is: characters of the ask typed, steps shown, done. */
type Played = { typed: number; steps: number; done: boolean };

const typeEvery = 28;
const stepEvery = 420;

/**
 * Plays the session once, when it first scrolls into view: the ask typed,
 * then each step, then the result. `null` is the end state, which the
 * server draws, and which stays when there's no motion (the editor, a still
 * preview, reduced motion) or the window was already on screen.
 */
function usePlayback(askLength: number, stepCount: number, active: boolean) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [played, setPlayed] = useState<Played | null>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element || !active || prefersReducedMotion()) return;
    const box = element.getBoundingClientRect();
    if (box.bottom > 0 && box.top < window.innerHeight) return;
    setPlayed({ typed: 0, steps: 0, done: false });
    const timers: number[] = [];
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        io.disconnect();
        let at = 300;
        for (let typed = 1; typed <= askLength; typed++) {
          at += typeEvery;
          timers.push(
            window.setTimeout(
              () => setPlayed({ typed, steps: 0, done: false }),
              at,
            ),
          );
        }
        at += 300;
        for (let steps = 1; steps <= stepCount; steps++) {
          at += stepEvery;
          timers.push(
            window.setTimeout(
              () => setPlayed({ typed: askLength, steps, done: false }),
              at,
            ),
          );
        }
        timers.push(window.setTimeout(() => setPlayed(null), at + stepEvery));
      },
      { rootMargin: "0px 0px -15% 0px" },
    );
    io.observe(element);
    return () => {
      io.disconnect();
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [askLength, stepCount, active]);
  return [ref, played] as const;
}

function CopyCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="vs-command-copy"
      aria-label={copied ? "Copied" : "Copy the command"}
      onClick={() => {
        void navigator.clipboard
          ?.writeText(command)
          .then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1600);
          })
          .catch(() => setCopied(false));
      }}
    >
      {copied ? <Check size={16} /> : <Copy size={16} />}
    </button>
  );
}

function AgentSessionView({
  ask = "",
  steps = [],
  command = "",
}: AgentSessionProps) {
  const editing = useEditing();
  const still = useStill();
  const [ref, played] = usePlayback(
    ask.length,
    steps.length,
    !editing && !still,
  );
  const typed = played ? played.typed : ask.length;
  const shownSteps = played ? played.steps : steps.length;
  const done = played === null;
  return (
    <Section className="mk-section vs-session-section">
      <div className="site-wrap">
        <MarketingHead dark />
        <Reveal>
          <div
            ref={ref}
            className="vs-terminal"
            data-playing={played ? "" : undefined}
          >
            <div className="vs-terminal-bar">
              <span aria-hidden="true" className="vs-terminal-dots">
                <i />
                <i />
                <i />
              </span>
              <EText
                path="label"
                className="vs-terminal-label t-tag"
                placeholder="Example session"
              />
            </div>
            <div className="vs-terminal-body">
              <p className="vs-line vs-line-ask">
                <span aria-hidden="true" className="vs-prompt">
                  &gt;
                </span>
                {editing ? (
                  <EText path="ask" multiline placeholder="What you ask for" />
                ) : (
                  <span>
                    {ask.slice(0, typed)}
                    {played && (
                      <>
                        <span aria-hidden="true" className="vs-caret" />
                        <span className="vs-unseen">{ask.slice(typed)}</span>
                      </>
                    )}
                  </span>
                )}
              </p>
              <ol className="vs-steps">
                {steps.map((_, i) => (
                  <li
                    // biome-ignore lint/suspicious/noArrayIndexKey: steps have no ids
                    key={i}
                    className="vs-line"
                    data-unseen={i >= shownSteps ? "" : undefined}
                  >
                    <span aria-hidden="true" className="vs-bullet" />
                    <EText path={`steps.${i}.text`} placeholder="A step" />
                  </li>
                ))}
              </ol>
              <p
                className="vs-line vs-line-result"
                data-unseen={done ? undefined : ""}
              >
                <Check aria-hidden="true" size={16} className="vs-tick" />
                <EText path="result" multiline placeholder="What it did" />
              </p>
            </div>
          </div>
        </Reveal>
        {(command || editing) && (
          <Reveal delay={0.15}>
            <div className="vs-command">
              <span aria-hidden="true" className="vs-prompt">
                $
              </span>
              <EText
                path="command"
                as="code"
                className="vs-command-text"
                placeholder="claude mcp add …"
              />
              {!editing && command && <CopyCommand command={command} />}
            </div>
          </Reveal>
        )}
      </div>
    </Section>
  );
}

export const AgentSession = defineBlock(AgentSessionView, {
  label: "Agent session",
  fields: [
    { type: "text", key: "kicker", label: "Label" },
    { type: "text", key: "title", label: "Heading", multiline: true },
    { type: "text", key: "text", label: "Text", multiline: true },
    { type: "text", key: "label", label: "Window label" },
    { type: "text", key: "ask", label: "The ask", multiline: true },
    {
      type: "list",
      key: "steps",
      label: "Steps",
      title: "text",
      fields: [{ type: "text", key: "text", label: "Step" }],
      make: () => ({ text: "Read the handbook page" }),
      max: 10,
    },
    { type: "text", key: "result", label: "The result", multiline: true },
    { type: "text", key: "command", label: "Connect command" },
  ],
});
