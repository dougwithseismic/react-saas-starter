/*
 * Short links: /r/<key> lands on any path of the site, deep into a page if
 * the path carries a query or a #fragment, and counts under the key as the
 * campaign tag. Affiliates manage their own here; admins manage anyone's
 * with the same panel, without the group's limit.
 */
import {
  type AffiliateLink,
  type CreateLink,
  createLinkSchema,
  linkListSchema,
  sitePathSchema,
} from "@repo/contracts";
import {
  Button,
  ConfirmAction,
  Panel,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui";
import { useMutation } from "@tanstack/react-query";
import { type FormEvent, useId, useState } from "react";
import type { z } from "zod";
import { post, remove } from "../../lib/api";
import { formatCount, formatMoney } from "./copy";

export function CopyButton({
  text,
  label = "Copy link",
  variant = "secondary",
  disabled = false,
}: {
  text: string;
  label?: string;
  variant?: "primary" | "secondary" | "ghost";
  disabled?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant={variant}
      disabled={disabled}
      onClick={() => {
        void navigator.clipboard
          ?.writeText(text)
          .then(() => setCopied(true))
          .catch(() => setCopied(false));
      }}
    >
      {copied ? "Copied" : label}
    </Button>
  );
}

export type LinkHandlers = {
  onCreate: (input: CreateLink) => void;
  onUpdate: (linkId: string, destination: string) => void;
  onDelete: (linkId: string) => void;
};
export type LinkList = z.infer<typeof linkListSchema>;

// Making, changing and deleting links under `basePath` (an affiliate's own,
// or an admin's for one affiliate). Each answers with the links left, which
// `onDone` puts in the cache.
export function useLinkMutations(
  basePath: string,
  options: {
    onStart: () => void;
    onDone: (list: LinkList, message: string) => void;
  },
) {
  const linkPath = (id: string) => `${basePath}/${encodeURIComponent(id)}`;
  const done = (message: string) => (list: LinkList) =>
    options.onDone(list, message);
  const create = useMutation({
    mutationFn: (input: CreateLink) => post(basePath, linkListSchema, input),
    onSuccess: done("Link made."),
  });
  const update = useMutation({
    mutationFn: ({ id, destination }: { id: string; destination: string }) =>
      post(linkPath(id), linkListSchema, { destination }, "PATCH"),
    onSuccess: done("Link saved."),
  });
  const del = useMutation({
    mutationFn: (id: string) => remove(linkPath(id), linkListSchema),
    onSuccess: done("Link deleted."),
  });
  const handlers: LinkHandlers = {
    onCreate: (input) => {
      options.onStart();
      create.mutate(input);
    },
    onUpdate: (id, destination) => {
      options.onStart();
      update.mutate({ id, destination });
    },
    onDelete: (id) => {
      options.onStart();
      del.mutate(id);
    },
  };
  return { handlers, mutations: [create, update, del] };
}

function LinkRow({
  link,
  busy,
  pagesId,
  onUpdate,
  onDelete,
}: {
  link: AffiliateLink;
  busy: boolean;
  pagesId: string;
} & Pick<LinkHandlers, "onUpdate" | "onDelete">) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  return (
    <TableRow>
      <TableCell>
        <b>{link.key}</b>
        <p className="helper break-all">{link.url}</p>
      </TableCell>
      <TableCell>
        {editing ? (
          <form
            noValidate
            className="grid gap-1"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              const parsed = sitePathSchema.safeParse(form.get("destination"));
              if (!parsed.success) {
                setError(parsed.error.issues[0]?.message ?? "Check the path");
                return;
              }
              setError("");
              setEditing(false);
              onUpdate(link.id, parsed.data);
            }}
          >
            <input
              name="destination"
              defaultValue={link.destination}
              list={pagesId}
              maxLength={500}
              aria-label={`Where ${link.key} goes`}
            />
            {error && (
              <p className="field-error" role="alert">
                {error}
              </p>
            )}
            <div className="actions">
              <Button type="submit" disabled={busy}>
                Save
              </Button>
              <Button variant="secondary" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <code className="break-all">{link.destination}</code>
        )}
      </TableCell>
      <TableCell className="tabular-nums">{formatCount(link.visits)}</TableCell>
      <TableCell className="tabular-nums">
        {formatCount(link.signups)}
      </TableCell>
      <TableCell className="tabular-nums">
        {formatCount(link.customers)}
      </TableCell>
      <TableCell className="tabular-nums">
        {link.earnings.length
          ? link.earnings
              .map((money) => formatMoney(money.amount, money.currency))
              .join(" · ")
          : "—"}
      </TableCell>
      <TableCell>
        {!editing && (
          <div className="actions">
            <CopyButton text={link.url} label="Copy" />
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => setEditing(true)}
              aria-label={`Change where ${link.key} goes`}
            >
              Edit
            </Button>
            <ConfirmAction
              title={`Delete ${link.key}?`}
              description="The link stops working, and its name can't be used again. Its numbers stay in your campaign tags."
              confirmLabel="Delete link"
              disabled={busy}
              onConfirm={() => onDelete(link.id)}
            >
              Delete
            </ConfirmAction>
          </div>
        )}
      </TableCell>
    </TableRow>
  );
}

