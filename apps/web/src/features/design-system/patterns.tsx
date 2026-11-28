import { plans } from "@repo/contracts";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  Checklist,
  cn,
  Divider,
  Field,
  GitHubIcon,
  GoogleIcon,
  Input,
  ListRow,
  OtpInput,
  PasskeyIcon,
  PasswordInput,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  toast,
} from "@repo/ui";
import { Bell, Check, Mail, Zap } from "lucide-react";
import { useState } from "react";
import { useUiStore } from "../../stores/ui-store";
import { BackupCodes } from "../account/two-factor";
import { OrgSwitcherMenu } from "../shell/org-switcher";
import { UserMenuView } from "../shell/user-menu";
import { Demo, DemoGrid, Guidance, Section } from "./section";

const organisations = [
  { id: "acme", name: "Acme", slug: "acme" },
  { id: "lumen", name: "Lumen Analytics", slug: "lumen" },
  { id: "side", name: "Side project", slug: "side-project" },
];

function AuthCard() {
  return (
    <div className="grid w-full max-w-80 gap-4 rounded-2xl border border-(--fr-card-border) bg-card p-6 shadow-popover">
      <div className="grid gap-1">
        <p className="font-[600] text-[18px] text-foreground tracking-[-0.01em]">
          Welcome back
        </p>
        <p className="text-muted-foreground">
          Sign in to pick up where you left off.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="relative">
          <Button variant="outline" size="lg" block>
            <GoogleIcon /> Google
          </Button>
          <Badge
            variant="tint"
            className="pointer-events-none absolute -top-2 right-2 h-4 rounded-full px-1.5 text-[10px] shadow-[0_0_0_2px_var(--fr-card)]"
          >
            Last used
          </Badge>
        </div>
        <Button variant="outline" size="lg" block>
          <GitHubIcon /> GitHub
        </Button>
      </div>
      <Button variant="outline" size="lg" block>
        <PasskeyIcon /> Use a passkey
      </Button>
      <Divider>or</Divider>
      <Field label="Email">
        <Input inputSize="lg" placeholder="you@company.com" />
      </Field>
      <Field
        label="Password"
        labelAction={
          <span className="text-[12px] text-tint">Forgot password?</span>
        }
      >
        <PasswordInput inputSize="lg" />
      </Field>
      <Button size="lg" block>
        Sign in
      </Button>
      <p className="text-center text-[12px] text-muted-foreground">
        New here?{" "}
        <span className="font-[550] text-tint">Create an account</span>
      </p>
    </div>
  );
}

