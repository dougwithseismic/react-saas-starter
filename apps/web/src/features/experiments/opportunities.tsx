/*
 * "Opportunities" on Admin → Experiments (PRD 65): what to test next and
 * why, ranked on the server from the site's traffic and finished tests. The
 * server calls no model: each row has a prompt to paste into a connected
 * agent, which reads the same list (get_growth_opportunities) and drafts the
 * test with the existing tools, under their Off / Approval / On modes.
 */
import {
  type Opportunity,
  type OpportunityKind,
  opportunityKindLabel,
  opportunityLimits,
} from "@repo/contracts";
import { Badge, Button, cn } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  Bot,
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  FlaskConical,
  Lightbulb,
  RotateCcw,
  TrendingDown,
  TrendingUp,
  Trophy,
  Users,
} from "lucide-react";
import { useRef, useState } from "react";
import {
  AgentToolMode,
  ConnectClaudeCode,
  useAgentTool,
} from "../agent-tools/agent-handoff";
import { count, opportunitiesOptions, percent } from "./queries";

const draftTool = "propose_section_test";

const kindIcon: Record<OpportunityKind, typeof Trophy> = {
  ship_winner: Trophy,
  leading_variant: TrendingUp,
  audience: Users,
  weak_page: TrendingDown,
  untested_page: FlaskConical,
  retry_test: RotateCcw,
};

const kindTone: Partial<Record<OpportunityKind, string>> = {
  ship_winner: "text-tint",
  leading_variant: "text-tint",
  audience: "text-(--fr-component)",
  weak_page: "text-(--fr-warning)",
};

/** "1,240 visitors · 12 sign-ups · 1.0% converted · site median 2.4%". */
export function opportunityNumbers(item: Opportunity, siteRate: number | null) {
  const parts = [
    `${count(item.visitors)} visitor${item.visitors === 1 ? "" : "s"}`,
    `${count(item.conversions)} sign-up${item.conversions === 1 ? "" : "s"}`,
    `${percent(item.rate)} converted`,
  ];
  if (item.kind === "weak_page" && siteRate !== null)
    parts.push(`site median ${percent(siteRate)}`);
  if (item.test?.audience)
    parts.push(
      `${count(item.test.audience.visitors)} ${item.test.audience.name} in the test`,
    );
  else if (item.test) parts.push(`${count(item.test.visitors)} in the test`);
  return parts.join(" · ");
}

function OpportunityRow({
  item,
  siteRate,
}: {
  item: Opportunity;
  siteRate: number | null;
}) {
  const Icon = kindIcon[item.kind];
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  const [open, setOpen] = useState(false);
  const text = useRef<HTMLParagraphElement>(null);
  const copyPrompt = async () => {
    try {
      if (!navigator.clipboard) throw new Error("No clipboard");
      await navigator.clipboard.writeText(item.prompt);
      setCopy("copied");
      setTimeout(
        () => setCopy((now) => (now === "copied" ? "idle" : now)),
        1600,
      );
    } catch {
      // Show the prompt, selected, so it can be copied by hand.
      setCopy("failed");
      setOpen(true);
      requestAnimationFrame(() => {
        if (text.current)
          window.getSelection()?.selectAllChildren(text.current);
      });
    }
  };
  return (
    <li className="flex items-start gap-3 border-border border-b px-3 py-2.5 last:border-b-0 max-md:flex-wrap">
      <Icon
        aria-hidden
        className={cn(
          "mt-1 size-3.5 shrink-0",
          kindTone[item.kind] ?? "text-(--fr-text-muted)",
        )}
      />
      <div className="grid min-w-0 flex-1 gap-0.5 leading-[1.6]">
        <span className="flex flex-wrap items-baseline gap-x-2">
          <strong className="font-[550] text-foreground">
            {opportunityKindLabel[item.kind]}
          </strong>
          <span className="min-w-0 truncate text-muted-foreground">
            {item.page.title} · {item.page.path}
          </span>
        </span>
        <span className="text-foreground">{item.reason}</span>
        <span className="text-(--fr-text-muted) tabular-nums">
          {opportunityNumbers(item, siteRate)}
        </span>
        <span className="text-muted-foreground">Next: {item.nextStep}</span>
        <span
          role="status"
          aria-live="polite"
          className={copy === "failed" ? "text-(--fr-warning)" : "sr-only"}
        >
          {copy === "copied"
            ? "Prompt copied"
            : copy === "failed"
              ? "Couldn't copy, select the text below"
              : ""}
        </span>
        <details
          className="group pt-0.5"
          open={open}
          onToggle={(event) => setOpen(event.currentTarget.open)}
        >
          <summary className="flex w-fit cursor-pointer list-none items-center gap-1 text-(--fr-text-muted) hover:text-foreground">
            <ChevronRight className="size-3 transition-transform group-open:rotate-90" />
            See the prompt
          </summary>
          <p
            ref={text}
            className="mt-1.5 whitespace-pre-wrap break-words rounded-lg border border-(--fr-card-border) bg-(--fr-input) p-2.5 text-[12px] text-foreground"
          >
            {item.prompt}
          </p>
        </details>
      </div>
      <div className="flex shrink-0 items-center gap-1.5 max-md:w-full max-md:pl-6.5">
        <Button size="sm" variant="secondary" onClick={() => void copyPrompt()}>
          {copy === "copied" ? <Check /> : <Copy />}
          {copy === "copied" ? "Copied" : "Copy prompt"}
        </Button>
        {item.test ? (
          <Button asChild size="sm" variant="ghost">
            <Link
              to="/admin/experiments/$experimentId"
              params={{ experimentId: item.test.id }}
            >
              Open test
            </Link>
          </Button>
        ) : (
          <Button asChild size="sm" variant="ghost">
            <a href={item.page.path} target="_blank" rel="noreferrer">
              <ExternalLink />
              View page
            </a>
          </Button>
        )}
      </div>
    </li>
  );
}

