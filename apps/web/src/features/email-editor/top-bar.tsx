/*
 * The email's top bar (PRD 146): its subject line and preview text typed
 * in place, with what's left of each, and how it sits in an inbox.
 */
import {
  Button,
  cn,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Segmented,
  SegmentedItem,
  Tooltip,
} from "@repo/ui";
import { Inbox, Mail } from "lucide-react";
import { useEffect, useState } from "react";
import { useReadOnly } from "../admin/export-link";
import { useEmailFrame, wordVariables } from "./canvas";
import { preheaderFieldId, subjectFieldId } from "./checks";
import { useEmailDraft, useEmailSpec } from "./email-editor";

function Line({
  id,
  label,
  value,
  max,
  placeholder,
  strong,
  onChange,
  readOnly,
}: {
  id?: string;
  label: string;
  value: string;
  max: number;
  placeholder: string;
  strong?: boolean;
  onChange: (value: string) => void;
  readOnly: boolean;
}) {
  const near = value.length > max * 0.9;
  // Typing "{{" lists the email's values, as in its words.
  const { variables } = useEmailFrame();
  const typed = !readOnly && wordVariables(variables).length > 0;
  return (
    <label className="group flex h-6 min-w-0 items-baseline gap-2 rounded-md px-1.5 focus-within:bg-input hover:bg-(--fr-input)">
      <span className="w-[4.75rem] shrink-0 text-[11px] text-muted-foreground">
        {label}
      </span>
      <input
        id={id}
        value={value}
        maxLength={max}
        readOnly={readOnly}
        placeholder={placeholder}
        aria-label={label}
        spellCheck
        data-token-suggest={typed ? "{{" : undefined}
        onChange={(event) => onChange(event.target.value)}
        // The canvas's shortcuts never see these keys. Enter and Escape keep
        // the focus here: on the page, Backspace would delete the block.
        onKeyDown={(event) => event.stopPropagation()}
        // The row is the field: its own box, border and padding would make
        // it taller than the row and cut it off at the window's top.
        className={cn(
          "h-full min-w-0 flex-1 truncate rounded-none border-0 bg-transparent p-0 text-foreground outline-none placeholder:text-muted-foreground",
          strong && "font-[550] placeholder:font-normal",
        )}
      />
      <span
        className={`shrink-0 text-[10px] tabular-nums opacity-0 group-focus-within:opacity-100 ${near ? "text-[#d58a00]" : "text-muted-foreground"}`}
      >
        {value.length}/{max}
      </span>
    </label>
  );
}

/** The subject line and preview text, as the inbox shows them first. */
function EnvelopeFields({ ids = true }: { ids?: boolean }) {
  const spec = useEmailSpec();
  const draft = useEmailDraft();
  // Shut when the email is (sent, on), and for the demo login always.
  const viewer = useReadOnly();
  const readOnly = viewer || !!spec.readOnly;
  return (
    <>
      <Line
        id={ids ? subjectFieldId : undefined}
        label="Subject"
        value={draft.subject}
        max={spec.limits.subject}
        placeholder="Add a subject line"
        strong
        readOnly={readOnly}
        onChange={draft.setSubject}
      />
      <Line
        id={ids ? preheaderFieldId : undefined}
        label="Preview text"
        value={draft.preheader}
        max={spec.limits.preheader}
        placeholder="The line inboxes show after it"
        readOnly={readOnly}
        onChange={draft.setPreheader}
      />
    </>
  );
}

export function EmailEnvelope() {
  return (
    <div
      data-email-envelope
      className="grid w-[min(460px,calc(100vw-730px))] gap-0.5 max-lg:hidden xl:w-[min(460px,calc(100vw-920px))]"
    >
      <EnvelopeFields />
    </div>
  );
}

/** Below 1024, where the top bar has no room in its middle: the same in a popover. */
export function EnvelopeButton() {
  const [open, setOpen] = useState(false);
  const draft = useEmailDraft();
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener("email-editor:subject", show);
    return () => window.removeEventListener("email-editor:subject", show);
  }, []);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Subject line"
          className="lg:hidden"
          data-state={open ? "on" : undefined}
        >
          <Mail />
          {!draft.subject.trim() && (
            <span
              aria-hidden
              className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-destructive"
            />
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="grid w-[min(340px,92vw)] gap-1 p-2"
      >
        <EnvelopeFields ids={false} />
      </PopoverContent>
    </Popover>
  );
}

const senderOf = (from: string) =>
  from.match(/^"?([^"<]+?)"?\s*</)?.[1]?.trim() ||
  from.replace(/\s*\(.*\)$/, "").trim() ||
  "Your site";

