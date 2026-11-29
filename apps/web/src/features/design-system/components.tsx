import {
  Alert,
  Avatar,
  AvatarGroup,
  Badge,
  Banner,
  Button,
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  Checkbox,
  CheckboxField,
  Coachmark,
  ConfirmAction,
  CopyField,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  Identity,
  Input,
  InputGroup,
  Kbd,
  ListRow,
  Metric,
  OtpInput,
  PasswordInput,
  PasswordStrength,
  Popover,
  PopoverContent,
  PopoverTrigger,
  PrefixedInput,
  Progress,
  ProgressRing,
  RadioCards,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Sparkline,
  Spinner,
  Steps,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  Tooltip,
  toast,
} from "@repo/ui";
import {
  ArrowRight,
  Bell,
  Building2,
  Copy,
  CreditCard,
  Inbox,
  Mail,
  MoreHorizontal,
  Plus,
  Search,
  Settings,
  Trash2,
  User,
  Users,
  Zap,
} from "lucide-react";
import { useState } from "react";
import { Demo, DemoGrid, Guidance, Section } from "./section";

export function Buttons() {
  const [loading, setLoading] = useState(false);
  return (
    <Section
      id="buttons"
      index={2}
      title="Buttons"
      description="One primary action per view. Everything else steps down a level: secondary for alternatives, ghost for low-stakes actions, danger only where something is lost."
    >
      <DemoGrid>
        <Demo
          name="variant"
          span={2}
          hint="primary · secondary · outline · tinted · ghost · link · danger · danger-solid"
        >
          <Button>Start free trial</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="outline">Outline</Button>
          <Button variant="tinted">Tinted</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="link">Link</Button>
          <Button variant="danger">Danger</Button>
          <Button variant="danger-solid">Delete</Button>
        </Demo>
        <Demo
          name="size"
          hint="sm · default (30px) · lg (40px, auth and onboarding)"
        >
          <Button size="sm">Small</Button>
          <Button>Default</Button>
          <Button size="lg">Large</Button>
        </Demo>
        <Demo
          name="loading"
          hint="Keeps its width, shows a spinner, sets aria-busy."
        >
          <Button
            loading={loading}
            onClick={() => {
              setLoading(true);
              setTimeout(() => setLoading(false), 1600);
            }}
          >
            Save changes
          </Button>
          <Button variant="secondary" loading>
            Saving
          </Button>
        </Demo>
        <Demo
          name="icon"
          hint="Always with an aria-label, and a tooltip when the icon isn't obvious."
        >
          <Tooltip content="Notifications">
            <Button size="icon" variant="ghost" aria-label="Notifications">
              <Bell />
            </Button>
          </Tooltip>
          <Tooltip content="Settings">
            <Button size="icon" variant="secondary" aria-label="Settings">
              <Settings />
            </Button>
          </Tooltip>
          <Button size="icon-lg" aria-label="Add">
            <Plus />
          </Button>
        </Demo>
        <Demo
          name="with icon · block · disabled"
          hint="Trailing arrows promise a next step."
        >
          <div className="grid w-full max-w-60 gap-2">
            <Button size="lg" block>
              Continue <ArrowRight />
            </Button>
            <Button variant="secondary" block>
              <Mail /> Email me a link
            </Button>
            <Button block disabled>
              Disabled
            </Button>
          </div>
        </Demo>
      </DemoGrid>
      <Guidance
        dos={[
          "Label with the outcome: “Start free trial”, “Create workspace”, “Send invitations”.",
          "Make the primary action the biggest, highest-contrast thing in its area.",
          "Show loading on the button that was pressed, and keep it disabled until done.",
        ]}
        donts={[
          "Use “Submit”, “OK” or “Click here”.",
          "Put two primary buttons side by side.",
          "Disable a submit button without saying what's missing.",
        ]}
      />
    </Section>
  );
}

