import {
  appBlockKeyPattern,
  type Breakpoint,
  plainTextOf,
  type Styles,
} from "@repo/contracts";
import {
  Blocks,
  CodeXml,
  Columns3,
  Frame,
  GalleryHorizontalEnd,
  Grid2x2,
  Grid3x3,
  Heading as HeadingIcon,
  HelpCircle,
  Image,
  LayoutTemplate,
  ListChecks,
  ListCollapse,
  LockKeyhole,
  LogIn,
  type LucideIcon,
  MapPin,
  Megaphone,
  Minus,
  MoveVertical,
  PanelsTopLeft,
  PanelTop,
  RectangleHorizontal,
  Rows3,
  Shapes,
  Square,
  SquarePlay,
  SquareStack,
  Star,
  TicketPercent,
  Timer,
  Truck,
  Type,
  Users,
} from "lucide-react";
import { createContext } from "react";
import { type StackFlow, stackFlow } from "./layer-marks";

export const blockIcons: Record<string, LucideIcon> = {
  Page: Frame,
  // Members-only content (PRD 94).
  Locked: LockKeyhole,
  PaywallPlans: SquareStack,
  PaywallSignIn: LogIn,
  PaywallWhy: HelpCircle,
  Section: PanelTop,
  Stack: Rows3,
  Row: Columns3,
  Grid: Grid3x3,
  Heading: HeadingIcon,
  Text: Type,
  Button: RectangleHorizontal,
  Image,
  Icon: Shapes,
  Spacer: MoveVertical,
  Divider: Minus,
  VideoEmbed: SquarePlay,
  MapEmbed: MapPin,
  HtmlEmbed: CodeXml,
  Tabs: PanelsTopLeft,
  Accordion: ListCollapse,
  Slideshow: GalleryHorizontalEnd,
  Countdown: Timer,
  // The growth blocks (PRD 95, part B).
  SocialProof: Users,
  LatestChange: Megaphone,
  PlanQuiz: ListChecks,
  // Verified reviews (PRD 129).
  Reviews: Star,
  MembersReviews: Star,
  FreeDelivery: Truck,
  DiscountCode: TicketPercent,
  Item: Square,
  // A block registered in code (PRD 105, part C2).
  AppBlock: Blocks,
};

/** A block's icon by its type; site section blocks share one. */
export const iconFor = (name: string): LucideIcon =>
  blockIcons[name] ?? (appBlockKeyPattern.test(name) ? Blocks : LayoutTemplate);

type NodeData = {
  name: string;
  displayName: string;
  props: Record<string, unknown>;
  custom?: Record<string, unknown>;
  parent?: string | null;
  /** The block's component, which can name its own layers. */
  type?: unknown;
};
type Nodes = Record<string, { data: NodeData & { nodes: string[] } }>;

/** A small mark after a layer's name, like "Required" or "Needs attention". */
export type LayerBadge = {
  icon: LucideIcon;
  /** Read out, and shown on hover. */
  label: string;
  tone?: "accent" | "warning";
};

/**
 * What the editor around the Layers tree tells its blocks' namers: the
 * form builder passes the fields and steps with a problem (PRD 87).
 */
export const LayerContext = createContext<unknown>(undefined);

/**
 * A block that names its own layers from its props (a form's steps and
 * fields, PRD 87): `nodes` is the editor's tree, when the caller has it.
 * `badges` marks a layer from its props and the editor's `LayerContext`.
 */
export type LayerNamer = {
  layer?: (
    data: NodeData,
    nodes?: Nodes,
  ) => { name: string; hint?: string; icon?: LucideIcon };
  badges?: (props: Record<string, unknown>, context: unknown) => LayerBadge[];
  /** Draws its own name on the canvas, so its selection adds no label. */
  labelled?: boolean;
};
const ownLayer = (data: NodeData, nodes?: Nodes) =>
  data.type && typeof data.type !== "string"
    ? (data.type as LayerNamer).layer?.(data, nodes)
    : undefined;

/** A Stack's icon by how it runs: rows down, columns across, or wrapping. */
export const stackIcons: Record<StackFlow, LucideIcon> = {
  column: Rows3,
  row: Columns3,
  wrap: Grid2x2,
};

/**
 * A layer's icon: its type's, and for a Stack how it runs at `breakpoint`.
 */
export function layerIcon(
  data: NodeData,
  breakpoint: Breakpoint = "desktop",
): LucideIcon {
  const own = ownLayer(data)?.icon;
  if (own) return own;
  if (data.name === "Stack")
    return stackIcons[
      stackFlow(data.props.style as Styles | undefined, breakpoint)
    ];
  return iconFor(data.name);
}

/**
 * The name a layer was given in Layers, else its block's. Only a string
 * counts: a saved page or a paste could hold anything there.
 */
export function givenName(
  data: Pick<NodeData, "custom" | "displayName">,
): string {
  const given: unknown = data.custom?.displayName;
  return typeof given === "string" && given ? given : data.displayName;
}

/** A layer's name (its own, else its type) and a hint from its content. */
export function layerLabel(data: NodeData, nodes?: Nodes) {
  const own = ownLayer(data, nodes);
  if (own) return { name: own.name, hint: own.hint };
  const name = givenName(data);
  const text =
    typeof data.props.text === "string"
      ? plainTextOf(data.props.text, data.props.format)
      : undefined;
  const hint = [text, data.props.label, data.props.alt].find(
    (value): value is string => typeof value === "string" && value !== "",
  );
  return { name, hint: hint && hint !== name ? hint.slice(0, 60) : undefined };
}
