/*
 * "How did you hear about us?" in Results (PRD 95, part B): each answer
 * beside the sources tracked for those visits, with a line on what came
 * direct, where what they said is the only record.
 */
import {
  computeFormScores,
  defaultFormSettings,
  formDefinitionSchema,
} from "@repo/contracts";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ScoreCard } from "../src/features/forms/admin/scores";

const scoreFor = (key: string) => {
  const definition = formDefinitionSchema.parse({
    steps: [
      {
        id: "s1",
        fields: [
          {
            id: "f1",
            key,
            type: "radio",
            label: "How did you hear about us?",
            other: true,
            options: [
              { label: "Search engine", value: "search" },
              { label: "A friend or colleague", value: "friend" },
            ],
          },
        ],
      },
    ],
    settings: defaultFormSettings,
  });
  const rows = [
    ["search", "search"],
    ["friend", "direct"],
    ["friend", "direct"],
    ["friend", "social"],
    ["search", null],
  ] as const;
  const [score] = computeFormScores(
    definition,
    rows.map(([answer, tracked]) => ({
      answers: { [key]: answer },
      createdAt: new Date("2026-11-20T00:00:00Z"),
      page: null,
      tracked,
    })),
    { since: new Date("2026-11-01T00:00:00Z"), now: new Date("2026-12-01") },
  );
  if (!score) throw new Error("No score");
  return score;
};

describe("what they said beside what we tracked", () => {
  it("lists each answer with its tracked sources, and what came direct", () => {
    render(<ScoreCard score={scoreFor("heard_from")} />);
    const table = screen.getByRole("table");
    const friend = within(table).getByRole("row", {
      name: /A friend or colleague/,
    });
    expect(friend).toHaveTextContent("direct 2");
    expect(friend).toHaveTextContent("social 1");
    expect(
      within(table).getByRole("row", { name: /Search engine/ }),
    ).toHaveTextContent("search 1");
    // Other, never picked, isn't a row.
    expect(within(table).queryByRole("row", { name: /^Other/ })).toBeNull();
    expect(screen.getByText(/2 answers came direct/)).toBeInTheDocument();
    expect(
      screen.getByText("1 answer had no visit kept to compare."),
    ).toBeInTheDocument();
  });

  it("isn't shown for other choice questions", () => {
    render(<ScoreCard score={scoreFor("source")} />);
    expect(screen.queryByRole("table")).toBeNull();
    expect(
      screen.queryByText("What they said beside what we tracked"),
    ).toBeNull();
  });
});