export function Inputs() {
  const [password, setPassword] = useState("correct horse");
  const [otp, setOtp] = useState("");
  return (
    <Section
      id="inputs"
      index={3}
      title="Inputs and forms"
      description="Labels above fields, hints under them, errors in place of hints. Every field knows its autocomplete so password managers and autofill do the typing."
    >
      <DemoGrid columns={2}>
        <Demo
          name="Field + Input"
          hint="Label, optional hint, error with role=alert."
        >
          <div className="grid w-full max-w-64 gap-3">
            <Field label="Work email" hint="We'll never share it.">
              <Input type="email" placeholder="you@company.com" />
            </Field>
            <Field label="Workspace name" error="Use at least 2 characters.">
              <Input defaultValue="A" aria-invalid />
            </Field>
          </div>
        </Demo>
        <Demo
          name='inputSize="lg"'
          hint="40px, for auth and onboarding where the form is the page."
        >
          <div className="grid w-full max-w-64 gap-3">
            <Field label="Email">
              <Input inputSize="lg" placeholder="you@company.com" />
            </Field>
            <InputGroup
              inputSize="lg"
              leading={<Search />}
              placeholder="Search members"
            />
          </div>
        </Demo>
        <Demo
          name="PasswordInput + PasswordStrength"
          hint="Show/hide toggle, caps-lock warning, live strength."
        >
          <div className="grid w-full max-w-64 gap-2">
            <Field label="Password">
              <PasswordInput
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
              <PasswordStrength password={password} />
            </Field>
          </div>
        </Demo>
        <Demo
          name="OtpInput"
          hint="Paste-friendly, one-time-code autofill, submits itself when full."
        >
          <OtpInput
            value={otp}
            onChange={setOtp}
            onComplete={() => toast.success("Code complete")}
            aria-label="Demo code"
          />
        </Demo>
        <Demo
          name="PrefixedInput · InputGroup"
          hint="Show what the value becomes: an address, a price, a handle."
        >
          <div className="grid w-full max-w-72 gap-3">
            <PrefixedInput
              prefix="app.example.com/"
              defaultValue="acme"
              aria-label="Workspace address"
            />
            <InputGroup
              leading={<Mail />}
              trailing={<Kbd>⏎</Kbd>}
              placeholder="Invite by email"
            />
          </div>
        </Demo>
        <Demo
          name="Select · Textarea"
          hint="Select for 4+ known options; radio cards for fewer, explained."
        >
          <div className="grid w-full max-w-64 gap-3">
            <Select defaultValue="member">
              <SelectTrigger aria-label="Role">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="member">Member</SelectItem>
                <SelectItem value="admin">Admin</SelectItem>
                <SelectItem value="owner">Owner</SelectItem>
              </SelectContent>
            </Select>
            <Textarea placeholder="What are you building?" rows={3} />
          </div>
        </Demo>
      </DemoGrid>
      <Guidance
        dos={[
          "Ask only for what you need now. Name, email and password is a complete sign-up.",
          "Validate on submit, then live once a field has been touched.",
          "Set autocomplete: email, username, current-password, new-password, one-time-code.",
        ]}
        donts={[
          "Use placeholders as labels: they vanish when typing starts.",
          "Make people type their password twice. Offer show/hide instead.",
          "Clear the form when the server returns an error.",
        ]}
      />
    </Section>
  );
}

