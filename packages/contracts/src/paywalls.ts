import { z } from "zod";
import {
  billingIntervalSchema,
  entitlementsFor,
  type Feature,
  featureIds,
  hasFeature,
  isEntitled,
  type PaidPlanId,
  type PlanId,
  paidPlanIdSchema,
  paidPlanIds,
  plans,
  resolvePlan,
} from "./billing.js";
import type { CourseClock } from "./course-release.js";
import { siteTimeLabel, zonedPickerMoment } from "./site-status.js";
import { moneySchema, productKinds, productStatuses } from "./store.js";

/*
 * Members-only content (PRD 94). One system in two halves:
 *
 * - the lock says who gets in. It goes on a page, a folder, a section of a
 *   page (the Locked block) or a component in code (`<Locked>`), and points
 *   at a paywall;
 * - the paywall is what a visitor without access sees: an overlay of the
 *   kind "paywall", designed in Admin → Overlays like any other.
 *
 * The server decides. Locked content is cut out of the tree before it's
 * serialised for anyone who doesn't pass (`lockContent`), so it never
 * reaches their HTML, the page API, search or the llms files.
 *
 * Kept free of pages.ts, which imports this file.
 */

/* Who gets in --------------------------------------------------------- */

/** How many products one "Bought a product" lock can name (part C). */
export const accessProductLimit = 20;

/**
 * A lock's rule: free with your email (part B: the visitor joins the
 * audience's list), any account (free included), any paid plan, one of
 * these plans, a plan with this feature (so a plan that gains it later
 * opens it too), or bought one of these store products (part C: a paid
 * order line of theirs, a bundle's included; "Unlock this page" is a page
 * product the page names). Written the same in the editor, the API and
 * code: `{ plans: ["team"] }`, `{ products: ["…"] }`.
 */
export const accessRuleSchema = z.union([
  z.strictObject({ email: z.literal(true) }),
  z.strictObject({ signedIn: z.literal(true) }),
  z.strictObject({ paid: z.literal(true) }),
  z.strictObject({
    plans: z
      .array(paidPlanIdSchema)
      .min(1, "Choose at least one plan")
      .max(paidPlanIds.length),
  }),
  z.strictObject({ feature: z.enum(featureIds) }),
  z.strictObject({
    products: z
      .array(z.string().min(1).max(200))
      .min(1, "Choose at least one product")
      .max(accessProductLimit, `Choose ${accessProductLimit} products at most`)
      .refine(
        (ids) => new Set(ids).size === ids.length,
        "Choose each product once",
      ),
  }),
]);
export type AccessRule = z.infer<typeof accessRuleSchema>;
export type AccessRuleKind =
  | "email"
  | "signedIn"
  | "paid"
  | "plans"
  | "feature"
  | "products";
