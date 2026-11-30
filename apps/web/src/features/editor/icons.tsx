import {
  CodeXml,
  Columns3,
  Frame,
  GalleryHorizontalEnd,
  Grid3x3,
  Heading as HeadingIcon,
  Image,
  LayoutTemplate,
  ListCollapse,
  type LucideIcon,
  MapPin,
  Minus,
  MoveVertical,
  PanelsTopLeft,
  PanelTop,
  RectangleHorizontal,
  Rows3,
  Shapes,
  Square,
  SquarePlay,
  Type,
} from "lucide-react";

export const blockIcons: Record<string, LucideIcon> = {
  Page: Frame,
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
  Item: Square,
};

/** A block's icon by its type; site section blocks share one. */
export const iconFor = (name: string): LucideIcon =>
  blockIcons[name] ?? LayoutTemplate;

type NodeData = {
  name: string;
  displayName: string;
  props: Record<string, unknown>;
  custom?: Record<string, unknown>;
};

/** A layer's icon: its type's, with horizontal stacks shown as rows. */
export function layerIcon(data: NodeData): LucideIcon {
  if (data.name === "Stack") {
    const style = data.props.style as
      | { desktop?: { flexDirection?: string } }
      | undefined;
    if (style?.desktop?.flexDirection === "row") return Columns3;
  }
  return iconFor(data.name);
}

/** A layer's name (its own, else its type) and a hint from its content. */
export function layerLabel(data: NodeData) {
  const name =
    (data.custom?.displayName as string | undefined) ?? data.displayName;
  const hint = [data.props.text, data.props.label, data.props.alt].find(
    (value): value is string => typeof value === "string" && value !== "",
  );
  return { name, hint: hint && hint !== name ? hint.slice(0, 60) : undefined };
}
