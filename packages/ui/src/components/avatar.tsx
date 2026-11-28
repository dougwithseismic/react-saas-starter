import { Avatar as AvatarPrimitive } from "radix-ui";
import type { ReactNode } from "react";
import { cn } from "../lib/utils";

const sizes = {
  xs: "size-4 text-[8px]",
  sm: "size-5 text-[9px]",
  md: "size-7 text-[11px]",
  lg: "size-9 text-[13px]",
  xl: "size-14 text-[20px]",
} as const;

// Twelve hues that read in light and dark; a name always gets the same one.
const hues = [210, 260, 290, 330, 0, 20, 35, 140, 160, 180, 195, 240];

function hueFor(seed: string) {
  let hash = 0;
  for (const character of seed)
    hash = (hash * 31 + character.charCodeAt(0)) | 0;
  return hues[Math.abs(hash) % hues.length] ?? 210;
}

/** One or two letters from a name or an email address. */
export function initials(name: string) {
  const words = name
    .replace(/@.*$/, "")
    .split(/[\s._-]+/)
    .filter(Boolean);
  const letters =
    words.length > 1
      ? `${words[0]?.[0] ?? ""}${words.at(-1)?.[0] ?? ""}`
      : (words[0]?.slice(0, 2) ?? "?");
  return letters.toUpperCase();
}

/**
 * A person (round) or an organisation (square). Without an image it shows
 * initials on a colour picked from the name, so people are told apart at a
 * glance.
 */
export function Avatar({
  name,
  src,
  size = "md",
  shape = "circle",
  className,
  ring,
}: {
  name: string;
  src?: string | null;
  size?: keyof typeof sizes;
  shape?: "circle" | "square";
  className?: string;
  /** A ring in the background colour, for stacked avatars. */
  ring?: boolean;
}) {
  const hue = hueFor(name);
  return (
    <AvatarPrimitive.Root
      data-slot="avatar"
      className={cn(
        "relative inline-flex shrink-0 select-none items-center justify-center overflow-hidden font-[600] leading-none",
        sizes[size],
        shape === "circle"
          ? "rounded-full"
          : size === "xl"
            ? "rounded-[14px]"
            : size === "lg"
              ? "rounded-[9px]"
              : "rounded-[6px]",
        ring && "ring-2 ring-background",
        className,
      )}
      style={{
        background: `linear-gradient(135deg, hsl(${hue} 85% 62%), hsl(${(hue + 30) % 360} 80% 52%))`,
        color: "white",
      }}
    >
      {src && (
        <AvatarPrimitive.Image
          src={src}
          alt=""
          className="size-full object-cover"
        />
      )}
      <AvatarPrimitive.Fallback delayMs={src ? 400 : 0}>
        {initials(name)}
      </AvatarPrimitive.Fallback>
    </AvatarPrimitive.Root>
  );
}

/** Overlapping avatars with a "+n" for the rest. */
export function AvatarGroup({
  people,
  max = 4,
  size = "md",
  className,
}: {
  people: { name: string; src?: string | null }[];
  max?: number;
  size?: keyof typeof sizes;
  className?: string;
}) {
  const shown = people.slice(0, max);
  const rest = people.length - shown.length;
  return (
    <div className={cn("flex items-center -space-x-1.5", className)}>
      {shown.map((person) => (
        <Avatar
          key={person.name}
          name={person.name}
          src={person.src}
          size={size}
          ring
        />
      ))}
      {rest > 0 && (
        <span
          className={cn(
            "relative inline-flex items-center justify-center rounded-full bg-muted font-[550] text-muted-foreground ring-2 ring-background",
            sizes[size],
          )}
        >
          +{rest}
        </span>
      )}
    </div>
  );
}

/** An avatar with a name and a line under it. */
export function Identity({
  name,
  detail,
  src,
  size = "md",
  shape,
  trailing,
  className,
}: {
  name: string;
  detail?: ReactNode;
  src?: string | null;
  size?: keyof typeof sizes;
  shape?: "circle" | "square";
  trailing?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 items-center gap-2.5", className)}>
      <Avatar name={name} src={src} size={size} shape={shape} />
      <div className="grid min-w-0 flex-1 leading-[1.3]">
        <span className="truncate font-[550] text-foreground">{name}</span>
        {detail && (
          <span className="truncate text-(--fr-text-muted)">{detail}</span>
        )}
      </div>
      {trailing}
    </div>
  );
}
