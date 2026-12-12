/*
 * A feed (Admin → Store → Feeds → a feed, PRD 103 parts A, C1 and C2): its
 * private addresses and the steps to paste one into its platform (Meta,
 * Google Merchant Center, Pinterest or TikTok), what goes in (rules), how
 * its rows read (templates and custom labels), whether a Meta feed sends
 * changes straight to Meta's catalogue or a Google feed to Merchant Center
 * through the Merchant API (and, when sending stopped, why and how to send
 * again), the first rows exactly as its platform reads them, and each
 * product's place: in, held back with that platform's reasons and a way to
 * fix it, or left out by a rule.
 */
import {
  type Feed,
  type FeedData,
  type FeedDetail,
  type FeedLabel,
  type FeedProductReport,
  type FeedProductStatus,
  feedDestinationFormats,
  feedIdField,
  feedInputSchema,
  feedLabelCount,
  feedLabelSourceLabels,
  feedLabelSources,
  feedLimits,
  feedPlaceholders,
  feedProductStatusLabels,
  feedPushes,
  feedSchema,
  feedTakesDigital,
  feedTitleLimits,
  moneyInput,
  parseMoney,
} from "@repo/contracts";
import {
  Alert,
  Badge,
  Button,
  ConfirmAction,
  createDataTableColumnHelper,
  DataTable,
  Field,
  Input,
  KpiCard,
  KpiGrid,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsCard,
  Switch,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { ArrowLeft, Trash2 } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { z } from "zod";
import { Loading, QueryError } from "../../../components/query-state";
import { post, remove } from "../../../lib/api";
import { CopyButton } from "../../affiliates/links";
import {
  GroupField,
  MoneyInput,
  TagInput,
  useCurrency,
  useReadOnly,
} from "../../store/admin/shared";
import { categoryTree } from "../../store/pick-field";
import { adminCategoriesOptions } from "../../store/queries";
import { feedOptions, feedsOptions, refreshFeeds } from "../queries";
import { destinationCopy, SetupSteps } from "./destinations";
import { GoogleCategories, ProductDialog } from "./details";
import { MetaConnection } from "./list";

const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString(undefined, {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "Never";

// Where a feed sends its changes, and what leaving the feed does there:
// Meta's catalogue archives a row, Google's Merchant API removes it.
const pushCopy = {
  meta: {
    platform: "Meta",
    shows: "rows Meta shows",
    leave: "Archive",
    leaving: "archive",
    where: "in Meta's catalogue",
    gone: "They stop showing in ads and shops until they come back into the feed.",
  },
  google: {
    platform: "Google",
    shows: "rows Google has",
    leave: "Remove",
    leaving: "remove",
    where: "from Merchant Center",
    gone: "They stop showing in Google's ads and listings until they come back into the feed.",
  },
} as const;
const pushCopyOf = (feed: Feed) =>
  pushCopy[feed.destination === "google" ? "google" : "meta"];

/**
 * Sending stopped until an admin acts: the platform refused the changes,
 * or the next push would archive (or, for Google, remove) a large part of
 * the catalogue at once.
 */
function PushHold({ feed, readOnly }: { feed: Feed; readOnly: boolean }) {
  const copy = pushCopyOf(feed);
  const resume = useMutation({
    mutationFn: () =>
      post(
        `/api/admin/store/feeds/${encodeURIComponent(feed.id)}/push`,
        feedSchema,
      ),
    onSuccess: () => {
      void refreshFeeds();
      toast.success(`Sending to ${copy.platform}`);
    },
    onError: (error) => toast.error(error.message),
  });
  const hold = feed.pushHold;
  if (!hold) return null;
  if (hold.kind === "refused")
    return (
      <Alert
        tone="danger"
        title={`${copy.platform} refused the changes, so sending stopped`}
        action={
          readOnly ? undefined : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              loading={resume.isPending}
              onClick={() => resume.mutate()}
            >
              Send again
            </Button>
          )
        }
      >
        {copy.platform} said: {hold.message}. Nothing more goes until you fix it
        and send again. The feed's address keeps working meanwhile.
      </Alert>
    );
  return (
    <Alert
      tone="warning"
      title={`This would ${copy.leaving} ${hold.archive} of the ${hold.of} ${copy.shows}`}
      action={
        readOnly ? undefined : (
          <ConfirmAction
            title={`${copy.leave} ${hold.archive} rows ${copy.where}?`}
            description={`${copy.gone} Check the products below first: a rule or a missing detail may be leaving out more than you meant.`}
            confirmLabel={`${copy.leave} ${hold.archive} and send`}
            onConfirm={() => resume.mutate()}
            size="sm"
          >
            {copy.leave} and send
          </ConfirmAction>
        )
      }
    >
      Sending waits for you, in case a rule or a bulk change left out more than
      you meant. Fix the feed and it sends on its own; or, if it's right, send
      it from here.
    </Alert>
  );
}

const draftOf = (feed: Feed): FeedData => ({
  name: feed.name,
  destination: feed.destination,
  rules: feed.rules,
  titleTemplate: feed.titleTemplate,
  descriptionTemplate: feed.descriptionTemplate,
  labels: feed.labels,
  push: feed.push,
});

const placeholderText = feedPlaceholders.map((name) => `{${name}}`).join(" ");

/** A new label of a kind, with its defaults. */
function labelOf(source: FeedLabel["source"]): FeedLabel {
  switch (source) {
    case "text":
      return { source, text: "" };
    case "tag":
      return { source, prefix: "" };
    case "price_band":
      return { source, bands: [2000, 5000] };
    case "bestseller":
      return { source, top: 20, days: 30 };
    default:
      return { source } as FeedLabel;
  }
}

/** Price bands as typed: "20, 50", in the shop's currency. */
function BandsInput({
  id,
  bands,
  currency,
  disabled,
  onChange,
}: {
  id: string;
  bands: number[];
  currency: string;
  disabled: boolean;
  onChange: (bands: number[]) => void;
}) {
  const [text, setText] = useState(() =>
    bands.map((band) => moneyInput(band, currency)).join(", "),
  );
  return (
    <Input
      id={id}
      value={text}
      disabled={disabled}
      inputMode="decimal"
      placeholder="20, 50"
      onChange={(event) => {
        setText(event.target.value);
        const parsed = event.target.value
          .split(",")
          .map((part) => parseMoney(part, currency));
        if (parsed.every((each): each is number => typeof each === "number"))
          onChange(parsed);
      }}
    />
  );
}

function LabelEditor({
  index,
  label,
  currency,
  disabled,
  onChange,
}: {
  index: number;
  label: FeedLabel;
  currency: string;
  disabled: boolean;
  onChange: (label: FeedLabel) => void;
}) {
  const id = useId();
  return (
    <div className="grid gap-2 sm:grid-cols-[150px_1fr] sm:items-start">
      <Select
        value={label.source}
        disabled={disabled}
        onValueChange={(source) =>
          onChange(labelOf(source as FeedLabel["source"]))
        }
      >
        <SelectTrigger aria-label={`custom_label_${index}`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {feedLabelSources.map((source) => (
            <SelectItem key={source} value={source}>
              {feedLabelSourceLabels[source]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <div className="grid min-w-0 gap-1">
        <span className="font-mono text-[11px] text-muted-foreground">
          custom_label_{index}
        </span>
        {label.source === "text" && (
          <Input
            id={id}
            aria-label={`custom_label_${index} text`}
            value={label.text}
            maxLength={feedLimits.label}
            disabled={disabled}
            placeholder="Summer sale"
            onChange={(event) =>
              onChange({ source: "text", text: event.target.value })
            }
          />
        )}
        {label.source === "tag" && (
          <Input
            id={id}
            aria-label={`custom_label_${index} tag prefix`}
            value={label.prefix}
            disabled={disabled}
            placeholder="season:"
            onChange={(event) =>
              onChange({ source: "tag", prefix: event.target.value })
            }
          />
        )}
        {label.source === "price_band" && (
          <BandsInput
            id={id}
            bands={label.bands}
            currency={currency}
            disabled={disabled}
            onChange={(bands) => onChange({ source: "price_band", bands })}
          />
        )}
        {label.source === "bestseller" && (
          <span className="flex flex-wrap items-center gap-2 text-muted-foreground">
            Top
            <Input
              aria-label="How many bestsellers"
              type="number"
              className="w-20"
              min={1}
              max={500}
              value={label.top}
              disabled={disabled}
              onChange={(event) =>
                onChange({ ...label, top: Number(event.target.value) || 0 })
              }
            />
            by units sold in the last
            <Input
              aria-label="Days of sales"
              type="number"
              className="w-20"
              min={7}
              max={365}
              value={label.days}
              disabled={disabled}
              onChange={(event) =>
                onChange({ ...label, days: Number(event.target.value) || 0 })
              }
            />
            days
          </span>
        )}
        {label.source === "category" && (
          <span className="text-muted-foreground">
            The product's top-level category.
          </span>
        )}
      </div>
    </div>
  );
}

function FeedForm({
  feed,
  readOnly,
  canPush,
  pushNeeds,
}: {
  feed: Feed;
  readOnly: boolean;
  /** The platform's keys are set: a push goes. */
  canPush: boolean;
  /** The server's variables a push still needs, by name. */
  pushNeeds: string[];
}) {
  const ids = {
    name: useId(),
    tags: useId(),
    stock: useId(),
    min: useId(),
    max: useId(),
    digital: useId(),
    title: useId(),
    description: useId(),
    push: useId(),
  };
  const currency = useCurrency();
  const categories = useQuery(adminCategoriesOptions);
  const [draft, setDraft] = useState<FeedData>(() => draftOf(feed));
  const [problem, setProblem] = useState<string | null>(null);
  const changed = JSON.stringify(draft) !== JSON.stringify(draftOf(feed));
  const parsed = feedInputSchema.safeParse(draft);
  const issue = (field: string) =>
    parsed.success
      ? null
      : (parsed.error.issues.find((each) => each.path[0] === field)?.message ??
        null);
  const setRules = (rules: Partial<FeedData["rules"]>) =>
    setDraft((current) => ({
      ...current,
      rules: { ...current.rules, ...rules },
    }));
  const save = useMutation({
    mutationFn: () =>
      post(
        `/api/admin/store/feeds/${encodeURIComponent(feed.id)}`,
        feedSchema,
        draft,
        "PUT",
      ),
    onSuccess: (saved) => {
      void refreshFeeds();
      toast.success(
        `Saved and built: ${saved.rows} ${saved.rows === 1 ? "row" : "rows"} in`,
      );
    },
    onError: (error) => setProblem(error.message),
  });
  const tree = categoryTree(categories.data?.categories ?? []);
  const copy = destinationCopy[feed.destination];
  const takesDigital = feedTakesDigital(feed.destination);
  return (
    <form
      noValidate
      className="grid gap-7.5"
      onSubmit={(event) => {
        event.preventDefault();
        setProblem(null);
        if (parsed.success && changed) save.mutate();
      }}
    >
      <SettingsCard
        title="What goes in"
        description={`Every product on sale, unless a rule leaves it out. Drafts never go in; ${copy.stopped}.`}
      >
        <Field label="Name" htmlFor={ids.name} error={issue("name")}>
          <Input
            id={ids.name}
            value={draft.name}
            maxLength={feedLimits.name}
            disabled={readOnly}
            onChange={(event) =>
              setDraft((current) => ({ ...current, name: event.target.value }))
            }
          />
        </Field>
        {tree.length > 0 && (
          <GroupField
            label="Categories"
            hint="None ticked: every category. A category takes the ones under it."
          >
            <div className="grid max-h-48 gap-1.5 overflow-y-auto sm:grid-cols-2">
              {tree.map((category) => (
                <label
                  key={category.id}
                  className="flex items-center gap-2 text-foreground"
                  style={{ paddingLeft: category.parentId ? 18 : 0 }}
                >
                  <input
                    type="checkbox"
                    disabled={readOnly}
                    checked={draft.rules.categories.includes(category.id)}
                    onChange={(event) =>
                      setRules({
                        categories: event.target.checked
                          ? [...draft.rules.categories, category.id]
                          : draft.rules.categories.filter(
                              (id) => id !== category.id,
                            ),
                      })
                    }
                  />
                  {category.title}
                </label>
              ))}
            </div>
          </GroupField>
        )}
        <Field
          label="Tags"
          htmlFor={ids.tags}
          optional
          hint="Only products with one of these tags."
          error={issue("rules")}
        >
          <TagInput
            id={ids.tags}
            values={draft.rules.tags}
            onChange={(tags) => setRules({ tags })}
            label="tag"
            placeholder="Add a tag"
            max={feedLimits.ruleTags}
            disabled={readOnly}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Lowest price" htmlFor={ids.min} optional>
            <MoneyInput
              id={ids.min}
              currency={currency}
              value={draft.rules.minPrice}
              disabled={readOnly}
              onChange={(minPrice) => setRules({ minPrice })}
            />
          </Field>
          <Field label="Highest price" htmlFor={ids.max} optional>
            <MoneyInput
              id={ids.max}
              currency={currency}
              value={draft.rules.maxPrice}
              disabled={readOnly}
              onChange={(maxPrice) => setRules({ maxPrice })}
            />
          </Field>
        </div>
        <div className="flex items-start justify-between gap-3">
          <label htmlFor={ids.stock} className="grid gap-0.5">
            <span className="text-foreground">Only what's in stock</span>
            <span className="text-muted-foreground">
              Off: sold-out variants go in as out of stock, so {copy.name} can
              stop advertising them.
            </span>
          </label>
          <Switch
            id={ids.stock}
            checked={draft.rules.inStockOnly}
            disabled={readOnly}
            onCheckedChange={(inStockOnly) => setRules({ inStockOnly })}
          />
        </div>
        <div className="flex items-start justify-between gap-3">
          <label htmlFor={ids.digital} className="grid gap-0.5">
            <span className="text-foreground">Digital products</span>
            <span className="text-muted-foreground">{copy.digital}</span>
          </label>
          <Switch
            id={ids.digital}
            checked={takesDigital && draft.rules.digital}
            disabled={readOnly || !takesDigital}
            onCheckedChange={(digital) => setRules({ digital })}
          />
        </div>
      </SettingsCard>

      <SettingsCard
        title="How rows read"
        description={`Placeholders: ${placeholderText}, and any option's name. One that's empty drops out with the comma or dash before it. A product can have its own in Feed details.`}
      >
        <Field
          label="Title"
          htmlFor={ids.title}
          hint={`${copy.name} takes up to ${feedTitleLimits[feed.destination]} characters.`}
          error={issue("titleTemplate")}
        >
          <Input
            id={ids.title}
            value={draft.titleTemplate}
            maxLength={feedLimits.template}
            disabled={readOnly}
            placeholder="{product}, {colour}, {size}"
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                titleTemplate: event.target.value,
              }))
            }
          />
        </Field>
        <Field
          label="Description"
          htmlFor={ids.description}
          error={issue("descriptionTemplate")}
        >
          <Input
            id={ids.description}
            value={draft.descriptionTemplate}
            maxLength={feedLimits.template}
            disabled={readOnly}
            placeholder="{description}"
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                descriptionTemplate: event.target.value,
              }))
            }
          />
        </Field>
      </SettingsCard>

      <SettingsCard
        title="Custom labels"
        description={`Five columns ${copy.name} lets you group products by, for product sets, campaigns and reports.`}
      >
        {draft.labels.slice(0, feedLabelCount).map((label, index) => (
          <LabelEditor
            // biome-ignore lint/suspicious/noArrayIndexKey: five fixed columns
            key={index}
            index={index}
            label={label}
            currency={currency}
            disabled={readOnly}
            onChange={(next) =>
              setDraft((current) => ({
                ...current,
                labels: current.labels.map((each, at) =>
                  at === index ? next : each,
                ),
              }))
            }
          />
        ))}
        {issue("labels") && (
          <p className="text-[12px] text-destructive">{issue("labels")}</p>
        )}
      </SettingsCard>

      {feedPushes(feed.destination) && (
        <SettingsCard
          title={
            feed.destination === "google"
              ? "Google's Merchant API"
              : "Meta's catalogue"
          }
          description={
            feed.destination === "google"
              ? "Merchant Center fetches the address on its own schedule. Sending changes instead puts each changed row into Merchant Center within minutes, through an API data source, and removes rows that leave the feed. Once it sends, take the scheduled fetch of this address out of Merchant Center, or the two overwrite each other. One Google feed at a time sends."
              : "Meta fetches the address on its own schedule. Sending changes as well updates the catalogue within minutes of a price or stock change. One Meta feed at a time sends."
          }
        >
          <div className="flex items-start justify-between gap-3">
            <label htmlFor={ids.push} className="grid gap-0.5">
              <span className="text-foreground">
                Send changes to {pushCopyOf(feed).platform}
              </span>
              <span className="text-muted-foreground">
                {canPush
                  ? feed.push && feed.pushHold
                    ? "Sending waits for you."
                    : `${feed.pushStatus ?? "Nothing sent yet."}${feed.push && feed.pushRetryAt ? ` Next try: ${when(feed.pushRetryAt)}.` : ""}`
                  : `Needs ${pushNeeds.join(", ")} on the server. Until then, ${feed.destination === "google" ? "set the product source in Merchant Center to fetch daily" : "set the scheduled feed in Commerce Manager to fetch hourly"}.`}
              </span>
            </label>
            <Switch
              id={ids.push}
              checked={draft.push}
              disabled={readOnly || (!canPush && !draft.push)}
              onCheckedChange={(push) =>
                setDraft((current) => ({ ...current, push }))
              }
            />
          </div>
          {feed.push && <PushHold feed={feed} readOnly={readOnly} />}
        </SettingsCard>
      )}

      {problem && (
        <p role="alert" className="text-[12px] text-destructive">
          {problem}
        </p>
      )}
      {!readOnly && (
        <span className="sticky bottom-0 flex justify-end gap-2 bg-background py-3">
          {changed && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => setDraft(draftOf(feed))}
            >
              Discard
            </Button>
          )}
          <Button
            type="submit"
            loading={save.isPending}
            disabled={!changed || !parsed.success}
          >
            Save and build
          </Button>
        </span>
      )}
    </form>
  );
}

