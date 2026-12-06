import { expect, test } from "vitest";
import { restoredMediaNotice } from "../src/features/media/restored";

// PRD 131: what a restored version's files did, in words. The server takes
// an old version through the replacements made since and says which files
// were swapped, brought back from the bin, or have been deleted.
const address = (letter: string) => `/media/${letter.repeat(32)}/original.jpg`;
const swapped = (letter: string) => ({
  from: letter.repeat(32),
  to: "f".repeat(32),
  filename: "team.jpg",
});

test("nothing to say when the version's files are all as they were", () => {
  expect(restoredMediaNotice(undefined)).toBeNull();
  expect(
    restoredMediaNotice({ replaced: [], unbinned: [], missing: [] }),
  ).toBeNull();
});

test("files replaced since, or back from the bin, are said plainly", () => {
  expect(
    restoredMediaNotice({
      replaced: [swapped("a")],
      unbinned: [],
      missing: [],
    }),
  ).toEqual({
    warning: false,
    title: "1 file replaced since shows as its replacement",
    description: undefined,
  });
  expect(
    restoredMediaNotice({
      replaced: [swapped("a"), swapped("b")],
      unbinned: [{ id: "c".repeat(32), filename: "chart.png" }],
      missing: [],
    }),
  ).toEqual({
    warning: false,
    title: "2 files replaced since show as their replacements",
    description: "1 file came back from the media bin.",
  });
  expect(
    restoredMediaNotice({
      replaced: [],
      unbinned: [
        { id: "c".repeat(32), filename: "chart.png" },
        { id: "d".repeat(32), filename: "map.png" },
      ],
      missing: [],
    })?.title,
  ).toBe("2 files came back from the media bin");
});

test("a deleted file is a warning that names its address, and lists only the first few", () => {
  expect(
    restoredMediaNotice({
      replaced: [swapped("a")],
      unbinned: [],
      missing: [address("c")],
    }),
  ).toEqual({
    warning: true,
    title: "1 file this version used has been deleted",
    description: `It shows nothing until you pick another: ${address("c")}. 1 file replaced since shows as its replacement.`,
  });
  const many = restoredMediaNotice({
    replaced: [],
    unbinned: [],
    missing: ["1", "2", "3", "4", "5"].map(address),
  });
  expect(many?.title).toBe("5 files this version used have been deleted");
  expect(many?.description).toBe(
    `They show nothing until you pick others: ${address("1")}, ${address("2")}, ${address("3")} and 2 more.`,
  );
});
