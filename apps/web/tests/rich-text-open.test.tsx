import { act, render } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import RichTextEditor from "../src/components/rich-text/editor";

/*
 * Opening a field never changes it (PRD 97): not under StrictMode's mount,
 * unmount and mount again, not when it turns read-only and back, and not
 * when it closes, even for Markdown the editor would write differently.
 */

// Shown formatted, but written back differently: `_`, `__`, `*` bullets, a
// setext heading and a `+` list.
const uneven =
  "Some _em_ and __strong__ text.\n\n* one\n* two\n\nA heading\n---------\n\n+ plus\n\nEnd.";

beforeEach(() => {
  vi.useFakeTimers();
  // ProseMirror measures; jsdom has no layout.
  Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect ??= () => new DOMRect();
  document.elementFromPoint ??= () => null;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterEach(() => {
  vi.useRealTimers();
});

function open(value: string, readOnly = false) {
  const onChange = vi.fn();
  const view = render(
    <StrictMode>
      <RichTextEditor
        value={value}
        onChange={onChange}
        kind={`open-test-${Math.random()}`}
        limit={10_000}
        label="Body"
        readOnly={readOnly}
      />
    </StrictMode>,
  );
  return { onChange, view };
}

describe("opening a field", () => {
  it("shows uneven Markdown formatted", () => {
    const { view } = open(uneven);
    expect(view.container.querySelector("h2")?.textContent).toBe("A heading");
    expect(view.container.querySelector("em")?.textContent).toBe("em");
  });

  it("never calls onChange under StrictMode, while open or as it closes", async () => {
    const { onChange, view } = open(uneven);
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    view.unmount();
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("never calls onChange when it turns read-only and back", async () => {
    const { onChange, view } = open(uneven, true);
    const again = (readOnly: boolean) =>
      view.rerender(
        <StrictMode>
          <RichTextEditor
            value={uneven}
            onChange={onChange}
            kind="open-test-readonly"
            limit={10_000}
            label="Body"
            readOnly={readOnly}
          />
        </StrictMode>,
      );
    again(false);
    again(true);
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    view.unmount();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("does call onChange after a real edit", async () => {
    const { onChange, view } = open("Hello.");
    const content = view.container.querySelector(
      "[data-testid=rich-text-content]",
    ) as HTMLElement & {
      editor?: { commands: { insertContent(text: string): void } };
    };
    await act(async () => {
      content.editor?.commands.insertContent(" More.");
      vi.advanceTimersByTime(1000);
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0]?.[0]).toMatch(/More\./);
  });
});
