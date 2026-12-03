import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode, useCallback, useEffect, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Inspector, SelectableRow } from "../src/features/admin/list";
import { covered, openLayer } from "../src/lib/layers";

// The shared details drawer: focus when it shows another item and when it
// closes, and one Escape per layer.

/** A layer like the app's navigation drawer on small screens. */
function Navigation({
  onClose,
  onShow,
}: {
  onClose: () => void;
  onShow: (id: string) => void;
}) {
  useEffect(() => openLayer({ name: "navigation", close: onClose }), [onClose]);
  return (
    <nav aria-label="Navigation">
      <button type="button" onClick={() => onShow("b")}>
        Show b
      </button>
    </nav>
  );
}

/** A list with a drawer re-keyed per item, like Submissions, and its j/k. */
function List({ ids = ["a", "b", "c", "d", "e"] }: { ids?: string[] }) {
  const [items, setItems] = useState(ids);
  const [open, setOpen] = useState<string | null>(null);
  const [navigation, setNavigation] = useState(false);
  const closeNavigation = useCallback(() => setNavigation(false), []);
  const index = open ? items.indexOf(open) : -1;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (covered("details") || event.target instanceof HTMLInputElement)
        return;
      const step = event.key === "j" ? 1 : event.key === "k" ? -1 : 0;
      const next = items[index + step];
      if (step && next) setOpen(next);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  return (
    <div>
      <button type="button" onClick={() => setNavigation(true)}>
        Open navigation
      </button>
      {navigation && <Navigation onClose={closeNavigation} onShow={setOpen} />}
      <div>
        <table>
          <tbody>
            {items.map((id) => (
              <SelectableRow
                key={id}
                aria-label={`Row ${id}`}
                selected={id === open}
                onSelect={() => setOpen(id)}
              >
                <td>Item {id}</td>
              </SelectableRow>
            ))}
          </tbody>
        </table>
        {open && (
          <Inspector
            key={open}
            title={`Item ${open}`}
            onClose={() => setOpen(null)}
          >
            <button
              type="button"
              disabled={index <= 0}
              onClick={() => setOpen(items[index - 1] ?? null)}
            >
              Previous
            </button>
            <button
              type="button"
              disabled={index >= items.length - 1}
              onClick={() => setOpen(items[index + 1] ?? null)}
            >
              Next
            </button>
            <input aria-label="Note" />
            <button
              type="button"
              onClick={() => {
                setItems((all) => all.filter((id) => id !== open));
                setOpen(null);
              }}
            >
              Delete
            </button>
          </Inspector>
        )}
      </div>
    </div>
  );
}

const drawer = () => screen.queryByRole("complementary", { name: "Details" });
const row = (id: string) => screen.getByRole("row", { name: `Row ${id}` });

