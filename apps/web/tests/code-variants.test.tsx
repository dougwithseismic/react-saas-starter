/*
 * Code variants (PRD 109, part B): a variant file's glob key as the repo
 * path tasks name, the component a file draws in place of the original,
 * a part's variant swapped in where its owner's states place the part,
 * the files of one component's folder, and the addresses that name one.
 */
import { Button } from "@repo/ui";
import { WorkshopState, withPart, workshop } from "@repo/ui/workshop";
import { render, screen } from "@testing-library/react";
import { forwardRef, memo, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import {
  variantComponent,
  variantRepoPath,
  variantsIn,
} from "../src/features/design/code-variants";
import {
  workshopFrameSearch,
  workshopSearch,
} from "../src/features/design/search";

describe("a variant file's path", () => {
  it("is the repo path tasks and frames name, from either root", () => {
    expect(
      variantRepoPath(
        "../../../../../packages/ui/src/components/button.variants/soft.tsx",
      ),
    ).toBe("packages/ui/src/components/button.variants/soft.tsx");
    expect(variantRepoPath("../billing/plan-card.variants/wide.tsx")).toBe(
      "apps/web/src/features/billing/plan-card.variants/wide.tsx",
    );
    expect(variantRepoPath("/somewhere/else.tsx")).toBeNull();
  });

  it("lists one component's folder, sorted, and nothing beside it", () => {
    const files = new Map([
      ["packages/ui/src/components/button.variants/wide.tsx", 1],
      ["packages/ui/src/components/button.variants/soft.tsx", 1],
      ["packages/ui/src/components/badge.variants/soft.tsx", 1],
    ]);
    expect(
      variantsIn(files, "packages/ui/src/components/button.variants/"),
    ).toEqual([
      "packages/ui/src/components/button.variants/soft.tsx",
      "packages/ui/src/components/button.variants/wide.tsx",
    ]);
  });
});

describe("the component a variant file draws", () => {
  const Soft = () => null;
  it("is its export under the original's name, else its default", () => {
    expect(variantComponent({ Button: Soft }, "Button")).toBe(Soft);
    expect(variantComponent({ default: Soft }, "Button")).toBe(Soft);
    expect(variantComponent({ Button: Soft, default: Button }, "Button")).toBe(
      Soft,
    );
  });

  it("takes what memo and forwardRef make, and refuses anything else", () => {
    const remembered = memo(Soft);
    const forwarded = forwardRef(() => null);
    expect(variantComponent({ Button: remembered }, "Button")).toBe(remembered);
    expect(variantComponent({ Button: forwarded }, "Button")).toBe(forwarded);
    expect(variantComponent({ Button: "Button" }, "Button")).toBeNull();
    expect(variantComponent({ Badge: Soft }, "Button")).toBeNull();
    expect(variantComponent({}, "Button")).toBeNull();
  });
});

describe("the addresses that name a variant", () => {
  it("the view keeps a slug, the frame a variant file's path", () => {
    expect(workshopSearch.parse({ variant: "soft" }).variant).toBe("soft");
    expect(workshopSearch.parse({ variant: "../x" }).variant).toBeUndefined();
    const path = "packages/ui/src/components/button.variants/soft.tsx";
    expect(
      workshopFrameSearch.parse({ id: "ui:Button", variant: path }),
    ).toEqual({ id: "ui:Button", variant: path });
    for (const variant of [
      "packages/ui/src/components/button.tsx",
      "packages/ui/src/components/button.variants/../button.tsx",
      "https://example.com/x.variants/a.tsx",
    ])
      expect(
        workshopFrameSearch.parse({ id: "ui:Button", variant }).variant,
      ).toBeUndefined();
  });
});

describe("a part's variant", () => {
  const Header = ({ title }: { title: string }) => <h2>{title}</h2>;
  const Tight = ({ title }: { title: string }) => (
    <h2 data-variant="">{title.toUpperCase()}</h2>
  );
  const Box = ({ children }: { children: ReactNode }) => (
    <section>{children}</section>
  );
  const owner = workshop(Box, {
    parts: ["Header"],
    states: {
      default: {
        children: (
          <>
            <Header title="Billing" />
            <p>Body</p>
          </>
        ),
      },
    },
    frame: (children) => (
      <div>
        <Header title="Framed" />
        {children}
      </div>
    ),
  });

  it("is drawn wherever the owner's states and frame place the part", () => {
    render(
      <WorkshopState entry={withPart(owner, Header, Tight)} state="default" />,
    );
    expect(screen.getByRole("heading", { name: "BILLING" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "FRAMED" })).toBeTruthy();
    expect(screen.getByText("Body")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Billing" })).toBeNull();
  });

  it("leaves the owner's own workshop as it was", () => {
    render(<WorkshopState entry={owner} state="default" />);
    expect(screen.getByRole("heading", { name: "Billing" })).toBeTruthy();
  });
});
