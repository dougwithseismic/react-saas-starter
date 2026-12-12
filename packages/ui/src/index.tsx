import type { ReactNode } from "react";
import { Button } from "./components/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "./components/dialog";

export * from "./components/alert";
export * from "./components/avatar";
export * from "./components/badge";
export * from "./components/brand";
export * from "./components/button";
export * from "./components/card";
export * from "./components/chart";
export * from "./components/chrome";
export * from "./components/coachmark";
export * from "./components/combobox";
export * from "./components/data-table";
export * from "./components/dialog";
export * from "./components/feedback";
export * from "./components/form";
export * from "./components/kpi";
export * from "./components/menu";
export * from "./components/overlay";
export * from "./components/separator";
export * from "./components/steps";
export * from "./components/table";
export * from "./components/tabs";
export * from "./components/toast";
export { cn } from "./lib/utils";

export function Panel({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="panel">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

export function Feedback({
  error,
  notice,
}: {
  error?: string | null;
  notice?: string | null;
}) {
  return (
    <>
      {error && (
        <p className="feedback error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="feedback success" role="status">
          {notice}
        </p>
      )}
    </>
  );
}

/** Text worked out only while it's shown. */
function Later({ text }: { text: () => string }) {
  return text();
}

export function ConfirmAction({
  title,
  description,
  children,
  onConfirm,
  disabled = false,
  confirmLabel = "Confirm",
  size,
}: {
  title: string;
  /** A function is called only once the dialog opens. */
  description: string | (() => string);
  children: ReactNode;
  onConfirm: () => void;
  disabled?: boolean;
  confirmLabel?: string;
  /** The trigger's size: "sm" sits in a toolbar of small buttons. */
  size?: "default" | "sm";
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="danger" size={size} disabled={disabled}>
          {children}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription>
          {typeof description === "string" ? (
            description
          ) : (
            <Later text={description} />
          )}
        </AlertDialogDescription>
        <div className="flex justify-end gap-2.5">
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>
            {confirmLabel}
          </AlertDialogAction>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
