import { describe, expect, it } from "vitest";
import {
  elementPath,
  nameOf,
  resolvePath,
  snap,
  stateRoot,
} from "../src/features/design/annotate/snap";

// Annotate (PRD 111): a pin snaps to the nearest component around what was
// clicked, names it, and finds it again by its path at any width.

function frame(html: string) {
  const doc = document.implementation.createHTMLDocument("frame");
  doc.body.innerHTML = html;
  return doc;
}

const pricing = `
  <main data-workshop-frame="block:PricingPlans">
    <section data-workshop-cell="example">
      <button data-workshop-label>example</button>
      <div class="grid">
        <div class="flex">
          <div class="pages-price-card">
            <div class="pages-price-top"><h4 class="t-h4">Starter</h4></div>
            <div class="pages-price-top">
              <a href="/signup" class="pages-block-btn"><span>Start free</span></a>
              <ul><li><span>Feature</span></li></ul>
            </div>
          </div>
        </div>
      </div>
    </section>
    <section data-workshop-cell="dark">
      <button data-workshop-label>dark</button>
      <div class="grid"></div>
    </section>
  </main>`;

describe("snapping a pin", () => {
  it("snaps a click inside a button to the button, and names a card by its class", () => {
    const doc = frame(pricing);
    const label = doc.querySelector(".pages-block-btn span") as Element;
    const snapped = snap(label, "PricingPlans");
    expect(snapped.name).toBe("Button");
    expect(snapped.state).toBe("example");
    expect(snapped.element).toBe(doc.querySelector(".pages-block-btn"));
    // The state's label isn't counted: the path reads the same with one
    // state drawn alone, which has no label.
    expect(snapped.path).toBe("0.0.0.1.0");
    const card = doc.querySelector(".pages-price-card") as Element;
    expect(nameOf(card)).toBe("Price card");
    expect(nameOf(doc.querySelector("h4") as Element)).toBe("Heading");
    expect(nameOf(doc.querySelector("li") as Element)).toBe("List item");
  });

  it("finds the element again from its path, in its state's cell", () => {
    const doc = frame(pricing);
    const root = stateRoot(doc, "example") as Element;
    expect(root.getAttribute("data-workshop-cell")).toBe("example");
    expect(resolvePath(root, "0.0.0.1.0")).toBe(
      doc.querySelector(".pages-block-btn"),
    );
    expect(resolvePath(root, "")).toBe(root);
    // Gone, or not a path: nothing, and the pin falls back to where it was.
    expect(resolvePath(root, "0.9.9")).toBeNull();
    expect(resolvePath(root, "a.b")).toBeNull();
    expect(stateRoot(doc, "hover")).toBeNull();
  });

  it("snaps a click on nothing named to the whole component, by its name", () => {
    const doc = frame(pricing);
    const grid = doc.querySelector(
      '[data-workshop-cell="dark"] .grid',
    ) as Element;
    const snapped = snap(grid, "PricingPlans");
    expect(snapped.name).toBe("PricingPlans");
    expect(snapped.state).toBe("dark");
    expect(snapped.path).toBe("0");
  });

  it("reads a reusable component's frame, with no states, from its root, styles not counted", () => {
    const doc = frame(`
      <main data-workshop-frame="component:abc">
        <style>.x{}</style>
        <div data-block="page"><div data-slot="card"><button>Go</button></div></div>
      </main>`);
    const button = doc.querySelector("button") as Element;
    const snapped = snap(button, "Hero");
    expect(snapped.state).toBeNull();
    expect(snapped.name).toBe("Button");
    expect(snapped.path).toBe("0.0.0");
    const root = stateRoot(doc, null) as Element;
    expect(resolvePath(root, snapped.path)).toBe(button);
    expect(nameOf(doc.querySelector("[data-slot]") as Element)).toBe("Card");
    // Compare draws the same component in its own main, without the
    // styles beside it: the same path finds the same button.
    const compared = frame(
      `<main id="main-content"><div data-block="page"><div data-slot="card"><button>Go</button></div></div></main>`,
    );
    const there = stateRoot(compared, null) as Element;
    expect(resolvePath(there, snapped.path)?.textContent).toBe("Go");
    expect(
      elementPath(there, compared.querySelector("button") as Element),
    ).toBe("0.0.0");
  });
});
