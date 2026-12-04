import { type PlanId, plans } from "./billing.js";
import { countryName } from "./countries.js";
import { referrerSource } from "./experiments.js";
import { siteLanguage } from "./languages.js";
import {
  type OverlayCondition,
  type OverlayConditionType,
  type OverlayDeed,
  type OverlayDevice,
  type OverlaySiteRules,
  type OverlaySource,
  type OverlayTruth,
  type OverlayUtmKey,
  type OverlayWeekday,
  overlayCombine,
  overlayConditionsOf,
  overlayFormWindow,
  overlayPageMatches,
  overlayServerConditions,
  overlaySourceLabels,
  overlayTurn,
  overlayWeekdayLabels,
  overlayWeekdays,
} from "./overlay-rules.js";
import {
  type OverlaySettings,
  overlayCapLabels,
  overlayDue,
  overlayInterrupts,
  overlayOrdinal,
  overlayUpgradeSettings,
} from "./overlays.js";
import { formatPrice } from "./store.js";

/*
 * Whether an overlay would open by itself for a visitor, and why (PRD 88,
 * part B). One function for the live runtime, the editor's "Would it
 * show?" checker, the Preview on page bar and the tests. A link,
 * `?overlay=` and the developer call open an overlay without asking.
 */

/** This overlay in this browser: when it showed, how it ended. */
export type OverlayHistory = {
  /** When it last opened by itself; null for never. */
  at: number | null;
  /** Whether it opened by itself in this visit. */
  thisVisit: boolean;
  /** Its form was sent. */
  done: boolean;
  /** Its form was sent, or a link in it followed. */
  acted: boolean;
  /** Times it was closed. */
  closes: number;
  closedAt: number | null;
};
export const freshOverlayHistory: OverlayHistory = {
  at: null,
  thisVisit: false,
  done: false,
  acted: false,
  closes: 0,
  closedAt: null,
};

export type OverlayFacts = {
  /** The page's address in the site's language: "/pricing", "/" for home. */
  path: string;
  /** The page's language code; null on a site without languages. */
  language: string | null;
  device: OverlayDevice;
  /**
   * Facts only the server knows (`GET /api/site/visitor`): undefined until
   * asked, which happens only when a rule needs them. A country of null
   * isn't known, and never matches.
   */
  country?: string | null;
  /**
   * Whether the site reads a country header (Site settings → Countries),
   * to say why a country isn't known. Undefined when it isn't known.
   */
  countryHeader?: boolean;
  signedIn?: boolean;
  plan?: PlanId | null;
  trial?: boolean;
  /**
   * The store (PRD 95, part C). From the server: whether they've ordered
   * (this browser's own checkout counts without asking), and the total
   * that ships free where they are (null for none). From this browser: the
   * items in its cart, and whether the product page it's on is sold out
   * (null off a product page; left out until it's loaded).
   */
  ordered?: boolean;
  freeDelivery?: { amount: number; currency: string } | null;
  cartCount?: number;
  soldOut?: boolean | null;
  /** The host the visit came from; null for none. */
  referrer: string | null;
  /** Read from the referrer and UTM tags unless given. */
  source?: OverlaySource;
  utm: Partial<Record<OverlayUtmKey, string>>;
  query: Record<string, string>;
  /** This browser's visit number: 1 for the first. */
  visit: number;
  pagesThisVisit: number;
  secondsOnSite: number;
  formsSent: readonly string[];
  /**
   * When each form was last sent, by id (PRD 95, part B). A sent form with
   * no time here counts as sent just now (`overlayFormSentAge`).
   */
  formsSentAt: Readonly<Record<string, number>>;
  overlays: Record<string, Partial<Record<OverlayDeed, boolean>>>;
  /** Split-test variants this browser is in, by test id. */
  variants: Record<string, string>;
  consent: boolean;
  now: number;
  /** This browser's number for "Share of visitors". */
  seed: string;
  history: OverlayHistory;
  /**
   * Overlays that opened by themselves in this browser: when the last one
   * did, whether in this visit, and which one it was.
   */
  quiet: { lastAt: number | null; thisVisit: boolean; lastId?: string | null };
};

