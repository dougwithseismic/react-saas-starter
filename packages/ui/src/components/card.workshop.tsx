import { CreditCard, Users } from "lucide-react";
import { workshop } from "../workshop";
import { Avatar } from "./avatar";
import { Badge } from "./badge";
import { Button } from "./button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  Divider,
  ListRow,
} from "./card";

const body = (
  <>
    <CardHeader
      icon={<CreditCard />}
      title="Billing"
      description="Your plan, invoices and payment method."
      action={<Badge variant="tint">Pro</Badge>}
    />
    <CardContent>
      <p>The next invoice is on 1 January, for $29.</p>
    </CardContent>
    <CardFooter hint="Prices include VAT.">
      <Button size="sm">Manage billing</Button>
    </CardFooter>
  </>
);

export default {
  Card: workshop(Card, {
    parts: ["CardHeader", "CardContent", "CardFooter"],
    states: {
      default: { children: body },
      interactive: { interactive: true, children: body },
      hover: { interactive: true, children: body },
      focus: { interactive: true, tabIndex: 0, children: body },
      empty: { children: <CardContent>Nothing here yet.</CardContent> },
    },
  }),
  ListRow: workshop(ListRow, {
    states: {
      default: {
        leading: <Avatar name="Grace Hopper" />,
        title: "Grace Hopper",
        description: "grace@example.com",
        trailing: <Badge variant="neutral">Admin</Badge>,
      },
      simple: { title: "Notifications" },
      action: {
        leading: <Users className="size-3.5" />,
        title: "Team members",
        description: "Invite people to your workspace.",
        trailing: (
          <Button size="sm" variant="secondary">
            Invite
          </Button>
        ),
      },
    },
  }),
  Divider: workshop(Divider, {
    states: { default: {}, label: { children: "or" } },
  }),
};