type PreviewRow = FeedDetail["preview"][number];
const previewCol = createDataTableColumnHelper<PreviewRow>();

function Preview({
  rows,
  idField,
}: {
  rows: FeedDetail["preview"];
  idField: string;
}) {
  const fieldNames = useMemo(
    () =>
      [
        idField,
        "title",
        "price",
        "sale_price",
        "availability",
        "color",
        "size",
        "custom_label_0",
      ].filter((column) => rows.some((row) => row[column])),
    [idField, rows],
  );

  const columns = useMemo(
    () => [
      previewCol.display({
        id: "image",
        enableSorting: false,
        header: () => <span className="sr-only">Image</span>,
        cell: ({ row }) =>
          row.original.image_link ? (
            <img
              src={row.original.image_link}
              alt=""
              loading="lazy"
              className="size-8 rounded-sm object-cover"
            />
          ) : null,
      }),
      ...fieldNames.map((column) =>
        previewCol.accessor((row) => row[column] ?? "", {
          id: column,
          header: () => <span className="font-mono">{column}</span>,
          cell: (info) => (
            <span
              className="block max-w-64 truncate"
              title={info.getValue() || undefined}
            >
              {info.getValue()}
            </span>
          ),
        }),
      ),
    ],
    [fieldNames],
  );

  if (!rows.length)
    return (
      <p className="text-muted-foreground">
        No rows yet: nothing on sale passes the rules.
      </p>
    );

  return (
    <DataTable
      data={rows}
      columns={columns}
      getRowId={(row, index) => row[idField] ?? String(index)}
      ariaLabel="Feed preview"
      pageSize={10}
      hideFooterWhenSinglePage
      dense
    />
  );
}