/** Facts for a first visit to a page, to fill in from. */
export function overlayFactsFor(
  path: string,
  now: number,
  more: Partial<OverlayFacts> = {},
): OverlayFacts {
  return {
    path,
    language: null,
    device: "desktop",
    referrer: null,
    utm: {},
    query: {},
    visit: 1,
    pagesThisVisit: 1,
    secondsOnSite: 0,
    formsSent: [],
    formsSentAt: {},
    overlays: {},
    variants: {},
    consent: false,
    now,
    seed: "checker",
    history: freshOverlayHistory,
    quiet: { lastAt: null, thisVisit: false },
    ...more,
  };
}

/** Names for the rule's sentences: forms, overlays and tests by id. */
export type OverlayNames = {
  forms?: Record<string, string>;
  overlays?: Record<string, string>;
  experiments?: Record<string, string>;
};

export type OverlayReasonPart = "rule" | "phone" | "often" | "quiet";
export type OverlayReason = {
  part: OverlayReasonPart;
  /** True: lets it show. False: stops it. Null: not known yet. */
  ok: OverlayTruth;
  /** What it asks, in words: "The page is /pricing". */
  rule: string;
  /** What's true here: "This page is /about." */
  why: string;
  /** 1 for a condition inside a group. */
  depth: 0 | 1;
  conditionId?: string;
};
export type OverlayServerFact =
  | "country"
  | "signedIn"
  | "plan"
  | "trial"
  | "ordered"
  | "freeDelivery";
export type OverlayVerdict = {
  show: boolean;
  verdict: "yes" | "no" | "maybe";
  /** One plain sentence: "No: …". */
  summary: string;
  reasons: OverlayReason[];
  /** The server's facts it's waiting on, when the verdict is "maybe". */
  needs: OverlayServerFact[];
  /**
   * When only quiet time's minutes hold it back: the moment they're up, so
   * a trigger that fired can ask again then. Null otherwise.
   */
  quietUntil: number | null;
};

export type OverlayVerdictContext = {
  overlayId: string;
  site: Pick<OverlaySiteRules, "quiet" | "minutes" | "timeZone">;
  names?: OverlayNames;
  /** Leave out how often and quiet time (the checker's "ignore history"). */
  skipHistory?: boolean;
};

/* Reading the facts ---------------------------------------------------- */

const webmailHosts =
  /(^|\.)(mail\.google\.com|outlook\.(?:live|office|office365)\.com|mail\.yahoo\.com|mail\.proton\.me|mail\.aol\.com|app\.fastmail\.com|mail\.zoho\.[a-z.]+|app\.hey\.com)$/i;

/**
 * Where a visit came from: email when its UTM tags or a webmail referrer
 * say so, then search, social, another site, or direct.
 */
export function overlaySourceOf(
  referrer: string | null | undefined,
  utm: Partial<Record<OverlayUtmKey, string>> = {},
): OverlaySource {
  if (/e-?mail|newsletter/i.test(`${utm.medium ?? ""} ${utm.source ?? ""}`))
    return "email";
  if (referrer && webmailHosts.test(referrer)) return "email";
  if (/social/i.test(utm.medium ?? "")) return "social";
  const bucket = referrerSource(referrer);
  return bucket === "other" ? "referral" : bucket;
}

/** The date, weekday, hour and minute at a moment in a time zone. */
export function overlayClock(now: number, timeZone: string) {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(now));
  } catch {
    return overlayClock(now, "UTC");
  }
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  const weekday = get("weekday").toLowerCase().slice(0, 3) as OverlayWeekday;
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    weekday: overlayWeekdays.includes(weekday) ? weekday : "mon",
    hour: Number(get("hour")) % 24,
    minute: Number(get("minute")),
  };
}

/**
 * This browser's number, 0 to 99, for an overlay's "Share of visitors":
 * the same every visit, and different for each overlay.
 */
export function overlayShareNumber(seed: string, overlayId: string) {
  let hash = 0x811c9dc5;
  for (const char of `${seed}:${overlayId}`) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % 100;
}

/** Whether a rule asks if the page's product is sold out (PRD 95, part C). */
export function overlayReadsProduct(settings: OverlaySettings) {
  return overlayConditionsOf(overlayUpgradeSettings(settings).audience).some(
    (condition) => condition.type === "soldOut",
  );
}

/** Which of the server's facts a rule reads. */
export function overlayServerNeeds(
  settings: OverlaySettings,
): OverlayServerFact[] {
  const upgraded = overlayUpgradeSettings(settings);
  const types = new Set(
    overlayConditionsOf(upgraded.audience).map((condition) => condition.type),
  );
  return overlayServerConditions.filter((type) =>
    types.has(type),
  ) as OverlayServerFact[];
}

