import {
  Columns3,
  Frame,
  Heading as HeadingIcon,
  Image,
  type LucideIcon,
  Minus,
  MoveVertical,
  PanelTop,
  RectangleHorizontal,
  Type,
} from "lucide-react";

export const blockIcons: Record<string, LucideIcon> = {
  Page: Frame,
  Section: PanelTop,
  Stack: Columns3,
  Heading: HeadingIcon,
  Text: Type,
  Button: RectangleHorizontal,
  Image,
  Spacer: MoveVertical,
  Divider: Minus,
};

export const iconFor = (name: string): LucideIcon =>
  blockIcons[name] ?? Columns3;
