import { isReadOnly } from "@repo/contracts";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import {
  Bell,
  FileArchive,
  KeyRound,
  Laptop,
  Receipt,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { PageLoading } from "../../components/query-state";
import { sessionOptions } from "../auth/queries";
import type { AccountTab } from "../auth/search";
import { AppPage } from "../shell/app-shell";
import { NotificationsTab } from "./notifications";
import { OrdersTab } from "./orders";
import { PrivacyTab } from "./privacy";
import { ProfileTab } from "./profile";
import { SecurityTab } from "./security";
import { SessionsTab } from "./sessions";
import { TokensTab } from "./tokens";

const tabs: { id: AccountTab; label: string; icon: typeof UserRound }[] = [
  { id: "profile", label: "Profile", icon: UserRound },
  { id: "notifications", label: "Notifications", icon: Bell },
  { id: "orders", label: "Orders", icon: Receipt },
  { id: "security", label: "Security", icon: ShieldCheck },
  { id: "sessions", label: "Sessions", icon: Laptop },
  { id: "tokens", label: "Tokens", icon: KeyRound },
  { id: "privacy", label: "Privacy", icon: FileArchive },
];

/** Your details, your orders, how you sign in, and where you're signed in. */
export default function AccountPage() {
  const session = useQuery(sessionOptions);
  const { tab = "profile", order } = useSearch({
    from: "/protected/account",
  });
  const navigate = useNavigate({ from: "/account" });
  const user = session.data?.user;
  if (!user) return <PageLoading />;
  return (
    <AppPage
      width="narrow"
      title="Account"
      description="Your details, your orders, how you sign in, the devices you're signed in on, tokens for agents, and a copy of your data."
    >
      <Tabs
        value={tab}
        onValueChange={(value) =>
          navigate({
            search: {
              tab: value === "profile" ? undefined : (value as AccountTab),
            },
            replace: true,
          })
        }
        className="grid gap-5"
      >
        <TabsList className="overflow-x-auto border-(--fr-card-border) border-b pb-px [scrollbar-width:none]">
          {tabs.map(({ id, label, icon: Icon }) => (
            <TabsTrigger key={id} value={id} className="shrink-0 gap-1.5">
              <Icon className="size-3.5" />
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="profile">
          <ProfileTab user={user} />
        </TabsContent>
        <TabsContent value="notifications">
          <NotificationsTab readOnly={isReadOnly(user.role)} />
        </TabsContent>
        <TabsContent value="orders">
          <OrdersTab order={order} />
        </TabsContent>
        <TabsContent value="security">
          <SecurityTab user={user} />
        </TabsContent>
        <TabsContent value="sessions">
          <SessionsTab user={user} />
        </TabsContent>
        <TabsContent value="tokens">
          <TokensTab userId={user.id} />
        </TabsContent>
        <TabsContent value="privacy">
          <PrivacyTab readOnly={isReadOnly(user.role)} />
        </TabsContent>
      </Tabs>
    </AppPage>
  );
}