export const accessRuleKinds = [
  "email",
  "signedIn",
  "paid",
  "plans",
  "feature",
  "products",
] as const satisfies readonly AccessRuleKind[];
export const accessRuleKindLabels: Record<AccessRuleKind, string> = {
  email: "Free with your email",
  signedIn: "Signed in",
  paid: "Any paid plan",
  plans: "These plans",
  feature: "This feature",
  products: "Bought a product",
};
export function accessRuleKind(rule: AccessRule): AccessRuleKind {
  if ("email" in rule) return "email";
  if ("signedIn" in rule) return "signedIn";
  if ("paid" in rule) return "paid";
  if ("plans" in rule) return "plans";
  if ("products" in rule) return "products";
  return "feature";
}
/** A rule of this kind with the plans or feature it last had, or the first. */
export function accessRuleOf(
  kind: AccessRuleKind,
  previous?: AccessRule | null,
): AccessRule {
  if (kind === "email") return { email: true };
  if (kind === "signedIn") return { signedIn: true };
  if (kind === "paid") return { paid: true };
  if (kind === "plans")
    return previous && "plans" in previous
      ? previous
      : { plans: [paidPlanIds[0]] };
  if (kind === "products")
    // An empty list until one's picked: saving asks for one.
    return previous && "products" in previous
      ? previous
      : ({ products: [] } as unknown as AccessRule);
  return previous && "feature" in previous
    ? previous
    : { feature: featureIds[0] };
}
/** A stored rule, or null when it's missing or broken (a broken lock locks). */
export function readAccessRule(value: unknown): AccessRule | null {
  const parsed = accessRuleSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
/**
 * What a lock this build can't read asks for. Saves are checked, so only a
 * newer build's rule gets here; it stays locked to paid members.
 */
const unreadable: AccessRule = { paid: true };

export const featureLabels: Record<Feature, string> = {
  apiAccess: "API access",
  prioritySupport: "Priority support",
  auditLog: "Audit log",
};

/** How many levels the community has (PRD 102, part C), like Skool's nine. */
export const communityLevelCount = 9;
/**
 * A level a community space or a course unlocks at (PRD 102, part C).
 * Level 1 is everyone, so a rule starts at 2.
 */
export const unlockLevelSchema = z
  .number()
  .int()
  .min(2, "Level 1 is everyone: choose 2 or more")
  .max(communityLevelCount, `There are ${communityLevelCount} levels`);
/** The levels a rule can unlock at, for pickers: 2 to 9. */
export const unlockLevels = Array.from(
  { length: communityLevelCount - 1 },
  (_, i) => i + 2,
);

/**
 * Who's looking: signed in or not, the plans of every organisation they
 * belong to (Free for one without a live subscription), and whether they
 * open the admin panel (admins always pass).
 */
export type AccessViewer = {
  signedIn: boolean;
  plans: readonly PlanId[];
  staff: boolean;
  /**
   * The courses this person's own grants open (PRD 99): an admin enrolled
   * them, or they joined the list for a free-with-email course.
   */
  courses?: readonly string[];
  /**
   * When this person's clock started in each course they're enrolled in
   * (PRD 99, part B1), by course id: timed lessons open from it.
   */
  courseClocks?: Readonly<Record<string, CourseClock>>;
  /**
   * The store products they own (part C): a line of a paid order of theirs
   * (a bundle's items included) that wasn't refunded or taken back. Read
   * on the server (`createViewers`), never in the browser.
   */
  products?: readonly string[];
  /**
   * Whether "Free with your email" opens for them (part B): they gave their
   * email in this browser session, or a confirmed subscriber backs this
   * browser (signed out) or their verified address (signed in). Decided on
   * the server (`createViewers`), never in the browser.
   */
  subscriber?: boolean;
  /**
   * Their community level (PRD 102, part C), 1 to 9, from the points others
   * gave them; for spaces and courses that unlock at a level. Worked out on
   * the server, never in the browser. Absent is level 1.
   */
  level?: number;
};
export const everyoneViewer: AccessViewer = {
  signedIn: false,
  plans: [],
  staff: false,
};

/**
 * An organisation's plan from its subscriptions: the live one's (active,
 * trialing, or past due while Stripe retries, as billing reads it), else
 * Free. Canceled and unpaid ones grant nothing.
 */
export function planOfSubscriptions(
  rows: readonly { plan: string | null; status: string }[],
): PlanId {
  return resolvePlan(rows.find((row) => isEntitled(row.status)) ?? null);
}

/**
 * The plans that pass a rule, cheapest first ("free" for any account).
 * None sells "Free with your email": the email does (paid members pass it
 * all the same). None opens "Bought a product" either: buying it does.
 */
export function plansFor(rule: AccessRule): PlanId[] {
  if ("email" in rule || "products" in rule) return [];
  if ("signedIn" in rule) return ["free"];
  if ("paid" in rule) return [...paidPlanIds];
  if ("plans" in rule)
    return paidPlanIds.filter((plan) => rule.plans.includes(plan));
  return paidPlanIds.filter((plan) =>
    hasFeature(entitlementsFor(plan), rule.feature),
  );
}

/** Whether this viewer may see what the rule locks; no rule is everyone. */
export function passes(
  rule: AccessRule | null | undefined,
  viewer: AccessViewer,
): boolean {
  if (!rule || viewer.staff) return true;
  // A paying member never has to give their email to read a free page.
  if ("email" in rule)
    return (
      viewer.subscriber === true ||
      (viewer.signedIn && viewer.plans.some((plan) => plan !== "free"))
    );
  if (!viewer.signedIn) return false;
  if ("signedIn" in rule) return true;
  // Bought it (part C): a purchase opens it, whatever their plan.
  if ("products" in rule)
    return rule.products.some((id) => viewer.products?.includes(id) === true);
  if ("paid" in rule) return viewer.plans.some((plan) => plan !== "free");
  const opens = plansFor(rule);
  return viewer.plans.some((plan) => opens.includes(plan));
}

const names = (ids: readonly PlanId[]) => {
  const list = ids.map((id) => plans[id].name);
  return list.length <= 1
    ? (list[0] ?? "")
    : `${list.slice(0, -1).join(", ")} or ${list.at(-1)}`;
};

/**
 * The plan a rule asks for, in words, for `{plan}`: "Pro or Team". An email
 * lock's reads in a sentence too ("Upgrade to a free subscription"), though
 * the Access dialog warns when one picks a paywall that names a plan.
 */
export function rulePlanWords(rule: AccessRule): string {
  if ("email" in rule) return "a free subscription";
  if ("products" in rule) return "a one-off purchase";
  if ("signedIn" in rule) return "a free account";
  if ("paid" in rule) return "any paid plan";
  return names(plansFor(rule)) || "a paid plan";
}

/** The rule as a sentence, for the editor and the Why block. */
export function ruleSentence(rule: AccessRule | null | undefined): string {
  if (!rule) return "Everyone can read it.";
  if ("email" in rule)
    return "Free with your email: visitors join your list to read on.";
  if ("signedIn" in rule) return "Free with an account.";
  if ("products" in rule)
    return rule.products.length === 1
      ? "For people who bought the product."
      : `For people who bought any of ${rule.products.length} products.`;
  if ("paid" in rule) return "For members on any paid plan.";
  if ("plans" in rule) return `For members on ${names(plansFor(rule))}.`;
  const opens = plansFor(rule);
  return opens.length
    ? `For plans with ${featureLabels[rule.feature]}: ${names(opens)}.`
    : `For plans with ${featureLabels[rule.feature]}. No plan has it yet.`;
}

/** What the Why block says to a visitor without access. */
export function whyLockedText(rule: AccessRule | null | undefined): string {
  if (!rule) return "";
  if ("email" in rule)
    return "This is free to read. Leave your email to keep reading.";
  if ("signedIn" in rule)
    return "This is free to read with an account. Sign up in a few seconds, or sign in.";
  if ("products" in rule)
    return "This opens when you buy it. Pay once and it's yours to read, on your account.";
  if ("paid" in rule)
    return "This is for members on any of our paid plans. Choose one to read on.";
  const opens = plansFor(rule);
  if (!opens.length) return "This is for members.";
  return `This is included with ${names(opens)}. ${opens.length > 1 ? "Choose a plan" : `Upgrade to ${names(opens)}`} to read on.`;
}

/* Viewing as ------------------------------------------------------------ */

/**
 * Who the editor (and an admin on the live site) looks as: everyone, any
 * account, one plan, or someone with access. Seeing both states is how a
 * paywall is designed; nothing is saved.
 */
export const viewingAsValues = [
  "access",
  "everyone",
  "subscriber",
  "signedIn",
  ...paidPlanIds,
] as const;
export type ViewingAs = (typeof viewingAsValues)[number];
export const viewingAsSchema = z.enum(viewingAsValues);
export const viewingAsLabels: Record<ViewingAs, string> = {
  access: "Has access",
  everyone: "Everyone",
  subscriber: "Gave their email",
  signedIn: "Signed in (Free)",
  pro: plans.pro.name,
  team: plans.team.name,
};
export function viewerFor(viewing: ViewingAs): AccessViewer {
  if (viewing === "access") return { signedIn: true, plans: [], staff: true };
  if (viewing === "everyone") return everyoneViewer;
  if (viewing === "subscriber") return { ...everyoneViewer, subscriber: true };
  if (viewing === "signedIn")
    return { signedIn: true, plans: ["free"], staff: false };
  return { signedIn: true, plans: [viewing as PaidPlanId], staff: false };
}

/* Where locks go -------------------------------------------------------- */

export const pageAccessLimits = {
  /** Sections a locked page shows before its paywall. */
  visible: { min: 0, max: 20 },
} as const;

/**
 * When an early-access lock lifts (part B): an instant with its offset,
 * read on the server's clock. Until then the lock applies; from then on
 * whatever it locked is open to everyone, with no publish or deploy.
 */
export const opensAtSchema = z.iso
  .datetime({ offset: true, message: "Choose a date and time" })
  .nullable();

/**
 * A page's or a folder's access (PRD 94). `rule` null is Everyone: a page
 * set so stays open inside a locked folder. `paywall` is the paywall's id,
 * null for the site's default. `visible` is how many of the page's first
 * sections show above the paywall: none, the first, or the first few.
 * Part B's lead-ins: `meter` lets visitors without access read it with one
 * of their free reads a month (the site's meter, `meterSettingsSchema`),
 * and `opensAt` makes it early access: members first, everyone from then.
 */
export const pageAccessSchema = z.strictObject({
  rule: accessRuleSchema.nullable(),
  paywall: z.string().min(1).max(200).nullable().default(null),
  visible: z
    .number()
    .int("Use a whole number of sections")
    .min(pageAccessLimits.visible.min, "Choose 0 to 20 sections")
    .max(pageAccessLimits.visible.max, "Choose 0 to 20 sections")
    .default(1),
  meter: z.boolean().optional(),
  opensAt: opensAtSchema.optional(),
});
export type PageAccessSetting = z.infer<typeof pageAccessSchema>;
export type PageAccessInput = z.input<typeof pageAccessSchema>;

/** A stored setting, or null when there's none (or it's unreadable). */
export function readPageAccess(value: unknown): PageAccessSetting | null {
  if (value === null || value === undefined) return null;
  const parsed = pageAccessSchema.safeParse(value);
  if (parsed.success) return parsed.data;
  // A setting this build can't read still locks.
  return { rule: unreadable, paywall: null, visible: 0 };
}

/** Sets a page's access, or with null makes it follow its folder again. */
export const pageAccessInputSchema = z.strictObject({
  access: pageAccessSchema.nullable(),
});
/** Sets a folder's access, or removes it with null. */
export const folderAccessInputSchema = z.strictObject({
  folder: z
    .string()
    .min(1)
    .max(200)
    .regex(
      /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/,
      "Choose a folder",
    ),
  access: pageAccessSchema.nullable(),
});

/** The folders that set access, by folder ("blog", "guides/pro"). */
export type FolderAccess = ReadonlyMap<string, PageAccessSetting>;

/** Where a page's access comes from: its own, a folder's, or none. */
export type EffectiveAccess = PageAccessSetting & {
  from: { scope: "page" } | { scope: "folder"; folder: string };
};

/**
 * Whether an early-access lock has lifted: its date has come, on the
 * server's clock. A lock without one never lifts on its own.
 */
export function lockLifted(
  opensAt: string | null | undefined,
  now: Date = new Date(),
) {
  if (!opensAt) return false;
  const at = Date.parse(opensAt);
  return !Number.isNaN(at) && at <= now.getTime();
}

/**
 * A page's access: its own setting, else the deepest folder over it that
 * sets one (PRD 80's folder rule, so a folder's own page follows it too),
 * else none (null: open). A page or folder set to Everyone is open, and
 * null is returned for it too, as for an early-access lock whose date has
 * come (`now`, the server's clock). `over` is `foldersOver(slug)` from
 * pages.ts, which imports this file.
 */
export function effectiveAccess(
  page: { access: unknown; over: readonly string[] },
  folders: FolderAccess,
  now: Date = new Date(),
): EffectiveAccess | null {
  const own = readPageAccess(page.access);
  if (own)
    return own.rule && !lockLifted(own.opensAt, now)
      ? { ...own, from: { scope: "page" } }
      : null;
  const { over } = page;
  for (let at = over.length - 1; at >= 0; at--) {
    const folder = over[at] as string;
    const setting = folders.get(folder);
    if (setting)
      return setting.rule && !lockLifted(setting.opensAt, now)
        ? { ...setting, from: { scope: "folder", folder } }
        : null;
  }
  return null;
}

/* Paywalls -------------------------------------------------------------- */

/**
 * How a paywall shows: in place of the locked content, in the page's flow
 * (with an optional fade over what's above), or over the page as a modal
 * that can't be dismissed, the visible part faded behind it.
 */
export const paywallDisplays = ["inline", "page"] as const;
export type PaywallDisplay = (typeof paywallDisplays)[number];
export const paywallDisplayLabels: Record<PaywallDisplay, string> = {
  inline: "In place",
  page: "Over the page",
};

/** The blocks only a paywall offers, and the Locked block pages use. */
export const paywallBlockNames = [
  "PaywallPlans",
  "PaywallSignIn",
  "PaywallWhy",
] as const;
export const lockedBlockName = "Locked";
export const lockBlockNames = [lockedBlockName, ...paywallBlockNames] as const;

/** What a Locked block shows a visitor without access: the paywall, or nothing. */
export const lockedOtherwise = ["paywall", "hide"] as const;
export type LockedOtherwise = (typeof lockedOtherwise)[number];

/** The id of the node that stands in for a locked page's hidden sections. */
export const lockedPageNode = "locked-page";

/**
 * Text a paywall can use: `{page title}` and `{plan}` (the plan or plans
 * that open the lock, in words).
 */
export function paywallWords(
  value: string,
  facts: { pageTitle: string; plan: string },
) {
  return value
    .replaceAll("{page title}", facts.pageTitle)
    .replaceAll("{plan}", facts.plan);
}

/* Cutting locked content out ------------------------------------------ */

type Node = {
  type: { resolvedName: string };
  isCanvas?: boolean;
  props: Record<string, unknown>;
  displayName?: string;
  custom?: Record<string, unknown>;
  hidden?: boolean;
  nodes: string[];
  linkedNodes?: Record<string, string>;
  parent?: string | null;
};
type Tree = Record<string, Node>;

/** A lock the visitor didn't pass, as it was left in the tree. */
export type SealedLock = {
  /** The Locked node, or `lockedPageNode` for the page's own lock. */
  node: string;
  rule: AccessRule;
  /** The paywall it asked for; null for the site's default. */
  paywall: string | null;
  page: boolean;
  /** A course lesson's lock (PRD 99): the course shows its own offer. */
  course?: string;
  /** When it opens to everyone, for an early-access lock (part B). */
  opensAt?: string | null;
  /** The page's lock lets visitors use a free read on it (part B). */
  meter?: boolean;
};

/**
 * A page's lock as sealing reads it: its setting, and for a course's
 * lesson the course and who it opens for (its plans, its grants), in place
 * of the rule alone.
 */
export type PageLock = Pick<
  PageAccessSetting,
  "rule" | "paywall" | "visible" | "opensAt" | "meter"
> & {
  course?: string;
  opens?: (viewer: AccessViewer) => boolean;
};

const isLockedNode = (node: Node | undefined) =>
  node?.type?.resolvedName === lockedBlockName;

/** Whether a tree has a Locked block anywhere. */
export function hasLockedBlocks(content: unknown): boolean {
  if (!content || typeof content !== "object") return false;
  return Object.values(content as Tree).some(isLockedNode);
}

/**
 * Whether the page's own lock or a Locked block in these trees is "Free
 * with your email" (part B): only then is the visitor's address looked up.
 */
export function asksForEmail(
  lock: { rule?: AccessRule | null } | null | undefined,
  contents: readonly unknown[],
): boolean {
  if (lock?.rule && "email" in lock.rule) return true;
  return contents.some(
    (content) =>
      !!content &&
      typeof content === "object" &&
      Object.values(content as Tree).some(
        (node) =>
          isLockedNode(node) && "email" in lockedProps(node?.props ?? {}).rule,
      ),
  );
}

/**
 * An overlay (a paywall too) goes to every visitor as it is, so it can't
 * hold members-only blocks: nothing would cut them out.
 */
export const overlayLockedMessage =
  "An overlay can't hold a Locked block. Lock the page it shows on instead";

/** How many Locked blocks a tree has. */
export function lockedBlockCount(content: unknown): number {
  if (!content || typeof content !== "object") return 0;
  return Object.values(content as Tree).filter(isLockedNode).length;
}

/**
 * The store products the Locked blocks anywhere in this value name (part
 * C): a tree, a published page holding one, or a component's data with
 * its variants. Walks every object, so it needn't know the shape.
 */
export function lockedBlockProducts(value: unknown): string[] {
  const found = new Set<string>();
  const walk = (each: unknown) => {
    if (!each || typeof each !== "object") return;
    if (Array.isArray(each)) {
      for (const item of each) walk(item);
      return;
    }
    const node = each as Partial<Node>;
    if (isLockedNode(node as Node)) {
      const rule = readAccessRule(node.props?.rule);
      if (rule && "products" in rule)
        for (const id of rule.products) found.add(id);
    }
    for (const child of Object.values(each)) walk(child);
  };
  walk(value);
  return [...found];
}

/**
 * Only the nodes reachable from ROOT, through `nodes` and `linkedNodes`:
 * after locks cut a tree, nothing whose place was inside what went (an
 * orphan that named a dropped node as its parent) is left to serialise.
 */
function reachable(tree: Tree): Tree {
  if (!tree.ROOT) return tree;
  const out: Tree = {};
  const walk = (id: string) => {
    const node = tree[id];
    if (!node || out[id]) return;
    out[id] = node;
    for (const child of [
      ...(node.nodes ?? []),
      ...Object.values(node.linkedNodes ?? {}),
    ])
      walk(child);
  };
  walk("ROOT");
  return out;
}

const lockedProps = (props: Record<string, unknown>) => ({
  rule: readAccessRule(props.rule) ?? unreadable,
  paywall:
    typeof props.paywall === "string" && props.paywall ? props.paywall : null,
  otherwise: props.otherwise === "hide" ? "hide" : "paywall",
  opensAt: opensAtSchema.safeParse(props.opensAt ?? null).data ?? null,
});

/**
 * The next moment a Locked block in these trees lifts (an early-access
 * one whose date is still to come), or null. Caches of what they show end
 * there, so the page opens on time.
 */
export function nextLockLift(
  contents: readonly unknown[],
  now: Date = new Date(),
): string | null {
  let next: number | null = null;
  for (const content of contents) {
    if (!content || typeof content !== "object") continue;
    for (const node of Object.values(content as Tree)) {
      if (!isLockedNode(node)) continue;
      const { opensAt } = lockedProps(node.props);
      const at = opensAt ? Date.parse(opensAt) : Number.NaN;
      if (at > now.getTime() && (next === null || at < next)) next = at;
    }
  }
  return next === null ? null : new Date(next).toISOString();
}

/**
 * The tree as this viewer may see it (PRD 94): every Locked block they
 * don't pass loses its children (and everything inside them), and keeps
 * only its settings and `sealed: true`, or goes altogether when it's set to
 * hide; a locked page they don't pass keeps its first `visible` sections
 * and gets a sealed Locked node after them. Nothing locked is left to
 * serialise, and only what's reachable from ROOT stays. A viewer who
 * passes gets the tree unchanged. `hidden` lists the blocks that went
 * because they hide, so "still locked" can count them too.
 */
export function lockContent<T extends Record<string, unknown>>(
  content: T,
  viewer: AccessViewer,
  page: PageLock | null = null,
  now: Date = new Date(),
): { content: T; sealed: SealedLock[]; hidden: string[] } {
  const tree = content as unknown as Tree;
  const sealed: SealedLock[] = [];
  const hidden: string[] = [];
  // An early-access lock whose date has come locks nothing (part B).
  const pageLocked =
    !!page?.rule &&
    !lockLifted(page.opensAt, now) &&
    !(page.opens ? page.opens(viewer) : passes(page.rule, viewer));
  const blocked = Object.entries(tree).filter(([, node]) => {
    if (!isLockedNode(node)) return false;
    const props = lockedProps(node.props);
    return !lockLifted(props.opensAt, now) && !passes(props.rule, viewer);
  });
  if (!pageLocked && blocked.length === 0) return { content, sealed, hidden };
  const out: Tree = { ...tree };
  const drop = (id: string) => {
    const node = out[id];
    if (!node) return;
    delete out[id];
    for (const child of [
      ...node.nodes,
      ...Object.values(node.linkedNodes ?? {}),
    ])
      drop(child);
  };
  const detach = (id: string) => {
    const parentId = out[id]?.parent;
    const parent = parentId ? out[parentId] : undefined;
    if (parent && parentId)
      out[parentId] = {
        ...parent,
        nodes: parent.nodes.filter((child) => child !== id),
      };
  };
  // The page's own lock first: what it hides goes, Locked blocks included.
  if (pageLocked && page?.rule && out.ROOT) {
    const root = out.ROOT;
    const kept = root.nodes.slice(0, page.visible);
    for (const id of root.nodes.slice(page.visible)) drop(id);
    out[lockedPageNode] = {
      type: { resolvedName: lockedBlockName },
      isCanvas: true,
      props: {
        rule: page.rule,
        paywall: page.paywall,
        otherwise: "paywall",
        sealed: true,
        page: true,
        ...(page.course ? { course: page.course } : {}),
        ...(page.opensAt ? { opensAt: page.opensAt } : {}),
        // Free reads apply: a copy sealed without asking the meter (the
        // shared render a crawler gets) is asked for again by a browser.
        ...(page.meter && !page.course ? { meter: true } : {}),
      },
      displayName: lockedBlockName,
      custom: {},
      hidden: false,
      nodes: [],
      linkedNodes: {},
      parent: "ROOT",
    };
    out.ROOT = { ...root, nodes: [...kept, lockedPageNode] };
    sealed.push({
      node: lockedPageNode,
      rule: page.rule,
      paywall: page.paywall,
      page: true,
      ...(page.course ? { course: page.course } : {}),
      opensAt: page.opensAt ?? null,
      ...(page.meter && !page.course ? { meter: true } : {}),
    });
  }
  for (const [id] of blocked) {
    const node = out[id];
    // Gone with the page's lock, or inside another sealed block.
    if (!node) continue;
    const props = lockedProps(node.props);
    for (const child of [
      ...node.nodes,
      ...Object.values(node.linkedNodes ?? {}),
    ])
      drop(child);
    if (props.otherwise === "hide") {
      detach(id);
      delete out[id];
      hidden.push(id);
      continue;
    }
    out[id] = {
      ...node,
      nodes: [],
      linkedNodes: {},
      props: { ...node.props, rule: props.rule, sealed: true },
    };
    sealed.push({
      node: id,
      rule: props.rule,
      paywall: props.paywall,
      page: false,
      opensAt: props.opensAt,
    });
  }
  // A sealed block may have sat inside one dropped later in the walk, and
  // a node may name a dropped one as its parent without being listed in it.
  const kept = reachable(out);
  return {
    content: kept as unknown as T,
    sealed: sealed.filter((lock) => kept[lock.node]),
    hidden,
  };
}

/* Events and results ----------------------------------------------------- */

/** What the visitor clicked on a paywall: a plan's button or Sign in. */
// "email": "Free with your email" sent (part B).
export const paywallClickTargets = ["plan", "signIn", "email"] as const;
export type PaywallClickTarget = (typeof paywallClickTargets)[number];

/** Where a lock comes from, sent with paywall_shown. */
export const paywallLockKinds = ["page", "folder", "block", "code"] as const;
export type PaywallLockKind = (typeof paywallLockKinds)[number];

/**
 * What a paywall's checkout carries in Stripe's metadata. `course` is the
 * id of the course whose page or lesson it started on (PRD 135), found by
 * the server from the path, so its revenue follows the course through a
 * new address or another language.
 */
export const paywallMetadataKeys = {
  paywall: "paywall",
  path: "paywallPath",
  device: "paywallDevice",
  source: "paywallSource",
  course: "paywallCourse",
} as const;

/** The address param a paywall's checkout comes back with. */
export const paywallReturnParam = "paywall";
/** The address param that resumes a paywall's checkout after sign-up. */
export const paywallResumeParam = "paywall-plan";
// Beside it, "year" when the visitor chose the yearly price (PRD 125).
export const paywallIntervalParam = "paywall-interval";
/**
 * On `/api/pages` and an answer (part B): `1` answers without asking the
 * meter, so a link's preload, or a page borrowing another's header and
 * footer, uses no free read. Only the visit itself asks.
 */
export const meterPreloadParam = "preload";

/** Starts a checkout from a paywall, for the signed-in visitor's organisation. */
export const paywallCheckoutInputSchema = z.strictObject({
  plan: paidPlanIdSchema,
  // Monthly or yearly (PRD 125); monthly when left out.
  interval: billingIntervalSchema.optional(),
  // The paywall's id, for attribution; left out (or null) for the plain
  // message a lock shows while no paywall is published, which is counted
  // as "default".
  paywall: z.string().min(1).max(200).nullish(),
  // The page it was on, which checkout comes back to.
  path: z
    .string()
    .max(300)
    .regex(/^\/(?!\/)[^\s\\]*$/, "Choose a page of the site"),
  device: z.enum(["desktop", "tablet", "phone"]).optional(),
  source: z.string().max(40).optional(),
  language: z.string().max(20).optional(),
});
export type PaywallCheckoutInput = z.infer<typeof paywallCheckoutInputSchema>;

/** Whether this visitor passes the page's locks now, for the unlock on return. */
export const pageAccessCheckSchema = z.object({
  // Nothing at the address (the page in its language, the header, the
  // footer) is still locked for them, or nothing was.
  open: z.boolean(),
  signedIn: z.boolean(),
  // The locks still closed for them, by node (`locked-page` for the page's
  // own), sealed or hidden: a page whose lock opened while another, for a
  // plan they didn't buy, stays closed opens all the same.
  closed: z.array(z.string()),
});
export type PageAccessCheck = z.infer<typeof pageAccessCheckSchema>;

/**
 * Which workspace a paywall's checkout bills (PRD 94): one the visitor
 * manages without an open subscription, their active one first. When
 * there's none, why: they manage none (`no-workspace`), or each one they
 * manage already has a subscription (`already-subscribed`, with the
 * billing page to change plans in).
 */
export const paywallPayerReasons = [
  "no-workspace",
  "already-subscribed",
] as const;
export type PaywallPayerReason = (typeof paywallPayerReasons)[number];
/** The error codes a paywall's checkout answers 409 with, by reason. */
export const paywallPayerCodes: Record<PaywallPayerReason, string> = {
  "no-workspace": "NO_WORKSPACE",
  "already-subscribed": "ALREADY_SUBSCRIBED",
};
export const paywallPayerSchema = z.object({
  workspace: z.object({ id: z.string(), name: z.string() }).nullable(),
  // How many workspaces they belong to, so "Billed to" shows only when it
  // could be another.
  workspaces: z.number().int().nonnegative(),
  reason: z.enum(paywallPayerReasons).nullable(),
  // The billing page of the workspace that already pays, for a reason of
  // already-subscribed.
  billing: z.string().nullable(),
});
export type PaywallPayer = z.infer<typeof paywallPayerSchema>;

/**
 * Asks whether the visitor passes a rule, for `<Locked>` in a coded page
 * (PRD 94), with the paywall to show when they don't: the one asked for
 * when it's published, else the site's default.
 */
export const lockCheckInputSchema = z.strictObject({
  rule: accessRuleSchema,
  paywall: z.string().min(1).max(200).nullable().default(null),
});
export type LockCheckInput = z.input<typeof lockCheckInputSchema>;

const tally = z.number().int().nonnegative();
const split = z.object({
  key: z.string().nullable(),
  shows: tally,
  clicks: tally,
  conversions: tally,
});
/** A paywall's results (PRD 94): counted as Admin → Analytics counts them. */
export const paywallResultsSchema = z.object({
  days: z.union([z.literal(7), z.literal(30), z.literal(90)]),
  totals: z.object({
    shows: tally,
    clicks: tally,
    conversions: tally,
    // Of the conversions, those that started as a trial (no MRR yet).
    trials: tally,
    rate: z.number(),
    // New monthly recurring revenue from its subscriptions, in the
    // smallest unit, by currency.
    mrr: z.array(z.object({ currency: z.string(), amount: tally })),
    // What its store sales (plan "product") took: the products it offered,
    // after the order's discount, without shipping or tax.
    sales: z.array(z.object({ currency: z.string(), amount: tally })),
  }),
  daily: z.array(
    z.object({
      day: z.string(),
      shows: tally,
      clicks: tally,
      conversions: tally,
    }),
  ),
  pages: z.array(split),
  plans: z.array(split),
  devices: z.array(split),
  sources: z.array(split),
});
export type PaywallResults = z.infer<typeof paywallResultsSchema>;

/** A lock on a page, for Admin and agents. */
export const lockedPageSchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  status: z.enum(["draft", "published"]),
  // The page's own access or its folder's; null when only blocks lock.
  access: pageAccessSchema.nullable(),
  from: z.enum(["page", "folder"]).nullable(),
  folder: z.string().nullable(),
  // Locked blocks on its draft.
  blocks: z.number().int().nonnegative(),
  rule: z.string(),
});
export type LockedPage = z.infer<typeof lockedPageSchema>;
export const lockedPageListSchema = z.object({
  pages: z.array(lockedPageSchema),
  folders: z.array(z.object({ folder: z.string(), access: pageAccessSchema })),
  defaultPaywall: z.string().nullable(),
});
export type LockedPageList = z.infer<typeof lockedPageListSchema>;