export function Selection() {
  const [plan, setPlan] = useState("pro");
  const [period, setPeriod] = useState("yearly");
  return (
    <Section
      id="selection"
      index={4}
      title="Selection"
      description="Switches act at once; checkboxes wait for a save. Radio cards explain each choice; segmented controls flip views."
    >
      <DemoGrid>
        <Demo
          name="Switch · Checkbox"
          hint="A switch is a setting that saves itself."
        >
          <div className="grid gap-3">
            <div className="flex items-center gap-2.5">
              <Switch id="ds-switch" defaultChecked />
              <label htmlFor="ds-switch" className="text-foreground">
                Product updates
              </label>
            </div>
            <div className="flex items-center gap-2.5">
              <Checkbox id="ds-checkbox" defaultChecked />
              <label htmlFor="ds-checkbox" className="text-foreground">
                Remember me
              </label>
            </div>
          </div>
        </Demo>
        <Demo
          name="CheckboxField"
          hint="A checkbox with a line explaining the consequence."
        >
          <CheckboxField
            defaultChecked
            label="Trust this browser for 30 days"
            description="We won't ask for a code here again."
            className="max-w-64"
          />
        </Demo>
        <Demo name="Segmented" hint="Two to four mutually exclusive views.">
          <Segmented
            type="single"
            value={period}
            onValueChange={(value) => value && setPeriod(value)}
            className="w-full max-w-56"
          >
            <SegmentedItem value="monthly">Monthly</SegmentedItem>
            <SegmentedItem value="yearly">
              Yearly{" "}
              <Badge variant="success" className="h-4 px-1 text-[10px]">
                -17%
              </Badge>
            </SegmentedItem>
          </Segmented>
        </Demo>
        <Demo
          name="RadioCards"
          span={3}
          hint="Few choices, each worth a sentence. Badges point at the recommended one."
        >
          <RadioCards
            value={plan}
            onValueChange={setPlan}
            columns={3}
            className="w-full max-w-180"
            options={[
              {
                value: "free",
                label: "Free",
                description: "For trying it on your own.",
                icon: <User />,
              },
              {
                value: "pro",
                label: "Pro",
                description: "For small teams doing real work.",
                icon: <Zap />,
                badge: <Badge variant="tint">Popular</Badge>,
              },
              {
                value: "team",
                label: "Team",
                description: "More seats and an audit log.",
                icon: <Users />,
              },
            ]}
          />
        </Demo>
      </DemoGrid>
    </Section>
  );
}

export function FeedbackSection() {
  const [progress, setProgress] = useState(64);
  return (
    <Section
      id="feedback"
      index={5}
      title="Feedback"
      description="Say what happened and what to do next. Inline alerts for things on this page, toasts for things that just finished, banners for things about the whole account."
    >
      <div className="grid gap-3">
        <Alert tone="info" title="Billing is in test mode">
          Use card 4242 4242 4242 4242 with any future date.
        </Alert>
        <Alert tone="success" title="Invitation sent">
          Priya will get an email to join Acme.
        </Alert>
        <Alert
          tone="warning"
          title="Verify your email"
          action={
            <Button size="sm" variant="secondary">
              Resend email
            </Button>
          }
        >
          Verifying lets you accept invitations and keeps your account
          recoverable.
        </Alert>
        <Alert tone="danger">
          Invalid email or password. Check both, or reset your password.
        </Alert>
        <Alert
          tone="promo"
          title="Pro is free for 14 days"
          action={<Button size="sm">Start trial</Button>}
        >
          Every feature, no card needed. Cancel any time.
        </Alert>
        <Banner
          tone="warning"
          action={
            <Button size="sm" variant="secondary">
              Update card
            </Button>
          }
        >
          Your last payment failed. Update your card to keep Pro.
        </Banner>
      </div>
      <DemoGrid>
        <Demo
          name="toast"
          hint="Confirms what just happened. Errors stay until dismissed."
        >
          <Button
            variant="secondary"
            onClick={() => toast.success("Changes saved")}
          >
            Success
          </Button>
          <Button
            variant="secondary"
            onClick={() =>
              toast.error("That code isn't right", {
                description: "Check your authenticator and try again.",
              })
            }
          >
            Error
          </Button>
          <Button
            variant="secondary"
            onClick={() =>
              toast("Member removed", {
                action: {
                  label: "Undo",
                  onClick: () => toast.success("Restored"),
                },
              })
            }
          >
            With undo
          </Button>
        </Demo>
        <Demo
          name="Progress · ProgressRing"
          hint="Show how far, not just that it's busy."
        >
          <div className="grid w-full max-w-56 gap-4">
            <Progress value={progress} label={`${progress}% uploaded`} />
            <Progress label="Loading" />
            <div className="flex items-center gap-3">
              <ProgressRing value={progress} label={`${progress}%`}>
                {Math.round(progress / 20)}/5
              </ProgressRing>
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  setProgress((value) => (value >= 100 ? 0 : value + 12))
                }
              >
                Advance
              </Button>
            </div>
          </div>
        </Demo>
        <Demo
          name="Spinner · Skeleton"
          hint="Skeletons for layout you know; spinners for short waits."
        >
          <div className="grid w-full max-w-56 gap-3">
            <div className="flex items-center gap-3">
              <Skeleton className="size-9 rounded-full" />
              <div className="grid flex-1 gap-1.5">
                <Skeleton className="h-3 w-3/4" />
                <Skeleton className="h-3 w-1/2" />
              </div>
            </div>
            <div className="flex items-center gap-2 text-muted-foreground">
              <Spinner /> Checking availability…
            </div>
          </div>
        </Demo>
        <Demo
          name="Badge"
          hint="Status at a glance. Keep it to one or two words."
        >
          <Badge variant="success">Active</Badge>
          <Badge variant="tint">Pro</Badge>
          <Badge variant="outline">Invited</Badge>
          <Badge>12</Badge>
        </Demo>
        <Demo
          name="EmptyState"
          span={2}
          hint="Every empty list explains itself and offers the first action."
        >
          <EmptyState
            icon={<Inbox />}
            title="No invitations yet"
            description="Invite a teammate and they'll show up here until they join."
            action={
              <Button>
                <Plus /> Invite people
              </Button>
            }
            secondary={<Button variant="ghost">Copy invite link</Button>}
          />
        </Demo>
      </DemoGrid>
      <Guidance
        dos={[
          "Write errors as what happened plus what to do: “That code expired. Ask for a new one.”",
          "Offer undo for reversible actions instead of a confirmation dialog.",
          "Use skeletons shaped like the content that's loading.",
        ]}
        donts={[
          "Show raw error codes or stack traces.",
          "Toast errors the person needs to act on — put them next to the field.",
          "Block the whole page with a spinner for a partial update.",
        ]}
      />
    </Section>
  );
}

