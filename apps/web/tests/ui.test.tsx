import { Button, ConfirmAction } from "@repo/ui";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { isChangelogNews } from "../src/features/changelog/queries";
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
  it("persists theme but does not restore an open mobile navigation", () => {
    useUiStore.getState().setTheme("dark");
    useUiStore.getState().toggleNavigation();
    const saved = JSON.parse(localStorage.getItem("ui-preferences") ?? "{}");
    expect(saved.state).toEqual({ theme: "dark", changelogSeen: null });
    useUiStore.getState().closeNavigation();
    useUiStore.getState().setTheme("system");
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
