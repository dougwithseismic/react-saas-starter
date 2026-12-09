/*
 * Admin → Emails (PRD 145, part A): every email the product sends, by
 * stream, each drawn live in the brand with sample values. Each says who
 * it goes to, what sends it and whether it's on (or why not), opens its
 * editor or the page that owns it, and sends a test to you alone.
 */
import {
  type EmailCatalogEntry,
  emailCatalogStreamLabels,
  emailCatalogStreams,
  emailTemplateTestResultSchema,
} from "@repo/contracts";
import { Badge, Button, toast } from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { ArrowRight, Paintbrush, Send } from "lucide-react";
import { Loading, QueryError } from "../../../components/query-state";
import { post } from "../../../lib/api";
import { useReadOnly } from "../../admin/export-link";
import { ListToolbar } from "../../admin/list";
import {
  emailCatalogApi,
  emailCatalogOptions,
  emailCatalogPreviewOptions,
} from "../queries";
import { EmailTabs, framed, useSeenOnce } from "./shared";

export default function AdminEmailsPage() {
  const list = useQuery(emailCatalogOptions);
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar title="Emails" titleOnPhones={false}>
        <EmailTabs current="/admin/email" />
      </ListToolbar>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {list.isError ? (
          <div className="p-5">
            <QueryError error={list.error} retry={() => list.refetch()} />
          </div>
        ) : !list.data ? (
          <div className="p-5">
            <Loading />
          </div>
        ) : (
          <div className="mx-auto grid w-full max-w-300 gap-8 px-5 pt-5 pb-10">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <p className="max-w-170 text-muted-foreground leading-[1.5]">
                Every email the product sends, in one design: your logo, colours
                and fonts, and the footer that says why it came. Each is drawn
                here with sample values, as it arrives.
              </p>
              <Button size="sm" variant="secondary" asChild>
                <Link to="/admin/email/design">
                  <Paintbrush />
                  Change the design
                </Link>
              </Button>
            </div>
            {emailCatalogStreams.map((stream) => {
              const emails = list.data.emails.filter(
                (email) => email.stream === stream,
              );
              if (emails.length === 0) return null;
              const { label, description } = emailCatalogStreamLabels[stream];
              return (
                <section
                  key={stream}
                  aria-labelledby={`emails-${stream}`}
                  className="grid gap-3"
                >
                  <div className="grid gap-0.5">
                    <h2
                      id={`emails-${stream}`}
                      className="font-[600] text-[14px] text-foreground"
                    >
                      {label}{" "}
                      <Badge variant="count" className="align-middle">
                        {emails.length}
                      </Badge>
                    </h2>
                    <p className="text-muted-foreground">{description}</p>
                  </div>
                  <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {emails.map((email) => (
                      <li key={email.id} className="min-w-0">
                        <EmailCard email={email} />
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function EmailCard({ email }: { email: EmailCatalogEntry }) {
  const readOnly = useReadOnly();
  const router = useRouter();
  const test = useMutation({
    mutationFn: () =>
      post(
        `${emailCatalogApi}/${encodeURIComponent(email.id)}/test`,
        emailTemplateTestResultSchema,
      ),
    onSuccess: ({ to }) => toast.success(`A test went to ${to}`),
    onError: (error) => toast.error(error.message),
  });
  return (
    <article
      aria-label={email.label}
      className="flex h-full flex-col overflow-hidden rounded-lg border border-(--fr-card-border) bg-card"
    >
      <Thumbnail email={email} />
      <div className="flex flex-1 flex-col gap-2.5 p-3.5">
        <div className="grid gap-0.5">
          <h3 className="flex flex-wrap items-center gap-1.5 font-[550] text-foreground">
            {email.label}
            {email.on ? (
              <Badge variant="success">On</Badge>
            ) : (
              <Badge variant="neutral">Off</Badge>
            )}
            {email.edited && <Badge variant="tint">Your words</Badge>}
          </h3>
          <p className="text-muted-foreground leading-[1.45]">
            {email.description}
          </p>
        </div>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-[12px]">
          <dt className="text-(--fr-text-muted)">To</dt>
          <dd className="text-foreground">{email.to}</dd>
          <dt className="text-(--fr-text-muted)">Sent by</dt>
          <dd className="text-foreground">{email.sentBy}</dd>
          {!email.on && (
            <>
              <dt className="text-(--fr-text-muted)">Why off</dt>
              <dd className="text-foreground">
                {email.status.replace(/^Off: /, "")}
              </dd>
            </>
          )}
        </dl>
        <div className="mt-auto flex flex-wrap gap-2 pt-1">
          <Button size="sm" variant="secondary" asChild>
            {/* The owner's address, query included, as the server names it. */}
            <a
              href={email.open.to}
              onClick={(event) => {
                if (
                  event.button !== 0 ||
                  event.metaKey ||
                  event.ctrlKey ||
                  event.shiftKey ||
                  event.altKey
                )
                  return;
                event.preventDefault();
                void router.navigate({ href: email.open.to });
              }}
            >
              {email.open.label}
              <ArrowRight />
            </a>
          </Button>
          {!readOnly && (
            <Button
              size="sm"
              variant="ghost"
              disabled={test.isPending}
              onClick={() => test.mutate()}
            >
              <Send />
              Send me a test
            </Button>
          )}
        </div>
      </div>
    </article>
  );
}

/** The email, drawn small once it scrolls near: what arrives. */
function Thumbnail({ email }: { email: EmailCatalogEntry }) {
  const { ref, seen } = useSeenOnce<HTMLDivElement>();
  const preview = useQuery({
    ...emailCatalogPreviewOptions(email.id),
    enabled: seen,
  });
  return (
    <div
      ref={ref}
      className="relative h-52 overflow-hidden border-(--fr-card-border) border-b bg-muted"
    >
      {preview.data ? (
        // Half size, too small to read or click: the card's buttons do that.
        <iframe
          title={`${email.label}, with sample values`}
          srcDoc={framed(preview.data.html)}
          sandbox=""
          tabIndex={-1}
          className="pointer-events-none absolute top-0 left-0 h-[200%] w-[200%] origin-top-left scale-50 border-0 bg-white"
        />
      ) : preview.isError ? (
        <p className="p-3.5 text-muted-foreground">
          This email couldn't be drawn: {preview.error.message}
        </p>
      ) : null}
    </div>
  );
}
