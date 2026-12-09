/*
 * A part that loads its own file after the page draws nothing when that
 * file fails (components/optional.tsx): a visitor's section whose file a
 * deploy removed, or the step-up prompt's. An error in the part itself
 * still reaches the boundary above, as before.
 */
import { act, render, screen } from "@testing-library/react";
import { Component, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Optional } from "../src/components/optional";
import { visitorResolver } from "../src/features/site/visitor-resolver";

const files = vi.hoisted(() => ({ costCurve: 0, failing: true }));

// Cost curve's file is gone (a deploy replaced it) until `failing` clears.
vi.mock("../src/features/site/blocks/cost-curve", () => {
  files.costCurve += 1;
  if (files.failing) throw new TypeError("Failed to fetch module");
  return { CostCurve: () => <p>Cost curve</p> };
});

// Built with's file loads, but the block throws as it draws.
vi.mock("../src/features/site/blocks/built-with", () => ({
  BuiltWith: () => {
    throw new Error("The block broke");
  },
}));

const blocks = visitorResolver as Record<string, React.ComponentType>;

class Caught extends Component<{ children: ReactNode }, { error?: string }> {
  state: { error?: string } = {};
  static getDerivedStateFromError(error: Error) {
    return { error: error.message };
  }
  render() {
    return this.state.error ? (
      <p>Error screen: {this.state.error}</p>
    ) : (
      this.props.children
    );
  }
}

afterEach(() => {
  files.failing = true;
});

/** Renders, letting the blocks' files load (or fail) inside `act`. */
async function draw(ui: ReactNode) {
  let drawn: ReturnType<typeof render> | undefined;
  await act(async () => {
    drawn = render(ui);
  });
  return drawn as ReturnType<typeof render>;
}

describe("a section whose file fails to load", () => {
  it("draws nothing, and the rest of the page stays", async () => {
    const CostCurve = blocks.CostCurve as React.ComponentType;
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { container } = await draw(
      <Caught>
        <p>Before</p>
        <CostCurve />
        <p>After</p>
      </Caught>,
    );
    expect(files.costCurve).toBeGreaterThan(0);
    expect(container.textContent).toBe("BeforeAfter");
    expect(screen.queryByText(/Error screen/)).toBeNull();
    error.mockRestore();
  });

  it("asks for the file again when it's next drawn", async () => {
    const CostCurve = blocks.CostCurve as React.ComponentType;
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const first = await draw(<CostCurve />);
    expect(first.container.textContent).toBe("");
    first.unmount();
    const asked = files.costCurve;
    files.failing = false;
    await draw(<CostCurve />);
    expect(files.costCurve).toBeGreaterThan(asked);
    expect(screen.getByText("Cost curve")).toBeInTheDocument();
    error.mockRestore();
  });

  it("lets an error in the block itself through, as before", async () => {
    const BuiltWith = blocks.BuiltWith as React.ComponentType;
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await draw(
      <Caught>
        <BuiltWith />
      </Caught>,
    );
    expect(
      screen.getByText("Error screen: The block broke"),
    ).toBeInTheDocument();
    error.mockRestore();
  });
});

describe("Optional", () => {
  it("draws nothing for any error, and says so", () => {
    const onError = vi.fn();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const Broken = () => {
      throw new Error("No file");
    };
    const { container } = render(
      <div>
        <Optional onError={onError}>
          <Broken />
        </Optional>
        <p>Still here</p>
      </div>,
    );
    expect(container.textContent).toBe("Still here");
    expect(onError).toHaveBeenCalledOnce();
    error.mockRestore();
  });
});
