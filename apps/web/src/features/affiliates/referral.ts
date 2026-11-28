import { referralVisitResultSchema } from "@repo/contracts";

type Location = Pick<globalThis.Location, "href">;
type History = Pick<globalThis.History, "replaceState" | "state">;
type Options = {
  location: Location;
  history: History;
  send: (code: string, via?: string) => Promise<boolean>;
  track: (event: "affiliate_referral_visit") => void;
};

// Tells the server about a visit through an affiliate's link, which sets the
// referral cookie. Runs once, before the router reads the URL, and takes
// `ref` out of the address so it isn't bookmarked, shared on or sent to
// analytics. A campaign tag in `via` goes along and leaves the address too;
// the server checks it. Returns the code it found, if any.
export function captureReferral({ location, history, send, track }: Options) {
  const url = new URL(location.href);
  const code = url.searchParams.get("ref")?.trim();
  if (code === undefined) return null;
  const via = url.searchParams.get("via")?.trim().slice(0, 200);
  url.searchParams.delete("ref");
  url.searchParams.delete("via");
  history.replaceState(
    history.state,
    "",
    `${url.pathname}${url.search}${url.hash}`,
  );
  if (!code || code.length > 100) return null;
  void (via ? send(code, via) : send(code))
    .then((accepted) => {
      if (accepted) track("affiliate_referral_visit");
    })
    .catch(() => {
      /* A missed visit never blocks the page. */
    });
  return code;
}

export async function sendReferralVisit(code: string, via?: string) {
  const response = await fetch("/api/affiliates/visits", {
    method: "POST",
    credentials: "include",
    keepalive: true,
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(via ? { code, via } : { code }),
  });
  if (!response.ok) return false;
  return referralVisitResultSchema.parse(await response.json()).accepted;
}
