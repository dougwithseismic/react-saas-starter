import { describe, expect, it } from "vitest";
import { rankSuggestions } from "../src/components/token-suggest";

const fields = [
  { token: "{event.title}", label: "Title" },
  { token: "{event.starts}", label: "Start time" },
  { token: "{event.where}", label: "Where", keywords: ["location", "place"] },
  { token: "{event.placesLeft}", label: "Places left" },
];
const tokens = (typed: string) =>
  rankSuggestions(fields, typed).map((item) => item.token);

describe("rankSuggestions", () => {
  it("lists every field before anything is typed", () => {
    expect(tokens("")).toEqual(fields.map((item) => item.token));
  });

  it("finds a field by its key, its label or another word for it", () => {
    expect(tokens("ti")[0]).toBe("{event.title}");
    expect(tokens("event.sta")).toEqual(["{event.starts}"]);
    expect(tokens("loc")).toEqual(["{event.where}"]);
    expect(tokens("left")).toEqual(["{event.placesLeft}"]);
  });

  it("puts a key that starts with the words before one that contains them", () => {
    expect(tokens("pla")).toEqual(["{event.placesLeft}", "{event.where}"]);
  });

  it("lists nothing for words no field has", () => {
    expect(tokens("zzz")).toEqual([]);
    expect(tokens("plan.ti")).toEqual([]);
  });

  it("finds an email's own values and its event's fields by the same words", () => {
    const email = [
      { token: "{{first_name}}", label: "First name" },
      { token: "{{event.title}}", label: "Title", keywords: ["name"] },
      { token: "{{event.when}}", label: "When" },
    ];
    const found = (typed: string) =>
      rankSuggestions(email, typed).map((item) => item.token);
    expect(found("event.wh")).toEqual(["{{event.when}}"]);
    expect(found("event.")).toEqual(["{{event.title}}", "{{event.when}}"]);
    expect(found("first")).toEqual(["{{first_name}}"]);
    expect(found("name")).toEqual(["{{first_name}}", "{{event.title}}"]);
  });
});
