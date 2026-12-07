/*
 * A new account's first screen: a member's home, with what the account
 * opens here and its links. On the starter's demo (`demo`: the plans
 * answer's `samples`, starter-demo.ts), a small card offers the code to
 * whoever wants it for their own product.
 */
import {
  coursesPath,
  defaultCommunityPath,
  starterCode,
} from "@repo/contracts";
import { Button, Card, CardContent, CardHeader } from "@repo/ui";
import { Link } from "@tanstack/react-router";
import {
  BookOpen,
  CircleUser,
  Code,
  Compass,
  MessagesSquare,
  Receipt,
} from "lucide-react";
import type { ReactNode } from "react";

const tile =
  "grid h-full gap-1 rounded-(--fr-radius) border border-(--fr-card-border) p-3 outline-none transition-colors hover:bg-(--fr-input) focus-visible:ring-2 focus-visible:ring-ring";

function Body({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <>
      <span className="flex items-center gap-2 font-[550] text-foreground [&_svg]:size-4 [&_svg]:text-muted-foreground">
        {icon}
        {title}
      </span>
      <span className="text-muted-foreground leading-[1.55]">{children}</span>
    </>
  );
}

export function WhatYouCanDo({ demo = false }: { demo?: boolean }) {
  return (
    <>
      <Card>
        <CardHeader
          icon={<Compass />}
          title="What you can do here"
          description="Everything your account opens, a click away."
        />
        <CardContent>
          <ul className="grid gap-2 sm:grid-cols-2">
            <li>
              <Link
                to="/$"
                params={{ _splat: defaultCommunityPath.slice(1) }}
                className={tile}
              >
                <Body icon={<MessagesSquare />} title="Community">
                  Ask questions and meet the other members.
                </Body>
              </Link>
            </li>
            <li>
              <Link
                to="/$"
                params={{ _splat: coursesPath.slice(1) }}
                className={tile}
              >
                <Body icon={<BookOpen />} title="Courses">
                  Learn at your own pace, with your progress kept.
                </Body>
              </Link>
            </li>
            <li>
              <Link to="/account" search={{ tab: "orders" }} className={tile}>
                <Body icon={<Receipt />} title="Purchases">
                  What you've bought, with tracking and downloads.
                </Body>
              </Link>
            </li>
            <li>
              <Link to="/account" className={tile}>
                <Body icon={<CircleUser />} title="Account">
                  Your profile, sign-in and security.
                </Body>
              </Link>
            </li>
          </ul>
        </CardContent>
      </Card>
      {demo && (
        <Card>
          {/* A header alone: it pads its own foot, as content would. */}
          <CardHeader
            className="pb-4"
            icon={<Code />}
            title="Want this for your own product?"
            description="The starter behind this site is free, and its code is on GitHub."
            action={
              <Button asChild variant="secondary">
                <a href={starterCode}>Get the code</a>
              </Button>
            }
          />
        </Card>
      )}
    </>
  );
}
