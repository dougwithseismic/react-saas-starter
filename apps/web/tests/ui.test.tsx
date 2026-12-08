import { Button, ConfirmAction } from "@repo/ui";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { estimateText } from "../src/features/admin/experiment-estimate";
import { isChangelogNews } from "../src/features/changelog/queries";
import { resultsCsv, resultsCsvName } from "../src/features/experiments/export";
import { useUiStore } from "../src/stores/ui-store";

describe("account action safety", () => {
  it("requires explicit confirmation and returns focus when cancelled", async () => {
    const user = userEvent.setup();
    const confirm = vi.fn();
    render(
      <ConfirmAction
        title="Delete account?"
        description="This permanently removes your account."
        onConfirm={confirm}
      >
        Delete account
      </ConfirmAction>,
    );
    const trigger = screen.getByRole("button", { name: "Delete account" });
    await user.click(trigger);
    expect(screen.getByRole("alertdialog")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(confirm).not.toHaveBeenCalled();
    expect(trigger).toHaveFocus();
    await user.click(trigger);
    await user.click(screen.getByRole("button", { name: "Confirm" }));
    expect(confirm).toHaveBeenCalledOnce();
  });
  it("does not submit a form unless explicitly configured", async () => {
    const submit = vi.fn((event: React.FormEvent) => event.preventDefault());
    render(
      <form onSubmit={submit}>
        <Button>Toggle</Button>
      </form>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Toggle" }));
    expect(submit).not.toHaveBeenCalled();
  });
});

describe("UI preferences storage", () => {
  it("persists theme but does not restore an open mobile navigation or command menu", () => {
    useUiStore.getState().setTheme("dark");
    useUiStore.getState().toggleNavigation();
    useUiStore.getState().setCommandOpen(true);
    const saved = JSON.parse(localStorage.getItem("ui-preferences") ?? "{}");
    expect(saved.state).toEqual({
      theme: "dark",
      changelogSeen: null,
      checklistHidden: [],
      siteLanguage: null,
      tourResume: null,
      adminFolded: [],
      shortcutsSeen: false,
      markdownKinds: [],
      lessonSpeed: 1,
      supportSoundMuted: false,
    });
    useUiStore.getState().closeNavigation();
    useUiStore.getState().setCommandOpen(false);
    useUiStore.getState().setTheme("system");
  });

  it("hides the getting-started list per user, once", () => {
    const { hideChecklist } = useUiStore.getState();
    hideChecklist("user-1");
    hideChecklist("user-1");
    const saved = JSON.parse(localStorage.getItem("ui-preferences") ?? "{}");
    expect(saved.state.checklistHidden).toEqual(["user-1"]);
  });

  it("remembers which kinds of text field are written as Markdown", () => {
    const { setMarkdownKind } = useUiStore.getState();
    setMarkdownKind("article", true);
    setMarkdownKind("article", true);
    setMarkdownKind("answer-body", true);
    setMarkdownKind("answer-body", false);
    const saved = JSON.parse(localStorage.getItem("ui-preferences") ?? "{}");
    expect(saved.state.markdownKinds).toEqual(["article"]);
    useUiStore.setState({ markdownKinds: [] });
  });

  it("keeps the speed lessons play at, for the next lesson (PRD 128)", () => {
    useUiStore.getState().setLessonSpeed(1.5);
    const saved = JSON.parse(localStorage.getItem("ui-preferences") ?? "{}");
    expect(saved.state.lessonSpeed).toBe(1.5);
    useUiStore.getState().setLessonSpeed(1);
  });

  it("remembers the newest changelog day seen, never going back", () => {
    const { markChangelogSeen } = useUiStore.getState();
    markChangelogSeen("2026-11-28");
    markChangelogSeen("2026-11-01");
    const saved = JSON.parse(localStorage.getItem("ui-preferences") ?? "{}");
    expect(saved.state.changelogSeen).toBe("2026-11-28");
    useUiStore.setState({ changelogSeen: null });
  });
});

describe("the changelog's New marker", () => {
  const today = new Date("2026-11-28T12:00:00Z");
  it("shows for a recent day the visitor hasn't seen", () => {
    expect(isChangelogNews("2026-11-28", null, today)).toBe(true);
    expect(isChangelogNews("2026-11-28", "2026-11-20", today)).toBe(true);
  });
  it("hides once seen, for old days and with no changelog", () => {
    expect(isChangelogNews("2026-11-28", "2026-11-28", today)).toBe(false);
    expect(isChangelogNews("2026-10-01", null, today)).toBe(false);
    expect(isChangelogNews(null, null, today)).toBe(false);
  });
});

describe("experiment sample-size estimate", () => {
  it("says visitors per variant, in all, and days at a daily rate", () => {
    const text = estimateText(3, 20, 2, 1000);
    expect(text).toMatch(
      /^About 13,9\d\d visitors per variant, 27,8\d\d in all\./,
    );
    expect(text).toMatch(/At 1,000 a day, that's about 28 days\.$/);
    expect(estimateText(3, 20, 2, null)).not.toMatch(/a day/);
  });
  it("asks for usable numbers", () => {
    expect(estimateText(0, 20, 2, null)).toMatch(/^Enter a rate/);
    expect(estimateText(90, 20, 2, null)).toMatch(/^Enter a rate/);
  });
});

describe("experiment results CSV", () => {
  const variant = (variantId: string, key: string, name: string) => ({
    variantId,
    key,
    name,
    visitors: 0,
    conversions: 0,
    rate: 0,
    low: 0,
    high: 0,
    uplift: null,
    beatControl: null,
    best: 0.5,
    share: 0.5,
  });
  it("has a row per variant per day, gaps as zeros, with running totals", () => {
    const csv = resultsCsv({
      experimentId: "e",
      suggestedWinnerId: null,
      variants: [
        variant("a1", "a", "Control"),
        variant("b1", "b", '=Bold, "new"'),
      ],
      daily: [
        { date: "2026-11-26", variantId: "a1", visitors: 10, conversions: 1 },
        { date: "2026-11-28", variantId: "a1", visitors: 10, conversions: 3 },
        { date: "2026-11-28", variantId: "b1", visitors: 5, conversions: 0 },
      ],
    });
    const lines = csv.trimEnd().split("\r\n");
    expect(lines[0]).toBe(
      "date,variant_key,variant,visitors,conversions,conversion_rate,cumulative_visitors,cumulative_conversions,cumulative_conversion_rate",
    );
    expect(lines).toHaveLength(7);
    expect(lines[1]).toBe("2026-11-26,a,Control,10,1,0.100000,10,1,0.100000");
    expect(lines[3]).toBe("2026-11-27,a,Control,0,0,,10,1,0.100000");
    expect(lines[4]).toBe(`2026-11-27,b,"'=Bold, ""new""",0,0,,0,0,`);
    expect(lines[5]).toBe("2026-11-28,a,Control,10,3,0.300000,20,4,0.200000");
  });
  it("names the file after the experiment", () => {
    expect(resultsCsvName("Hero headline: v2!")).toBe(
      "hero-headline-v2-daily.csv",
    );
    expect(resultsCsvName("***")).toBe("experiment-daily.csv");
  });
});
