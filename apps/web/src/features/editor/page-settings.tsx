/*
 * A page's own settings in the editor's right panel (PRD 80): its head code,
 * share image and whether search engines may list it, each saved to the
 * page's draft and live when the page is published; its password, which
 * takes effect at once; whether it stays open while the site is in coming
 * soon or maintenance mode (PRD 92), also at once; and saving it as a
 * template (part H).
 */
import {
  imageAddressSchema,
  isLegalSlug,
  type Page,
  type PageUpdate,
  pageKeepOpenSchema,
  pagePasswordLimits,
  pagePasswordSchema,
  pagePath,
  pageProtection,
  pageSchema,
} from "@repo/contracts";
import {
  Button,
  Feedback,
  Input,
  PanelSection,
  Switch,
  Textarea,
} from "@repo/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Images, LayoutTemplate, LockKeyhole, X } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { CodeCount } from "../../components/code-count";
import { post } from "../../lib/api";
import { PagePasswordInput } from "../admin/page-folders";
import { SaveTemplateDialog } from "../admin/page-templates";
import { adminKey, pageOptions } from "../admin/queries";
import { PageTermLinks } from "../glossary/page-setting";
import { MediaPicker } from "../media/picker";
import { noteDraft, trackSettingsSave } from "./autosave";

type Change = Omit<PageUpdate, "baseUpdatedAt">;

/** Saves part of the page's draft, which Publish waits for. */
function usePageSave(page: Page, onError?: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (change: Change) =>
      trackSettingsSave(
        (async () => {
          const saved = await post(
            `/api/admin/pages/${encodeURIComponent(page.id)}`,
            pageSchema,
            change,
            "PATCH",
          );
          noteDraft(saved);
          queryClient.setQueryData(pageOptions(page.id).queryKey, saved);
        })(),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: adminKey });
    },
    onError,
  });
}

/**
 * The page's own head code: a pixel or a schema tag for this page only,
 * added on the live site once the page is published.
 */
export function PageCode({ page }: { page: Page }) {
  const [code, setCode] = useState(page.headCode);
  useEffect(() => setCode(page.headCode), [page.headCode]);
  const update = usePageSave(page, () => setCode(page.headCode));
  return (
    <PanelSection title="Custom code">
      <div className="grid gap-2.5 py-1.25 pl-2.5">
        <span className="flex items-center justify-between gap-2">
          <label htmlFor="page-head-code" className="text-label">
            In this page's head
          </label>
          <CodeCount value={code} className="text-xs" />
        </span>
        <Textarea
          id="page-head-code"
          value={code}
          rows={4}
          spellCheck={false}
          placeholder="<script>…</script>"
          className="font-mono text-[12px] leading-relaxed"
          onChange={(event) => setCode(event.target.value)}
          onBlur={(event) => {
            if (event.target.value !== page.headCode)
              update.mutate({ headCode: event.target.value });
          }}
        />
        <p className="text-(--fr-text-muted) leading-[1.5]">
          Goes live when you publish, on this page only. Code for every page is
          in{" "}
          <Link to="/admin/site/code" className="underline">
            Site settings
          </Link>
          .
        </p>
        <Feedback error={update.error?.message} />
      </div>
    </PanelSection>
  );
}

/**
 * What a link to the page shows when it's shared, and whether search engines
 * are asked to list it.
 */