/** Sets the site's default paywall, or clears it with null. */
export const defaultPaywallInputSchema = z.strictObject({
  paywall: z.string().min(1).max(200).nullable(),
});

/** A paywall in Admin → Overlays' paywall list and for agents. */
export const paywallSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  status: z.enum(["draft", "published"]),
  display: z.enum(paywallDisplays),
  // The one locks without their own choice show.
  isDefault: z.boolean(),
  // Its text says `{plan}`: the Access dialog warns when an email lock,
  // which has no plan to name, picks it.
  namesPlan: z.boolean(),
  // Its last 7 days, counted as Admin → Analytics counts them.
  week: z.object({ shows: tally, clicks: tally, conversions: tally }),
  updatedAt: z.string(),
});
export type PaywallSummary = z.infer<typeof paywallSummarySchema>;
export const paywallListSchema = z.object({
  paywalls: z.array(paywallSummarySchema),
});
export type PaywallList = z.infer<typeof paywallListSchema>;

/** A page's access as saved: its own, and the folder it would follow. */
export const pageAccessStateSchema = z.object({
  access: pageAccessSchema.nullable(),
  accessFolder: z
    .object({ folder: z.string(), access: pageAccessSchema })
    .nullable(),
});
export type PageAccessState = z.infer<typeof pageAccessStateSchema>;