/* Words ---------------------------------------------------------------- */

const months = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
/** "2026-12-01" as "1 Dec 2026". */
export function overlayDateLabel(day: string) {
  const [year, month, date] = day.split("-").map(Number);
  return `${date} ${months[(month ?? 1) - 1]} ${year}`;
}
const dayMs = 86_400_000;
/** How long ago this browser last sent a form, in ms. */
export function overlayFormSentAge(
  facts: Pick<OverlayFacts, "now" | "formsSentAt">,
  formId: string,
) {
  return Math.max(0, facts.now - (facts.formsSentAt[formId] ?? facts.now));
}
const clockLabel = (hour: number) => `${String(hour).padStart(2, "0")}:00`;
const list = (items: string[], word = "or") =>
  items.length <= 1
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} ${word} ${items.at(-1)}`;
const quote = (text: string) => `“${text}”`;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const lowerFirst = (text: string) =>
  text ? `${text[0]?.toLowerCase()}${text.slice(1)}` : text;
const languageName = (code: string) => siteLanguage(code)?.name ?? code;
const planName = (id: string) =>
  (plans as Record<string, { name: string }>)[id]?.name ?? id;
const deviceWords: Record<OverlayDevice, string> = {
  desktop: "a computer",
  tablet: "a tablet",
  phone: "a phone",
};
const deedWords: Record<OverlayDeed, [string, string]> = {
  seen: ["seen", "seen"],
  closed: ["closed", "closed"],
  acted: ["acted on", "acted on"],
};

/** A condition as a sentence: "The page is /pricing", "They aren't signed in". */
export function overlayConditionSentence(
  condition: OverlayCondition,
  names: OverlayNames = {},
): string {
  const not = condition.not;
  switch (condition.type) {
    case "page": {
      const values = list(
        condition.op === "is"
          ? condition.values.map((value) =>
              value.endsWith("/*")
                ? `anywhere in ${value.slice(0, -2) || "/"}`
                : value,
            )
          : condition.values,
      );
      switch (condition.op) {
        case "is":
          return `The page ${not ? "isn't" : "is"} ${values || "…"}`;
        case "folder":
          return `The page ${not ? "isn't" : "is"} in ${values || "…"}`;
        case "starts":
          return `The address ${not ? "doesn't start" : "starts"} with ${values || "…"}`;
        case "contains":
          return `The address ${not ? "doesn't contain" : "contains"} ${values ? list(condition.values.map(quote)) : "…"}`;
      }
      break;
    }
    case "language":
      return `The page ${not ? "isn't" : "is"} in ${list(condition.values.map(languageName)) || "…"}`;
    case "device":
      return `They're ${not ? "not " : ""}on ${list(condition.values.map((device) => deviceWords[device])) || "…"}`;
    case "country":
      return `They're ${not ? "not " : ""}in ${list(condition.values.map(countryName)) || "…"}`;
    case "source":
      return `They ${not ? "didn't come" : "came"} from ${list(condition.values.map((source) => overlaySourceLabels[source])) || "…"}`;
    case "referrer":
      return `The referrer ${not ? "doesn't contain" : "contains"} ${condition.value ? quote(condition.value) : "…"}`;
    case "utm":
      return `The UTM ${condition.key} ${
        condition.op === "is"
          ? not
            ? "isn't"
            : "is"
          : not
            ? "doesn't contain"
            : "contains"
      } ${condition.value ? quote(condition.value) : "…"}`;
    case "query":
      return condition.op === "present"
        ? `The address ${not ? "doesn't have" : "has"} ?${condition.key || "…"}`
        : `?${condition.key || "…"} ${not ? "isn't" : "is"} ${condition.value ? quote(condition.value) : "…"}`;
    case "visitor":
      return `They're ${not ? "not " : ""}${condition.value === "new" ? "new" : "returning"}`;
    case "visits":
      if (!not)
        return `It's their ${overlayOrdinal(condition.min)} visit or later`;
      return condition.min === 2
        ? "It's their first visit"
        : `It's one of their first ${plural(condition.min - 1, "visit")}`;
    case "pages":
      return not
        ? `They've seen fewer than ${plural(condition.min, "page")} this visit`
        : `They've seen ${plural(condition.min, "page")} or more this visit`;
    case "time":
      return not
        ? `They've been on the site under ${plural(condition.min, "second")}`
        : `They've been on the site ${plural(condition.min, "second")} or more`;
    case "signedIn":
      return not ? "They aren't signed in" : "They're signed in";
    case "plan":
      return `Their plan ${not ? "isn't" : "is"} ${list(condition.values.map(planName)) || "…"}`;
    case "trial":
      return not ? "They aren't on a trial" : "They're on a trial";
    case "cart":
      if (not)
        return condition.min === 1
          ? "Their cart is empty"
          : `They have fewer than ${plural(condition.min, "item")} in their cart`;
      return condition.min === 1
        ? "They have something in their cart"
        : `They have ${plural(condition.min, "item")} or more in their cart`;
    case "ordered":
      return not
        ? "They haven't ordered from the store"
        : "They've ordered from the store";
    case "soldOut":
      return not
        ? "The page's product isn't sold out"
        : "The page's product is sold out";
    case "freeDelivery":
      return not
        ? "Free delivery doesn't reach them"
        : "Free delivery reaches them";
    case "form": {
      const name = names.forms?.[condition.formId];
      const form = name ? quote(name) : "a form";
      const window = overlayFormWindow(condition);
      const days = plural(window.days, "day");
      if (window.when === "before")
        return not
          ? `They haven't sent ${form}, or did in the last ${days}`
          : `They sent ${form} more than ${days} ago`;
      const within = window.when === "within" ? ` in the last ${days}` : "";
      return `They ${not ? "haven't" : "have"} sent ${form}${within}`;
    }
    case "overlay": {
      const name = names.overlays?.[condition.overlayId];
      return `They ${not ? "haven't" : "have"} ${deedWords[condition.did][0]} ${name ? quote(name) : "another overlay"}`;
    }
    case "variant": {
      const name = names.experiments?.[condition.experimentId];
      return `They're ${not ? "not " : ""}in variant ${condition.key.toUpperCase()} of ${name ? quote(name) : "a test"}`;
    }
    case "dates": {
      const { from, to } = condition;
      const span =
        from && to
          ? from === to
            ? `on ${overlayDateLabel(from)}`
            : `from ${overlayDateLabel(from)} to ${overlayDateLabel(to)}`
          : from
            ? `from ${overlayDateLabel(from)}`
            : `until ${overlayDateLabel(to ?? "")}`;
      return `${not ? "Not " : "It's "}${span}`;
    }
    case "days":
      return `It's ${not ? "not " : ""}${list(condition.values.map((day) => overlayWeekdayLabels[day]))}`;
    case "hours":
      return `It's ${not ? "not " : ""}between ${clockLabel(condition.from)} and ${clockLabel(condition.to)}`;
    case "share":
      return not
        ? `They're outside a ${condition.percent}% share of visitors`
        : `They're in a ${condition.percent}% share of visitors`;
    case "consent":
      return not ? "They haven't accepted cookies" : "They've accepted cookies";
  }
  return "";
}