/**
 * How it sits in an inbox: Gmail's list and Apple Mail's, each `{{name}}`
 * with its sample, as the canvas draws it.
 */
export function InboxPreview() {
  const spec = useEmailSpec();
  const draft = useEmailDraft();
  const { variables } = useEmailFrame();
  const [app, setApp] = useState<"gmail" | "apple">("gmail");
  const sender = senderOf(draft.from);
  const sampled = (text: string) =>
    text.replace(
      /\{\{\s*([a-zA-Z_]+(?:\.[a-zA-Z]+)?)\s*\}\}/g,
      (token, name: string) => {
        const variable = variables.find((each) => each.name === name);
        return variable ? variable.sample : token;
      },
    );
  const subject = sampled(draft.subject).trim() || "(no subject)";
  const preview =
    sampled(draft.preheader).trim() ||
    "No preview text: the inbox shows the email's first words here instead.";
  return (
    <Popover>
      <Tooltip content="How it looks in an inbox">
        <PopoverTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Inbox preview">
            <Inbox />
          </Button>
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent
        align="end"
        className="grid w-[min(380px,94vw)] gap-3 p-3"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="font-[550] text-foreground">Inbox preview</p>
          <Segmented
            type="single"
            aria-label="Mail app"
            value={app}
            onValueChange={(value) =>
              value && setApp(value as "gmail" | "apple")
            }
          >
            <SegmentedItem value="gmail">Gmail</SegmentedItem>
            <SegmentedItem value="apple">Apple Mail</SegmentedItem>
          </Segmented>
        </div>
        {app === "gmail" ? (
          <div
            data-inbox="gmail"
            className="overflow-hidden rounded-lg border border-[#dadce0] bg-white font-[Roboto,Arial,sans-serif] text-[#202124] text-[13px]"
          >
            <InboxFiller app="gmail" />
            <div className="flex items-center gap-3 bg-[#f2f6fc] px-3 py-2.5">
              <span
                aria-hidden
                className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#1a73e8] font-[500] text-[14px] text-white"
              >
                {sender.slice(0, 1).toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate font-[700]">{sender}</span>
                  <span className="shrink-0 font-[700] text-[12px]">10:24</span>
                </div>
                <p className="truncate">
                  <span className="font-[700]">{subject}</span>
                  <span className="text-[#5f6368]"> – {preview}</span>
                </p>
              </div>
            </div>
            <InboxFiller app="gmail" />
          </div>
        ) : (
          <div
            data-inbox="apple"
            className="overflow-hidden rounded-lg border border-[#e5e5ea] bg-white font-[-apple-system,BlinkMacSystemFont,'Helvetica_Neue',sans-serif] text-[#1c1c1e] text-[13px]"
          >
            <div className="flex gap-2 border-[#e5e5ea] border-b px-3 py-2.5">
              <span
                aria-hidden
                className="mt-1.5 size-2.5 shrink-0 rounded-full bg-[#0a84ff]"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate font-[600] text-[14px]">
                    {sender}
                  </span>
                  <span className="shrink-0 text-[#8e8e93] text-[12px]">
                    10:24
                  </span>
                </div>
                <p className="truncate">{subject}</p>
                <p className="line-clamp-2 text-[#8e8e93] leading-[1.35]">
                  {preview}
                </p>
              </div>
            </div>
            <InboxFiller app="apple" />
          </div>
        )}
        <p className="text-(--fr-text-muted) text-[11px] leading-[1.5]">
          {spec.kind === "account"
            ? "From the server's EMAIL_FROM address."
            : `From ${draft.from}.`}{" "}
          Phones show about 40 characters of the subject and 90 of the preview
          text
          {wordVariables(variables).length > 0
            ? "; values show with their samples, and each reader gets their own."
            : "."}
        </p>
      </PopoverContent>
    </Popover>
  );
}

/** Another email in the list, greyed, so the email sits among others. */
function InboxFiller({ app }: { app: "gmail" | "apple" }) {
  return app === "gmail" ? (
    <div aria-hidden className="flex items-center gap-3 px-3 py-2.5 opacity-45">
      <span className="size-8 shrink-0 rounded-full bg-[#dadce0]" />
      <div className="grid flex-1 gap-1.5">
        <span className="h-2 w-24 rounded bg-[#dadce0]" />
        <span className="h-2 w-full rounded bg-[#e8eaed]" />
      </div>
    </div>
  ) : (
    <div aria-hidden className="grid gap-1.5 px-3 py-2.5 pl-7.5 opacity-45">
      <span className="h-2 w-28 rounded bg-[#d1d1d6]" />
      <span className="h-2 w-3/4 rounded bg-[#e5e5ea]" />
      <span className="h-2 w-full rounded bg-[#e5e5ea]" />
    </div>
  );
}
