/*
 * New overlay (PRD 79, part C): what it starts with (a newsletter signup
 * around a Form, a promotion, or a blank one), how it shows (a modal, a
 * drawer or a banner) and its name. Creating it opens the page editor.
 */
import {
  type OverlayCreate,
  type OverlayKind,
  type OverlayStarter,
  overlayCreateSchema,
  overlaySummarySchema,
} from "@repo/contracts";
import {
  Button,
  Field,
  Input,
  RadioCards,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  Mail,
  Megaphone,
  PanelBottom,
  PanelRight,
  RectangleHorizontal,
  Square,
} from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";
import { post } from "../../lib/api";
import { formsOptions } from "../forms/api";
import { adminKey } from "./queries";

const starters: {
  value: OverlayStarter;
  label: string;
  description: string;
  icon: ReactNode;
  name: string;
  kind: OverlayKind;
}[] = [
  {
    value: "newsletter",
    label: "Newsletter signup",
    description:
      "A form for email addresses, shown as visitors head to leave, once a week at most.",
    icon: <Mail />,
    name: "Newsletter signup",
    kind: "modal",
  },
  {
    value: "promo",
    label: "Promotion",
    description:
      "A line and a button across the page after 3 seconds, once a visit. No cookies.",
    icon: <Megaphone />,
    name: "Promotion",
    kind: "banner",
  },
  {
    value: "blank",
    label: "Blank",
    description:
      "A heading, a line and two buttons to make your own, opened by a link.",
    icon: <Square />,
    name: "Overlay",
    kind: "modal",
  },
];

const kinds: {
  value: OverlayKind;
  label: string;
  description: string;
  icon: ReactNode;
}[] = [
  {
    value: "modal",
    label: "Modal",
    description: "A card over the dimmed page.",
    icon: <RectangleHorizontal />,
  },
  {
    value: "drawer",
    label: "Drawer",
    description: "A panel from the side or the bottom.",
    icon: <PanelRight />,
  },
  {
    value: "banner",
    label: "Banner",
    description: "A bar across the page that leaves it usable.",
    icon: <PanelBottom />,
  },
];

const newForm = "new";

export default function NewOverlayPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [starter, setStarter] = useState<OverlayStarter>("newsletter");
  const [kind, setKind] = useState<OverlayKind>("modal");
  const [title, setTitle] = useState("Newsletter signup");
  const [formId, setFormId] = useState(newForm);
  const [error, setError] = useState<string | null>(null);
  const forms = useQuery({
    ...formsOptions,
    enabled: starter === "newsletter",
  });
  const create = useMutation({
    mutationFn: (input: OverlayCreate) =>
      post("/api/admin/overlays", overlaySummarySchema, input),
    onSuccess: (overlay) => {
      void queryClient.invalidateQueries({ queryKey: adminKey });
      toast.success(`Created ${overlay.title}`);
      void navigate({
        to: "/admin/pages/$pageId/edit",
        params: { pageId: overlay.id },
      });
    },
    onError: (failure) => toast.error(failure.message),
  });

  const pickStarter = (value: OverlayStarter) => {
    const from = starters.find((item) => item.value === starter);
    const to = starters.find((item) => item.value === value);
    setStarter(value);
    if (!to) return;
    setKind(to.kind);
    // A name still as the last starter left it follows the new one.
    if (!title.trim() || title === from?.name) setTitle(to.name);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const input = {
      title,
      kind,
      starter,
      ...(starter === "newsletter" && formId !== newForm ? { formId } : {}),
    };
    const parsed = overlayCreateSchema.safeParse(input);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the name");
      document.getElementById("overlay-title")?.focus();
      return;
    }
    setError(null);
    create.mutate(input);
  };

  const live = (forms.data?.forms ?? []).filter(
    (form) => form.status !== "closed",
  );
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-12.75 shrink-0 items-center gap-2 border-border border-b px-2.5">
        <Button asChild variant="ghost" size="icon" aria-label="All overlays">
          <Link to="/admin/overlays">
            <ArrowLeft />
          </Link>
        </Button>
        <h1 className="font-[550] text-[12px] text-foreground">New overlay</h1>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <form
          className="mx-auto grid max-w-[880px] gap-7 p-5"
          onSubmit={submit}
          noValidate
        >
          <fieldset className="grid gap-2.5">
            <legend className="mb-2.5 grid gap-1">
              <span className="font-[550] text-[14px] text-foreground">
                Start from
              </span>
              <span className="text-muted-foreground">
                Every layer is yours to change in the editor. Nothing shows on
                your site until you publish.
              </span>
            </legend>
            <RadioCards
              aria-label="Start from"
              columns={3}
              value={starter}
              onValueChange={(value) => pickStarter(value as OverlayStarter)}
              options={starters}
            />
          </fieldset>
          <fieldset className="grid gap-2.5">
            <legend className="mb-2.5 font-[550] text-[14px] text-foreground">
              How it shows
            </legend>
            <RadioCards
              aria-label="How it shows"
              columns={3}
              value={kind}
              onValueChange={(value) => setKind(value as OverlayKind)}
              options={kinds}
            />
          </fieldset>
          <div className="grid max-w-[420px] gap-5">
            <Field
              label="Name"
              htmlFor="overlay-title"
              error={error}
              hint="Only shown in Admin. Its link takes the name, like #overlay-newsletter-signup."
            >
              <Input
                id="overlay-title"
                value={title}
                maxLength={200}
                aria-invalid={error ? true : undefined}
                onChange={(event) => {
                  setTitle(event.target.value);
                  if (error) setError(null);
                }}
              />
            </Field>
            {starter === "newsletter" && (
              <Field
                label="Form"
                htmlFor="overlay-form"
                hint="Answers land in the form's inbox, marked with this overlay."
              >
                <Select value={formId} onValueChange={setFormId}>
                  <SelectTrigger id="overlay-form" aria-label="Form">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={newForm}>
                      A new newsletter form
                    </SelectItem>
                    {live.map((form) => (
                      <SelectItem key={form.id} value={form.id}>
                        {form.name}
                        {form.status === "draft" ? " (draft)" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            )}
            <div>
              <Button type="submit" loading={create.isPending}>
                Create overlay
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
