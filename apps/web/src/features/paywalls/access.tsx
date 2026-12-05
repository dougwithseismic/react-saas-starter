/*
 * Who can see a page or a folder (PRD 94): Everyone, anyone who gives
 * their email, any account, any paid plan, chosen plans, the plans with a
 * feature, or people who bought one of the store's products (part C); the
 * paywall the others meet; how many of the page's first sections show
 * above it; and its lead-ins (part B: free reads, early access). A page can
 * also be sold once at a price ("Pay to unlock", part C), which makes its
 * own store product. Saved at once, without publishing, like a password.
 * In Page settings for a page, and in a folder's menu in Admin → Pages for
 * every page inside it.
 */
import {
  type AccessRule,
  type AccessRuleKind,
  accessProductLimit,
  accessRuleKind,
  accessRuleKindLabels,
  accessRuleKinds,
  accessRuleOf,
  type Feature,
  featureIds,
  featureLabels,
  formatPrice,
  isReadOnly,
  isUnlockRule,
  type Page,
  type PageAccessSetting,
  type PageUnlockState,
  type PaidPlanId,
  pageAccessLimits,
  pageAccessSchema,
  pagePath,
  pageUnlockInputSchema,
  paidPlanIds,
  plans,
  productStatusLabels,
  ruleSentence,
} from "@repo/contracts";
import {
  Button,
  CheckboxField,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Feedback,
  Field,
  PanelSection,
  RadioCards,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from "@repo/ui";
import { useQueries, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { LockKeyhole, LockKeyholeOpen, Plus, X } from "lucide-react";
import { useId, useState } from "react";
import { sessionOptions } from "../auth/queries";
import { MoneyInput } from "../store/admin/shared";
import { ProductSearch } from "../store/pick-field";
import { adminProductOptions } from "../store/queries";
import {
  LeadIns,
  type LeadInValues,
  leadInWords,
  useSiteZone,
} from "./lead-ins";
import {
  pageUnlockOptions,
  paywallsOptions,
  standInWords,
  useSetFolderAccess,
  useSetPageAccess,
  useSetPageUnlock,
} from "./queries";

/**
 * The choices: follow the folder, everyone, one of the rule kinds, or (a
 * page only) sell it once.
 */
type Choice = "folder" | "everyone" | "unlock" | AccessRuleKind;
const isRuleKind = (choice: string): choice is AccessRuleKind =>
  (accessRuleKinds as readonly string[]).includes(choice);

const boughtWords = (sold: number) =>
  `${sold} ${sold === 1 ? "person has" : "people have"} bought it.`;

export const ruleDescriptions: Record<AccessRuleKind, string> = {
  email: "Free with an email: visitors join your list to read on.",
  signedIn: "Free with an account: visitors sign up to read on.",
  paid: "Members on any paid plan.",
  plans: "Members on the plans you choose.",
  feature: "Members on a plan with a feature, now or later.",
  products: "People who bought one of your store's products.",
};

/** Who can see it, in a few words, for the panel and the pages list. */
export function accessWords(
  access: Pick<PageAccessSetting, "rule"> | null | undefined,
) {
  if (!access?.rule) return "Everyone";
  const kind = accessRuleKind(access.rule);
  if (kind === "plans" && "plans" in access.rule)
    return access.rule.plans.map((plan) => plans[plan].name).join(" or ");
  if (kind === "feature" && "feature" in access.rule)
    return `Plans with ${featureLabels[access.rule.feature]}`;
  if ("products" in access.rule && access.rule.products.length > 1)
    return `Bought one of ${access.rule.products.length} products`;
  return accessRuleKindLabels[kind];
}

const visibleWords = (visible: number) =>
  visible === 0
    ? "Nothing: the paywall is all they see"
    : visible === 1
      ? "The first section"
      : `The first ${visible} sections`;

/** What shows above the paywall, as a sentence for Page settings. */
const aboveWords = (visible: number) =>
  visible === 0
    ? "Visitors without access see only the paywall."
    : visible === 1
      ? "The first section shows above the paywall."
      : `The first ${visible} sections show above the paywall.`;

/**
 * The products a "Bought a product" lock names (part C), up to 20, from
 * the store's own: any of them opens it.
 */
function ProductsField({
  ids,
  onChange,
}: {
  ids: string[];
  onChange: (ids: string[]) => void;
}) {
  const products = useQueries({
    queries: ids.map((id) => ({ ...adminProductOptions(id), retry: false })),
  });
  return (
    <fieldset className="grid gap-1.5 rounded-md bg-(--fr-input) px-3 py-2.5">
      <legend className="sr-only">Products</legend>
      {ids.length === 0 && (
        <p className="text-(--fr-text-muted) leading-[1.5]">
          Choose the products that open it. Buying any one of them is enough.
        </p>
      )}
      {ids.length > 0 && (
        <ul className="grid gap-0.5">
          {ids.map((id, index) => {
            const product = products[index]?.data;
            const title = product
              ? product.title
              : products[index]?.isPending
                ? "Loading…"
                : "A product that's gone";
            return (
              <li key={id} className="flex min-h-7 items-center gap-1">
                <span className="min-w-0 flex-1 truncate">
                  {title}
                  {product && product.status !== "active" && (
                    <span className="text-(--fr-text-muted) text-[12px]">
                      {" "}
                      · {productStatusLabels[product.status]}: not on sale
                    </span>
                  )}
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${title}`}
                  onClick={() => onChange(ids.filter((each) => each !== id))}
                >
                  <X />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {ids.length < accessProductLimit && (
        <ProductSearch
          exclude={ids}
          onPick={(picked) => onChange([...ids, picked.id])}
          trigger={
            <Button
              size="sm"
              variant="secondary"
              className="justify-self-start"
            >
              <Plus /> Add a product
            </Button>
          }
        />
      )}
    </fieldset>
  );
}

/** Which plans, feature or products, for a rule that names them. */
export function RuleFields({
  rule,
  onChange,
}: {
  rule: AccessRule;
  onChange: (rule: AccessRule) => void;
}) {
  if ("plans" in rule)
    return (
      <fieldset className="grid gap-2 rounded-md bg-(--fr-input) px-3 py-2.5">
        <legend className="sr-only">Plans</legend>
        {paidPlanIds.map((plan) => (
          <CheckboxField
            key={plan}
            label={plans[plan].name}
            checked={rule.plans.includes(plan)}
            onCheckedChange={(on) => {
              const next: PaidPlanId[] = on
                ? paidPlanIds.filter(
                    (each) => each === plan || rule.plans.includes(each),
                  )
                : rule.plans.filter((each) => each !== plan);
              onChange({ plans: next });
            }}
          />
        ))}
      </fieldset>
    );
  if ("products" in rule)
    return (
      <ProductsField
        ids={rule.products}
        onChange={(products) => onChange({ products } as AccessRule)}
      />
    );
  if ("feature" in rule)
    return (
      <Select
        value={rule.feature}
        onValueChange={(feature) => onChange({ feature: feature as Feature })}
      >
        <SelectTrigger aria-label="Feature">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {featureIds.map((feature) => (
            <SelectItem key={feature} value={feature}>
              {featureLabels[feature]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  return null;
}

/**
 * The paywall a lock shows: the site's default, or one of them. With the
 * lock's `rule`, an email lock that picks a paywall whose text names a
 * plan says how `{plan}` will read.
 */
export function PaywallSelect({
  value,
  onChange,
  id,
  rule,
}: {
  value: string | null;
  onChange: (paywall: string | null) => void;
  id?: string;
  rule?: AccessRule | null;
}) {
  const list = useQuery(paywallsOptions);
  const paywalls = list.data?.paywalls ?? [];
  const fallback = paywalls.find((paywall) => paywall.isDefault);
  // A draft (chosen, or the default) shows once it's published; until
  // then visitors see a stand-in, and this says which.
  const chosen = value
    ? paywalls.find((paywall) => paywall.id === value)
    : fallback;
  const draft = chosen?.status === "draft" ? chosen : null;
  const plainly = rule && "email" in rule && chosen?.namesPlan ? chosen : null;
  return (
    <div className="grid gap-1.5">
      <Select
        value={value ?? "default"}
        onValueChange={(next) => onChange(next === "default" ? null : next)}
      >
        <SelectTrigger id={id} aria-label="Paywall">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="default">
            The site's default{fallback ? ` (${fallback.title})` : ""}
          </SelectItem>
          {paywalls.map((paywall) => (
            <SelectItem key={paywall.id} value={paywall.id}>
              {paywall.title}
              {paywall.status === "draft" ? " (not published yet)" : ""}
            </SelectItem>
          ))}
          {value && !paywalls.some((paywall) => paywall.id === value) && (
            <SelectItem value={value}>A paywall that's gone</SelectItem>
          )}
        </SelectContent>
      </Select>
      {draft && (
        <p className="text-(--fr-text-muted) text-[12px] leading-[1.5]">
          Draft: visitors see {standInWords(paywalls, draft.id)} until you
          publish {draft.title}.
        </p>
      )}
      {plainly && (
        <p className="text-(--fr-text-muted) text-[12px] leading-[1.5]">
          {plainly.title} names a plan. On an email lock, {"{plan}"} reads “a
          free subscription”: check it reads well, or pick a paywall made for
          email.
        </p>
      )}
    </div>
  );
}

/** A count of sections to show above the paywall, 0 to 20. */
function VisibleSelect({
  id,
  value,
  onChange,
}: {
  id: string;
  value: number;
  onChange: (visible: number) => void;
}) {
  const options = [0, 1, 2, 3, 4, 5, 6, 8, 10];
  if (!options.includes(value)) options.push(value);
  options.sort((a, b) => a - b);
  return (
    <Select
      value={String(value)}
      onValueChange={(next) => onChange(Number(next))}
    >
      <SelectTrigger id={id}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options
          .filter((each) => each <= pageAccessLimits.visible.max)
          .map((each) => (
            <SelectItem key={each} value={String(each)}>
              {visibleWords(each)}
            </SelectItem>
          ))}
      </SelectContent>
    </Select>
  );
}

/**
 * The dialog for a page or a folder. For a page or a folder inside a
 * folder that sets access, its first choice follows that folder, and
 * Everyone opens it all the same. A page can be sold once (`unlock`: its
 * own product, if it has one, and the store's currency).
 */
export function AccessDialog({
  target,
  current,
  folder,
  unlock,
  onClose,
}: {
  target: { page: { id: string; slug: string } } | { folder: string };
  /** Its own setting: null follows the folder (or, for a folder, none). */
  current: PageAccessSetting | null;
  /** The nearest folder over it that sets access, which it follows. */
  folder?: { folder: string; access: PageAccessSetting } | null;
  /** A page's sale (part C); left out, the page can't be sold from here. */
  unlock?: PageUnlockState;
  onClose: () => void;
}) {
  const ids = { paywall: useId(), visible: useId(), price: useId() };
  const isPage = "page" in target;
  const where = isPage
    ? pagePath(target.page.slug)
    : `${pagePath(target.folder)}/`;
  const following = !current && !!folder?.access.rule;
  const sale = unlock?.unlock ?? null;
  const currency = unlock?.currency ?? "usd";
  const [choice, setChoice] = useState<Choice>(
    following
      ? "folder"
      : sale && isUnlockRule(current?.rule, sale.productId)
        ? "unlock"
        : current?.rule
          ? accessRuleKind(current.rule)
          : current || !folder?.access.rule
            ? "everyone"
            : "folder",
  );
  const [price, setPrice] = useState<number | null>(sale?.price ?? null);
  const [priceProblem, setPriceProblem] = useState<string | null>(null);
  // Shown under the price once Save finds it missing or unreadable.
  const [priceError, setPriceError] = useState<string | null>(null);
  const [rule, setRule] = useState<AccessRule>(
    current?.rule ?? folder?.access.rule ?? { paid: true },
  );
  const [paywall, setPaywall] = useState<string | null>(
    current?.paywall ?? folder?.access.paywall ?? null,
  );
  const [visible, setVisible] = useState(
    current?.visible ?? folder?.access.visible ?? 1,
  );
  const [leadIns, setLeadIns] = useState<LeadInValues>({
    meter: (current ?? folder?.access)?.meter === true,
    opensAt: (current ?? folder?.access)?.opensAt ?? null,
  });
  const [problem, setProblem] = useState<string | null>(null);
  const page = useSetPageAccess(isPage ? target.page.id : "");
  const folderSave = useSetFolderAccess(isPage ? "" : target.folder);
  const sell = useSetPageUnlock(isPage ? target.page.id : "");
  const save = isPage ? page : folderSave;
  const options = [
    ...(folder?.access.rule
      ? [
          {
            value: "folder",
            label: `Same as ${pagePath(folder.folder)}/`,
            description: `${accessWords(folder.access)}. Changes when the folder's does.`,
          },
        ]
      : []),
    {
      value: "everyone",
      label: "Everyone",
      description: folder?.access.rule
        ? `Open to anyone, though ${pagePath(folder.folder)}/ is locked.`
        : "Anyone with the link.",
    },
    ...accessRuleKinds.map((kind) => ({
      value: kind,
      label: accessRuleKindLabels[kind],
      description: ruleDescriptions[kind],
    })),
    ...(unlock
      ? [
          {
            value: "unlock",
            label: "Pay to unlock",
            description:
              "A one-off purchase opens the page for good, on the buyer's account.",
          },
        ]
      : []),
  ];
  const locks = choice !== "everyone" && choice !== "folder";
  // A page sold once has no free reads: one would open what's sold.
  const freeReads = choice !== "unlock";
  const lockExtras = {
    ...(freeReads && leadIns.meter ? { meter: true } : {}),
    ...(leadIns.opensAt ? { opensAt: leadIns.opensAt } : {}),
  };
  const next = (): PageAccessSetting | null | "invalid" => {
    if (choice === "folder") return null;
    if (choice === "everyone")
      // Inside a locked folder, Everyone is its own setting.
      return folder?.access.rule
        ? { rule: null, paywall: null, visible: 1 }
        : null;
    const parsed = pageAccessSchema.safeParse({
      rule,
      paywall,
      visible,
      ...lockExtras,
    });
    if (parsed.success) return parsed.data;
    setProblem(parsed.error.issues[0]?.message ?? "Check the settings.");
    return "invalid";
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-[560px]">
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (choice === "unlock") {
              const parsed = pageUnlockInputSchema.safeParse({
                price: price ?? 0,
                paywall,
                visible,
                ...lockExtras,
              });
              const priceIssue =
                priceProblem ??
                (parsed.success
                  ? null
                  : (parsed.error.issues.find(
                      (issue) => issue.path[0] === "price",
                    )?.message ?? null));
              if (priceIssue) {
                setPriceError(priceIssue);
                document.getElementById(ids.price)?.focus();
                return;
              }
              if (!parsed.success)
                return setProblem(
                  parsed.error.issues[0]?.message ?? "Check the settings.",
                );
              sell.mutate(parsed.data, {
                onSuccess: () => {
                  toast.success(
                    `${where} is on sale for ${formatPrice(parsed.data.price, currency)}`,
                    {
                      description:
                        "Buyers open it on their account. It isn't listed in the shop.",
                    },
                  );
                  onClose();
                },
                onError: (error) => setProblem(error.message),
              });
              return;
            }
            const access = next();
            if (access === "invalid") return;
            save.mutate(access, {
              onSuccess: () => {
                toast.success(
                  access?.rule
                    ? `${where} is members-only: ${accessWords(access)}`
                    : choice === "folder"
                      ? `${where} follows ${pagePath(folder?.folder ?? "")}/ again`
                      : `Anyone can see ${where}`,
                  {
                    description: access?.rule
                      ? "Everyone else sees the paywall. Check both with Viewing as in the editor."
                      : undefined,
                  },
                );
                onClose();
              },
              onError: (error) => setProblem(error.message),
            });
          }}
        >
          <div className="grid gap-1">
            <DialogTitle>Who can see {where}</DialogTitle>
            <DialogDescription>
              {isPage
                ? "Visitors without access see the paywall in place of the page's locked part. It never reaches their browser, search or assistants."
                : "Every page in the folder without its own setting, and pages added later. Visitors without access see the paywall."}
            </DialogDescription>
          </div>
          <RadioCards
            aria-label="Who can see it"
            columns={2}
            value={choice}
            onValueChange={(value) => {
              setProblem(null);
              setChoice(value as Choice);
              // Pay to unlock isn't a rule kind: the rule stays as it was.
              if (isRuleKind(value)) setRule(accessRuleOf(value, rule));
            }}
            options={options}
          />
          {choice === "unlock" && (
            <Field
              label="Price"
              htmlFor={ids.price}
              error={priceError}
              hint={
                sale && sale.sold > 0
                  ? `${boughtWords(sale.sold)} They keep it whatever you change here.`
                  : "Sold through your store's checkout, never listed in the shop. A refund in full closes it again."
              }
            >
              <MoneyInput
                id={ids.price}
                className="max-w-48"
                currency={currency}
                value={price}
                aria-invalid={!!priceError || undefined}
                onChange={(value) => {
                  setProblem(null);
                  setPriceError(null);
                  setPrice(value);
                }}
                onValidity={setPriceProblem}
              />
            </Field>
          )}
          {locks && (
            <>
              {choice !== "unlock" && (
                <>
                  <RuleFields
                    rule={rule}
                    onChange={(value) => {
                      setProblem(null);
                      setRule(value);
                    }}
                  />
                  <p className="text-muted-foreground leading-[1.5]">
                    {ruleSentence(rule)}
                  </p>
                </>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Paywall" htmlFor={ids.paywall}>
                  <PaywallSelect
                    id={ids.paywall}
                    value={paywall}
                    onChange={setPaywall}
                    rule={choice === "unlock" ? null : rule}
                  />
                </Field>
                <Field label="Shown above it" htmlFor={ids.visible}>
                  <VisibleSelect
                    id={ids.visible}
                    value={visible}
                    onChange={setVisible}
                  />
                </Field>
              </div>
              <LeadIns
                value={leadIns}
                onChange={(value) => {
                  setProblem(null);
                  setLeadIns(value);
                }}
                what={isPage ? "page" : "folder's pages"}
                freeReads={freeReads}
              />
            </>
          )}
          <Feedback error={problem} />
          <p className="text-(--fr-text-muted) text-[12px] leading-[1.5]">
            Takes effect at once, without publishing. Admins always see the
            whole page.
          </p>
          <DialogFooter>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending || sell.isPending}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Page settings' Access section: who can see it, and changing that. */
export function PageAccess({ page }: { page: Page }) {
  const [open, setOpen] = useState(false);
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const zone = useSiteZone();
  const own = page.access ?? null;
  const folder = page.accessFolder ?? null;
  const effective = own ?? folder?.access ?? null;
  const locked = !!effective?.rule;
  const leads = locked ? leadInWords(effective, zone) : [];
  const Icon = locked ? LockKeyhole : LockKeyholeOpen;
  // Sold once (part C): its own product, named by its own lock. Only a
  // lock naming one product can be that; the dialog asks for it anyway.
  const unlock = useQuery({
    ...pageUnlockOptions(page.id),
    enabled:
      open ||
      (!!own?.rule && "products" in own.rule && own.rule.products.length === 1),
  });
  const sale = unlock.data?.unlock;
  const selling =
    sale?.selling &&
    sale.price !== null &&
    isUnlockRule(own?.rule, sale.productId)
      ? { price: sale.price, sold: sale.sold }
      : null;
  return (
    <PanelSection title="Access">
      <div className="grid gap-2.5 py-1.25 pl-2.5">
        <span className="grid gap-1">
          <span className="flex items-center gap-1.5 text-label">
            <Icon className="size-3.5 shrink-0" aria-hidden="true" />
            {selling
              ? `Pay to unlock: ${formatPrice(selling.price, unlock.data?.currency ?? "usd")}`
              : locked
                ? `Members only: ${accessWords(effective)}`
                : "Everyone can see it"}
          </span>
          <span className="text-(--fr-text-muted) leading-[1.5]">
            {!own && folder?.access.rule
              ? `From ${pagePath(folder.folder)}/. Set it here to change this page only.`
              : locked
                ? aboveWords(effective?.visible ?? 0)
                : "Lock it to members, or lock a section with the Locked block."}
          </span>
          {selling && (
            <span className="text-(--fr-text-muted) leading-[1.5]">
              {selling.sold === 0
                ? "No one has bought it yet."
                : boughtWords(selling.sold)}
            </span>
          )}
          {leads.map((line) => (
            <span key={line} className="text-(--fr-text-muted) leading-[1.5]">
              {line}.
            </span>
          ))}
        </span>
        <span className="flex flex-wrap gap-1.5">
          <Button
            size="sm"
            variant="secondary"
            disabled={readOnly}
            onClick={() => setOpen(true)}
          >
            {locked ? "Change who can see it" : "Make it members-only"}
          </Button>
          {locked && (
            <Button size="sm" variant="ghost" asChild>
              <Link to="/admin/overlays" search={{ kind: "paywall" }}>
                Paywalls
              </Link>
            </Button>
          )}
        </span>
      </div>
      {open && !unlock.isPending && (
        <AccessDialog
          target={{ page }}
          current={own}
          folder={folder}
          unlock={unlock.data}
          onClose={() => setOpen(false)}
        />
      )}
    </PanelSection>
  );
}
