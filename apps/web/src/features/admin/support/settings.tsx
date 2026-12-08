/*
 * Admin → Support → Settings (PRD 140): where the chat bubble shows, on the
 * public site and in the signed-in app. Each switch saves as it's flipped;
 * a save that fails puts it back. The read-only demo sees them, disabled.
 */
import { isReadOnly, type SupportSettings } from "@repo/contracts";
import { Button, SettingsCard, Switch, toast } from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronLeft } from "lucide-react";
import { useId } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { sessionOptions } from "../../auth/queries";
import { AgentSettings } from "./agent-settings";
import {
  saveSupportSettings,
  settingsKey,
  supportSettingsOptions,
} from "./queries";

type Where = keyof SupportSettings;

const switches: readonly {
  field: Where;
  label: string;
  help: string;
  on: string;
  off: string;
}[] = [
  {
    field: "siteChat",
    label: "Chat on the site",
    help: "The bubble on your public pages",
    on: "Your public pages show the chat bubble",
    off: "Your public pages no longer show the chat bubble",
  },
  {
    field: "appChat",
    label: "Chat in the app",
    help: "The bubble in the signed-in app",
    on: "The signed-in app shows the chat bubble",
    off: "The signed-in app no longer shows the chat bubble",
  },
];

function ChatSwitch({
  field,
  label,
  help,
  checked,
  disabled,
  onChange,
}: {
  field: Where;
  label: string;
  help: string;
  checked: boolean;
  disabled: boolean;
  onChange: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <div
      data-find={`support.${field}`}
      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-0.5"
    >
      <label htmlFor={id} className="text-foreground">
        {label}
      </label>
      <Switch
        id={id}
        checked={checked}
        disabled={disabled}
        aria-describedby={`${id}-help`}
        onCheckedChange={onChange}
        className="row-span-2"
      />
      <p id={`${id}-help`} className="text-[12px] text-muted-foreground">
        {help}
      </p>
    </div>
  );
}

function Settings({
  saved,
  readOnly,
}: {
  saved: SupportSettings;
  readOnly: boolean;
}) {
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: ({ next }: { next: SupportSettings; said: string }) =>
      saveSupportSettings(next),
    // The switch moves at once; a save that fails moves it back.
    onMutate: async ({ next }) => {
      await client.cancelQueries({ queryKey: settingsKey });
      const before = client.getQueryData<SupportSettings>(settingsKey);
      client.setQueryData(settingsKey, next);
      return { before };
    },
    onSuccess: (next, { said }) => {
      client.setQueryData(settingsKey, next);
      toast.success(said);
    },
    onError: (failure, _input, context) => {
      if (context?.before) client.setQueryData(settingsKey, context.before);
      toast.error(`Not saved: ${failure.message}`);
    },
  });
  return (
    <SettingsCard
      title="Where the chat shows"
      description="Customers write to you from a chat bubble, and each conversation lands in Support. With both off, the bubble shows nowhere."
      className="gap-4"
    >
      {switches.map((each) => (
        <ChatSwitch
          key={each.field}
          field={each.field}
          label={each.label}
          help={each.help}
          checked={saved[each.field]}
          disabled={readOnly || save.isPending}
          onChange={(on) =>
            save.mutate({
              next: { ...saved, [each.field]: on },
              said: on ? each.on : each.off,
            })
          }
        />
      ))}
    </SettingsCard>
  );
}

export default function AdminSupportSettingsPage() {
  const settings = useQuery(supportSettingsOptions);
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-12.75 shrink-0 items-center gap-1 border-border border-b px-2.5">
        <Button variant="ghost" size="icon" asChild>
          <Link to="/admin/support" aria-label="Back to Support">
            <ChevronLeft />
          </Link>
        </Button>
        <h1 className="font-[550] text-[12px] text-foreground">
          Support settings
        </h1>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid w-full max-w-180 gap-5 px-5 pt-8 pb-20">
          {readOnly && (
            <p role="status" className="text-muted-foreground">
              The read-only demo can't change these.
            </p>
          )}
          {settings.isError ? (
            <QueryError
              error={settings.error}
              retry={() => settings.refetch()}
            />
          ) : settings.isPending ? (
            <Loading />
          ) : (
            <Settings saved={settings.data} readOnly={readOnly} />
          )}
          <AgentSettings readOnly={readOnly} />
        </div>
      </div>
    </div>
  );
}