/* Sell it once (part C) ---------------------------------------------------- */

/**
 * "Unlock this page": a one-off purchase that opens one page for good. The
 * page's own store product (kind `page`, made the first time, never listed
 * in the shop) is what's sold, and the page's lock is "Bought a product"
 * naming it, with its paywall, what shows above it and early access as any
 * lock has them. Not free reads: a read opens the whole page, so the
 * server drops `meter`. Saved at once, like the rest of Access.
 */
export const pageUnlockInputSchema = pageAccessSchema
  .omit({ rule: true })
  .extend({
    price: moneySchema.refine(
      (price) => price > 0,
      "Set a price. To give the page away, choose Signed in or Free with your email",
    ),
  });
export type PageUnlockInput = z.input<typeof pageUnlockInputSchema>;
export type PageUnlockData = z.output<typeof pageUnlockInputSchema>;

/** A page's own product, as its Access settings show it. */
export const pageSaleSchema = z.object({
  productId: z.string(),
  price: z.number().int().nullable(),
  status: z.enum(productStatuses),
  /** The page's own lock names it: the page is sold now. */
  selling: z.boolean(),
  /** Paid orders that bought it, refunds left out. */
  sold: z.number().int().nonnegative(),
});
export type PageSale = z.infer<typeof pageSaleSchema>;
export const pageUnlockStateSchema = z.object({
  /** Null until the page is first sold. */
  unlock: pageSaleSchema.nullable(),
  /** The store's currency, which the price is in. */
  currency: z.string(),
});
export type PageUnlockState = z.infer<typeof pageUnlockStateSchema>;
/** What saving "Unlock this page" returns: the page's access and its sale. */
export const pageUnlockSavedSchema = pageAccessStateSchema.extend(
  pageUnlockStateSchema.shape,
);
export type PageUnlockSaved = z.infer<typeof pageUnlockSavedSchema>;

