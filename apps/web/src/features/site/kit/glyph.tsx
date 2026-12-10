import {
  Activity,
  BarChart3,
  Bell,
  BookA,
  BookOpen,
  Bot,
  Building2,
  Calculator,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  Code2,
  Component,
  Cookie,
  CreditCard,
  Database,
  FlaskConical,
  Globe,
  GraduationCap,
  Handshake,
  Headset,
  HistoryIcon,
  Hourglass,
  House,
  ImageIcon,
  KeyRound,
  Languages,
  Layers,
  LayoutDashboard,
  LifeBuoy,
  Lock,
  type LucideIcon,
  Mail,
  MessageSquare,
  MessagesSquare,
  MousePointerClick,
  Newspaper,
  PenTool,
  Plug,
  QrCode,
  Rocket,
  Rss,
  Scale,
  Search,
  Send,
  Server,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  SquareTerminal,
  Target,
  Type,
  Users,
  Workflow,
  Zap,
} from "lucide-react";
import { type GlyphName, glyphs } from "./glyph-data";

export type { GlyphName };

/** A glyph from the reference template's own SVG set. */
export function Glyph({
  name,
  size = 16,
  className,
}: {
  name: GlyphName;
  size?: number;
  className?: string;
}) {
  const glyph = glyphs[name] ?? glyphs.square;
  return (
    <svg
      aria-hidden="true"
      viewBox={glyph.viewBox}
      width={size}
      height={size}
      className={className}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: static markup bundled with the app
      dangerouslySetInnerHTML={{ __html: glyph.body }}
    />
  );
}

/** Feature icons an editor can pick for a card. */
export const featureIcons = {
  shield: ShieldCheck,
  users: Users,
  card: CreditCard,
  handshake: Handshake,
  dashboard: LayoutDashboard,
  pen: PenTool,
  mail: Mail,
  database: Database,
  rocket: Rocket,
  globe: Globe,
  lock: Lock,
  zap: Zap,
  chart: BarChart3,
  code: Code2,
  layers: Layers,
  book: BookOpen,
  sparkles: Sparkles,
  help: LifeBuoy,
  // Use-case and integration pages (PRD 55)
  bell: Bell,
  bot: Bot,
  flask: FlaskConical,
  server: Server,
  terminal: SquareTerminal,
  // One for each feature in the catalogue (PRD 91)
  building: Building2,
  image: ImageIcon,
  history: HistoryIcon,
  calendar: CalendarClock,
  message: MessageSquare,
  search: Search,
  languages: Languages,
  target: Target,
  cookie: Cookie,
  key: KeyRound,
  workflow: Workflow,
  compare: Scale,
  send: Send,
  pointer: MousePointerClick,
  calculator: Calculator,
  // Coming soon and maintenance mode (PRD 92)
  hourglass: Hourglass,
  // The glossary (PRD 96)
  glossary: BookA,
  // The newsletter (PRD 100)
  newsletter: Newspaper,
  // Hooks (PRD 105)
  plug: Plug,
  // Product feeds (PRD 103)
  rss: Rss,
  // Formatted text (PRD 97), the store (PRD 93) and courses (PRD 99)
  type: Type,
  bag: ShoppingBag,
  graduation: GraduationCap,
  // Reusable components (PRD 78)
  component: Component,
  // MCP analytics (PRD 113)
  activity: Activity,
  // The community (PRD 102)
  community: MessagesSquare,
  // Members' home (PRD 101)
  home: House,
  // Events (PRD 102, part E)
  events: CalendarDays,
  // Support chat (PRD 140)
  support: Headset,
  // Short links and QR codes (PRD 148)
  qr: QrCode,
  // Paid one-to-one sessions (PRD 153)
  bookings: CalendarCheck,
} satisfies Record<string, LucideIcon>;
export type FeatureIcon = keyof typeof featureIcons;
export const featureIconOptions = Object.keys(featureIcons).map(
  (name) => [name, name[0]?.toUpperCase() + name.slice(1)] as [string, string],
);

export function FeatureIconView({
  name,
  size = 24,
  className,
}: {
  name: string;
  size?: number;
  className?: string;
}) {
  const Icon = featureIcons[name as FeatureIcon] ?? Layers;
  return (
    <Icon
      aria-hidden="true"
      size={size}
      strokeWidth={1.5}
      className={className}
    />
  );
}

/** The pill button's arrow: two copies, one slides out as the other slides in. */
export function ButtonArrow() {
  return (
    <span className="site-btn-arrow">
      <Glyph name="arrowUpRight" />
      <Glyph name="arrowUpRight" />
    </span>
  );
}
