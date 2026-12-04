/*
 * The workshop (PRD 108, part A). Every UI kit component file has a
 * workshop file and every component it exports is drawn by one, the way
 * the feature catalogue's test fails for a feature without docs; every
 * state draws; forced pseudo-classes copy the rules that use them; and a
 * site block's states come from the block catalogue and its schema.
 */
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { appBlockInitial, appBlocks, importBlocks } from "@repo/contracts";
import * as kit from "@repo/ui";
import {
  forcedPseudos,
  forcedRules,
  forcedSelector,
  WorkshopState,
} from "@repo/ui/workshop";
import {
  uiWorkshopFiles,
  uiWorkshopFor,
  uiWorkshops,
} from "@repo/ui/workshops";
import { render } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import { blockContent, blockProps } from "../src/features/design/block-frame";
import {
  workshopFrameSearch,
  workshopSearch,
} from "../src/features/design/search";
import { blockStates, workshopEntry } from "../src/features/design/workshop";

// A path, not a URL: jsdom's URL isn't the one node:fs takes.
const componentsDir = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../packages/ui/src/components",
);

describe("the UI kit's workshop files", () => {
  it("has one next to every component file", () => {
    const files = readdirSync(componentsDir);
    const missing = files
      .filter((file) => file.endsWith(".tsx") && !file.includes(".workshop."))
      .map((file) => file.replace(/\.tsx$/, ""))
      .filter(
        (stem) =>
          !files.includes(`${stem}.workshop.tsx`) || !uiWorkshopFiles[stem],
      );
    expect(
      missing,
      "Component files with no <name>.workshop.tsx listed in packages/ui/src/workshops.ts",
    ).toEqual([]);
  });

  it("draws every component the kit exports", () => {
    const missing = Object.entries(kit)
      .filter(
        ([name, value]) =>
          /^[A-Z]/.test(name) &&
          (typeof value === "function" ||
            (typeof value === "object" && value !== null)),
      )
      .map(([name]) => name)
      .filter((name) => !uiWorkshopFor(name));
    expect(
      missing,
      "UI kit components no workshop draws: give them a state, or list them in a workshop's parts",
    ).toEqual([]);
  });

  it("names only exports the kit has, with a default state first", () => {
    const exported = new Set(Object.keys(kit));
    for (const [name, entry] of Object.entries(uiWorkshops)) {
      expect(exported.has(name), name).toBe(true);
      for (const part of entry.parts)
        expect(exported.has(part), part).toBe(true);
      expect(entry.stateNames[0], name).toBe("default");
      for (const state of Object.keys(entry.force))
        expect(entry.stateNames, `${name}: ${state}`).toContain(state);
    }
  });
});

describe("every UI kit workshop state", () => {
  beforeAll(() => {
    // What jsdom leaves out and the kit's popovers, charts and lists use.
    globalThis.ResizeObserver ??= class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
    window.matchMedia ??= (query: string) =>
      ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener() {},
        removeEventListener() {},
        addListener() {},
        removeListener() {},
        dispatchEvent: () => false,
      }) as MediaQueryList;
    Element.prototype.scrollIntoView ??= () => {};
    Element.prototype.hasPointerCapture ??= () => false;
    Element.prototype.releasePointerCapture ??= () => {};
  });

  for (const [name, entry] of Object.entries(uiWorkshops))
    it(`draws ${name}`, () => {
      for (const state of entry.stateNames) {
        const { container, unmount } = render(
          <WorkshopState entry={entry} state={state} />,
        );
        const wrapper = container.querySelector(
          `[data-workshop-state="${state}"]`,
        );
        expect(wrapper, `${name}: ${state}`).not.toBeNull();
        const forced = forcedPseudos(entry, state);
        expect(wrapper?.getAttribute("data-workshop-force") ?? "").toBe(
          forced.join(" "),
        );
        unmount();
      }
    });

  it("forces hover and focus on the Button's states named after them", () => {
    const button = uiWorkshops.Button;
    if (!button) throw new Error("The Button has no workshop");
    expect(button.widths).toEqual([390, 768, 1280]);
    expect(forcedPseudos(button, "hover")).toEqual(["hover"]);
    expect(forcedPseudos(button, "focus")).toEqual(["focus"]);
    expect(forcedPseudos(button, "default")).toEqual([]);
  });
});