export function PageSharing({ page }: { page: Page }) {
  const ids = { image: useId(), index: useId(), search: useId() };
  // What's typed, and the image shown: the last address saved or chosen.
  const [image, setImage] = useState(page.shareImage);
  const [shown, setShown] = useState(page.shareImage);
  const [problem, setProblem] = useState<string | null>(null);
  const [broken, setBroken] = useState<string | null>(null);
  const [indexed, setIndexed] = useState(!page.noindex);
  const [searched, setSearched] = useState(page.inSiteSearch);
  const [picking, setPicking] = useState(false);
  useEffect(() => {
    setImage(page.shareImage);
    setShown(page.shareImage);
  }, [page.shareImage]);
  useEffect(() => setIndexed(!page.noindex), [page.noindex]);
  useEffect(() => setSearched(page.inSiteSearch), [page.inSiteSearch]);
  const update = usePageSave(page, () => {
    setImage(page.shareImage);
    setShown(page.shareImage);
    setIndexed(!page.noindex);
    setSearched(page.inSiteSearch);
  });
  const saveImage = (next: string) => {
    setImage(next);
    const parsed = imageAddressSchema.safeParse(next);
    setProblem(
      parsed.success ? null : (parsed.error.issues[0]?.message ?? null),
    );
    if (!parsed.success) return;
    setShown(parsed.data);
    if (parsed.data !== page.shareImage)
      update.mutate({ shareImage: parsed.data });
  };
  return (
    <PanelSection title="Search and sharing">
      <div className="grid gap-2.5 py-1.25 pl-2.5">
        <span className="flex items-center justify-between gap-2">
          <label htmlFor={ids.image} className="text-label">
            Share image
          </label>
          {shown && (
            <Button
              size="sm"
              variant="ghost"
              aria-label="Remove the share image"
              onClick={() => saveImage("")}
            >
              <X />
              Remove
            </Button>
          )}
        </span>
        {shown && broken === shown ? (
          <p className="text-(--fr-text-muted) leading-[1.5]">
            This image didn't load. Check the address, or choose one from the
            library.
          </p>
        ) : shown ? (
          <img
            src={shown}
            alt=""
            onError={() => setBroken(shown)}
            className="aspect-[1200/630] w-full rounded-md border border-(--fr-card-border) object-cover"
          />
        ) : (
          <p className="text-(--fr-text-muted) leading-[1.5]">
            None: links use the site's share image, or a card drawn from this
            page's title and description.
          </p>
        )}
        <div className="flex gap-1.5">
          <Input
            id={ids.image}
            value={image}
            placeholder="https://… or /share.png"
            aria-invalid={problem ? true : undefined}
            onChange={(event) => {
              setImage(event.target.value);
              setProblem(null);
            }}
            onBlur={(event) => saveImage(event.target.value)}
          />
          <Button
            size="sm"
            variant="secondary"
            className="shrink-0"
            aria-label="Choose the share image from the library"
            onClick={() => setPicking(true)}
          >
            <Images />
            Library
          </Button>
        </div>
        <Feedback error={problem ?? undefined} />
        <MediaPicker
          open={picking}
          onOpenChange={setPicking}
          onPick={(asset) => saveImage(asset.url)}
        />
      </div>
      <div className="grid gap-1.5 py-1.25 pl-2.5">
        <span className="flex items-center justify-between gap-2">
          <label htmlFor={ids.index} className="text-label">
            Show in search engines
          </label>
          <Switch
            id={ids.index}
            checked={indexed}
            onCheckedChange={(on) => {
              setIndexed(on);
              update.mutate({ noindex: !on });
            }}
          />
        </span>
        <p className="text-(--fr-text-muted) leading-[1.5]">
          {pageProtection(page)
            ? "Left out while the page asks for a password."
            : !indexed
              ? "Search engines are asked to leave this page out, and it's left out of the sitemap and llms.txt."
              : "Listed in the sitemap and llms.txt for search engines and assistants."}{" "}
          Changes go live when you publish.
        </p>
      </div>
      <div className="grid gap-1.5 py-1.25 pl-2.5">
        <span className="flex items-center justify-between gap-2">
          <label htmlFor={ids.search} className="text-label">
            Show in site search
          </label>
          <Switch
            id={ids.search}
            checked={searched}
            onCheckedChange={(on) => {
              setSearched(on);
              update.mutate({ inSiteSearch: on });
            }}
          />
        </span>
        <p className="text-(--fr-text-muted) leading-[1.5]">
          {pageProtection(page)
            ? "Left out while the page asks for a password."
            : searched
              ? "Visitors can find this page with the site's own search."
              : "The site's own search leaves this page out."}{" "}
          Changes go live when you publish.
        </p>
      </div>
      {/* Glossary term links in the page's text (PRD 96) */}
      <PageTermLinks />
      <div className="pl-2.5">
        <Feedback error={update.error?.message} />
      </div>
    </PanelSection>
  );
}

/**
 * Whether visitors need a password to see the page (PRD 80, part C). Only
 * its hash is kept, so a set password can be replaced, not shown. Unlike the
 * page's other settings it takes effect at once, without publishing.
 */