function Pricing() {
  const [period, setPeriod] = useState("yearly");
  const tiers = [plans.free, plans.pro, plans.team];
  const monthly = { free: 0, pro: 19, team: 49 } as const;
  return (
    <div className="grid w-full gap-5">
      <div className="flex justify-center">
        <Segmented
          type="single"
          value={period}
          onValueChange={(value) => value && setPeriod(value)}
          className="w-60"
        >
          <SegmentedItem value="monthly">Monthly</SegmentedItem>
          <SegmentedItem value="yearly">
            Yearly <span className="text-success">2 months free</span>
          </SegmentedItem>
        </Segmented>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        {tiers.map((plan) => {
          const featured = plan.id === "pro";
          const price =
            period === "yearly"
              ? Math.round((monthly[plan.id] * 10) / 12)
              : monthly[plan.id];
          return (
            <div
              key={plan.id}
              className={cn(
                "relative grid content-start gap-4 rounded-2xl border bg-card p-5 shadow-card",
                featured
                  ? "border-tint shadow-[0_0_0_1px_var(--fr-tint),0_12px_32px_-12px_rgb(0_153_255/0.35)]"
                  : "border-(--fr-card-border)",
              )}
            >
              {featured && (
                <Badge
                  variant="tint"
                  className="absolute -top-2.5 left-5 h-5 rounded-full bg-tint px-2 text-white"
                >
                  Most popular
                </Badge>
              )}
              <div className="grid gap-1">
                <p className="font-[600] text-[14px] text-foreground">
                  {plan.name}
                </p>
                <p className="text-muted-foreground">{plan.description}</p>
              </div>
              <p className="flex items-baseline gap-1">
                <span className="font-[650] text-[30px] text-foreground tracking-[-0.03em]">
                  ${price}
                </span>
                <span className="text-muted-foreground">
                  / month
                  {plan.id !== "free" && period === "yearly"
                    ? ", billed yearly"
                    : ""}
                </span>
              </p>
              <Button
                variant={featured ? "primary" : "secondary"}
                block
                size="lg"
              >
                {plan.trialDays
                  ? `Start ${plan.trialDays}-day free trial`
                  : "Get started"}
              </Button>
              <ul className="grid gap-2">
                {[
                  `${plan.entitlements.seats} ${plan.entitlements.seats === 1 ? "seat" : "seats"}`,
                  plan.entitlements.projects
                    ? `${plan.entitlements.projects} projects`
                    : "Unlimited projects",
                  ...plan.entitlements.features.map(
                    (feature) =>
                      ({
                        apiAccess: "API access",
                        prioritySupport: "Priority support",
                        auditLog: "Audit log",
                      })[feature],
                  ),
                ].map((line) => (
                  <li
                    key={line}
                    className="flex items-center gap-2 text-foreground"
                  >
                    <Check
                      className="size-3.5 text-success"
                      strokeWidth={2.5}
                    />
                    {line}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
      <p className="text-center text-(--fr-text-muted) text-[11px]">
        No card needed for the trial. Cancel any time in two clicks.
      </p>
    </div>
  );
}

function Notifications() {
  return (
    <Card className="w-full max-w-120">
      <CardHeader
        icon={<Bell />}
        title="Notifications"
        description="Choose what we email you about. Security emails always send."
      />
      <CardContent className="grid gap-0 divide-y divide-(--fr-card-border) py-0">
        {[
          {
            label: "Product updates",
            detail: "New features, once a month",
            on: true,
          },
          {
            label: "Team activity",
            detail: "When someone joins or leaves",
            on: true,
          },
          { label: "Tips", detail: "Getting more out of the app", on: false },
        ].map((item) => (
          <div
            key={item.label}
            className="flex items-center justify-between gap-4 py-3"
          >
            <label
              htmlFor={`ds-notify-${item.label}`}
              className="grid cursor-pointer gap-0.5"
            >
              <span className="font-[550] text-foreground">{item.label}</span>
              <span className="text-muted-foreground">{item.detail}</span>
            </label>
            <Switch
              id={`ds-notify-${item.label}`}
              defaultChecked={item.on}
              onCheckedChange={() => toast.success("Preference saved")}
            />
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function InviteForm() {
  return (
    <Card className="w-full max-w-120">
      <CardHeader
        icon={<Mail />}
        title="Invite people"
        description="They'll get an email to join Acme."
      />
      <CardContent className="grid gap-2">
        <div className="flex gap-2">
          <Input
            placeholder="teammate@company.com"
            aria-label="Email"
            className="flex-1"
          />
          <Select defaultValue="member">
            <SelectTrigger aria-label="Role" className="w-28">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="member">Member</SelectItem>
              <SelectItem value="admin">Admin</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </CardContent>
      <CardFooter hint="3 of 5 seats used">
        <Button onClick={() => toast.success("Invitation sent")}>
          Send invitation
        </Button>
      </CardFooter>
    </Card>
  );
}

export function Patterns() {
  const theme = useUiStore((state) => state.theme);
  const setTheme = useUiStore((state) => state.setTheme);
  const [active, setActive] = useState("acme");
  const [otp, setOtp] = useState("");
  return (
    <Section
      id="patterns"
      index={9}
      title="Patterns"
      description="Components composed into the screens every SaaS needs. These are the real views from the app, fed sample data."
    >
      <DemoGrid columns={2}>
        <Demo
          name="Sign-in"
          hint="Fastest methods first, the last-used one marked, email last. One primary button."
          stageClassName="py-10"
        >
          <AuthCard />
        </Demo>
        <div className="grid content-start gap-4">
          <Demo
            name="OrgSwitcherMenu"
            hint="Every workspace a click away, with create and invite inside."
          >
            <div className="w-64 rounded-xl border border-(--fr-card-border) bg-panel p-1.5">
              <OrgSwitcherMenu
                organisations={organisations}
                activeId={active}
                plan="Pro"
                onSelect={setActive}
                onCreate={() => toast("Create workspace")}
                onSettings={() => toast("Workspace settings")}
                onInvite={() => toast("Invite people")}
              />
            </div>
          </Demo>
          <Demo
            name="UserMenuView"
            hint="Who's signed in, settings, theme, other accounts, sign out."
          >
            <div className="w-64 rounded-xl border border-(--fr-card-border) bg-panel p-1.5">
              <UserMenuView
                side="bottom"
                user={{ name: "Ada Lovelace", email: "ada@acme.com" }}
                accounts={[
                  {
                    name: "Ada Lovelace",
                    email: "ada@acme.com",
                    token: "a",
                    current: true,
                  },
                  {
                    name: "Ada (personal)",
                    email: "ada@hey.com",
                    token: "b",
                    current: false,
                  },
                ]}
                theme={theme}
                isAdmin
                news
                onTheme={setTheme}
                onNavigate={(target) => toast(`Go to ${target}`)}
                onCommand={() => toast("Open command menu")}
                onSwitch={() => toast("Switch account")}
                onAddAccount={() => toast("Add another account")}
                onSignOut={() => toast("Signed out (not really)")}
              />
            </div>
          </Demo>
        </div>
        <Demo
          name="Checklist"
          hint="Starts with a tick already earned. Highlights the next step. Dismissible."
          stageClassName="items-stretch"
        >
          <Checklist
            className="w-full max-w-110"
            title="Get started"
            description="A few steps to get the most out of your workspace."
            items={[
              { id: "account", title: "Create your account", done: true },
              { id: "verify", title: "Verify your email", done: true },
              {
                id: "workspace",
                title: "Create a workspace",
                done: false,
                description: "Where your team, projects and billing live.",
                onSelect: () => toast("Create workspace"),
              },
              {
                id: "invite",
                title: "Invite a teammate",
                done: false,
                description: "Work is better together.",
                onSelect: () => toast("Invite"),
              },
              {
                id: "secure",
                title: "Secure your account",
                done: false,
                description: "Add a passkey or two-factor.",
                onSelect: () => toast("Security"),
              },
            ]}
          />
        </Demo>
        <Demo
          name="Two-factor challenge"
          hint="Six boxes, paste and autofill, submits itself. A way out with backup codes."
        >
          <div className="grid w-full max-w-72 gap-4">
            <div className="grid gap-1">
              <p className="font-[600] text-[16px] text-foreground">
                Enter your code
              </p>
              <p className="text-muted-foreground">
                From your authenticator app.
              </p>
            </div>
            <OtpInput
              value={otp}
              onChange={setOtp}
              aria-label="Sample code"
              onComplete={() => toast.success("Verified")}
            />
            <Button variant="link" className="justify-self-start">
              Use a backup code instead
            </Button>
          </div>
        </Demo>
        <Demo
          name="Upgrade nudge"
          hint="In context, owners only, trial first. Never a pop-up."
          stageClassName="items-stretch"
        >
          <div className="relative w-64 overflow-hidden rounded-xl border border-(--fr-card-border) bg-card p-3 shadow-card">
            <div
              aria-hidden
              className="pointer-events-none absolute -top-10 -right-10 size-28 rounded-full bg-tint/15 blur-2xl"
            />
            <p className="flex items-center gap-1.5 font-[550] text-foreground">
              <Zap className="size-3.5 fill-tint text-tint" /> Upgrade to Pro
            </p>
            <p className="mt-1 text-[11px] text-muted-foreground leading-[1.5]">
              Try every Pro feature free for 14 days. Cancel any time.
            </p>
            <Button size="sm" block className="mt-2.5">
              Start free trial
            </Button>
          </div>
        </Demo>
        <Demo
          name="Backup codes"
          hint="Copy and download, so they actually get saved."
        >
          <div className="w-full max-w-72">
            <BackupCodes
              codes={[
                "k3v9q-7xw2m",
                "p8d4n-2hr6t",
                "b5m1z-9qk3c",
                "w7f2j-4ns8x",
                "t1c6y-8pd5v",
                "h9r3g-6mb2k",
              ]}
            />
          </div>
        </Demo>
        <Demo
          name="Settings card"
          hint="Switches save instantly and confirm with a toast."
          stageClassName="items-stretch"
        >
          <Notifications />
        </Demo>
        <Demo
          name="Invite"
          hint="Email and role in one row; seats left in the footer."
          stageClassName="items-stretch"
        >
          <InviteForm />
        </Demo>
        <Demo
          name="Pricing"
          span={2}
          className="md:col-span-2"
          hint="Three tiers, the middle one featured, yearly savings shown as months free, the trial on the button."
          stageClassName="p-6 sm:p-10"
        >
          <Pricing />
        </Demo>
        <Demo
          name="Account switcher row"
          span={2}
          className="md:col-span-2"
          stageClassName="items-stretch"
          hint="Multi-session: several accounts in one browser, one click to switch."
        >
          <div className="w-full max-w-120 divide-y divide-(--fr-card-border) rounded-lg border border-(--fr-card-border) bg-card">
            <ListRow
              title="Ada Lovelace"
              description="ada@acme.com"
              trailing={<Badge variant="success">Current</Badge>}
            />
            <ListRow
              title="Ada (personal)"
              description="ada@hey.com"
              trailing={
                <Button size="sm" variant="secondary">
                  Switch
                </Button>
              }
            />
          </div>
        </Demo>
      </DemoGrid>
      <Guidance
        dos={[
          "Put social sign-in and passkeys above the email form, and mark the method used last time.",
          "Ask one personalisation question in onboarding, then use it.",
          "Let people skip invites, and make it easy to come back to them.",
          "Show the trial on the upgrade button, and say no card is needed.",
        ]}
        donts={[
          "Ask for a company size, phone number and role before people see the product.",
          "Force email verification before the first look around.",
          "Hide the free plan or make cancelling hard.",
          "Interrupt work with upgrade pop-ups.",
        ]}
      />
    </Section>
  );
}