describe("Inspector", () => {
  it("steps with Next and Previous without moving focus, and focuses the shown row on close", async () => {
    const user = userEvent.setup();
    render(<List />);
    const opener = row("b");
    const openerFocus = vi.fn();
    opener.addEventListener("focus", openerFocus);
    opener.focus();
    await user.keyboard("{Enter}");
    expect(drawer()).toHaveTextContent("Item b");

    // Each step focuses only the same control in the new drawer, and
    // without scrolling.
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    const step = async () => {
      focus.mockClear();
      await user.keyboard("{Enter}");
      expect(focus).toHaveBeenCalledTimes(1);
      expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    };
    screen.getByRole("button", { name: "Next" }).focus();
    await step();
    expect(drawer()).toHaveTextContent("Item c");
    expect(screen.getByRole("button", { name: "Next" })).toHaveFocus();
    await step();
    expect(drawer()).toHaveTextContent("Item d");
    expect(screen.getByRole("button", { name: "Next" })).toHaveFocus();
    await user.keyboard("{Shift>}{Tab}{/Shift}");
    await step();
    expect(drawer()).toHaveTextContent("Item c");
    expect(screen.getByRole("button", { name: "Previous" })).toHaveFocus();
    // The row that opened it never took focus again.
    expect(openerFocus).toHaveBeenCalledTimes(1);
    expect(row("c")).toHaveAttribute("aria-selected", "true");

    await user.keyboard("{Escape}");
    expect(drawer()).toBeNull();
    expect(row("c")).toHaveFocus();
  });

  it("at the end of the list focuses the heading, then the shown row on close", async () => {
    const user = userEvent.setup();
    render(<List ids={["a", "b"]} />);
    await user.click(row("a"));
    screen.getByRole("button", { name: "Next" }).focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    expect(screen.getByRole("heading", { name: "Item b" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Close details" }));
    expect(row("b")).toHaveFocus();
  });

  it("falls back to the opener when the shown row is gone, then to the table", async () => {
    const user = userEvent.setup();
    render(<List />);
    row("b").focus();
    await user.keyboard("{Enter}");
    screen.getByRole("button", { name: "Next" }).focus();
    await user.keyboard("{Enter}");
    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(drawer()).toBeNull();
    expect(screen.queryByRole("row", { name: "Row c" })).toBeNull();
    expect(row("b")).toHaveFocus();

    // Opened from its own row, then deleted: neither is left.
    await user.keyboard("{Enter}");
    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(screen.getByRole("table")).toHaveFocus();
  });

  it("leaves focus alone when it has moved on to something else", async () => {
    const user = userEvent.setup();
    render(<List />);
    await user.click(row("a"));
    const elsewhere = screen.getByRole("button", { name: "Open navigation" });
    elsewhere.focus();
    await user.keyboard("{Escape}");
    expect(drawer()).toBeNull();
    expect(elsewhere).toHaveFocus();
  });

  it("closes only the layer opened last: the navigation over the drawer", async () => {
    const user = userEvent.setup();
    render(<List />);
    await user.click(row("a"));
    await user.click(screen.getByRole("button", { name: "Open navigation" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(drawer()).toHaveTextContent("Item a");
    await user.keyboard("{Escape}");
    expect(drawer()).toBeNull();
  });

  it("closes only the layer opened last: the drawer over the navigation", async () => {
    const user = userEvent.setup();
    render(<List />);
    await user.click(screen.getByRole("button", { name: "Open navigation" }));
    await user.click(screen.getByRole("button", { name: "Show b" }));
    // Drawn over it, too.
    expect(drawer()?.className).toMatch(/z-50/);
    await user.keyboard("{Escape}");
    expect(drawer()).toBeNull();
    expect(screen.getByRole("navigation")).toBeInTheDocument();
    // Focus stays in the navigation it was in.
    expect(screen.getByRole("button", { name: "Show b" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("doesn't bring focus back into the next drawer once it has left for the page", async () => {
    const user = userEvent.setup();
    render(<List />);
    await user.click(row("a"));
    await user.click(screen.getByRole("textbox", { name: "Note" }));
    // A click on a blank part of the page: focus goes nowhere.
    await user.click(document.body);
    expect(document.body).toHaveFocus();
    await user.keyboard("j");
    expect(drawer()).toHaveTextContent("Item b");
    expect(document.body).toHaveFocus();
    // Focus that stays in the drawer still goes to the same control.
    await user.click(screen.getByRole("textbox", { name: "Note" }));
    screen.getByRole("button", { name: "Next" }).click();
    await vi.waitFor(() => expect(drawer()).toHaveTextContent("Item c"));
    expect(screen.getByRole("textbox", { name: "Note" })).toHaveFocus();
  });

  for (const strict of [false, true])
    it(`keeps a drawer shown under the navigation there, and waits with j and k${strict ? " (Strict Mode)" : ""}`, async () => {
      const user = userEvent.setup();
      render(
        strict ? (
          <StrictMode>
            <List />
          </StrictMode>
        ) : (
          <List />
        ),
      );
      await user.click(row("a"));
      await user.click(screen.getByRole("button", { name: "Open navigation" }));
      // j and k are the list's: not while the navigation is over it.
      await user.keyboard("j");
      expect(drawer()).toHaveTextContent("Item a");
      // Another item shown under the navigation stays under it.
      await user.click(row("b"));
      expect(drawer()).toHaveTextContent("Item b");
      expect(drawer()?.className).not.toMatch(/z-50/);
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("navigation")).toBeNull();
      expect(drawer()).toHaveTextContent("Item b");
      // With the navigation closed, j moves again.
      row("b").focus();
      await user.keyboard("j");
      expect(drawer()).toHaveTextContent("Item c");
      await user.keyboard("{Escape}");
      expect(drawer()).toBeNull();
    });

  it("leaves Escape to a text field, and to whatever handled it first", async () => {
    const user = userEvent.setup();
    render(<List />);
    await user.click(row("a"));
    await user.click(screen.getByRole("textbox", { name: "Note" }));
    await user.keyboard("{Escape}");
    expect(drawer()).not.toBeNull();

    const handled = (event: KeyboardEvent) => event.preventDefault();
    document.addEventListener("keydown", handled, { capture: true });
    row("a").focus();
    await user.keyboard("{Escape}");
    document.removeEventListener("keydown", handled, { capture: true });
    expect(drawer()).not.toBeNull();
    await user.keyboard("{Escape}");
    expect(drawer()).toBeNull();
  });
});
