/**
 * A page's card in the pages grid: its button is named for what the click
 * does, and a card whose click opens the page opens it once on a
 * double-click, while one that selects keeps its double-click to edit.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { GridCard } from "../src/features/admin/pages-grid";

function card(props: {
  onDoubleClick?: () => void;
  label: string;
  selected?: boolean;
}) {
  const onOpen = vi.fn();
  render(
    <ul>
      <GridCard
        title="About us"
        detail="/about"
        preview={<span />}
        onOpen={onOpen}
        {...props}
      />
    </ul>,
  );
  return { onOpen, button: screen.getByRole("button", { name: props.label }) };
}

/** A real double-click: two clicks, the second counted, then dblclick. */
function doubleClick(button: HTMLElement) {
  fireEvent.click(button, { detail: 1 });
  fireEvent.click(button, { detail: 2 });
  fireEvent.dblClick(button, { detail: 2 });
}

describe("GridCard", () => {
  it("opens once on a double-click where the click opens it", () => {
    const { onOpen, button } = card({ label: "Open About us" });
    doubleClick(button);
    expect(onOpen).toHaveBeenCalledTimes(1);
    // A click from the keyboard (Enter, Space) has no count, and opens it.
    fireEvent.click(button, { detail: 0 });
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it("is a plain button where the click opens it, never pressed", () => {
    const { button } = card({ label: "Open About us" });
    expect(button.hasAttribute("aria-pressed")).toBe(false);
  });

  it("says whether it's pressed where the click selects it", () => {
    const { button } = card({ label: "Select About us", selected: false });
    expect(button.getAttribute("aria-pressed")).toBe("false");
  });

  it("selects on each click and edits on a double-click where it has one", () => {
    const onDoubleClick = vi.fn();
    const { onOpen, button } = card({
      label: "Select About us",
      onDoubleClick,
    });
    doubleClick(button);
    expect(onOpen).toHaveBeenCalledTimes(2);
    expect(onDoubleClick).toHaveBeenCalledTimes(1);
  });
});