/** "The page is /pricing and they came from search", for the Overlay tab. */
export function overlayWhoSummary(
  settings: OverlaySettings,
  names: OverlayNames = {},
) {
  const { audience } = overlayUpgradeSettings(settings);
  const word = audience.match === "all" ? "and" : "or";
  const sentences = audience.conditions.map((item, index) => {
    const text =
      item.type === "group"
        ? `${item.match === "all" ? "all" : "any"} of ${plural(item.conditions.length, "condition")}`
        : overlayConditionSentence(item, names);
    return index === 0 ? text : lowerFirst(text);
  });
  let who = !sentences.length
    ? "Everyone, on every page"
    : sentences.length > 3
      ? `${sentences.slice(0, 2).join(`, ${word} `)}, ${word} ${sentences.length - 2} more`
      : list(sentences, word);
  if (settings.phone === "hidden") who += ", not on phones";
  return who;
}

/* Deciding ------------------------------------------------------------- */

type Checked = { ok: OverlayTruth; why: string };

function check(
  condition: OverlayCondition,
  facts: OverlayFacts,
  context: OverlayVerdictContext,
): Checked {
  const names = context.names ?? {};
  const turn = (match: OverlayTruth, why: string): Checked => ({
    ok: overlayTurn(condition.not, match),
    why,
  });
  switch (condition.type) {
    case "page":
      return turn(
        overlayPageMatches(condition, facts.path),
        `This page is ${facts.path}.`,
      );
    case "language":
      return turn(
        facts.language !== null && condition.values.includes(facts.language),
        facts.language
          ? `This page is in ${languageName(facts.language)}.`
          : "This page has no language set.",
      );
    case "device":
      return turn(
        condition.values.includes(facts.device),
        `They're on ${deviceWords[facts.device]}.`,
      );
    case "country":
      if (facts.country === undefined)
        return {
          ok: null,
          why: "The server knows their country; the page asks only when a rule needs it.",
        };
      if (facts.country === null)
        return {
          ok: false,
          why:
            facts.countryHeader === false
              ? "The site reads no country header (Site settings → Countries), so no visitor's country is known and this never matches."
              : facts.countryHeader
                ? "The site's country header didn't come with this visit, so their country isn't known and this doesn't match."
                : "Their country isn't known, so this doesn't match.",
        };
      return turn(
        (condition.values as readonly string[]).includes(facts.country),
        `They're in ${countryName(facts.country)}.`,
      );
    case "source": {
      const source = facts.source ?? overlaySourceOf(facts.referrer, facts.utm);
      return turn(
        condition.values.includes(source),
        `They came from ${overlaySourceLabels[source]}${facts.referrer && !facts.source ? ` (${facts.referrer})` : ""}.`,
      );
    }
    case "referrer": {
      // Part of the referring site's address: "google" matches google.com
      // and google.co.uk.
      const want = condition.value
        .trim()
        .toLowerCase()
        .replace(/^www\./, "");
      const host = facts.referrer?.toLowerCase().replace(/^www\./, "") ?? null;
      return turn(
        host !== null && want !== "" && host.includes(want),
        host ? `The referrer is ${host}.` : "There's no referrer.",
      );
    }
    case "utm": {
      const value = facts.utm[condition.key];
      const want = condition.value.toLowerCase();
      return turn(
        value !== undefined &&
          (condition.op === "is"
            ? value.toLowerCase() === want
            : value.toLowerCase().includes(want)),
        value === undefined
          ? `There's no UTM ${condition.key}.`
          : `The UTM ${condition.key} is ${quote(value)}.`,
      );
    }
    case "query": {
      const value = facts.query[condition.key];
      return turn(
        value !== undefined &&
          (condition.op === "present" || value === condition.value),
        value === undefined
          ? `The address has no ?${condition.key}.`
          : `?${condition.key} is ${quote(value)}.`,
      );
    }
    case "visitor":
      return turn(
        condition.value === "new" ? facts.visit <= 1 : facts.visit > 1,
        facts.visit <= 1
          ? "It's their first visit."
          : `It's their ${overlayOrdinal(facts.visit)} visit.`,
      );
    case "visits":
      return turn(
        facts.visit >= condition.min,
        `It's their ${overlayOrdinal(facts.visit)} visit.`,
      );
    case "pages":
      return turn(
        facts.pagesThisVisit >= condition.min,
        `This is page ${facts.pagesThisVisit} of the visit.`,
      );
    case "time":
      return turn(
        facts.secondsOnSite >= condition.min,
        `They've been on the site ${plural(Math.floor(facts.secondsOnSite), "second")}.`,
      );
    case "signedIn":
      if (facts.signedIn === undefined)
        return {
          ok: null,
          why: "The server knows whether they're signed in; the page asks only when a rule needs it.",
        };
      return turn(
        facts.signedIn,
        facts.signedIn ? "They're signed in." : "They aren't signed in.",
      );
    case "plan":
      if (facts.plan === undefined)
        return {
          ok: null,
          why: "The server knows their plan; the page asks only when a rule needs it.",
        };
      return turn(
        facts.plan !== null && condition.values.includes(facts.plan),
        facts.plan
          ? `Their plan is ${planName(facts.plan)}.`
          : "They have no plan (not signed in, or no organisation).",
      );
    case "trial":
      if (facts.trial === undefined)
        return {
          ok: null,
          why: "The server knows whether they're on a trial; the page asks only when a rule needs it.",
        };
      return turn(
        facts.trial,
        facts.trial ? "They're on a trial." : "They aren't on a trial.",
      );
    case "cart": {
      const items = facts.cartCount ?? 0;
      return turn(
        items >= condition.min,
        items
          ? `They have ${plural(items, "item")} in their cart.`
          : "Their cart is empty.",
      );
    }
    case "ordered":
      if (facts.ordered === undefined)
        return {
          ok: null,
          why: "The server knows whether they've ordered; the page asks only when a rule needs it.",
        };
      return turn(
        facts.ordered,
        facts.ordered
          ? "They've ordered from the store."
          : "They haven't ordered from the store.",
      );
    case "soldOut":
      if (facts.soldOut === undefined)
        return {
          ok: null,
          why: "The page loads its product's stock only when a rule needs it.",
        };
      return turn(
        facts.soldOut === true,
        facts.soldOut === true
          ? "This product is sold out."
          : facts.soldOut === false
            ? "This product is in stock."
            : "This isn't a product page.",
      );
    case "freeDelivery":
      if (facts.freeDelivery === undefined)
        return {
          ok: null,
          why: "The server knows where they are and the store's delivery; the page asks only when a rule needs it.",
        };
      return turn(
        facts.freeDelivery !== null,
        facts.freeDelivery
          ? `Orders over ${formatPrice(facts.freeDelivery.amount, facts.freeDelivery.currency)} ship free to them.`
          : "No delivery rate ships free to them.",
      );
    case "form": {
      const sent = facts.formsSent.includes(condition.formId);
      const window = overlayFormWindow(condition);
      if (!sent || window.when === "ever")
        return turn(sent, sent ? "They've sent it." : "They haven't sent it.");
      const age = overlayFormSentAge(facts, condition.formId);
      const recent = age < window.days * dayMs;
      return turn(
        window.when === "within" ? recent : !recent,
        `They sent it ${ago(age)}.`,
      );
    }
    case "overlay": {
      const did = facts.overlays[condition.overlayId]?.[condition.did] ?? false;
      const words = deedWords[condition.did][1];
      return turn(
        did,
        did ? `They've ${words} it.` : `They haven't ${words} it.`,
      );
    }
    case "variant": {
      const key = facts.variants[condition.experimentId];
      return turn(
        key === condition.key,
        key
          ? `They're in variant ${key.toUpperCase()}.`
          : `They aren't in ${names.experiments?.[condition.experimentId] ? quote(names.experiments[condition.experimentId] ?? "") : "this test"}.`,
      );
    }
    case "dates": {
      const { date } = overlayClock(facts.now, context.site.timeZone);
      const after = !condition.from || date >= condition.from;
      const before = !condition.to || date <= condition.to;
      return turn(
        after && before,
        `It's ${overlayDateLabel(date)} in ${context.site.timeZone}.`,
      );
    }
    case "days": {
      const { weekday } = overlayClock(facts.now, context.site.timeZone);
      return turn(
        condition.values.includes(weekday),
        `It's ${overlayWeekdayLabels[weekday]} in ${context.site.timeZone}.`,
      );
    }
    case "hours": {
      const { hour, minute } = overlayClock(facts.now, context.site.timeZone);
      const { from, to } = condition;
      const inside =
        from < to ? hour >= from && hour < to : hour >= from || hour < to % 24;
      return turn(
        inside,
        `It's ${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")} in ${context.site.timeZone}.`,
      );
    }
    case "share": {
      const number = overlayShareNumber(facts.seed, context.overlayId);
      return turn(
        number < condition.percent,
        `This browser's number is ${number} of 100.`,
      );
    }
    case "consent":
      return turn(
        facts.consent,
        facts.consent
          ? "They've accepted cookies."
          : "They haven't accepted cookies.",
      );
  }
}

