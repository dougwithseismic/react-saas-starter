/*
 * The Access dialog's paywall choice (PRD 94, part B): an email lock has
 * no plan to name, so picking a paywall whose text says `{plan}` says how
 * it will read. The paywall list is seeded, not fetched.
 */
import type { AccessRule, PaywallSummary } from "@repo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PaywallSelect } from "../src/features/paywalls/access";
import { paywallsKey } from "../src/features/paywalls/queries";

const paywall = (
  id: string,
  title: string,
  namesPlan: boolean,
  isDefault = false,
): PaywallSummary => ({
  id,
  title,
  status: "published",
  display: "inline",
  isDefault,
  namesPlan,
  week: { shows: 0, clicks: 0, conversions: 0 },
  updatedAt: "2026-12-01T00:00:00.000Z",
});

function draw(value: string | null, rule: AccessRule) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  client.setQueryData(paywallsKey, {
    paywalls: [
      paywall("pw_members", "Members", true, true),
      paywall("pw_email", "Free with your email", false),
    ],
  });
  return render(
    <QueryClientProvider client={client}>
      <PaywallSelect value={value} onChange={() => undefined} rule={rule} />
    </QueryClientProvider>,
  );
}

const warning = /names a plan/;

describe("the paywall an email lock picks", () => {
  it("says how {plan} reads when it names a plan", () => {
    draw("pw_members", { email: true });
    expect(screen.getByText(warning)).toHaveTextContent(
      "Members names a plan. On an email lock, {plan} reads “a free subscription”",
    );
  });

  it("counts the site's default when the lock picks none", () => {
    draw(null, { email: true });
    expect(screen.getByText(warning)).toBeInTheDocument();
  });

  it("says nothing for a paywall made for email, or a members' lock", () => {
    const { unmount } = draw("pw_email", { email: true });
    expect(screen.queryByText(warning)).toBeNull();
    unmount();
    draw("pw_members", { paid: true });
    expect(screen.queryByText(warning)).toBeNull();
  });
});