export function Overlays() {
  return (
    <Section
      id="overlays"
      index={6}
      title="Overlays"
      description="Menus for actions on a thing, popovers for a little extra, dialogs for a focused task. All trap focus, close on Escape and return focus where it came from."
    >
      <DemoGrid>
        <Demo
          name="DropdownMenu"
          hint="Actions on a row or object, with shortcuts."
        >
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="secondary"
                size="icon"
                aria-label="Member actions"
              >
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-52">
              <DropdownMenuLabel>Priya Shah</DropdownMenuLabel>
              <DropdownMenuItem>
                <User /> View profile
              </DropdownMenuItem>
              <DropdownMenuItem>
                <Copy /> Copy email{" "}
                <DropdownMenuShortcut>⌘C</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive">
                <Trash2 /> Remove from team
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </Demo>
        <Demo
          name="Dialog"
          hint="A focused task with its own title. Primary action bottom right."
        >
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="secondary">Invite people</Button>
            </DialogTrigger>
            <DialogContent className="max-w-100">
              <div className="grid gap-4">
                <div className="grid gap-1">
                  <DialogTitle>Invite people</DialogTitle>
                  <DialogDescription>
                    They'll get an email to join Acme.
                  </DialogDescription>
                </div>
                <Field label="Email">
                  <Input placeholder="teammate@company.com" />
                </Field>
                <DialogFooter>
                  <Button>Send invitation</Button>
                </DialogFooter>
              </div>
            </DialogContent>
          </Dialog>
        </Demo>
        <Demo
          name="ConfirmAction"
          hint="Only for what can't be undone. Name the thing being lost."
        >
          <ConfirmAction
            title="Delete Acme?"
            description="This deletes the workspace, its members and its data. It can't be undone."
            confirmLabel="Delete workspace"
            onConfirm={() => toast.success("Deleted (not really)")}
          >
            Delete workspace
          </ConfirmAction>
        </Demo>
        <Demo
          name="Popover"
          hint="Light, dismissible detail. No forms longer than one field."
        >
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="ghost">
                <Zap /> 3 projects left
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-64">
              <div className="grid gap-2">
                <p className="font-[550] text-foreground">
                  You've used 22 of 25 projects
                </p>
                <Progress value={88} label="22 of 25 projects" />
                <Button size="sm" className="justify-self-start">
                  Upgrade to Team
                </Button>
              </div>
            </PopoverContent>
          </Popover>
        </Demo>
        <Demo
          name="Tooltip"
          hint="Names an icon or explains a disabled control. Never essential info."
        >
          <Tooltip content="Copied to your clipboard" side="top">
            <Button variant="secondary">Hover me</Button>
          </Tooltip>
        </Demo>
        <Demo
          name="Command menu"
          hint="⌘K anywhere in the app: pages, workspaces, actions."
        >
          <div className="flex items-center gap-1.5 text-muted-foreground">
            Press <Kbd>⌘</Kbd>
            <Kbd>K</Kbd> in the app
          </div>
        </Demo>
      </DemoGrid>
    </Section>
  );
}

