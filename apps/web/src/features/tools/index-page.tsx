/*
 * /tools: every free tool as a card that already shows an answer, worked out
 * from the tool's default inputs, so the visitor sees what they'll get before
 * they open it.
 */
import { toolsIndex } from "@repo/contracts";
import { Link } from "@tanstack/react-router";
import { ButtonArrow } from "../site/kit/glyph";
import { ToolsLayout } from "./layout";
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

function ToolCard({ tool, index }: { tool: Tool; index: number }) {
  const input = tool.search.parse({});
  const result = tool.compute(input);
  const headline = tool.headline(input, result);
  return (
    <Link to={toolPath(tool)} className="tools-card">
      <div className="flex flex-col gap-5">
        <span className="t-sm flex items-center justify-between text-(--muted)">
          <span>{String(index + 1).padStart(2, "0")}</span>
          <span>{tool.name}</span>
        </span>
        <h2 className="t-h3 max-w-[480px]">{tool.question}</h2>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="t-tag uppercase text-(--muted)">For example</span>
        <span className="font-(family-name:--font-display) text-[72px] leading-none tracking-[-0.06em] tabular-nums @max-[810px]/page:text-[56px]">
          {headline.value}
        </span>
        <span className="t-h6 text-(--muted)">{headline.label}</span>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <p className="t-body max-w-[360px] text-(--muted)">
          {tool.description}
        </p>
        <span className="site-btn t-btn" data-variant="outline-dark">
          Try it with your numbers
          <ButtonArrow />
        </span>
      </div>
    </Link>
  );
}

export default function ToolsIndex() {
  return (
    <ToolsLayout booking={noBooking}>
      <section className="site-wrap pt-16 pb-16 @max-[1280px]/page:pt-12 @max-[810px]/page:pt-8 @max-[810px]/page:pb-10">
        <p className="site-kicker t-body mb-6 text-(--muted)">Free tools</p>
        <h1 className="t-hero max-w-[1100px]">
          Do the maths before you build.
        </h1>
        <p className="t-lg mt-8 max-w-[640px] text-(--muted) @max-[810px]/page:mt-5">
          {toolsIndex.description}
        </p>
      </section>
      <section className="site-wrap">
        <div className="grid grid-cols-2 gap-[2px] rounded-[4px] bg-(--line) p-[2px] pb-3 @max-[1280px]/page:grid-cols-1">
          {tools.map((tool, index) => (
            <ToolCard key={tool.slug} tool={tool} index={index} />
          ))}
        </div>
      </section>
      <section className="site-wrap pt-16 pb-[132px] @max-[1280px]/page:pb-24 @max-[810px]/page:pt-10 @max-[810px]/page:pb-16">
        <ul className="grid grid-cols-3 gap-10 @max-[810px]/page:grid-cols-1 @max-[810px]/page:gap-6">
          {promises.map(([title, text]) => (
            <li
              key={title}
              className="flex flex-col gap-2 border-(--line) border-t pt-5"
            >
              <span className="t-h6">{title}</span>
              <span className="t-body text-(--muted)">{text}</span>
            </li>
          ))}
        </ul>
      </section>
    </ToolsLayout>
  );
}