export function PagePassword({ page }: { page: Page }) {
  const id = useId();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const protection = pageProtection(page);
  const close = () => {
    setOpen(false);
    setPassword("");
    setProblem(null);
  };
  const save = useMutation({
    mutationFn: (next: string | null) =>
      post(
        `/api/admin/pages/${encodeURIComponent(page.id)}/password`,
        pageSchema,
        { password: next },
        "PUT",
      ),
    onSuccess: (saved, next) => {
      queryClient.setQueryData(pageOptions(page.id).queryKey, saved);
      void queryClient.invalidateQueries({ queryKey: adminKey });
      close();
      setNote(
        next === null
          ? "Anyone can see this page again."
          : page.passwordProtected
            ? "Password changed. Visitors who had the old one need the new one."
            : "Visitors now need the password to see this page.",
      );
    },
    onError: (error) => setProblem(error.message),
  });
  return (
    <PanelSection title="Password">
      <div className="grid gap-2.5 py-1.25 pl-2.5">
        {protection?.scope === "page" ? (
          <span className="flex items-center gap-1.5 text-label">
            <LockKeyhole className="size-3.5 shrink-0" aria-hidden="true" />
            Visitors need a password
          </span>
        ) : protection ? (
          // Its folder's (PRD 80, part H): one set here wins over it.
          <span className="grid gap-1">
            <span className="flex items-center gap-1.5 text-label">
              <LockKeyhole className="size-3.5 shrink-0" aria-hidden="true" />
              Visitors need {pagePath(protection.folder)}/'s password
            </span>
            <span className="text-(--fr-text-muted) leading-[1.5]">
              Change it from the folder's menu in{" "}
              <Link to="/admin/pages" className="underline">
                Pages
              </Link>
              . A password set here is asked for instead, on this page only.
            </span>
          </span>
        ) : (
          <p className="text-(--fr-text-muted) leading-[1.5]">
            Anyone with the link can see this page.
          </p>
        )}
        {open ? (
          <form
            className="grid gap-1.5"
            onSubmit={(event) => {
              event.preventDefault();
              const parsed = pagePasswordSchema.safeParse({ password });
              if (parsed.success) save.mutate(parsed.data.password);
              else
                setProblem(
                  parsed.error.issues[0]?.message ?? "Check the password.",
                );
            }}
          >
            <label htmlFor={id} className="text-label">
              {page.passwordProtected ? "New password" : "Password"}
            </label>
            <PagePasswordInput
              id={id}
              value={password}
              invalid={problem !== null}
              onChange={(next) => {
                setPassword(next);
                setProblem(null);
              }}
            />
            <Feedback error={problem} />
            <span className="flex gap-1.5">
              <Button type="submit" size="sm" loading={save.isPending}>
                {page.passwordProtected ? "Change password" : "Ask for it"}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={close}>
                Cancel
              </Button>
            </span>
          </form>
        ) : (
          <>
            <span className="flex flex-wrap gap-1.5">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setOpen(true);
                  setNote(null);
                }}
              >
                {page.passwordProtected
                  ? "Change password"
                  : "Ask for a password"}
              </Button>
              {page.passwordProtected && (
                <Button
                  size="sm"
                  variant="ghost"
                  loading={save.isPending}
                  onClick={() => save.mutate(null)}
                >
                  Remove
                </Button>
              )}
            </span>
            <Feedback error={problem} notice={note} />
          </>
        )}
        <p className="text-(--fr-text-muted) leading-[1.5]">
          Takes effect at once, without publishing. Visitors enter it once per
          device and stay in for {pagePasswordLimits.days} days; the page is
          kept out of search engines while it asks.
        </p>
      </div>
    </PanelSection>
  );
}

/**
 * Saves the page as a template new pages can start from (PRD 80, part H),
 * after saving what's typed.
 */
export function PageTemplate({
  page,
  saveDraft,
}: {
  page: Page;
  saveDraft: () => Promise<unknown>;
}) {
  const [saving, setSaving] = useState(false);
  return (
    <PanelSection title="Template">
      <div className="grid gap-2.5 py-1.25 pl-2.5">
        <p className="text-(--fr-text-muted) leading-[1.5]">
          Start new pages from this one's sections and settings, from New page
          in Pages.
        </p>
        <span>
          <Button size="sm" variant="secondary" onClick={() => setSaving(true)}>
            <LayoutTemplate />
            Save as template
          </Button>
        </span>
      </div>
      {saving && (
        <SaveTemplateDialog
          page={page}
          beforeSave={saveDraft}
          onClose={() => setSaving(false)}
        />
      )}
    </PanelSection>
  );
}

/**
 * Whether visitors can still open the page while the site is in coming
 * soon or maintenance mode (PRD 92), like the legal pages: a pricing page
 * to share before launch, or a status page during maintenance. It takes
 * effect at once.
 */
export function PageKeepOpen({ page }: { page: Page }) {
  const id = useId();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(page.keepOpen ?? false);
  useEffect(() => setOpen(page.keepOpen ?? false), [page.keepOpen]);
  const legal = isLegalSlug(page.slug);
  const save = useMutation({
    mutationFn: (keepOpen: boolean) =>
      post(
        `/api/admin/pages/${encodeURIComponent(page.id)}/keep-open`,
        pageKeepOpenSchema,
        { keepOpen },
        "PUT",
      ),
    onSuccess: (saved) => {
      queryClient.setQueryData(
        pageOptions(page.id).queryKey,
        (current) => current && { ...current, keepOpen: saved.keepOpen },
      );
      void queryClient.invalidateQueries({ queryKey: adminKey });
    },
    onError: () => setOpen(page.keepOpen ?? false),
  });
  return (
    <PanelSection title="Site status">
      <div className="grid gap-1.5 py-1.25 pl-2.5">
        <span className="flex items-center justify-between gap-2">
          <label htmlFor={id} className="text-label">
            Keep open when the site isn't live
          </label>
          <Switch
            id={id}
            checked={legal || open}
            disabled={legal || save.isPending}
            onCheckedChange={(on) => {
              setOpen(on);
              save.mutate(on);
            }}
          />
        </span>
        <p className="text-(--fr-text-muted) leading-[1.5]">
          {legal
            ? "Legal pages always stay open."
            : open
              ? "Visitors can open this page in coming soon or maintenance mode."
              : "In coming soon or maintenance mode, visitors see that page here instead."}{" "}
          <Link to="/admin/site/status" className="underline">
            Site status
          </Link>
        </p>
        <Feedback error={save.error?.message} />
      </div>
    </PanelSection>
  );
}
