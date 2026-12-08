import { describe, expect, it } from "vitest";
import { isProfileLink } from "../src/features/site/kit/social";

describe("isProfileLink", () => {
  it("leaves out a network's own home page, the template's placeholder", () => {
    for (const href of [
      "https://x.com",
      "https://x.com/",
      "https://linkedin.com",
      "https://www.linkedin.com/",
      "https://twitter.com",
      "https://instagram.com/",
      "https://github.com",
    ])
      expect(isProfileLink(href), href).toBe(false);
  });

  it("leaves out an empty link", () => {
    expect(isProfileLink(undefined)).toBe(false);
    expect(isProfileLink("")).toBe(false);
    expect(isProfileLink("  ")).toBe(false);
  });

  it("keeps a profile, an email address and a link elsewhere", () => {
    for (const href of [
      "https://x.com/withseismic",
      "https://www.linkedin.com/in/someone",
      "https://github.com/dougwithseismic/react-saas-starter",
      "mailto:hello@example.com",
      "https://mastodon.social/@someone",
      "/contact",
    ])
      expect(isProfileLink(href), href).toBe(true);
  });
});