export function Navigation() {
  const [step, setStep] = useState(1);
  return (
    <Section
      id="navigation"
      index={7}
      title="Navigation"
      description="Where am I, where can I go, how far along am I. Navigable state lives in the URL so back, refresh and sharing all work."
    >
      <DemoGrid>
        <Demo
          name="Steps"
          span={3}
          hint="For flows of three to five steps. Done steps get a tick."
        >
          <div className="grid justify-items-center gap-4">
            <Steps
              steps={["About you", "Workspace", "Invite", "Done"]}
              current={step}
            />
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={step === 0}
                onClick={() => setStep(step - 1)}
              >
                Back
              </Button>
              <Button
                size="sm"
                disabled={step === 3}
                onClick={() => setStep(step + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        </Demo>
        <Demo
          name="Coachmark"
          span={2}
          hint="One stop of a guided tour, beside what it explains. A popover on wide screens, a bottom sheet on phones, centred when its target is missing. Esc skips, the arrows move."
        >
          <Coachmark
            title="Start a test from a template"
            step={{ number: 2, total: 5 }}
            footer={
              <>
                <Button variant="ghost" className="mr-auto">
                  Skip tour
                </Button>
                <Button variant="secondary">Back</Button>
                <Button>Next</Button>
              </>
            }
          >
            A template builds Variant B from the published page for you.
          </Coachmark>
        </Demo>
        <Demo name="Kbd" hint="Teach shortcuts where the action lives.">
          <Kbd>⌘</Kbd>
          <Kbd>K</Kbd>
          <Kbd>esc</Kbd>
          <Kbd>↵</Kbd>
        </Demo>
        <Demo
          name="Tabs"
          span={2}
          hint="Sibling views of one thing. The selected tab is in the URL (?tab=security)."
        >
          <Tabs defaultValue="security" className="grid w-full max-w-120 gap-3">
            <TabsList className="border-(--fr-card-border) border-b pb-px">
              <TabsTrigger value="profile">Profile</TabsTrigger>
              <TabsTrigger value="security">Security</TabsTrigger>
              <TabsTrigger value="sessions">Sessions</TabsTrigger>
            </TabsList>
            <TabsContent value="profile" className="text-muted-foreground">
              Name, photo and email.
            </TabsContent>
            <TabsContent value="security" className="text-muted-foreground">
              Password, passkeys, two-factor.
            </TabsContent>
            <TabsContent value="sessions" className="text-muted-foreground">
              Devices and accounts.
            </TabsContent>
          </Tabs>
        </Demo>
      </DemoGrid>
    </Section>
  );
}

const members = [
  { name: "Ada Lovelace", email: "ada@acme.com", role: "Owner", active: "Now" },
  {
    name: "Priya Shah",
    email: "priya@acme.com",
    role: "Admin",
    active: "2h ago",
  },
  {
    name: "Tom Okafor",
    email: "tom@acme.com",
    role: "Member",
    active: "Yesterday",
  },
];

export function DataDisplay() {
  return (
    <Section
      id="data"
      index={8}
      title="Data display"
      description="People, numbers and lists. Faces make teams feel real; numbers come with their trend; rows end in their action."
    >
      <DemoGrid>
        <Demo
          name="Avatar"
          hint="Initials on a colour picked from the name, so it's stable."
        >
          {(["xs", "sm", "md", "lg", "xl"] as const).map((size) => (
            <Avatar key={size} name="Ada Lovelace" size={size} />
          ))}
          <Avatar name="Acme" shape="square" size="lg" />
        </Demo>
        <Demo name="AvatarGroup · Identity" hint="Social proof and who's who.">
          <div className="grid gap-4">
            <AvatarGroup
              people={[
                "Ada Lovelace",
                "Priya Shah",
                "Tom Okafor",
                "Lena Berg",
                "Sam Ruiz",
                "Alex Kim",
              ].map((name) => ({ name }))}
              max={4}
            />
            <Identity
              name="Priya Shah"
              detail="priya@acme.com"
              trailing={<Badge variant="outline">Admin</Badge>}
            />
          </div>
        </Demo>
        <Demo
          name="Metric · Sparkline"
          hint="A number, what it means, and which way it's going."
        >
          <div className="grid w-full max-w-60 gap-2">
            <Metric
              label="Monthly revenue"
              value="$12,480"
              hint="+18% on last month"
            />
            <Sparkline
              values={[4, 6, 5, 8, 7, 9, 12, 11, 14]}
              label="Revenue trend"
            />
          </div>
        </Demo>
        <Demo
          name="Card"
          span={2}
          stageClassName="items-stretch"
          hint="CardHeader with icon and action, content, a footer with hint and buttons."
        >
          <Card className="w-full max-w-120">
            <CardHeader
              icon={<CreditCard />}
              title="Payment method"
              description="Charged on the 1st of each month."
              action={<Badge variant="success">Active</Badge>}
            />
            <CardContent>
              <div className="flex items-center gap-3 rounded-lg bg-(--fr-input) px-3 py-2.5">
                <span className="rounded bg-[#1a1f71] px-1.5 py-0.5 font-[700] text-[10px] text-white italic">
                  VISA
                </span>
                <span className="text-foreground">•••• 4242</span>
                <span className="ml-auto text-muted-foreground">
                  Expires 08/28
                </span>
              </div>
            </CardContent>
            <CardFooter hint="Invoices go to billing@acme.com">
              <Button variant="secondary">Update</Button>
            </CardFooter>
          </Card>
        </Demo>
        <Demo
          name="CopyField"
          hint="Anything people paste elsewhere: keys, links, IDs."
        >
          <CopyField
            value="https://app.example.com/invite/7Fq2xP"
            className="w-full max-w-64"
            aria-label="Invite link"
          />
        </Demo>
        <Demo
          name="ListRow"
          span={2}
          stageClassName="items-stretch"
          hint="Leading visual, title, detail, trailing action. The building block of settings lists."
        >
          <div className="w-full max-w-120 divide-y divide-(--fr-card-border) rounded-lg border border-(--fr-card-border) bg-card">
            <ListRow
              leading={<Avatar name="Acme" shape="square" size="md" />}
              title="Acme"
              description="12 members · Pro"
              trailing={
                <Button size="sm" variant="secondary">
                  Open
                </Button>
              }
            />
            <ListRow
              leading={<Avatar name="Side project" shape="square" size="md" />}
              title="Side project"
              description="Just you · Free"
              trailing={
                <Button size="sm" variant="ghost">
                  <Building2 /> Switch
                </Button>
              }
            />
          </div>
        </Demo>
        <Demo
          name="Table"
          span={3}
          stageClassName="items-stretch p-0 sm:p-6"
          hint="Dense data with a clear first column. Row actions at the end."
        >
          <div className="w-full overflow-x-auto rounded-lg border border-(--fr-card-border) bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Member</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Last active</TableHead>
                  <TableHead className="w-10">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {members.map((member) => (
                  <TableRow key={member.email}>
                    <TableCell>
                      <Identity
                        name={member.name}
                        detail={member.email}
                        size="sm"
                      />
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={member.role === "Owner" ? "tint" : "outline"}
                      >
                        {member.role}
                      </Badge>
                    </TableCell>
                    <TableCell>{member.active}</TableCell>
                    <TableCell>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Actions for ${member.name}`}
                      >
                        <MoreHorizontal />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Demo>
      </DemoGrid>
    </Section>
  );
}
