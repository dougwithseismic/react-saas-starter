/*
 * /tools: every free tool as a card that already shows an answer, worked out
 * from the tool's default inputs, so the visitor sees what they'll get before
 * they open it. The page opens on the inner pages' dark hero, its promises
 * set out under a dashed rule; the cards are the case-study cards, the
 * example answer standing in for the picture on a pastel panel.
 */
import { toolsIndex } from "@repo/contracts";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, Calculator } from "lucide-react";
import { ToolsHero, ToolsLayout } from "./layout";
import { type Tool, toolPath, tools } from "./registry";

const noBooking = {};

const promises = [
  ["Instant", "The answer moves as you type or drag. No form, no button."],
  [
    "Shareable",
    "Every answer is a link: send it, bookmark it, paste it in a doc.",
  ],
  ["Private", "Nothing you enter is stored or sent anywhere."],
] as const;

/** The panels' pastels, in turn. */
const fills = ["var(--sky)", "var(--apricot)", "var(--rose)", "var(--lemon)"];

function ToolCard({ tool, index }: { tool: Tool; index: number }) {
  const input = tool.search.parse({});
  const result = tool.compute(input);
  const headline = tool.headline(input, result);
  return (
    <Link to={toolPath(tool)} className="mk-case tools-card">
      <span
        className="mk-case-media tools-card-media"
        style={{ background: fills[index % fills.length] }}
      >
        <span className="tools-example">
          <span className="t-h6 tools-example-kicker">For example</span>
          <span className="tools-example-value">{headline.value}</span>
          <span className="t-h6 tools-example-label">{headline.label}</span>
        </span>
        <span className="t-h6 mk-case-label">
          {String(index + 1).padStart(2, "0")} · {tool.name}
        </span>
      </span>
      <span className="mk-case-text tools-card-text">
        <h2 className="t-h4">{tool.question}</h2>
        <p className="t-body">{tool.description}</p>
        <span className="mk-case-more t-h6">
          Try it with your numbers
          <ArrowUpRight
            aria-hidden="true"
            size={18}
            strokeWidth={2}
            className="mk-arrow"
          />
        </span>
      </span>
    </Link>
  );
}

export default function ToolsIndex() {
  return (
    <ToolsLayout booking={noBooking}>
      <ToolsHero
        trail={[{ name: "Home", to: "/" }]}
        current="Free tools"
        title="Do the maths before you build."
        lead={toolsIndex.description}
      >
        <div className="mk-hero-facts w-full">
          <div className="mk-rule">
            <span className="mk-hero-facts-head">
              <span className="mk-tile" style={{ background: "var(--pink)" }}>
                <Calculator aria-hidden="true" size={22} strokeWidth={1.75} />
              </span>
              <span className="t-h6">Every tool is</span>
            </span>
          </div>
          <dl className="mk-facts tools-facts">
            {promises.map(([title, text]) => (
              <div key={title} className="mk-fact">
                <dt className="t-h5">{title}</dt>
                <dd className="t-body">{text}</dd>
              </div>
            ))}
          </dl>
        </div>
      </ToolsHero>
      <section className="mk-section site-wrap tools-index">
        <ul className="mk-cases">
          {tools.map((tool, index) => (
            <li key={tool.slug}>
              <ToolCard tool={tool} index={index} />
            </li>
          ))}
        </ul>
      </section>
    </ToolsLayout>
  );
}