export function LinksPanel({
  links,
  maxLinks,
  pages,
  origin,
  busy = false,
  onCreate,
  onUpdate,
  onDelete,
}: {
  links: AffiliateLink[];
  // The group's limit; null when there is none (an admin making links).
  maxLinks: number | null;
  pages: { path: string; title: string }[];
  // The site's address, to show what a key will look like.
  origin: string;
  busy?: boolean;
} & LinkHandlers) {
  const pagesId = useId();
  const [error, setError] = useState("");
  const full = maxLinks !== null && links.length >= maxLinks;
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const parsed = createLinkSchema.safeParse(
      Object.fromEntries(new FormData(form)),
    );
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the form");
      return;
    }
    setError("");
    onCreate(parsed.data);
    form.reset();
  };
  return (
    <section className="wide">
      <Panel title="Short links">
        <datalist id={pagesId}>
          {pages.map((page) => (
            <option key={page.path} value={page.path}>
              {page.title}
            </option>
          ))}
        </datalist>
        <p className="helper">
          A short link like {origin}/r/spring-sale sends people to any page, and
          its numbers show here. Add ?tab= or #section to the path to land deep
          in a page.
          {maxLinks !== null &&
            ` ${links.length} of ${maxLinks} link${maxLinks === 1 ? "" : "s"} used.`}
        </p>
        {links.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Link</TableHead>
                <TableHead scope="col">Goes to</TableHead>
                <TableHead scope="col">Visits</TableHead>
                <TableHead scope="col">Sign-ups</TableHead>
                <TableHead scope="col">Paying</TableHead>
                <TableHead scope="col">Earned</TableHead>
                <TableHead scope="col">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {links.map((link) => (
                <LinkRow
                  key={link.id}
                  link={link}
                  busy={busy}
                  pagesId={pagesId}
                  onUpdate={onUpdate}
                  onDelete={onDelete}
                />
              ))}
            </TableBody>
          </Table>
        )}
        {maxLinks === 0 ? (
          <p>Your group uses one link each. Share your main link.</p>
        ) : full ? (
          <p>Delete a link to make another.</p>
        ) : (
          <form noValidate onSubmit={submit} className="pt-3">
            <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
              <label>
                Link name
                <input
                  name="key"
                  maxLength={32}
                  placeholder="spring-sale"
                  required
                />
              </label>
              <label>
                Goes to
                <input
                  name="destination"
                  list={pagesId}
                  maxLength={500}
                  defaultValue="/"
                  required
                />
              </label>
            </div>
            {error && (
              <p className="field-error" role="alert">
                {error}
              </p>
            )}
            <Button type="submit" disabled={busy}>
              Make link
            </Button>
          </form>
        )}
      </Panel>
    </section>
  );
}
