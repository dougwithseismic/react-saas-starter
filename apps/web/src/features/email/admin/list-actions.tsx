/*
 * What Admin → Emails can do besides open an email (PRD 146, part B): start
 * a campaign, a template, a post or an automation; send a test of an
 * account email or report to yourself; rename or delete a saved template.
 * None of it shows to the demo login.
 */
import {
  type EmailListItem,
  emailSavedTemplateSchema,
  emailTemplateTestResultSchema,
} from "@repo/contracts";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  Dialog,
  DialogContent,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ChevronDown,
  LayoutTemplate,
  Megaphone,
  MoreHorizontal,
  Newspaper,
  Pencil,
  Plus,
  Send,
  Trash2,
  Workflow,
} from "lucide-react";
import { useState } from "react";
import { Loading } from "../../../components/query-state";
import { post, remove } from "../../../lib/api";
import { queryClient } from "../../../lib/query-client";
import {
  emailCatalogApi,
  emailLibraryApi,
  emailLibraryItemApi,
  emailLibraryKey,
  emailLibraryOptions,
} from "../queries";
import { TemplateNameForm } from "../templates";
import { emailListOptions } from "./list-queries";

const refreshList = () => {
  void queryClient.invalidateQueries({ queryKey: emailListOptions.queryKey });
  void queryClient.invalidateQueries({ queryKey: emailLibraryKey });
};

/** What the New menu starts here; the rest open where they're made. */
export type NewEmail = "campaign" | "template";

/** The toolbar's New menu: each kind of email, started where it's made. */
export function NewEmailMenu({
  view,
  onNew,
}: {
  /** In Campaigns or Templates, New makes one of those, no menu. */
  view?: string;
  onNew: (kind: NewEmail) => void;
}) {
  if (view === "campaigns" || view === "templates") {
    const kind = view === "campaigns" ? "campaign" : "template";
    return (
      <Button onClick={() => onNew(kind)}>
        <Plus />
        <span className="max-sm:sr-only">New {kind}</span>
      </Button>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button aria-label="New email">
          <Plus />
          <span className="max-sm:sr-only">New</span>
          <ChevronDown className="max-sm:hidden" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-52">
        <DropdownMenuItem onSelect={() => onNew("campaign")}>
          <Megaphone />
          Campaign
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/admin/newsletter">
            <Newspaper />
            Newsletter post
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/admin/automations/people">
            <Workflow />
            Automation
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => onNew("template")}>
          <LayoutTemplate />
          Template
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A new saved template, named here and built in the email builder. */
export function NewTemplateDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {open && (
          <TemplateNameForm
            title="New template"
            description="Something posts, campaigns and automation emails can start from. Name it, then build it."
            submitLabel="Create template"
            initialName=""
            save={(name) =>
              post(emailLibraryApi, emailSavedTemplateSchema, {
                name,
                subject: "",
                preheader: "",
                body: "",
              })
            }
            onSaved={(saved) => {
              refreshList();
              // The builder finds it in the library it has, without a refetch.
              queryClient.setQueryData(
                emailLibraryOptions.queryKey,
                (current) =>
                  current
                    ? { ...current, saved: [...current.saved, saved] }
                    : current,
              );
              void navigate({
                href: `/admin/email/library/${encodeURIComponent(saved.id)}`,
              });
            }}
            onDone={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Whether an email has anything for its row's menu. */
export const hasEmailActions = (email: EmailListItem) =>
  email.ref.kind === "account" ||
  email.ref.kind === "report" ||
  email.ref.kind === "saved";

/** A row's own actions: a test to yourself, or a saved template's name. */
export function EmailRowMenu({ email }: { email: EmailListItem }) {
  const [dialog, setDialog] = useState<"rename" | "delete" | null>(null);
  const test = useMutation({
    mutationFn: () =>
      post(
        `${emailCatalogApi}/${encodeURIComponent(email.id)}/test`,
        emailTemplateTestResultSchema,
      ),
    onSuccess: ({ to }) => toast.success(`A test went to ${to}`),
    onError: (error) => toast.error(error.message),
  });
  const { ref } = email;
  const saved = ref.kind === "saved" ? ref.templateId : null;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={`More for ${email.name}`}
            title="More"
            data-row-control=""
          >
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {saved ? (
            <>
              <DropdownMenuItem onSelect={() => setDialog("rename")}>
                <Pencil />
                Rename
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                onSelect={() => setDialog("delete")}
              >
                <Trash2 />
                Delete
              </DropdownMenuItem>
            </>
          ) : (
            <DropdownMenuItem
              disabled={test.isPending}
              onSelect={() => test.mutate()}
            >
              <Send />
              Send me a test
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {saved && (
        <>
          <RenameTemplateDialog
            id={saved}
            open={dialog === "rename"}
            onOpenChange={(open) => setDialog(open ? "rename" : null)}
          />
          <DeleteTemplateDialog
            id={saved}
            name={email.name}
            open={dialog === "delete"}
            onOpenChange={(open) => setDialog(open ? "delete" : null)}
          />
        </>
      )}
    </>
  );
}

function RenameTemplateDialog({
  id,
  open,
  onOpenChange,
}: {
  id: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  // A rename saves its words too: read them as they are.
  const library = useQuery({ ...emailLibraryOptions, enabled: open });
  const saved = library.data?.saved.find((each) => each.id === id);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {!open ? null : saved ? (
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
            onSaved={refreshList}
            onDone={() => onOpenChange(false)}
          />
        ) : library.data ? (
          <p className="text-muted-foreground">
            That template isn't there any more.
          </p>
        ) : (
          <Loading />
        )}
      </DialogContent>
    </Dialog>
  );
}

function DeleteTemplateDialog({
  id,
  name,
  open,
  onOpenChange,
}: {
  id: string;
  name: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const deleting = useMutation({
    mutationFn: () => remove(emailLibraryItemApi(id)),
    onSuccess: () => {
      refreshList();
      onOpenChange(false);
      toast.success(`Deleted "${name}"`);
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogTitle>Delete “{name}”?</AlertDialogTitle>
        <AlertDialogDescription>
          New posts and emails can't start from it any more. Those that already
          did keep their words.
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
  );
}