describe("forced pseudo-classes", () => {
  it("match inside a state's wrapper, at the same specificity", () => {
    expect(forcedSelector(".button:hover")).toBe(
      '.button:is([data-workshop-force~="hover"] *)',
    );
    expect(forcedSelector(".field:focus-visible, .row:focus-within")).toBe(
      '.field:is([data-workshop-force~="focus"] *), .row:is([data-workshop-force~="focus"] *)',
    );
    expect(forcedSelector(".group:hover .icon")).toBe(
      '.group:is([data-workshop-force~="hover"] *) .icon',
    );
    // Not a pseudo-class: an escaped colon in a Tailwind class name.
    expect(forcedSelector(".hover\\:underline")).toBe(".hover\\:underline");
    expect(forcedSelector(".focus\\:ring:focus")).toBe(
      '.focus\\:ring:is([data-workshop-force~="focus"] *)',
    );
  });

  it("copy the rules that use them, hover-only media shown on any device", () => {
    const style = document.createElement("style");
    style.textContent = `
      .plain { color: black }
      .button:hover { color: red }
      @media (hover: hover) { .link:hover { text-decoration: underline } }
      @media (min-width: 40rem) { .card:active { opacity: 0.5 } }
    `;
    document.head.append(style);
    const rules = forcedRules(document);
    style.remove();
    expect(rules).toMatch(
      /\.button:is\(\[data-workshop-force~="hover"\] \*\)\{color: red;?\}/,
    );
    expect(rules).toContain('.link:is([data-workshop-force~="hover"] *)');
    expect(rules).not.toContain("(hover: hover)");
    expect(rules).toMatch(
      /@media \(min-width: 40rem\)\{\.card:is\(\[data-workshop-force~="active"\] \*\)/,
    );
    expect(rules).not.toContain(".plain");
  });

  it("skips a sheet imported from another origin", () => {
    // Reading another origin's rules throws.
    const closed = {
      get cssRules(): CSSRuleList {
        throw new DOMException("Not allowed", "SecurityError");
      },
    };
    const doc = {
      styleSheets: [
        {
          ownerNode: null,
          cssRules: [{ styleSheet: closed, layerName: null }],
        },
      ],
    } as unknown as Document;
    expect(forcedRules(doc)).toBe("");
  });
});

describe("site blocks in the workshop", () => {
  it("take the catalogue's example and the schema's defaults", () => {
    expect(blockStates("PageHero")).toEqual(["default", "example", "empty"]);
    expect(blockProps("PageHero", "example")).toEqual(
      importBlocks.PageHero.example,
    );
    expect(blockProps("PageHero", "example")).not.toBe(
      importBlocks.PageHero.example,
    );
    expect(blockProps("PageHero", "empty")).toEqual(
      importBlocks.PageHero.props.parse({}),
    );
    // Default is what the Insert tab drops in.
    expect(blockProps("PageHero", "default")).toHaveProperty("title");
  });

  it("give a section outside the catalogue its Insert tab content, and a basic block one state", () => {
    expect(blockStates("PricingPlans")).toEqual(["default", "empty"]);
    expect(
      Object.keys(blockProps("PricingPlans", "default")).length,
    ).toBeGreaterThan(0);
    expect(blockProps("PricingPlans", "empty")).toEqual({});
    expect(blockStates("Heading")).toEqual(["default"]);
  });

  it("draw the first block from code in the layer that holds them, as Insert adds it", () => {
    const [first] = appBlocks;
    expect(blockStates("AppBlock")).toEqual(["default"]);
    expect(blockProps("AppBlock", "default")).toEqual({
      block: first?.name,
      props: first && appBlockInitial(first),
    });
  });

  it("draw alone on a page with the background picked", () => {
    const content = blockContent("PageHero", { title: "Hi" }, "#101010");
    expect(Object.keys(content)).toEqual(["ROOT", "block"]);
    expect(content.ROOT?.props).toMatchObject({ background: "#101010" });
    expect(content.ROOT?.nodes).toEqual(["block"]);
    expect(content.block).toMatchObject({
      type: { resolvedName: "PageHero" },
      parent: "ROOT",
      props: { title: "Hi" },
    });
  });
});

describe("the component view's address", () => {
  it("finds a record's workshop by its id", () => {
    expect(workshopEntry("ui:Button")).toMatchObject({
      kind: "ui",
      name: "Button",
      widths: [390, 768, 1280],
    });
    // A part opens in the workshop it's drawn in.
    expect(workshopEntry("ui:CardHeader")).toMatchObject({ owner: "Card" });
    expect(workshopEntry("block:PageHero")?.states).toContain("example");
    expect(workshopEntry("route:/admin")).toBeNull();
    expect(workshopEntry("ui:Nope")).toBeNull();
    expect(workshopEntry("block:Nope")).toBeNull();
    // Names off the object prototype aren't components.
    for (const name of ["constructor", "__proto__", "toString"]) {
      expect(workshopEntry(`ui:${name}`)).toBeNull();
      expect(workshopEntry(`block:${name}`)).toBeNull();
    }
  });

  it("keeps the state, width, theme and background, and drops what's off", () => {
    expect(
      workshopSearch.parse({
        state: "hover",
        width: "768",
        theme: "dark",
        bg: "#f5f5f5",
      }),
    ).toEqual({ state: "hover", width: 768, theme: "dark", bg: "#f5f5f5" });
    expect(workshopSearch.parse({ width: "all" })).toEqual({ width: "all" });
    expect(
      workshopSearch.parse({
        width: "12",
        theme: "blue",
        bg: "red; x",
      }),
    ).toEqual({});
    expect(workshopFrameSearch.parse({})).toEqual({ id: "" });
  });
});
