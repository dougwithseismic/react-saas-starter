import {
  type AdminAffiliateDetail,
  type AffiliateGroup,
  type AffiliateLink,
  type AffiliateOverview,
  affiliateTerms,
  type PublicProgram,
} from "@repo/contracts";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { GroupPanel } from "../src/features/admin/affiliate-growth";
import { LinksPanel } from "../src/features/affiliates/links";
import { AffiliateDetails } from "../src/features/affiliates/page";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: unknown }) => children,
}));

const creators = {
  slug: "creators",
  name: "Creators",
  description: "For people with an audience.",
  applications: "review",
} as const;
const program = (overrides: Partial<PublicProgram> = {}): PublicProgram => ({
  terms: { ...affiliateTerms, commissionPercent: 30 },
  group: creators,
  invite: null,
  ...overrides,
});
const empty: AffiliateOverview = {
  terms: affiliateTerms,
  affiliate: null,
  stats: null,
  commissions: [],
};

async function fillAndApply() {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("How will you share it?"), "A blog.");
  await user.type(screen.getByLabelText("Payout details"), "ada@example.com");
  await user.click(
    screen.getByRole("button", { name: "Apply to the program" }),
  );
}

describe("joining through a group link or an invite", () => {
  it("shows the group's terms and sends the group", async () => {
    const onApply = vi.fn();
    render(
      <AffiliateDetails
        overview={empty}
        program={program()}
        join={{ group: "creators" }}
        onApply={onApply}
        onSavePayout={vi.fn()}
      />,
    );
    expect(screen.getByText("Join Creators")).toBeInTheDocument();
    expect(
      screen.getByText("You're applying to Creators."),
    ).toBeInTheDocument();
    expect(screen.getByText(/^30% of what each customer/)).toBeInTheDocument();
    await fillAndApply();
    expect(onApply).toHaveBeenCalledWith(
      expect.objectContaining({ group: "creators" }),
    );
  });

  it("keeps the form from an invite-only group without an invite", () => {
    render(
      <AffiliateDetails
        overview={empty}
        program={program({
          group: { ...creators, applications: "invite" },
        })}
        join={{ group: "creators" }}
        onApply={vi.fn()}
        onSavePayout={vi.fn()}
      />,
    );
    expect(screen.getByText(/Creators is invite only/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Apply to the program" }),
    ).toBeNull();
  });

  it("sends a working invite and drops a used one", async () => {
    const onApply = vi.fn();
    const { unmount } = render(
      <AffiliateDetails
        overview={empty}
        program={program({
          invite: { status: "pending", expiresAt: "2026-12-28T00:00:00Z" },
        })}
        join={{ invite: "tok" }}
        onApply={onApply}
        onSavePayout={vi.fn()}
      />,
    );
    expect(screen.getByText(/You're invited to join Creators/)).toBeVisible();
    await fillAndApply();
    expect(onApply).toHaveBeenLastCalledWith(
      expect.objectContaining({ invite: "tok" }),
    );
    unmount();
    render(
      <AffiliateDetails
        overview={empty}
        program={program({
          invite: { status: "accepted", expiresAt: "2026-12-28T00:00:00Z" },
        })}
        join={{ invite: "tok" }}
        onApply={onApply}
        onSavePayout={vi.fn()}
      />,
    );
    expect(screen.getByText(/invite was already used/)).toBeInTheDocument();
    await fillAndApply();
    const sent = onApply.mock.lastCall?.[0];
    expect(sent).not.toHaveProperty("invite");
    expect(sent).not.toHaveProperty("group");
  });

  it("applies to the program when the link points at nothing", async () => {
    const onApply = vi.fn();
    render(
      <AffiliateDetails
        overview={empty}
        program={null}
        join={{ group: "gone" }}
        onApply={onApply}
        onSavePayout={vi.fn()}
      />,
    );
    expect(screen.getByText(/That link doesn't work/)).toBeInTheDocument();
    await fillAndApply();
    expect(onApply.mock.lastCall?.[0]).not.toHaveProperty("group");
  });
});

const link = (overrides: Partial<AffiliateLink> = {}): AffiliateLink => ({
  id: "link_1",
  key: "spring-sale",
  url: "http://localhost:4300/r/spring-sale",
  destination: "/pricing?plan=pro#compare",
  createdAt: "2026-11-01T00:00:00.000Z",
  visits: 12,
  signups: 3,
  customers: 1,
  earnings: [{ currency: "usd", amount: 900 }],
  ...overrides,
});
const handlers = () => ({
  onCreate: vi.fn(),
  onUpdate: vi.fn(),
  onDelete: vi.fn(),
});

describe("short links", () => {
  it("lists links with their numbers and makes a new one", async () => {
    const on = handlers();
    render(
      <LinksPanel
        links={[link()]}
        maxLinks={3}
        pages={[{ path: "/pricing", title: "Pricing" }]}
        origin="http://localhost:4300"
        {...on}
      />,
    );
    expect(screen.getByText("/pricing?plan=pro#compare")).toBeInTheDocument();
    expect(screen.getByText("$9.00")).toBeInTheDocument();
    expect(screen.getByText(/1 of 3 links used/)).toBeInTheDocument();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Link name"), "x");
    await user.click(screen.getByRole("button", { name: "Make link" }));
    expect(screen.getByRole("alert")).toHaveTextContent("3 to 32");
    expect(on.onCreate).not.toHaveBeenCalled();
    await user.clear(screen.getByLabelText("Link name"));
    await user.type(screen.getByLabelText("Link name"), "Black-Friday");
    const goes = screen.getByLabelText("Goes to");
    await user.clear(goes);
    await user.type(goes, "/pricing#faq");
    await user.click(screen.getByRole("button", { name: "Make link" }));
    expect(on.onCreate).toHaveBeenCalledWith({
      key: "black-friday",
      destination: "/pricing#faq",
    });
  });

  it("changes where a link goes and refuses another site", async () => {
    const on = handlers();
    render(
      <LinksPanel
        links={[link()]}
        maxLinks={null}
        pages={[]}
        origin="http://localhost:4300"
        {...on}
      />,
    );
    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "Change where spring-sale goes" }),
    );
    const field = screen.getByLabelText("Where spring-sale goes");
    await user.clear(field);
    await user.type(field, "//evil.example");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("alert")).toHaveTextContent("path on this site");
    await user.clear(field);
    await user.type(field, "/sign-up");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(on.onUpdate).toHaveBeenCalledWith("link_1", "/sign-up");
    expect(screen.queryByText(/links used/)).toBeNull();
  });

  it("stops at the group's limit", () => {
    render(
      <LinksPanel
        links={[link()]}
        maxLinks={1}
        pages={[]}
        origin="http://localhost:4300"
        {...handlers()}
      />,
    );
    expect(screen.getByText("Delete a link to make another.")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Make link" })).toBeNull();
  });
});

const group = (overrides: Partial<AffiliateGroup>): AffiliateGroup => ({
  id: "default",
  slug: "default",
  name: "Everyone",
  description: "",
  rate: null,
  cookieDays: null,
  applications: "review",
  landingPath: "/",
  maxLinks: 10,
  couponDiscount: null,
  isDefault: true,
  archivedAt: null,
  members: 1,
  joinLink: "http://localhost:4300/affiliates?group=default",
  effective: { commissionPercent: 20, commissionMonths: 12, cookieDays: 60 },
  ...overrides,
});

describe("moving an affiliate between groups", () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView ??= () => {};
    Element.prototype.hasPointerCapture ??= () => false;
    Element.prototype.releasePointerCapture ??= () => {};
  });

  it("moves them to the chosen group, leaving archived ones out", async () => {
    const onMove = vi.fn();
    const detail = {
      affiliate: {
        group: { id: "default", slug: "default", name: "Everyone" },
      },
    } as AdminAffiliateDetail;
    render(
      <GroupPanel
        group={detail.affiliate.group}
        groups={[
          group({}),
          group({
            id: "g_creators",
            slug: "creators",
            name: "Creators",
            isDefault: false,
            rate: { commissionPercent: 30, commissionMonths: null },
            effective: {
              commissionPercent: 30,
              commissionMonths: null,
              cookieDays: 60,
            },
          }),
          group({
            id: "g_old",
            slug: "old",
            name: "Old",
            isDefault: false,
            archivedAt: "2026-10-01T00:00:00.000Z",
          }),
        ]}
        busy={false}
        onMove={onMove}
      />,
    );
    expect(screen.getByRole("button", { name: "Move" })).toBeDisabled();
    const user = userEvent.setup();
    await user.click(screen.getByLabelText("Move to"));
    expect(screen.queryByRole("option", { name: /Old/ })).toBeNull();
    await user.click(screen.getByRole("option", { name: /Creators/ }));
    await user.click(screen.getByRole("button", { name: "Move" }));
    expect(onMove).toHaveBeenCalledWith("g_creators");
  });
});
