import { afterEach, expect, it, vi } from "vitest";

const sdk = vi.hoisted(() => ({
  init: vi.fn(),
  capture: vi.fn(),
  identify: vi.fn(),
  reset: vi.fn(),
  has_opted_out_capturing: vi.fn(() => false),
  opt_in_capturing: vi.fn(),
  opt_out_capturing: vi.fn(),
}));
vi.mock("posthog-js", () => ({ default: sdk }));
// The server writes the cookie banner's mode into every page (PRD 80, D).
function consentMode(content: string) {
  document.head.innerHTML = `<meta name="site-consent" content="${content}">`;
}
consentMode("off");
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.clearAllMocks();
  consentMode("off");
});
it("is disabled with no public project key", async () => {
  vi.stubEnv("VITE_POSTHOG_PROJECT_KEY", "");
  const { analytics } = await import("../src/lib/analytics");
  analytics.track("account_action_completed");
  expect(sdk.init).not.toHaveBeenCalled();
});
it("wires the configured adapter and scrubs SDK URL super-properties", async () => {
  vi.stubEnv("VITE_POSTHOG_PROJECT_KEY", "phc_test");
  vi.stubEnv("VITE_POSTHOG_HOST", "https://eu.i.posthog.com");
  const { analytics } = await import("../src/lib/analytics");
  analytics.identify("user-id");
  analytics.track("auth_flow_completed", { action: "sign-in" });
  analytics.reset();
  await vi.waitFor(() => expect(sdk.capture).toHaveBeenCalled());
  expect(sdk.init).toHaveBeenCalledWith(
    "phc_test",
    expect.objectContaining({
      api_host: "/api/t/ph",
      ui_host: "https://eu.i.posthog.com",
      autocapture: false,
      disable_session_recording: true,
    }),
  );
  const config = sdk.init.mock.calls[0]?.[1];
  const payload = config.before_send({
    event: "$pageview",
    properties: {
      $current_url: "https://app.example.com/reset-password?token=secret#hash",
      $pathname: "/invitations/private-id",
      email: "member@example.com",
      $set: {
        $initial_current_url:
          "https://app.example.com/invitations/private-id?token=secret",
      },
    },
  });
  expect(payload.properties.$current_url).toBe(
    "https://app.example.com/reset-password",
  );
  expect(payload.properties.$pathname).toBe("/invitations/:id");
  expect(payload.properties.email).toBeUndefined();
  expect(payload.properties.$set.$initial_current_url).toBe(
    "https://app.example.com/invitations/:id",
  );
  expect(sdk.identify).toHaveBeenCalledWith("user-id");
  expect(sdk.reset).toHaveBeenCalled();
});
it("sends nothing before a yes, and stops PostHog after a no", async () => {
  vi.stubEnv("VITE_POSTHOG_PROJECT_KEY", "phc_test");
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(null, { status: 204 })),
  );
  consentMode("opt-in");
  const { analytics } = await import("../src/lib/analytics");
  const consent = await import("../src/lib/consent");
  analytics.track("auth_flow_completed", { action: "sign-in" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(sdk.init).not.toHaveBeenCalled();

  await consent.choose("yes");
  analytics.track("auth_flow_completed", { action: "sign-in" });
  await vi.waitFor(() => expect(sdk.capture).toHaveBeenCalledTimes(1));

  await consent.choose("no");
  expect(sdk.reset).toHaveBeenCalled();
  expect(sdk.opt_out_capturing).toHaveBeenCalled();
  analytics.track("auth_flow_completed", { action: "sign-in" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(sdk.capture).toHaveBeenCalledTimes(1);
});