const statusBadge: Record<
  FeedProductStatus,
  "success" | "warning" | "neutral"
> = { in: "success", held: "warning", excluded: "neutral" };

function Health({
  products,
  readOnly,
}: {
  products: FeedProductReport[];
  readOnly: boolean;
}) {
  const counts = {
    held: products.filter((each) => each.status === "held").length,
    excluded: products.filter((each) => each.status === "excluded").length,
    in: products.filter((each) => each.status === "in").length,
  };
  const [shown, setShown] = useState<FeedProductStatus>(
    counts.held ? "held" : "in",
  );
  const [limit, setLimit] = useState(50);
  const [editing, setEditing] = useState<string | null>(null);
  const list = products.filter((each) => each.status === shown);
  return (
    <>
      <Segmented
        type="single"
        aria-label="Products"
        value={shown}
        onValueChange={(value) => {
          if (!value) return;
          setShown(value as FeedProductStatus);
          setLimit(50);
        }}
      >
        <SegmentedItem value="held">Held back ({counts.held})</SegmentedItem>
        <SegmentedItem value="excluded">
          Left out ({counts.excluded})
        </SegmentedItem>
        <SegmentedItem value="in">In ({counts.in})</SegmentedItem>
      </Segmented>
      {list.length === 0 ? (
        <p className="text-muted-foreground">
          {shown === "held"
            ? "Nothing held back: every product that passes the rules is in."
            : "None."}
        </p>
      ) : (
        <ul className="grid divide-y divide-border">
          {list.slice(0, limit).map((product) => (
            <li
              key={product.productId}
              className="flex flex-wrap items-start justify-between gap-2 py-2.5"
            >
              <span className="grid min-w-0 gap-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-[550] text-foreground">
                    {product.title}
                  </span>
                  <Badge variant={statusBadge[product.status]}>
                    {feedProductStatusLabels[product.status]}
                  </Badge>
                  {product.rows > 1 && (
                    <span className="text-muted-foreground">
                      {product.rows} rows
                    </span>
                  )}
                </span>
                {[...product.reasons, ...product.warnings].map((reason) => (
                  <span key={reason} className="text-muted-foreground">
                    {reason}
                  </span>
                ))}
              </span>
              <span className="flex gap-1.5">
                {!readOnly && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setEditing(product.productId)}
                  >
                    Feed details
                  </Button>
                )}
                <Button asChild size="sm" variant="ghost">
                  <Link
                    to="/admin/store/products/$productId"
                    params={{ productId: product.productId }}
                  >
                    Edit product
                  </Link>
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {list.length > limit && (
        <Button
          variant="ghost"
          size="sm"
          className="justify-self-start"
          onClick={() => setLimit((current) => current + 100)}
        >
          Show more
        </Button>
      )}
      {editing && (
        <ProductDialog productId={editing} onClose={() => setEditing(null)} />
      )}
    </>
  );
}

function Addresses({ feed, readOnly }: { feed: Feed; readOnly: boolean }) {
  const copy = destinationCopy[feed.destination];
  const formats = feedDestinationFormats[feed.destination];
  const rotate = useMutation({
    mutationFn: () =>
      post(
        `/api/admin/store/feeds/${encodeURIComponent(feed.id)}/token`,
        feedSchema,
      ),
    onSuccess: () => {
      void refreshFeeds();
      toast.success(`New address made. Paste it into ${copy.where}.`);
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <SettingsCard
      title="Addresses"
      description={
        feed.urls.hidden
          ? "Only admins can see a feed's private address: anyone with it can read the feed."
          : `Paste ${formats.length > 1 ? "one" : "it"} into ${copy.where}, as the steps below say. Anyone with the address can read the feed, so keep it private.`
      }
    >
      {formats.map((format) => (
        <div key={format} className="flex items-center gap-2">
          <Input
            readOnly
            aria-label={`${format.toUpperCase()} address`}
            value={feed.urls[format] ?? ""}
            className="font-mono text-[11px]"
            onFocus={(event) => event.target.select()}
          />
          {!feed.urls.hidden && (
            <CopyButton
              text={feed.urls[format] ?? ""}
              label={`Copy ${format.toUpperCase()}`}
            />
          )}
        </div>
      ))}
      <SetupSteps destination={feed.destination} />
      {!readOnly && (
        <span className="flex justify-end">
          <ConfirmAction
            title="Make a new address?"
            description={`The old address stops working at once. Paste the new one into ${copy.where}, or ${copy.name}'s next fetch fails.`}
            confirmLabel="Make a new address"
            onConfirm={() => rotate.mutate()}
            size="sm"
          >
            New address
          </ConfirmAction>
        </span>
      )}
    </SettingsCard>
  );
}

export default function AdminFeedPage() {
  const { feedId } = useParams({ from: "/admin/store/feeds/$feedId" });
  const navigate = useNavigate();
  const readOnly = useReadOnly();
  // While a build runs in the background, the counts are about to move.
  const query = useQuery({
    ...feedOptions(feedId),
    refetchInterval: (current) =>
      current.state.data?.building ? 2_000 : false,
  });
  const list = useQuery(feedsOptions);
  const destroy = useMutation({
    mutationFn: () =>
      remove(
        `/api/admin/store/feeds/${encodeURIComponent(feedId)}`,
        z.object({ id: z.string(), name: z.string() }),
      ),
    onSuccess: () => {
      void refreshFeeds();
      toast.success("Feed deleted");
      void navigate({ to: "/admin/store/feeds" });
    },
    onError: (error) => toast.error(error.message),
  });
  const data = query.data;
  const copy = data && destinationCopy[data.feed.destination];
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-12.75 shrink-0 items-center gap-2 border-border border-b px-2.5">
        <Button asChild variant="ghost" size="icon" aria-label="All feeds">
          <Link to="/admin/store/feeds">
            <ArrowLeft />
          </Link>
        </Button>
        <h1 className="truncate font-[550] text-[12px] text-foreground">
          {data?.feed.name ?? "Feed"}
        </h1>
        {copy && (
          <Badge variant="neutral" className="shrink-0">
            {copy.name}
          </Badge>
        )}
        <span className="flex-1" />
        {!readOnly && data && copy && (
          <ConfirmAction
            title={`Delete ${data.feed.name}?`}
            description={`Its address stops working at once, so ${copy.name}'s next fetch fails. Remove the feed in ${copy.where} too: what it already took stays there until you do.`}
            confirmLabel="Delete feed"
            onConfirm={() => destroy.mutate()}
            size="sm"
          >
            <Trash2 />
            <span className="max-sm:hidden">Delete</span>
          </ConfirmAction>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid w-full max-w-200 gap-7.5 px-5 pt-8 pb-20">
          {query.isError ? (
            <QueryError error={query.error} retry={() => query.refetch()} />
          ) : query.isPending || !data || !copy ? (
            <Loading />
          ) : (
            <>
              {list.data && data.feed.destination === "meta" && (
                <MetaConnection status={list.data.meta} />
              )}
              <KpiGrid columns={4}>
                <KpiCard label="Rows in" value={data.feed.rows} />
                <KpiCard
                  label="Held back"
                  value={data.feed.held}
                  tone={data.feed.held > 0 ? "warning" : "default"}
                />
                <KpiCard label="Left out" value={data.feed.excluded} />
                <KpiCard
                  label="Last fetched"
                  value={when(data.feed.lastFetchedAt)}
                  hint={`Built ${when(data.feed.builtAt)}`}
                />
              </KpiGrid>
              {data.feed.held > 0 && (
                <Alert tone="warning" title="Some products are held back">
                  A row {copy.name} would refuse stays out until it's fixed, so
                  the rest still go. See why under Products.
                </Alert>
              )}
              <Addresses feed={data.feed} readOnly={readOnly} />
              <FeedForm
                key={data.feed.updatedAt}
                feed={data.feed}
                readOnly={readOnly}
                canPush={
                  data.feed.destination === "google"
                    ? (list.data?.merchant.connected ?? false)
                    : (list.data?.meta.catalog ?? false)
                }
                pushNeeds={
                  data.feed.destination === "google"
                    ? (list.data?.merchant.missing ?? [])
                    : (list.data?.meta.missing ?? []).filter(
                        (name) => name !== "META_DATASET_ID",
                      )
                }
              />
              <SettingsCard
                title="Preview"
                description={`The first ${feedLimits.preview} rows exactly as ${copy.name} reads them.`}
              >
                <Preview
                  rows={data.preview}
                  idField={feedIdField(data.feed.destination)}
                />
              </SettingsCard>
              <SettingsCard
                title="Products"
                description={`Every product's place in this feed. Held back: a row ${copy.name} would refuse, with why. Left out: a rule, or a draft.`}
              >
                <Health products={data.products} readOnly={readOnly} />
              </SettingsCard>
              <GoogleCategories readOnly={readOnly} />
              <SettingsCard
                title="Fetches"
                description="Each time something read the address, with the name it gave."
              >
                {data.fetches.length === 0 ? (
                  <p className="text-muted-foreground">Not fetched yet.</p>
                ) : (
                  <ul className="grid gap-1.5">
                    {data.fetches.slice(0, 10).map((fetch) => (
                      <li
                        key={`${fetch.at}-${fetch.format}`}
                        className="flex flex-wrap justify-between gap-2"
                      >
                        <span className="truncate text-foreground">
                          {fetch.userAgent || "Unknown"}
                        </span>
                        <span className="text-muted-foreground tabular-nums">
                          {fetch.format.toUpperCase()} · {when(fetch.at)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </SettingsCard>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