const serverFactOf: Partial<Record<OverlayConditionType, OverlayServerFact>> = {
  country: "country",
  signedIn: "signedIn",
  plan: "plan",
  trial: "trial",
  ordered: "ordered",
  freeDelivery: "freeDelivery",
};
const serverFactWords: Record<OverlayServerFact, string> = {
  country: "their country",
  signedIn: "whether they're signed in",
  plan: "their plan",
  trial: "whether they're on a trial",
  ordered: "whether they've ordered",
  freeDelivery: "whether free delivery reaches them",
};

function oftenReasons(
  settings: OverlaySettings,
  facts: OverlayFacts,
): OverlayReason[] {
  const { frequency } = settings;
  const { history, now } = facts;
  const reasons: OverlayReason[] = [];
  const add = (ok: boolean, rule: string, why: string) =>
    reasons.push({ part: "often", ok, rule, why, depth: 0 });
  if (frequency.stopWhen !== "never")
    add(
      !(history.done || (frequency.stopWhen === "acted" && history.acted)),
      frequency.stopWhen === "acted"
        ? "Stops once they act on it"
        : "Stops once they send its form",
      history.done
        ? "They've sent its form."
        : history.acted
          ? "They've followed a link in it."
          : "They haven't acted on it yet.",
    );
  const due = overlayDue(frequency, history, now);
  add(
    due,
    frequency.cap === "days"
      ? `At most once every ${plural(frequency.days, "day")}`
      : overlayCapLabels[frequency.cap],
    history.at === null
      ? "It hasn't opened by itself in this browser yet."
      : history.thisVisit
        ? "It already opened by itself in this visit."
        : `It last opened by itself ${ago(now - history.at)}.`,
  );
  if (frequency.closes !== null)
    add(
      history.closes < frequency.closes,
      `Stops after ${plural(frequency.closes, "close")}`,
      `They've closed it ${history.closes === 1 ? "once" : `${history.closes} times`}.`,
    );
  if (frequency.closeWait !== null)
    add(
      history.closedAt === null ||
        now - history.closedAt >= frequency.closeWait * 86_400_000,
      `Waits ${plural(frequency.closeWait, "day")} after they close it`,
      history.closedAt === null
        ? "They haven't closed it."
        : `They closed it ${ago(now - history.closedAt)}.`,
    );
  return reasons;
}