/** Whether a rule is "Unlock this page": bought, naming only this product. */
export function isUnlockRule(
  rule: AccessRule | null | undefined,
  productId: string | null | undefined,
) {
  return (
    !!rule &&
    !!productId &&
    "products" in rule &&
    rule.products.length === 1 &&
    rule.products[0] === productId
  );
}

/**
 * What a "Bought a product" paywall offers (part C): each product on sale,
 * with its price and the variant Buy puts in the cart. `variantId` is null
 * for a product whose options the buyer picks on its own page (`slug`); a
 * page product has no shop page (`slug` null). `needsAccount`: it goes on
 * an account (a page, a course), so signing in comes first.
 */
export const lockOfferSchema = z.object({
  productId: z.string(),
  title: z.string(),
  kind: z.enum(productKinds),
  slug: z.string().nullable(),
  image: z.string().nullable(),
  price: z.number().int(),
  compareAtPrice: z.number().int().nullable(),
  currency: z.string(),
  variantId: z.string().nullable(),
  needsAccount: z.boolean(),
  /** How buying works, as a product's page has it (PRD 104). */
  checkout: z.boolean(),
  checkoutPreview: z.boolean(),
});
export type LockOffer = z.infer<typeof lockOfferSchema>;
export const lockOffersSchema = z.object({ offers: z.array(lockOfferSchema) });
export type LockOffers = z.infer<typeof lockOffersSchema>;
export const lockOffersQuerySchema = z.object({
  products: z
    .string()
    .max(accessProductLimit * 201)
    .transform((value) =>
      [...new Set(value.split(",").filter(Boolean))].slice(
        0,
        accessProductLimit,
      ),
    ),
});

