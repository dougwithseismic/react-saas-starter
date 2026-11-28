import { Check, Copy } from "lucide-react";
import { type ComponentProps, useEffect, useState } from "react";
import { cn } from "../lib/utils";
import { Button } from "./button";

export function GoogleIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={cn("size-4", className)}>
      <path
        fill="#4285F4"
        d="M23.52 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.58-5.17 3.58-8.81Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.96-1.07 7.94-2.9l-3.88-3.02c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.11A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.29 14.28A7.2 7.2 0 0 1 4.91 12c0-.79.14-1.56.38-2.28V6.61H1.28a12 12 0 0 0 0 10.78l4.01-3.11Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.44-3.44A11.98 11.98 0 0 0 1.28 6.61l4.01 3.11C6.23 6.88 8.88 4.77 12 4.77Z"
      />
    </svg>
  );
}

export function GitHubIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden
      fill="currentColor"
      className={cn("size-4", className)}
    >
      <path d="M12 .3a12 12 0 0 0-3.8 23.38c.6.12.83-.26.83-.57v-2.23c-3.34.73-4.03-1.42-4.03-1.42-.55-1.39-1.33-1.76-1.33-1.76-1.09-.74.08-.73.08-.73 1.2.09 1.84 1.24 1.84 1.24 1.07 1.83 2.81 1.3 3.5 1 .1-.78.42-1.31.76-1.61-2.67-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.13-.3-.54-1.52.12-3.18 0 0 1-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.3-1.55 3.3-1.23 3.3-1.23.66 1.66.25 2.88.12 3.18.77.84 1.24 1.91 1.24 3.22 0 4.61-2.81 5.63-5.48 5.92.43.37.81 1.1.81 2.22v3.29c0 .32.22.7.83.58A12 12 0 0 0 12 .3" />
    </svg>
  );
}

export function PasskeyIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("size-4", className)}
    >
      <circle cx="9" cy="7.5" r="4" />
      <path d="M2.5 20.5v-1A5.5 5.5 0 0 1 8 14h2.5" />
      <circle cx="17.5" cy="12.5" r="2.5" />
      <path d="M17.5 15v6l1.5-1.2M17.5 18.5l1.5-1" />
    </svg>
  );
}

/** A value people copy (an invite link, a code), with a copy button. */
export function CopyField({
  value,
  label = "Copy",
  className,
  ...props
}: Omit<ComponentProps<"input">, "value"> & { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <div
      className={cn(
        "flex h-7.5 items-center gap-1 rounded-md bg-input pl-[7px]",
        className,
      )}
    >
      <input
        readOnly
        value={value}
        onFocus={(event) => event.currentTarget.select()}
        className="h-full min-w-0 flex-1 border-0! bg-transparent! p-0! font-mono text-[11px] text-(--fr-input-text)! outline-none"
        {...props}
      />
      <Button
        variant="ghost"
        size="sm"
        className="mr-0.5"
        onClick={() =>
          void navigator.clipboard.writeText(value).then(() => setCopied(true))
        }
      >
        {copied ? <Check className="text-success" /> : <Copy />}
        {copied ? "Copied" : label}
      </Button>
    </div>
  );
}