function ago(ms: number) {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${plural(minutes, "minute")} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${plural(hours, "hour")} ago`;
  return `${plural(Math.floor(hours / 24), "day")} ago`;
}

/** A banner beside the page's one overlay: quiet time leaves it be. */
function bannerQuietReason(
  site: OverlayVerdictContext["site"],
): OverlayReason | null {
  if (site.quiet === "off") return null;
  return {
    part: "quiet",
    ok: true,
    rule: "Quiet time",
    why: "A banner sits at the page's edge, so it doesn't wait for quiet time or count towards it.",
    depth: 0,
  };
}

function quietReason(
  site: OverlayVerdictContext["site"],
  facts: OverlayFacts,
  overlayId: string,
): OverlayReason | null {
  if (site.quiet === "off") return null;
  // The last to open by itself may have been this one.
  const same = facts.quiet.lastId === overlayId;
  if (site.quiet === "visit")
    return {
      part: "quiet",
      ok: !facts.quiet.thisVisit,
      rule: "Quiet time: one overlay opens by itself per visit",
      why: facts.quiet.thisVisit
        ? same
          ? "It already opened by itself in this visit."
          : "Another overlay already opened by itself in this visit."
        : "No overlay has opened by itself in this visit yet.",
      depth: 0,
    };
  const gap = site.minutes * 60_000;
  const last = facts.quiet.lastAt;
  return {
    part: "quiet",
    ok: last === null || facts.now - last >= gap,
    rule: `Quiet time: one overlay opens by itself every ${plural(site.minutes, "minute")}`,
    why:
      last === null
        ? "No overlay has opened by itself yet."
        : same
          ? `It last opened by itself ${ago(facts.now - last)}.`
          : `The last one opened by itself ${ago(facts.now - last)}.`,
    depth: 0,
  };
}

/**
 * Whether an overlay would open by itself for these facts, and why, in
 * plain words. Its rule ("Who sees it"), phones, how often it shows in
 * this browser, and the site's quiet time all have to let it. "maybe"
 * means only the server's facts can decide: ask, then decide again.
 */
export function overlayVerdict(
  input: OverlaySettings,
  facts: OverlayFacts,
  context: OverlayVerdictContext,
): OverlayVerdict {
  const settings = overlayUpgradeSettings(input);
  const { audience } = settings;
  const names = context.names ?? {};
  const reasons: OverlayReason[] = [];
  const needs = new Set<OverlayServerFact>();

  const results = audience.conditions.map((item) => {
    if (item.type !== "group") {
      const checked = check(item, facts, context);
      if (checked.ok === null && serverFactOf[item.type])
        needs.add(serverFactOf[item.type] as OverlayServerFact);
      reasons.push({
        part: "rule",
        ok: checked.ok,
        rule: overlayConditionSentence(item, names),
        why: checked.why,
        depth: 0,
        ...(item.id ? { conditionId: item.id } : {}),
      });
      return checked.ok;
    }
    const header = reasons.length;
    const inner = item.conditions.map((condition) => {
      const checked = check(condition, facts, context);
      if (checked.ok === null && serverFactOf[condition.type])
        needs.add(serverFactOf[condition.type] as OverlayServerFact);
      reasons.push({
        part: "rule",
        ok: checked.ok,
        rule: overlayConditionSentence(condition, names),
        why: checked.why,
        depth: 1,
        ...(condition.id ? { conditionId: condition.id } : {}),
      });
      return checked.ok;
    });
    const ok = overlayCombine(item.match, inner);
    reasons.splice(header, 0, {
      part: "rule",
      ok,
      rule: `${item.match === "all" ? "All" : "Any"} of these`,
      why:
        ok === null
          ? "It depends on what the server knows."
          : ok
            ? item.match === "all"
              ? "All of them are true."
              : "At least one is true."
            : item.match === "all"
              ? "Not all of them are true."
              : "None of them is true.",
      depth: 0,
      ...(item.id ? { conditionId: item.id } : {}),
    });
    return ok;
  });
  const ruleOk = overlayCombine(audience.match, results);

  const phoneHidden = settings.phone === "hidden" && facts.device === "phone";
  if (phoneHidden)
    reasons.push({
      part: "phone",
      ok: false,
      rule: "Hidden on phones",
      why: "They're on a phone.",
      depth: 0,
    });
  if (!context.skipHistory) {
    reasons.push(...oftenReasons(settings, facts));
    const quiet = overlayInterrupts(settings.kind)
      ? quietReason(context.site, facts, context.overlayId)
      : bannerQuietReason(context.site);
    if (quiet) reasons.push(quiet);
  }
  const stops = reasons.filter(
    (reason) => reason.part !== "rule" && reason.ok === false,
  );

  const verdict: OverlayVerdict["verdict"] =
    ruleOk === false || stops.length ? "no" : ruleOk === null ? "maybe" : "yes";
  // Its rule lets it, and nothing but quiet time's minutes stops it.
  const last = facts.quiet.lastAt;
  const quietUntil =
    ruleOk === true &&
    context.site.quiet === "minutes" &&
    last !== null &&
    stops.length > 0 &&
    stops.every((reason) => reason.part === "quiet")
      ? last + context.site.minutes * 60_000
      : null;
  return {
    show: verdict === "yes",
    verdict,
    summary: summaryOf(verdict, audience.match, reasons, [...needs]),
    reasons,
    needs: verdict === "maybe" ? [...needs] : [],
    quietUntil,
  };
}

function summaryOf(
  verdict: OverlayVerdict["verdict"],
  match: "all" | "any",
  reasons: OverlayReason[],
  needs: OverlayServerFact[],
) {
  if (verdict === "yes")
    return reasons.some((reason) => reason.part === "rule")
      ? "Yes: everything in its rule is true here, so its triggers would open it."
      : "Yes: it's for everyone, so its triggers would open it.";
  if (verdict === "maybe")
    return `Maybe: it depends on ${list(
      needs.map((need) => serverFactWords[need]),
      "and",
    )}, which the server tells the page when it opens.`;
  const blocker = reasons.find(
    (reason) => reason.ok === false && reason.part !== "rule",
  );
  const failed = reasons.find(
    (reason) => reason.ok === false && reason.part === "rule" && !reason.depth,
  );
  if (match === "any" && !blocker)
    return "No: none of its rule's conditions is true here.";
  const first = failed && match === "all" ? failed : blocker;
  if (!first) return "No.";
  if (first.part === "rule")
    return `No: ${quote(first.rule)} isn't true here. ${first.why}`;
  return `No: ${lowerFirst(first.rule)}. ${first.why}`;
}

/* Priority ------------------------------------------------------------- */

/**
 * Overlays in priority order: those Admin → Overlays has put in order
 * first, then the rest, oldest first (`fallback` decides between them).
 */
export function overlayPriorityOrder<T extends { id: string }>(
  items: readonly T[],
  order: readonly string[],
  fallback: (a: T, b: T) => number = () => 0,
): T[] {
  const rank = new Map(order.map((id, index) => [id, index]));
  return [...items].sort((a, b) => {
    const ra = rank.get(a.id);
    const rb = rank.get(b.id);
    if (ra !== undefined && rb !== undefined) return ra - rb;
    if (ra !== undefined) return -1;
    if (rb !== undefined) return 1;
    return fallback(a, b);
  });
}

/**
 * Of the overlays whose triggers fired together, the one to open: the
 * highest priority (lowest number) that its verdict lets show.
 */
export function overlayPick<T extends { priority?: number }>(
  candidates: readonly T[],
  allowed: (candidate: T) => boolean,
): T | null {
  const sorted = [...candidates].sort(
    (a, b) => (a.priority ?? 999) - (b.priority ?? 999),
  );
  return sorted.find(allowed) ?? null;
}
