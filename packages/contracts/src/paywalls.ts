import { z } from "zod";
import {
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

/**
 * A lock's rule: any account (free included), any paid plan, one of these
 * plans, or a plan with this feature (so a plan that gains it later opens
 * it too). Written the same in the editor, the API and code:
 * `{ plans: ["team"] }`.
 */
export const accessRuleSchema = z.union([
  z.strictObject({ signedIn: z.literal(true) }),
  z.strictObject({ paid: z.literal(true) }),
  z.strictObject({
    plans: z
      .array(paidPlanIdSchema)
      .min(1, "Choose at least one plan")
      .max(paidPlanIds.length),
  }),
  z.strictObject({ feature: z.enum(featureIds) }),
]);
export type AccessRule = z.infer<typeof accessRuleSchema>;
export type AccessRuleKind = "signedIn" | "paid" | "plans" | "feature";
export const accessRuleKinds = [
  "signedIn",
  "paid",
  "plans",
  "feature",
] as const satisfies readonly AccessRuleKind[];
export const accessRuleKindLabels: Record<AccessRuleKind, string> = {
  signedIn: "Signed in",
  paid: "Any paid plan",
  plans: "These plans",
  feature: "This feature",
};
export function accessRuleKind(rule: AccessRule): AccessRuleKind {
  if ("signedIn" in rule) return "signedIn";
  if ("paid" in rule) return "paid";
  if ("plans" in rule) return "plans";
  return "feature";
}
/** A rule of this kind with the plans or feature it last had, or the first. */
export function accessRuleOf(
  kind: AccessRuleKind,
  previous?: AccessRule | null,
): AccessRule {
  if (kind === "signedIn") return { signedIn: true };
  if (kind === "paid") return { paid: true };
  if (kind === "plans")
    return previous && "plans" in previous
      ? previous
      : { plans: [paidPlanIds[0]] };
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

/** The plans that pass a rule, cheapest first ("free" for any account). */
export function plansFor(rule: AccessRule): PlanId[] {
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
  if (!viewer.signedIn) return false;
  if ("signedIn" in rule) return true;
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

/** The plan a rule asks for, in words, for `{plan}`: "Pro or Team". */
export function rulePlanWords(rule: AccessRule): string {
  if ("signedIn" in rule) return "a free account";
  if ("paid" in rule) return "any paid plan";
  return names(plansFor(rule)) || "a paid plan";
}

/** The rule as a sentence, for the editor and the Why block. */
export function ruleSentence(rule: AccessRule | null | undefined): string {
  if (!rule) return "Everyone can read it.";
  if ("signedIn" in rule) return "Free with an account.";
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
  if ("signedIn" in rule)
    return "This is free to read with an account. Sign up in a few seconds, or sign in.";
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
  "signedIn",
  ...paidPlanIds,
] as const;
export type ViewingAs = (typeof viewingAsValues)[number];
export const viewingAsSchema = z.enum(viewingAsValues);
export const viewingAsLabels: Record<ViewingAs, string> = {
  access: "Has access",
  everyone: "Everyone",
  signedIn: "Signed in (Free)",
  pro: plans.pro.name,
  team: plans.team.name,
};
export function viewerFor(viewing: ViewingAs): AccessViewer {
  if (viewing === "access") return { signedIn: true, plans: [], staff: true };
  if (viewing === "everyone") return everyoneViewer;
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
 * A page's or a folder's access (PRD 94). `rule` null is Everyone: a page
 * set so stays open inside a locked folder. `paywall` is the paywall's id,
 * null for the site's default. `visible` is how many of the page's first
 * sections show above the paywall: none, the first, or the first few.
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
 * A page's access: its own setting, else the deepest folder over it that
 * sets one (PRD 80's folder rule, so a folder's own page follows it too),
 * else none (null: open). A page or folder set to Everyone is open, and
 * null is returned for it too. `over` is `foldersOver(slug)` from pages.ts,
 * which imports this file.
 */
export function effectiveAccess(
  page: { access: unknown; over: readonly string[] },
  folders: FolderAccess,
): EffectiveAccess | null {
  const own = readPageAccess(page.access);
  if (own) return own.rule ? { ...own, from: { scope: "page" } } : null;
  const { over } = page;
  for (let at = over.length - 1; at >= 0; at--) {
    const folder = over[at] as string;
    const setting = folders.get(folder);
    if (setting)
      return setting.rule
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
};

/**
 * A page's lock as sealing reads it: its setting, and for a course's
 * lesson the course and who it opens for (its plans, its grants), in place
 * of the rule alone.
 */
export type PageLock = Pick<
  PageAccessSetting,
  "rule" | "paywall" | "visible"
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
});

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
): { content: T; sealed: SealedLock[]; hidden: string[] } {
  const tree = content as unknown as Tree;
  const sealed: SealedLock[] = [];
  const hidden: string[] = [];
  const pageLocked =
    !!page?.rule &&
    !(page.opens ? page.opens(viewer) : passes(page.rule, viewer));
  const blocked = Object.entries(tree).filter(
    ([, node]) =>
      isLockedNode(node) && !passes(lockedProps(node.props).rule, viewer),
  );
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
export const paywallClickTargets = ["plan", "signIn"] as const;
export type PaywallClickTarget = (typeof paywallClickTargets)[number];

/** Where a lock comes from, sent with paywall_shown. */
export const paywallLockKinds = ["page", "folder", "block", "code"] as const;
export type PaywallLockKind = (typeof paywallLockKinds)[number];

/** What a paywall's checkout carries in Stripe's metadata. */
export const paywallMetadataKeys = {
  paywall: "paywall",
  path: "paywallPath",
  device: "paywallDevice",
  source: "paywallSource",
} as const;

/** The address param a paywall's checkout comes back with. */
export const paywallReturnParam = "paywall";
/** The address param that resumes a paywall's checkout after sign-up. */
export const paywallResumeParam = "paywall-plan";

/** Starts a checkout from a paywall, for the signed-in visitor's organisation. */
export const paywallCheckoutInputSchema = z.strictObject({
  plan: paidPlanIdSchema,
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