function NothingYet() {
  return (
    <div className="grid gap-1 rounded-(--fr-radius) border border-border border-dashed px-3 py-4 leading-[1.6]">
      <span className="flex items-center gap-2 font-[550] text-foreground">
        <Lightbulb aria-hidden className="size-3.5 text-(--fr-text-muted)" />
        Nothing to suggest yet
      </span>
      <span className="text-muted-foreground">
        Once a published page has {opportunityLimits.minVisitors} visitors in{" "}
        {opportunityLimits.days} days, it shows up here with its sign-ups, why
        it's worth testing and a prompt for your agent. Finished tests' winners,
        clear leaders and audiences that preferred a variant show up too.
      </span>
    </div>
  );
}

/**
 * The ranked list, top few first. `hideEmpty` leaves it out when there is
 * nothing to suggest or it can't load, for screens with their own empty
 * state.
 */
export function Opportunities({ hideEmpty = false }: { hideEmpty?: boolean }) {
  const query = useQuery(opportunitiesOptions);
  const [all, setAll] = useState(false);
  const { mode, endpoint } = useAgentTool(draftTool);
  const items = query.data?.opportunities ?? [];
  if (query.isPending) return null;
  if (hideEmpty && (query.isError || items.length === 0)) return null;
  const shown = all ? items : items.slice(0, opportunityLimits.shown);
  return (
    <section aria-labelledby="opportunities" className="grid gap-2.5">
      <div className="grid gap-0.5">
        <h2
          id="opportunities"
          className="flex items-center gap-2 font-[550] text-foreground"
        >
          Opportunities
          {items.length > 0 && <Badge variant="count">{items.length}</Badge>}
        </h2>
        <p className="text-(--fr-text-muted) leading-[1.6]">
          What to test next, ranked from the last {opportunityLimits.days} days
          of traffic and sign-ups and your finished tests.
        </p>
      </div>
      {query.isError ? (
        <div className="flex flex-wrap items-center gap-2 rounded-(--fr-radius) border border-border px-3 py-2.5 text-muted-foreground">
          Opportunities couldn't load.
          <Button size="sm" variant="ghost" onClick={() => query.refetch()}>
            Try again
          </Button>
        </div>
      ) : items.length === 0 ? (
        <NothingYet />
      ) : (
        <>
          <ul
            aria-label="Opportunities"
            className="grid overflow-hidden rounded-(--fr-radius) border border-border"
          >
            {shown.map((item) => (
              <OpportunityRow
                key={item.id}
                item={item}
                siteRate={query.data?.siteRate ?? null}
              />
            ))}
          </ul>
          {items.length > opportunityLimits.shown && (
            <Button
              size="sm"
              variant="ghost"
              className="w-fit"
              aria-expanded={all}
              onClick={() => setAll((open) => !open)}
            >
              {all ? "Show fewer" : `Show all ${items.length}`}
            </Button>
          )}
        </>
      )}
      <div className="grid gap-2 rounded-(--fr-radius) bg-(--fr-input) px-3 py-2.5 leading-[1.6]">
        <p className="flex items-start gap-2 text-muted-foreground">
          <Bot aria-hidden className="mt-1 size-3.5 shrink-0" />
          <span>
            Paste a prompt into a connected agent, such as Claude Code. It reads
            this list with get_growth_opportunities and drafts the test for you
            to review; nothing starts until you start it.
          </span>
        </p>
        <AgentToolMode name={draftTool} mode={mode} does="draft the test" />
        <ConnectClaudeCode endpoint={endpoint} />
      </div>
    </section>
  );
}
