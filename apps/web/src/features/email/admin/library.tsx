/*
 * Admin → Emails → Templates (PRD 145, part B): what newsletter posts and
 * automation emails start from, each drawn live in the brand. The six
 * starting templates are drawn from what the site has; the saved ones can
 * be renamed or deleted. The demo login reads only.
 */
import {
  type EmailSavedTemplate,
  emailSavedTemplateSchema,
  emailTemplateLimits,
} from "@repo/contracts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  Dialog,
  DialogContent,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Pencil, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { post, remove } from "../../../lib/api";
import { queryClient } from "../../../lib/query-client";
import { relativeTime } from "../../account/shared";
import { useReadOnly } from "../../admin/export-link";
import { ListToolbar } from "../../admin/list";
import {
  emailLibraryItemApi,
  emailLibraryKey,
  emailLibraryOptions,
} from "../queries";
import { TemplateNameForm, TemplateThumbnail } from "../templates";
import { EmailTabs } from "./shared";

export default function AdminEmailLibraryPage() {
  const library = useQuery(emailLibraryOptions);
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar title="Emails" titleOnPhones={false}>
        <EmailTabs current="/admin/email/library" />
      </ListToolbar>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {library.isError ? (
          <div className="p-5">
            <QueryError error={library.error} retry={() => library.refetch()} />
          </div>
        ) : !library.data ? (
          <div className="p-5">
            <Loading />
          </div>
        ) : (
          <div className="mx-auto grid w-full max-w-300 gap-8 px-5 pt-5 pb-10">
            <p className="max-w-170 text-muted-foreground leading-[1.5]">
              What a new{" "}
              <Link
                to="/admin/newsletter"
                className="text-foreground underline"
              >
                newsletter post
              </Link>{" "}
              or an{" "}
              <Link
                to="/admin/automations"
                className="text-foreground underline"
              >
                automation email
              </Link>{" "}
              can start from, drawn in your email design. Save one of your own
              from a post's menu or an automation's email.
            </p>
            <Section
              id="templates-starting"
              title="Starting templates"
              count={library.data.starters.length}
              description="Drawn from what your site has: your latest posts and a product on sale."
            >
              {library.data.starters.map((starter) => (
                <li key={starter.key} className="min-w-0">
                  <article
                    aria-label={starter.name}
                    className="flex h-full flex-col overflow-hidden rounded-lg border border-(--fr-card-border) bg-card"
                  >
                    <TemplateThumbnail
                      id={starter.key}
                      name={starter.name}
                      className="h-52"
                    />
                    <div className="grid gap-0.5 p-3.5">
                      <h3 className="font-[550] text-foreground">
                        {starter.name}
                      </h3>
                      <p className="text-muted-foreground leading-[1.45]">
                        {starter.description}
                      </p>
                    </div>
                  </article>
                </li>
              ))}
            </Section>
            <Section
              id="templates-saved"
              title="Saved templates"
              count={library.data.saved.length}
              description={`Saved by your team, newest first. Up to ${emailTemplateLimits.saved}.`}
            >
              {library.data.saved.length ? (
                library.data.saved.map((saved) => (
                  <li key={saved.id} className="min-w-0">
                    <SavedCard saved={saved} />
                  </li>
                ))
              ) : (
                <li className="text-muted-foreground sm:col-span-2 xl:col-span-3">
                  None yet. In a post, choose Save as a template… from its menu;
                  in an automation, Save as a template on its email.
                </li>
              )}
            </Section>
          </div>
        )}
      </div>
    </div>
  );
}

function Section({
  id,
  title,
  count,
  description,
  children,
}: {
  id: string;
  title: string;
  count: number;
  description: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="grid gap-3">
      <div className="grid gap-0.5">
        <h2 id={id} className="font-[600] text-[14px] text-foreground">
          {title}{" "}
          <Badge variant="count" className="align-middle">
            {count}
          </Badge>
        </h2>
        <p className="text-muted-foreground">{description}</p>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{children}</ul>
    </section>
  );
}

const refresh = () =>
  void queryClient.invalidateQueries({ queryKey: emailLibraryKey });

function SavedCard({ saved }: { saved: EmailSavedTemplate }) {
  const readOnly = useReadOnly();
  const [dialog, setDialog] = useState<"rename" | "delete" | null>(null);
  const deleting = useMutation({
    mutationFn: () => remove(emailLibraryItemApi(saved.id)),
    onSuccess: () => {
      refresh();
      setDialog(null);
      toast.success(`Deleted "${saved.name}"`);
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <article
      aria-label={saved.name}
      className="flex h-full flex-col overflow-hidden rounded-lg border border-(--fr-card-border) bg-card"
    >
      <TemplateThumbnail
        id={saved.id}
        name={saved.name}
        updatedAt={saved.updatedAt}
        className="h-52"
      />
      <div className="flex flex-1 flex-col gap-2.5 p-3.5">
        <div className="grid gap-0.5">
          <h3 className="font-[550] text-foreground">{saved.name}</h3>
          <p className="text-muted-foreground leading-[1.45]">
            {saved.subject || "No subject"} · Saved{" "}
            {relativeTime(saved.updatedAt)}
            {saved.updatedBy ? ` by ${saved.updatedBy}` : ""}
          </p>
        </div>
        {!readOnly && (
          <div className="mt-auto flex flex-wrap gap-2 pt-1">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setDialog("rename")}
            >
              <Pencil />
              Rename
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setDialog("delete")}
            >
              <Trash2 />
              Delete
            </Button>
          </div>
        )}
      </div>
      <Dialog
        open={dialog === "rename"}
        onOpenChange={(open) => setDialog(open ? "rename" : null)}
      >
        <DialogContent>
          {dialog === "rename" && (
            <RenameForm saved={saved} onDone={() => setDialog(null)} />
          )}
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={dialog === "delete"}
        onOpenChange={(open) => setDialog(open ? "delete" : null)}
      >
        <AlertDialogContent>
          <AlertDialogTitle>Delete “{saved.name}”?</AlertDialogTitle>
          <AlertDialogDescription>
            New posts and emails can't start from it any more. Those that
            already did keep their words.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2">
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                if (!deleting.isPending) deleting.mutate();
              }}
            >
              {deleting.isPending ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </article>
  );
}

function RenameForm({
  saved,
  onDone,
}: {
  saved: EmailSavedTemplate;
  onDone: () => void;
}) {
  return (
    <TemplateNameForm
      title="Rename the template"
      description="Posts and emails see it by this name when they start from it."
      submitLabel="Rename"
      initialName={saved.name}
      save={(name) =>
        post(
          emailLibraryItemApi(saved.id),
          emailSavedTemplateSchema,
          {
            name,
            subject: saved.subject,
            preheader: saved.preheader,
            body: saved.body,
          },
          "PUT",
        )
      }
      onDone={onDone}
    />
  );
}
