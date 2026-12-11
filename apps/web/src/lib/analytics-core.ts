export type EventProperties = Record<string, string | number | boolean | null>;
export interface ClientAnalyticsPlugin {
  name: string;
  track(event: string, properties: EventProperties, eventId?: string): void;
  identify?(userId: string): void;
  reset?(): void;
}
// Account analytics accepts scalar properties only; credentials never belong here.
export function sanitizeProperties(
  properties: EventProperties,
): EventProperties {
  return Object.fromEntries(
    Object.entries(properties).filter(
      ([key, value]) =>
        !/password|token|secret|email|authorization|cookie/i.test(key) &&
        (value === null ||
          ["string", "number", "boolean"].includes(typeof value)),
    ),
  );
}
export function analyticsPath(path: string) {
  return (
    path
      .split(/[?#]/)[0]
      ?.replace(/\/invitations\/[^/]+/, "/invitations/:id")
      // A gift's link redeems it (PRD 121): the token never reaches analytics.
      .replace(/^\/gift\/[^/]+/, "/gift/:token")
      // A ticket's link opens it and a door staff link lets people in
      // (PRD 147): neither reaches analytics, Admin → Live included.
      .replace(/^\/tickets\/(waitlist\/)?[^/]+/, "/tickets/$1:token")
      .replace(/^\/door\/[^/]+\.[^/]+/, "/door/:link")
      // An abandoned checkout's resume link refills the cart, code and all
      // (PRD 151): the token never reaches analytics either.
      .replace(/^\/checkout\/resume\/[^/]+/, "/checkout/resume/:token")
      // An attendee's feedback link after an event (part C2) is theirs.
      .replace(/^\/feedback\/[^/]+/, "/feedback/:token")
      // A booking's link moves and cancels it (PRD 153): its token stays out too.
      .replace(/^\/bookings\/[^/]+/, "/bookings/:token")
      // An order's invoice link (part C3) shows the buyer's details.
      .replace(/^\/invoices\/[^/]+/, "/invoices/:token")
      .replace(/\/organisations\/[^/]+/, "/organisations/:id") ?? "/"
  );
}
export function createClientAnalytics<Event extends string = string>(
  plugins: ClientAnalyticsPlugin[] = [],
  /** Whether the visitor allows tracking (the cookie banner, PRD 80 part D). */
  allow: () => boolean = () => true,
) {
  let identity: string | null = null;
  let paused = false;
  function each(callback: (plugin: ClientAnalyticsPlugin) => void) {
    if (paused || !allow()) return;
    for (const plugin of plugins) {
      try {
        callback(plugin);
      } catch {
        /* Analytics never blocks an account action. */
      }
    }
  }
  return {
    use(plugin: ClientAnalyticsPlugin) {
      plugins.push(plugin);
      if (identity) {
        try {
          plugin.identify?.(identity);
        } catch {}
      }
    },
    track(event: Event, properties: EventProperties = {}) {
      const eventId =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID().replaceAll("-", "")
          : `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 14)}`;
      const clean = sanitizeProperties(properties);
      each((plugin) => plugin.track(event, clean, eventId));
    },
    identify(userId: string | null) {
      if (userId === identity) return;
      if (identity !== null || userId === null)
        each((plugin) => plugin.reset?.());
      identity = userId;
      if (userId) each((plugin) => plugin.identify?.(userId));
    },
    reset() {
      identity = null;
      each((plugin) => plugin.reset?.());
    },
    /** Sends nothing while true: an admin acting as someone isn't them. */
    pause(value: boolean) {
      paused = value;
    },
    /** Whether events are sent now: allowed, and not paused. */
    sending() {
      return !paused && allow();
    },
    /** Once tracking is allowed: tells the plugins who's signed in. */
    allowed() {
      if (identity) {
        const userId = identity;
        each((plugin) => plugin.identify?.(userId));
      }
    },
  };
}
