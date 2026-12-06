/*
 * A place a library file is used (a page, an answer, a course…): its icon
 * and the link to where it's edited. The file's details and the report
 * after a bulk delete (PRD 131) share them.
 */
import type { MediaUsage } from "@repo/contracts";
import { Link } from "@tanstack/react-router";
import {
  BookA,
  BookOpen,
  Bot,
  CircleUserRound,
  ClipboardList,
  Download,
  FileText,
  Film,
  FolderTree,
  Globe,
  GraduationCap,
  Link2,
  type LucideIcon,
  Mail,
  MessageCircleQuestion,
  MessagesSquare,
  Podcast,
  Receipt,
  ShoppingBag,
  UserRound,
} from "lucide-react";
import type { ReactNode } from "react";

export const usageIcon = {
  page: FileText,
  answer: MessageCircleQuestion,
  site: Globe,
  download: Download,
  form: ClipboardList,
  author: UserRound,
  proposal: Bot,
  media: Film,
  doc: BookOpen,
  product: ShoppingBag,
  category: FolderTree,
  post: Podcast,
  course: GraduationCap,
  community: MessagesSquare,
  term: BookA,
  email: Mail,
  member: CircleUserRound,
  order: Receipt,
  other: Link2,
} satisfies Record<MediaUsage["type"], LucideIcon>;

/**
 * A link to where the place is edited. Left empty it becomes a row
 * (`asChild`), which is why every other prop goes through to the link.
 */
export function UsageLink({
  usage,
  ...props
}: {
  usage: MediaUsage;
  className?: string;
  children?: ReactNode;
}) {
  // The video it goes with, in this library.
  if (usage.type === "media")
    return (
      <Link
        to="/admin/media"
        search={(prev) => ({ ...prev, selected: usage.id })}
        {...props}
      />
    );
  if (usage.type === "category")
    return (
      <Link
        to="/admin/store/categories"
        search={{ category: usage.id }}
        {...props}
      />
    );
  return <Link to={usage.edit} {...props} />;
}

/** How many places a list shows before it says how many more there are. */
const shown = 50;

/** Places a file is used, each a link to where it's changed. */
export function UsageList({
  label,
  usages,
}: {
  label: string;
  usages: MediaUsage[];
}) {
  return (
    <ul aria-label={label} className="grid gap-0.5">
      {usages.slice(0, shown).map((usage) => {
        const Icon = usageIcon[usage.type];
        return (
          <li key={`${usage.type}-${usage.id}`}>
            <UsageLink
              usage={usage}
              className="flex min-w-0 items-center gap-1.5 rounded-sm text-tint outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icon className="size-3.5 shrink-0" aria-hidden />
              <span className="truncate">{usage.title}</span>
            </UsageLink>
          </li>
        );
      })}
      {usages.length > shown && (
        <li className="text-muted-foreground">
          And {(usages.length - shown).toLocaleString("en-GB")} more.
        </li>
      )}
    </ul>
  );
}