/* Free reads (part B) ------------------------------------------------------ */

/**
 * The site's meter: how many locked pages a visitor without access may
 * read a month, on the locks that allow it (`meter` on a page's, folder's
 * or answer's access). Counted on the server per account, or per browser
 * for a visitor who isn't signed in; 0 turns free reads off everywhere.
 */
export const meterLimits = { reads: { min: 0, max: 30 } } as const;
export const meterSettingsSchema = z.strictObject({
  reads: z
    .number()
    .int("Use a whole number of free reads")
    .min(meterLimits.reads.min, "Choose 0 to 30 free reads")
    .max(meterLimits.reads.max, "Choose 0 to 30 free reads"),
});
export type MeterSettings = z.infer<typeof meterSettingsSchema>;
export const defaultMeterSettings: MeterSettings = { reads: 3 };
export function readMeterSettings(value: unknown): MeterSettings {
  const parsed = meterSettingsSchema.safeParse(value);
  return parsed.success ? parsed.data : defaultMeterSettings;
}

function zonedYearMonth(at: Date, zone: string) {
  const format = (timeZone: string) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
    }).formatToParts(at);
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = format(zone || "UTC");
  } catch {
    parts = format("UTC");
  }
  const value = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value);
  return { year: value("year"), month: value("month") };
}

