import {
  Button,
  cn,
  Segmented,
  SegmentedItem,
  TooltipProvider,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { useUiStore } from "../../stores/ui-store";
import { sessionOptions } from "../auth/queries";
import {
  Buttons,
  DataDisplay,
  FeedbackSection,
  Inputs,
  Navigation,
  Overlays,
  Selection,
} from "./components";
import { Foundations } from "./foundations";
import { Patterns } from "./patterns";

const sections = [
  { id: "foundations", label: "Foundations" },
  { id: "buttons", label: "Buttons" },
  { id: "inputs", label: "Inputs and forms" },
  { id: "selection", label: "Selection" },
  { id: "feedback", label: "Feedback" },
  { id: "overlays", label: "Overlays" },
  { id: "navigation", label: "Navigation" },
  { id: "data", label: "Data display" },
  { id: "patterns", label: "Patterns" },
];

/**
 * The UI kit's own mark, for this page only. The sign-in pages and
 * onboarding carry the site's brand instead (features/auth/brand.tsx).
 */
function Logo() {
  return (
    <Link
      to="/"
      className="inline-flex items-center gap-2 font-[600] text-[14px] text-foreground no-underline hover:no-underline"
    >
      <span className="flex size-6 items-center justify-center rounded-[7px] bg-[linear-gradient(135deg,var(--fr-tint),var(--fr-component))] text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.25)]">
        <svg
          viewBox="0 0 16 16"
          className="size-3.5"
          fill="currentColor"
          aria-hidden
        >
          <path d="M8 1.5 14 5v6l-6 3.5L2 11V5l6-3.5Zm0 2.3L4 6.1v3.8l4 2.3 4-2.3V6.1L8 3.8Z" />
        </svg>
      </span>
      WithSeismic Starter
    </Link>
  );
}

/** Highlights the section in view in the side nav. */
function useActiveSection() {
  const [active, setActive] = useState(sections[0]?.id ?? "");
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort(
            (a, b) => a.boundingClientRect.top - b.boundingClientRect.top,
          )[0];
        if (visible) setActive(visible.target.id);
      },
      { rootMargin: "-80px 0px -60% 0px" },
    );
    for (const section of sections) {
      const element = document.getElementById(section.id);
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  }, []);
  return active;
}

/**
 * Every primitive and pattern in packages/ui, live, with when to use it.
 * Public, so a designer or an agent applying a new look can see it all.
 */
export default function DesignSystemPage() {
  const theme = useUiStore((state) => state.theme);
  const setTheme = useUiStore((state) => state.setTheme);
  const session = useQuery({ ...sessionOptions, retry: false });
  const active = useActiveSection();
  return (
    <TooltipProvider delayDuration={300}>
      <div className="min-h-dvh bg-canvas">
        <header className="sticky top-0 z-30 border-(--fr-card-border) border-b bg-canvas/80 backdrop-blur-md">
          <div className="mx-auto flex h-14 max-w-300 items-center gap-4 px-5 sm:px-8">
            <Logo />
            <span className="hidden text-(--fr-text-muted) sm:inline">/</span>
            <span className="hidden font-[550] text-foreground sm:inline">
              Design system
            </span>
            <div className="ml-auto flex items-center gap-2">
              <Segmented
                type="single"
                value={theme}
                onValueChange={(value) =>
                  value && setTheme(value as typeof theme)
                }
                className="w-auto"
                aria-label="Theme"
              >
                <SegmentedItem
                  value="light"
                  aria-label="Light theme"
                  className="w-8 flex-none"
                >
                  <Sun className="size-3.5" />
                </SegmentedItem>
                <SegmentedItem
                  value="dark"
                  aria-label="Dark theme"
                  className="w-8 flex-none"
                >
                  <Moon className="size-3.5" />
                </SegmentedItem>
                <SegmentedItem
                  value="system"
                  aria-label="System theme"
                  className="w-8 flex-none"
                >
                  <Monitor className="size-3.5" />
                </SegmentedItem>
              </Segmented>
              <Button asChild size="sm">
                <Link to={session.data ? "/dashboard" : "/sign-up"}>
                  {session.data ? "Open the app" : "Try it"} <ArrowUpRight />
                </Link>
              </Button>
            </div>
          </div>
        </header>
        <div className="mx-auto grid max-w-300 gap-10 px-5 sm:px-8 lg:grid-cols-[200px_minmax(0,1fr)]">
          <nav
            aria-label="Sections"
            className="sticky top-14 hidden h-[calc(100dvh-56px)] overflow-y-auto py-10 lg:block"
          >
            <ul className="grid gap-px">
              {sections.map((section, index) => (
                <li key={section.id}>
                  <a
                    href={`#${section.id}`}
                    aria-current={active === section.id ? "true" : undefined}
                    className={cn(
                      "flex h-7.5 items-center gap-2.5 rounded-lg px-2.5 text-muted-foreground no-underline transition-colors hover:bg-button hover:text-foreground hover:no-underline",
                      active === section.id &&
                        "bg-(--fr-panel-item-active) font-[550] text-foreground",
                    )}
                  >
                    <span className="font-mono text-(--fr-text-muted) text-[10px]">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    {section.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <main id="main-content" className="grid min-w-0 gap-16 pt-12 pb-32">
            <div className="grid gap-4">
              <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-(--fr-card-border) bg-card px-2.5 py-1 text-[11px] text-muted-foreground shadow-card">
                <span className="size-1.5 rounded-full bg-success" />{" "}
                packages/ui · {sections.length} chapters
              </span>
              <h1 className="max-w-180 font-[650] text-[40px] text-foreground leading-[1.05] tracking-[-0.035em] sm:text-[52px]">
                The building blocks, and how to use them well.
              </h1>
              <p className="max-w-150 text-[15px] text-muted-foreground leading-[1.6]">
                Every component the app is made of, live and themeable, with the
                conversion and usability rules behind each. Swap the tokens to
                rebrand; keep the patterns to keep the numbers.
              </p>
            </div>
            <Foundations />
            <Buttons />
            <Inputs />
            <Selection />
            <FeedbackSection />
            <Overlays />
            <Navigation />
            <DataDisplay />
            <Patterns />
          </main>
        </div>
      </div>
    </TooltipProvider>
  );
}
