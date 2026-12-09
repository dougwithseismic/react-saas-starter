import { sampleDataCopy } from "@repo/contracts";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AuthorName, SampleBadge } from "../src/features/community/body";

// Someone the demo seed made up never passes for a real member: wherever
// the community names an author, a `sample_` id gets the Sample data badge.
describe("an author's name in the community", () => {
  it("marks someone the demo seed made up as sample data", () => {
    render(
      <AuthorName
        author={{ id: "sample_user_priya", name: "Priya Shah", path: null }}
      />,
    );
    expect(screen.getByText("Priya Shah")).toBeInTheDocument();
    const badge = screen.getByText(sampleDataCopy.badge);
    expect(badge).toHaveAttribute("title", sampleDataCopy.person);
    expect(badge).toHaveAttribute("data-role", "sample");
  });

  it("is the same badge where a name has no AuthorName (a search hit, a quote)", () => {
    render(<SampleBadge />);
    const badge = screen.getByText(sampleDataCopy.badge);
    expect(badge).toHaveAttribute("title", sampleDataCopy.person);
    expect(badge).toHaveClass("cm-badge");
  });

  it("leaves a real member, and a former one, unmarked", () => {
    const { rerender } = render(
      <AuthorName author={{ id: "u_avery", name: "Avery Chen", path: null }} />,
    );
    expect(screen.getByText("Avery Chen")).toBeInTheDocument();
    expect(screen.queryByText(sampleDataCopy.badge)).toBeNull();
    rerender(
      <AuthorName author={{ id: null, name: "Former member", path: null }} />,
    );
    expect(screen.queryByText(sampleDataCopy.badge)).toBeNull();
  });
});
