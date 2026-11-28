import { Button, cn } from "@repo/ui";
import { RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";
import { useUiStore } from "../../stores/ui-store";
import { Demo, DemoGrid, Section } from "./section";

const colourGroups: {
  title: string;
  tokens: { name: string; use: string }[];
}[] = [
  {
    title: "Surfaces",
    tokens: [
      { name: "--fr-canvas", use: "App background" },
      { name: "--fr-panel", use: "Sidebar, header" },
      { name: "--fr-card", use: "Cards, modals" },
      { name: "--fr-input", use: "Fields, wells" },
    ],
  },
  {
    title: "Text",
    tokens: [
      { name: "--fr-title", use: "Headings, values" },
      { name: "--fr-text", use: "Body copy" },
      { name: "--fr-text-muted", use: "Hints, captions" },
      { name: "--fr-card-border", use: "Hairlines" },
    ],
  },
  {
    title: "Brand",
    tokens: [
      { name: "--fr-tint", use: "Primary actions, focus" },
      { name: "--fr-tint-dimmed", use: "Selected, highlights" },
      { name: "--fr-component", use: "Accents, gradients" },
    ],
  },
  {
    title: "Status",
    tokens: [
      { name: "--fr-success", use: "Done, verified" },
      { name: "--fr-warning", use: "Needs attention" },
      { name: "--fr-destructive", use: "Errors, deletion" },
    ],
  },
];

function Swatch({ name, use }: { name: string; use: string }) {
  const theme = useUiStore((state) => state.theme);
  const [value, setValue] = useState("");
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-read on theme change
  useEffect(() => {
    const frame = requestAnimationFrame(() =>
      setValue(
        getComputedStyle(document.documentElement)
          .getPropertyValue(name)
          .trim(),
      ),
    );
    return () => cancelAnimationFrame(frame);
  }, [name, theme]);
  return (
    <div className="grid gap-2">
      <div
        className="h-16 rounded-lg shadow-[inset_0_0_0_1px_var(--fr-card-border)]"
        style={{ background: `var(${name})` }}
      />
      <div className="grid gap-px">
        <code className="font-mono text-[11px] text-foreground">{name}</code>
        <span className="text-(--fr-text-muted) text-[11px]">
          {use} · <span className="font-mono">{value}</span>
        </span>
      </div>
    </div>
  );
}

const typeScale = [
  {
    label: "Display",
    className: "text-[24px] font-[600] tracking-[-0.02em]",
    spec: "24 / 600 / -2%",
    sample: "Ship your SaaS this weekend",
  },
  {
    label: "Page title",
    className: "text-[22px] font-[600] tracking-[-0.01em]",
    spec: "22 / 600",
    sample: "Good morning, Ada",
  },
  {
    label: "Section",
    className: "text-[18px] font-[600]",
    spec: "18 / 600",
    sample: "Check your inbox",
  },
  {
    label: "Lead",
    className: "text-[14px] text-muted-foreground",
    spec: "14 / 450",
    sample: "Sign in to pick up where you left off.",
  },
  {
    label: "Card title",
    className: "text-[13px] font-[550]",
    spec: "13 / 550",
    sample: "Two-factor authentication",
  },
  {
    label: "Body",
    className: "text-[12px]",
    spec: "12 / 450 — base",
    sample: "Your workspace holds your team, projects and billing.",
  },
  {
    label: "Caption",
    className: "text-[11px] text-(--fr-text-muted)",
    spec: "11 / 450",
    sample: "Last active 3 minutes ago",
  },
  {
    label: "Mono",
    className: "font-mono text-[11px]",
    spec: "SF Mono 11",
    sample: "sk_test_51Nx…a9Qe",
  },
];

const radii = [
  { name: "--fr-radius-small", value: "5px" },
  { name: "--fr-radius", value: "8px" },
  { name: "--fr-radius-menu", value: "13px" },
  { name: "--fr-radius-card", value: "15px" },
  { name: "--fr-radius-toolbar", value: "18px" },
  { name: "full", value: "9999px" },
];

const motions = [
  {
    name: "animate-in-pop",
    use: "Menus, dialogs, popovers",
    className: "animate-in-pop",
  },
  {
    name: "animate-in-rise",
    use: "Pages, steps, toasts",
    className: "animate-in-rise",
  },
  {
    name: "animate-in-fade",
    use: "Overlays, backdrops",
    className: "animate-in-fade",
  },
];

export function Foundations() {
  const [replay, setReplay] = useState(0);
  return (
    <Section
      id="foundations"
      index={1}
      title="Foundations"
      description="Tokens first: every colour, size and curve below is a CSS variable in packages/ui/src/tokens.css, so a rebrand is one file. Components never hard-code a colour."
    >
      <div className="grid gap-6">
        {colourGroups.map((group) => (
          <div key={group.title} className="grid gap-3">
            <h3 className="font-[550] text-[13px] text-foreground">
              {group.title}
            </h3>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {group.tokens.map((token) => (
                <Swatch key={token.name} {...token} />
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="grid gap-3">
        <h3 className="font-[550] text-[13px] text-foreground">Type</h3>
        <div className="divide-y divide-(--fr-card-border) overflow-hidden rounded-xl border border-(--fr-card-border) bg-card shadow-card">
          {typeScale.map((item) => (
            <div
              key={item.label}
              className="grid items-baseline gap-1 px-4 py-3.5 sm:grid-cols-[120px_1fr_auto] sm:gap-4"
            >
              <span className="text-(--fr-text-muted) text-[11px]">
                {item.label}
              </span>
              <span className={cn("truncate text-foreground", item.className)}>
                {item.sample}
              </span>
              <code className="font-mono text-(--fr-text-muted) text-[11px]">
                {item.spec}
              </code>
            </div>
          ))}
        </div>
      </div>
      <DemoGrid>
        <Demo
          name="Radius"
          hint="Small for chips, base for controls, card for surfaces."
          stageClassName="gap-4"
        >
          {radii.map((radius) => (
            <div
              key={radius.name}
              className="grid justify-items-center gap-1.5"
            >
              <div
                className="size-12 border border-tint/40 bg-tint-dimmed"
                style={{
                  borderRadius:
                    radius.name === "full" ? 9999 : `var(${radius.name})`,
                }}
              />
              <span className="font-mono text-(--fr-text-muted) text-[10px]">
                {radius.value}
              </span>
            </div>
          ))}
        </Demo>
        <Demo
          name="Elevation"
          hint="Hairline + soft shadow. Higher means closer: card, then popover."
          stageClassName="gap-6"
        >
          <div className="grid size-20 place-items-center rounded-xl bg-card text-[11px] text-muted-foreground shadow-card">
            card
          </div>
          <div className="grid size-20 place-items-center rounded-xl bg-(--fr-popover) text-[11px] text-muted-foreground shadow-popover">
            popover
          </div>
        </Demo>
        <Demo
          name="Motion"
          hint="One ease-out curve, three durations (120/200/320ms). Turned down with reduced motion."
          stageClassName="flex-col gap-3"
        >
          <div className="flex gap-3" key={replay}>
            {motions.map((motion) => (
              <div
                key={motion.name}
                className="grid justify-items-center gap-1.5"
              >
                <div
                  className={cn(
                    "size-12 rounded-xl bg-[linear-gradient(135deg,var(--fr-tint),var(--fr-component))] shadow-card",
                    motion.className,
                  )}
                />
                <span className="font-mono text-(--fr-text-muted) text-[10px]">
                  {motion.name.replace("animate-in-", "")}
                </span>
              </div>
            ))}
          </div>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setReplay((value) => value + 1)}
          >
            <RotateCcw /> Replay
          </Button>
        </Demo>
      </DemoGrid>
    </Section>
  );
}