/** The month a free read counts in, in the site's time zone: "2026-12". */
export function meterMonth(at: Date, zone: string) {
  const { year, month } = zonedYearMonth(at, zone);
  return `${year}-${String(month).padStart(2, "0")}`;
}

/**
 * When this month's free reads start again: midnight on the 1st of next
 * month in the site's time zone, as ISO.
 */
export function meterResets(at: Date, zone: string) {
  const { year, month } = zonedYearMonth(at, zone);
  const next =
    month === 12
      ? `${year + 1}-01`
      : `${year}-${String(month + 1).padStart(2, "0")}`;
  return (
    zonedPickerMoment(`${next}-01T00:00`, zone) ??
    new Date(`${next}-01T00:00:00Z`).toISOString()
  );
}

/**
 * Where a visitor stands with free reads, on a page whose lock allows one
 * and that their plans don't open: the month's limit, how many they've
 * used and have left, when they start again, and whether this page is
 * open on one now (`opened`). Only real counts: a page read again in the
 * month is free, and nothing is invented to hurry them. `capped`: a new
 * reader whose network has had its day's share of new readers' reads, so
 * this one didn't open though some are left.
 */
export const pageMeterSchema = z.object({
  limit: tally,
  used: tally,
  left: tally,
  resets: z.string(),
  opened: z.boolean(),
  capped: z.literal(true).optional(),
});
export type PageMeter = z.infer<typeof pageMeterSchema>;

/**
 * What a capped meter says: the network's new readers have had today's
 * free reads, so the way on is the lock's own (an email, or signing in).
 */
export function meterCappedWords(rule: AccessRule | null | undefined) {
  return rule && "email" in rule
    ? "Too many free reads from your network today. Leave your email or sign in to keep reading."
    : "Too many free reads from your network today. Sign in to keep reading.";
}

/** "2 of 3 free reads left this month", or that they're used up. */
export function meterWords(meter: Pick<PageMeter, "limit" | "left">) {
  if (meter.left <= 0)
    return meter.limit === 1
      ? "You've used your free read this month."
      : `You've used your ${meter.limit} free reads this month.`;
  return `${meter.left} of ${meter.limit} free read${meter.limit === 1 ? "" : "s"} left this month.`;
}

/** When free reads start again, as a reader reads it: "1 January". */
export function meterResetWords(resets: string, zone = "UTC") {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "long",
      timeZone: zone || "UTC",
    }).format(new Date(resets));
  } catch {
    return new Date(resets).toUTCString().slice(5, 16);
  }
}

/**
 * A page opened on a free read (part B): its tree as a member's, with a
 * note where its paywall would be (a Locked node, `metered`, with no
 * children) saying so and offering the plans. The note's place is the
 * lock's cut, so it never splits a section.
 */
export function withMeterNote<T extends Record<string, unknown>>(
  content: T,
  lock: Pick<PageAccessSetting, "rule" | "paywall" | "visible">,
): T {
  const tree = content as unknown as Tree;
  const root = tree.ROOT;
  if (!root || !lock.rule) return content;
  const nodes = root.nodes.filter((id) => id !== lockedPageNode);
  const at = Math.min(lock.visible, nodes.length);
  return {
    ...tree,
    [lockedPageNode]: {
      type: { resolvedName: lockedBlockName },
      isCanvas: false,
      props: {
        rule: lock.rule,
        paywall: lock.paywall,
        otherwise: "paywall",
        metered: true,
      },
      displayName: lockedBlockName,
      custom: {},
      hidden: false,
      nodes: [],
      linkedNodes: {},
      parent: "ROOT",
    },
    ROOT: {
      ...root,
      nodes: [...nodes.slice(0, at), lockedPageNode, ...nodes.slice(at)],
    },
  } as unknown as T;
}

/** The cookie that keeps a browser's free reads (a random id, signed). */
export const readerCookie = "site_reader";
/**
 * The cookie, gone when the browser closes, that opens "Free with your
 * email" for the session it was given in.
 */
export const readerEmailCookie = "site_reader_email";

/* Free with your email (part B) -------------------------------------------- */

/**
 * "Free with your email" from a paywall: the address joins the audience
 * through its double opt-in (PRD 35) with the consent line shown, and the
 * page opens for this browser session at once. Signed in, it's the
 * account's own address, and only once it's verified. Bots (the honeypot,
 * a form sent too fast) are answered as people and opened nothing.
 */
export const paywallEmailInputSchema = z.strictObject({
  // Left out when signed in: the account's address is used.
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254, "Enter a valid email address")
    .pipe(z.email("Enter a valid email address"))
    .optional(),
  consent: z
    .string()
    .trim()
    .min(1, "Agree to receive email to read on")
    .max(500),
  path: z
    .string()
    .max(300)
    .regex(/^\/(?!\/)[^\s\\]*$/, "Choose a page of the site"),
  paywall: z.string().min(1).max(200).nullish(),
  // A newsletter referral code the visit came with (`?friend=`, PRD 100
  // part B), credited as a signup's is. Nothing the visitor types.
  referral: z.string().trim().max(40).optional(),
  referrer: z.string().trim().max(300).optional(),
  utm: z
    .object({
      source: z.string().trim().max(100).optional(),
      medium: z.string().trim().max(100).optional(),
      campaign: z.string().trim().max(100).optional(),
      term: z.string().trim().max(100).optional(),
      content: z.string().trim().max(100).optional(),
    })
    .optional(),
  nickname: z.string().max(200).optional(),
  elapsedMs: z.number().int().min(0).max(86_400_000).optional(),
});
export type PaywallEmailInput = z.input<typeof paywallEmailInputSchema>;

