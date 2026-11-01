import { referralVisitResultSchema } from "@repo/contracts";

type Location = Pick<globalThis.Location, "href">;
type History = Pick<globalThis.History, "replaceState" | "state">;
type Options = {
  location: Location;
  history: History;
  send: (code: string) => Promise<boolean>;
  track: (event: string) => void;
};

// Tells the server about a visit through an affiliate's link, which sets the
// referral cookie. Runs once, before the router reads the URL, and takes
// `ref` out of the address so it isn't bookmarked, shared on or sent to
// analytics. Returns the code it found, if any.
export function captureReferral({ location, history, send, track }: Options) {
  const url = new URL(location.href);
  const code = url.searchParams.get("ref")?.trim();
  if (code === undefined) return null;
  url.searchParams.delete("ref");
  history.replaceState(
    history.state,
    "",
    `${url.pathname}${url.search}${url.hash}`,
  );
  if (!code || code.length > 100) return null;
  void send(code)
    .then((accepted) => {
      if (accepted) track("affiliate_referral_visit");
    })
    .catch(() => {
      /* A missed visit never blocks the page. */
    });
  return code;
}

export async function sendReferralVisit(code: string) {
  const response = await fetch("/api/affiliates/visits", {
    method: "POST",
    credentials: "include",
    keepalive: true,
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ code }),
  });
  if (!response.ok) return false;
  return referralVisitResultSchema.parse(await response.json()).accepted;
}
