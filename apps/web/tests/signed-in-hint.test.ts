/*
 * The first paint's "someone is signed in here" hint: `<html
 * data-signed-in>` and the localStorage key behind it follow each read of
 * the session, and index.html's inline script (which runs before anything
 * paints) uses the same names.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { signedInAttribute, signedInHintKey } from "@repo/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { sessionKey } from "../src/features/auth/queries";
import { queryClient } from "../src/lib/query-client";
import { noteSignedIn } from "../src/lib/signed-in-hint";

const root = document.documentElement;
const session = { session: { id: "s" }, user: { id: "u", role: "user" } };

afterEach(() => {
  queryClient.clear();
  root.removeAttribute(signedInAttribute);
});

describe("the signed-in hint", () => {
  it("sets and clears the attribute and the stored hint together", () => {
    noteSignedIn(true);
    expect(root.hasAttribute(signedInAttribute)).toBe(true);
    expect(localStorage.getItem(signedInHintKey)).toBe("1");
    noteSignedIn(false);
    expect(root.hasAttribute(signedInAttribute)).toBe(false);
    expect(localStorage.getItem(signedInHintKey)).toBeNull();
  });

  it("holds nothing about who it is", () => {
    noteSignedIn(true);
    expect({ ...localStorage }).toEqual({ [signedInHintKey]: "1" });
  });

  it("follows every read of the session, and only the session", () => {
    queryClient.setQueryData(sessionKey, session);
    expect(root.hasAttribute(signedInAttribute)).toBe(true);
    expect(localStorage.getItem(signedInHintKey)).toBe("1");
    // Another query under auth doesn't touch it.
    queryClient.setQueryData([...sessionKey, "device-sessions"], null);
    queryClient.setQueryData(["auth", "device-sessions"], []);
    expect(root.hasAttribute(signedInAttribute)).toBe(true);
    // Signed out (here, in another tab, or an expired session): a stale
    // hint is corrected by the next read.
    queryClient.setQueryData(sessionKey, null);
    expect(root.hasAttribute(signedInAttribute)).toBe(false);
    expect(localStorage.getItem(signedInHintKey)).toBeNull();
  });

  it("is read by index.html's script before anything paints, under the same names", () => {
    // Vitest runs from apps/web.
    const html = readFileSync(join(process.cwd(), "index.html"), "utf8");
    const head = html.slice(0, html.indexOf("</head>"));
    const script = /<script>([\s\S]*?)<\/script>/.exec(head)?.[1] ?? "";
    expect(script).toContain(`localStorage.getItem('${signedInHintKey}')`);
    expect(script).toContain(`setAttribute('${signedInAttribute}','')`);
    // Only the page itself, never a frame (Admin → Design draws the site
    // as a visitor sees it).
    expect(script).toContain("self===top");
    // It runs as written: with the hint the attribute is there, without
    // it (or in a frame) it isn't.
    const run = (hint: boolean, framed = false) => {
      const element = { set: false };
      const storage = (key: string) =>
        key === signedInHintKey && hint ? "1" : null;
      const self = {};
      new Function(
        "localStorage",
        "document",
        "matchMedia",
        "self",
        "top",
        script,
      )(
        { getItem: storage },
        {
          documentElement: {
            dataset: {},
            setAttribute: (name: string) => {
              if (name === signedInAttribute) element.set = true;
            },
          },
        },
        () => ({ matches: false }),
        self,
        framed ? {} : self,
      );
      return element.set;
    };
    expect(run(true)).toBe(true);
    expect(run(false)).toBe(false);
    expect(run(true, true)).toBe(false);
  });
});
