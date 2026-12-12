import { describe, expect, it } from "vitest";
import {
  listOf,
  parseInviteEmails,
} from "../src/features/organisations/invite";
import {
  legacyOrganisationHref,
  tabOf,
  visibleTabs,
  withoutOrganisationParam,
} from "../src/features/organisations/tabs";

describe("parseInviteEmails", () => {
  it("splits on commas, semicolons, spaces and new lines", () => {
    expect(
      parseInviteEmails(
        "ada@example.com, grace@example.com;alan@example.com\nkatherine@example.com  mary@example.com",
      ).emails,
    ).toEqual([
      "ada@example.com",
      "grace@example.com",
      "alan@example.com",
      "katherine@example.com",
      "mary@example.com",
    ]);
  });

  it("reads addresses with names, as mail apps copy them", () => {
    expect(
      parseInviteEmails(
        'Ada Lovelace <ada@example.com>, "Hopper, Grace" <Grace@Example.com>\nalan@example.com Alan <turing@example.com>',
      ),
    ).toEqual({
      emails: [
        "ada@example.com",
        "grace@example.com",
        "alan@example.com",
        "turing@example.com",
      ],
      invalid: [],
      duplicates: [],
    });
  });

  it("names what isn't an address and addresses given twice", () => {
    expect(
      parseInviteEmails(
        "ada@example.com, not-an-email, ADA@example.com, bob@localhost, ada@example.com, @example.com",
      ),
    ).toEqual({
      emails: ["ada@example.com"],
      invalid: ["not-an-email", "bob@localhost", "@example.com"],
      duplicates: ["ada@example.com"],
    });
  });

  it("takes nothing from an empty field", () => {
    expect(parseInviteEmails("  ,\n ; ")).toEqual({
      emails: [],
      invalid: [],
      duplicates: [],
    });
  });

  it("lists addresses in a sentence", () => {
    expect(listOf(["a@x.com"])).toBe("a@x.com");
    expect(listOf(["a@x.com", "b@x.com", "c@x.com"])).toBe(
      "a@x.com, b@x.com and c@x.com",
    );
  });
});

describe("organisation tabs", () => {
  it("knows each tab by its address", () => {
    expect(tabOf("/organisation")).toBe("general");
    expect(tabOf("/organisation/")).toBe("general");
    expect(tabOf("/organisation/members")).toBe("members");
    expect(tabOf("/organisation/audit")).toBe("audit");
    expect(tabOf("/organisation/api")).toBe("api");
    expect(tabOf("/dashboard")).toBeNull();
  });

  it("shows each role only the tabs it can use", () => {
    const ids = (role: string, current?: Parameters<typeof visibleTabs>[1]) =>
      visibleTabs(role, current).map((tab) => tab.id);
    expect(ids("owner")).toEqual([
      "general",
      "members",
      "billing",
      "sso",
      "audit",
      "api",
    ]);
    // Single sign-on is the owners' alone.
    expect(ids("admin")).toEqual([
      "general",
      "members",
      "billing",
      "audit",
      "api",
    ]);
    expect(ids("member")).toEqual(["general", "members"]);
    // A member who followed a link to Billing still sees where they are.
    expect(ids("member", "billing")).toEqual(["general", "members", "billing"]);
  });
});

describe("old organisation addresses", () => {
  it("sends the old page to General or Members", () => {
    expect(legacyOrganisationHref("/organisations", "")).toBe("/organisation");
    expect(
      legacyOrganisationHref("/organisations", "?organisationId=org_1"),
    ).toBe("/organisation?organisationId=org_1");
    expect(
      legacyOrganisationHref(
        "/organisations",
        "?organisationId=org_1",
        "invite",
      ),
    ).toBe("/organisation/members?organisationId=org_1#invite");
    expect(legacyOrganisationHref("/organisations/", "", "#invite")).toBe(
      "/organisation/members#invite",
    );
  });

  it("sends billing, single sign-on and the audit log to their tabs", () => {
    expect(
      legacyOrganisationHref(
        "/organisations/org_1/billing",
        "?checkout=success",
      ),
    ).toBe("/organisation/billing?organisationId=org_1&checkout=success");
    expect(legacyOrganisationHref("/organisations/org%201/sso", "")).toBe(
      "/organisation/sso?organisationId=org+1",
    );
    expect(
      legacyOrganisationHref(
        "/organisations/org_1/audit",
        "?action=organization.updated&page=2",
      ),
    ).toBe(
      "/organisation/audit?organisationId=org_1&action=organization.updated&page=2",
    );
    // Anything else under an organisation is its General tab.
    expect(legacyOrganisationHref("/organisations/org_1/elsewhere", "")).toBe(
      "/organisation?organisationId=org_1",
    );
    expect(legacyOrganisationHref("/organisations/org_1", "")).toBe(
      "/organisation?organisationId=org_1",
    );
  });

  it("drops the organisation once it's active, keeping the rest", () => {
    expect(
      withoutOrganisationParam(
        "/organisation/billing",
        "?organisationId=org_1&checkout=success",
      ),
    ).toBe("/organisation/billing?checkout=success");
    expect(
      withoutOrganisationParam(
        "/organisation/members",
        "?organisationId=org_1",
        "invite",
      ),
    ).toBe("/organisation/members#invite");
  });
});