/**
 * What giving an email did: `open` (the page opens for this session), or
 * `verify` (signed in with an address that isn't verified yet: nothing was
 * sent). The names match courses' offer states (PRD 99).
 *
 * `confirmed`: it's open for good already (signed in, with a verified
 * address that's a confirmed subscriber). `result` is the audience's
 * answer: `sent` for a new or pending address (a confirmation is on its
 * way), `already` for a confirmed one. `joined` is a new signup, for
 * analytics' `subscribed`: never for a pending address given again, a
 * confirmed one or a bot.
 *
 * `link`, signed out, is what opens this browser for good, so the page
 * promises only that: `sent` (an email that opens it went just now: the
 * confirmation, or for a confirmed address, a link), `sent-earlier` (one
 * went today), `open` (it's open for good already) or `none` (no email
 * names this browser: say only that the address was saved).
 */
export const paywallEmailStates = ["open", "verify"] as const;
export type PaywallEmailState = (typeof paywallEmailStates)[number];
export const paywallEmailLinks = [
  "sent",
  "sent-earlier",
  "open",
  "none",
] as const;
export type PaywallEmailLink = (typeof paywallEmailLinks)[number];
export const paywallEmailSchema = z.object({
  state: z.enum(paywallEmailStates),
  confirmed: z.boolean(),
  result: z.enum(["sent", "already"]),
  joined: z.boolean(),
  link: z.enum(paywallEmailLinks),
});
export type PaywallEmail = z.infer<typeof paywallEmailSchema>;

/** The audience source a paywall's signups are stored with. */
export const paywallAudienceSource = "paywall";

/* Locks on answers (part B) ------------------------------------------------- */

/**
 * Who can read an answer's full text: null (or no rule) is everyone. The
 * question and short answer always show (what search and assistants
 * quote); the body is cut out for anyone the rule doesn't pass, with the
 * same lead-ins as a page: free reads and early access.
 */
export const answerAccessSchema = z.strictObject({
  rule: accessRuleSchema,
  paywall: z.string().min(1).max(200).nullable().default(null),
  meter: z.boolean().optional(),
  opensAt: opensAtSchema.optional(),
});
export type AnswerAccess = z.infer<typeof answerAccessSchema>;
export const answerAccessInputSchema = z.strictObject({
  access: answerAccessSchema.nullable(),
});
export function readAnswerAccess(value: unknown): AnswerAccess | null {
  if (value === null || value === undefined) return null;
  const parsed = answerAccessSchema.safeParse(value);
  // A setting this build can't read still locks.
  return parsed.success ? parsed.data : { rule: unreadable, paywall: null };
}
/** An answer's lock as it stands now: none once an early-access date has come. */
export function answerLock(value: unknown, now: Date = new Date()) {
  const access = readAnswerAccess(value);
  return access && !lockLifted(access.opensAt, now) ? access : null;
}

/** An answer's sealed body, for a visitor its lock doesn't pass. */
export const sealedAnswerSchema = z.object({
  rule: accessRuleSchema,
  paywall: z.string().nullable(),
  opensAt: z.string().nullable(),
  // Free reads apply: a copy sealed without asking the meter (the server's
  // shared render) is asked for again by the browser.
  meter: z.boolean().optional(),
});
export type SealedAnswer = z.infer<typeof sealedAnswerSchema>;

/* Early access words ------------------------------------------------------- */

/** "Open to everyone from 09:00 GMT on 15 December 2026." */
export function opensAtWords(opensAt: string, zone = "UTC") {
  return `Open to everyone from ${siteTimeLabel(opensAt, zone)}.`;
}

/* Admin → Paywalls (part B) ------------------------------------------------- */

const leadIns = {
  meter: z.boolean(),
  opensAt: z.string().nullable(),
};

/** What's locked, its rules and lead-ins, the meter, and what it earns. */
export const paywallOverviewSchema = z.object({
  pages: z.array(lockedPageSchema),
  folders: z.array(z.object({ folder: z.string(), access: pageAccessSchema })),
  sections: z.array(
    z.object({
      pageId: z.string(),
      slug: z.string(),
      title: z.string(),
      status: z.enum(["draft", "published"]),
      blocks: z.array(
        z.object({
          id: z.string(),
          rule: z.string(),
          hides: z.boolean(),
          opensAt: z.string().nullable(),
        }),
      ),
    }),
  ),
  answers: z.array(
    z.object({
      id: z.string(),
      slug: z.string(),
      question: z.string(),
      status: z.enum(["draft", "published"]),
      access: answerAccessSchema,
      rule: z.string(),
      ...leadIns,
    }),
  ),
  defaultPaywall: z.string().nullable(),
  meter: z.object({
    reads: tally,
    timeZone: z.string(),
    month: z.string(),
    resets: z.string(),
    // Published locks that let visitors use a free read now: a folder
    // counts once, with pages and answers that have their own.
    locks: tally,
    // Free reads counted this month, and by how many readers.
    used: tally,
    readers: tally,
  }),
  earnings: z.object({
    days: z.literal(30),
    shows: tally,
    clicks: tally,
    conversions: tally,
    trials: tally,
    mrr: z.array(z.object({ currency: z.string(), amount: tally })),
    // Store sales from a "Bought a product" paywall, as each paywall's.
    sales: z.array(z.object({ currency: z.string(), amount: tally })),
    paywalls: z.array(
      z.object({
        /**
         * The paywall's id, "default" for the plain message, or "deleted"
         * for two or more paywalls since deleted, as one row.
         */
        id: z.string(),
        title: z.string(),
        /** No longer there, so nothing to open. */
        deleted: z.boolean(),
        shows: tally,
        clicks: tally,
        conversions: tally,
        mrr: z.array(z.object({ currency: z.string(), amount: tally })),
        sales: z.array(z.object({ currency: z.string(), amount: tally })),
        /** Addresses given on it ("Free with your email"). */
        joined: tally,
      }),
    ),
    pages: z.array(
      z.object({
        path: z.string(),
        conversions: tally,
        mrr: z.array(z.object({ currency: z.string(), amount: tally })),
        sales: z.array(z.object({ currency: z.string(), amount: tally })),
      }),
    ),
  }),
  // Addresses given on a paywall ("Free with your email") in the same 30
  // days, and those of them confirmed since they were given.
  emails: z.object({ joined: tally, confirmed: tally }),
});
export type PaywallOverview = z.infer<typeof paywallOverviewSchema>;
