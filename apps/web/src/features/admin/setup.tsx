/*
 * Admin → Setup (PRD 47): what works, what's left and what each piece
 * unlocks, checked live from the server's settings and the database. Secrets
 * only ever arrive as set or not.
 */
import { type SetupItem, setupGroups } from "@repo/contracts";
import {
  Badge,
  Button,
  ProgressRing,
  SettingsCard,
  SettingsPage,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight, BookOpen, Check, Circle, RefreshCw } from "lucide-react";
import { Loading, QueryError } from "../../components/query-state";
import { setupOptions } from "./queries";

const statusCopy = {
  done: "Done",
  missing: "Needed",
  optional: "Optional",
} as const;

/** A step with its env names and paths set as code, so they're easy to copy. */
function Step({ text }: { text: string }) {
  return text
    .split(/([A-Z][A-Z0-9]*_[A-Z0-9_]+|\/api\/[\w/<>-]+)/)
    .map((part, index) =>
      index % 2 ? (
        <code
          // biome-ignore lint/suspicious/noArrayIndexKey: the split is stable
          key={index}
          className="rounded-sm bg-(--fr-input) px-1 font-mono text-[12px] text-foreground"
        >
          {part}
        </code>
      ) : (
        part
      ),
    );
}

function StatusMark({ status }: { status: SetupItem["status"] }) {
  if (status === "done")
    return (
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-success-dimmed text-success [&_svg]:size-3.5">
        <Check strokeWidth={2.5} aria-hidden />
      </span>
    );
  return (
    <span
      className={`flex size-6 shrink-0 items-center justify-center rounded-full [&_svg]:size-3.5 ${
        status === "missing"
          ? "bg-warning-dimmed text-warning"
          : "text-(--fr-text-muted)"
      }`}
    >
      <Circle
        aria-hidden
        strokeWidth={2.5}
        strokeDasharray={status === "optional" ? "3 3" : undefined}
      />
    </span>
  );
}

function GuideLink({ item }: { item: SetupItem }) {
  if (!item.handbook) return null;
  return (
    <Link
      to="/admin/docs/$slug"
      params={{ slug: item.handbook.slug }}
      hash={item.handbook.heading ?? undefined}
      search={{}}
      className="inline-flex items-center gap-1 font-[550] text-tint no-underline hover:underline"
    >
      <BookOpen aria-hidden className="size-3.5" />
      How to set it up
    </Link>
  );
}

function Item({ item }: { item: SetupItem }) {
  const open = item.status !== "done";
  return (
    <li
      aria-label={item.title}
      data-find={`setup.${item.id}`}
      className="flex gap-3 border-(--fr-card-border) border-b py-3 first:pt-0.5 last:border-b-0 last:pb-0.5"
    >
      <StatusMark status={item.status} />
      <div className="grid min-w-0 flex-1 gap-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-[550] text-foreground">{item.title}</span>
          <Badge
            variant={
              item.status === "done"
                ? "success"
                : item.status === "missing"
                  ? "warning"
                  : "neutral"
            }
          >
            {statusCopy[item.status]}
          </Badge>
          <span className="ml-auto text-(--fr-text-muted) [overflow-wrap:anywhere]">
            {item.detail}
          </span>
        </div>
        <p className="text-muted-foreground leading-[1.6]">{item.unlocks}</p>
        {open && item.step && (
          <p className="text-foreground leading-[1.6]">
            <span className="text-(--fr-text-muted)">Next: </span>
            <Step text={item.step} />
          </p>
        )}
        {open && (
          <div>
            <GuideLink item={item} />
          </div>
        )}
      </div>
    </li>
  );
}

/** The ring, the headline and the one thing to do next. */
function Summary({
  items,
  done,
  missing,
  refreshing,
  refresh,
}: {
  items: SetupItem[];
  done: number;
  missing: number;
  refreshing: boolean;
  refresh: () => void;
}) {
  const next =
    items.find((item) => item.status === "missing") ??
    items.find((item) => item.status === "optional");
  const optional = items.filter((item) => item.status === "optional").length;
  return (
    <section
      aria-label="Progress"
      className="grid gap-4 rounded-xl border border-(--fr-card-border) bg-card p-4 shadow-card"
    >
      <div className="flex items-center gap-4">
        <ProgressRing
          value={(done / Math.max(items.length, 1)) * 100}
          size={52}
          label={`${done} of ${items.length} done`}
        >
          <span className="font-[550] text-[13px] text-foreground tabular-nums">
            {done}/{items.length}
          </span>
        </ProgressRing>
        <div className="grid min-w-0 flex-1 gap-0.5">
          <p className="font-[550] text-[15px] text-foreground">
            {missing === 0
              ? "Everything you need is set up"
              : missing === 1
                ? "One thing left before you can sell"
                : `${missing} things left before you can sell`}
          </p>
          <p className="text-muted-foreground">
            {optional
              ? `${optional} optional ${optional === 1 ? "extra" : "extras"} when you want ${optional === 1 ? "it" : "them"}.`
              : "Every extra is on too."}
          </p>
        </div>
        <Button
          size="sm"
          variant="ghost"
          onClick={refresh}
          loading={refreshing}
          aria-label="Check again"
        >
          <RefreshCw /> <span className="max-sm:hidden">Check again</span>
        </Button>
      </div>
      {next && (
        <div className="grid gap-1 rounded-lg bg-(--fr-input) p-3">
          <span className="flex items-center gap-1.5 text-(--fr-text-muted)">
            <ArrowRight aria-hidden className="size-3.5" />
            {next.status === "missing" ? "Next up" : "When you're ready"}
          </span>
          <span className="font-[550] text-foreground">{next.title}</span>
          {next.step && (
            <span className="text-muted-foreground leading-[1.6]">
              <Step text={next.step} />
            </span>
          )}
          <div className="pt-0.5">
            <GuideLink item={next} />
          </div>
        </div>
      )}
    </section>
  );
}

export default function AdminSetupPage() {
  const setup = useQuery(setupOptions);
  return (
    <div className="flex-1 overflow-y-auto">
      <SettingsPage
        title="Setup"
        description="What works, what's left and what each piece unlocks. Checked live from your settings; keys and secrets only show as set or not."
      >
        {setup.isPending ? (
          <Loading />
        ) : setup.isError ? (
          <QueryError error={setup.error} retry={() => setup.refetch()} />
        ) : (
          <>
            <Summary
              {...setup.data}
              refreshing={setup.isRefetching}
              refresh={() => void setup.refetch()}
            />
            {setupGroups.map((group) => {
              const items = setup.data.items.filter(
                (item) => item.group === group,
              );
              if (!items.length) return null;
              return (
                <SettingsCard key={group} title={group}>
                  <ul aria-label={group} className="grid">
                    {items.map((item) => (
                      <Item key={item.id} item={item} />
                    ))}
                  </ul>
                </SettingsCard>
              );
            })}
          </>
        )}
      </SettingsPage>
    </div>
  );
}
