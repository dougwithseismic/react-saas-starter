/*
 * A product's order bump (PRD 126, part A1), in its editor: one more
 * product checkout offers with a tick box while this one is in the cart,
 * paid in the same payment. It's a download or a course with one variant,
 * at its own price or a lower one, with a line the owner can write.
 */
import {
  type AdminBump,
  bumpDefaultText,
  formatPrice,
  storeLimits,
} from "@repo/contracts";
import { Alert, Button, Field, Input } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { bumpCandidatesOptions } from "../queries";
import { Cover } from "./products";
import { MoneyInput } from "./shared";

const kindLabel = (kind: AdminBump["kind"]) =>
  kind === "course" ? "Course" : "Download";

/** Search downloads and courses to offer. */
function PickBump({
  exclude,
  disabled,
  onPick,
}: {
  exclude: string;
  disabled: boolean;
  onPick: (bump: AdminBump) => void;
}) {
  const id = useId();
  const [typed, setTyped] = useState("");
  const [term, setTerm] = useState("");
  // The search runs once typing pauses.
  useEffect(() => {
    const timer = setTimeout(() => setTerm(typed.trim()), 250);
    return () => clearTimeout(timer);
  }, [typed]);
  const found = useQuery({
    ...bumpCandidatesOptions(term, exclude),
    enabled: !disabled && term.length > 0,
  });
  const products = found.data?.products ?? [];
  return (
    <div className="grid gap-2">
      <Field
        label="Offer a product"
        htmlFor={id}
        hint="A download or a course without options, so one tick adds one."
      >
        <Input
          id={id}
          type="search"
          value={typed}
          disabled={disabled}
          placeholder="Search downloads and courses"
          autoComplete="off"
          onChange={(event) => setTyped(event.target.value)}
        />
      </Field>
      {term && found.data && (
        <ul aria-label="Products to offer" className="grid gap-1.5">
          {products.length === 0 && (
            <li className="text-muted-foreground">Nothing matches “{term}”.</li>
          )}
          {products.slice(0, 8).map((product) => (
            <li key={product.id} className="flex min-w-0 items-center gap-3">
              <Cover src={product.image} />
              <span className="min-w-0 flex-1 truncate text-foreground">
                {product.title}
                <span className="text-(--fr-text-muted)">
                  {" "}
                  · {kindLabel(product.kind)}
                  {product.status === "draft" ? " · Draft" : ""}
                </span>
              </span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                aria-label={`Offer ${product.title}`}
                onClick={() => {
                  onPick({
                    productId: product.id,
                    title: product.title,
                    slug: product.slug,
                    kind: product.kind,
                    image: product.image,
                    regularPrice: product.price,
                    price: null,
                    text: "",
                    issue: null,
                  });
                  setTyped("");
                  setTerm("");
                }}
              >
                <Plus />
                Offer
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function BumpEditor({
  value,
  onChange,
  exclude,
  currency,
  disabled,
  priceError,
  textError,
  onValidity,
}: {
  value: AdminBump | null;
  onChange: (bump: AdminBump | null) => void;
  /** The product being edited: never its own bump. */
  exclude: string;
  currency: string;
  disabled: boolean;
  priceError?: string | null;
  textError?: string | null;
  onValidity?: (problem: string | null) => void;
}) {
  const priceId = useId();
  const textId = useId();
  if (!value)
    return <PickBump exclude={exclude} disabled={disabled} onPick={onChange} />;
  const own =
    value.regularPrice !== null
      ? formatPrice(value.regularPrice, currency)
      : null;
  return (
    <div className="grid gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <Cover src={value.image} className="size-10" />
        <span className="grid min-w-0 flex-1">
          <span className="truncate font-[550] text-foreground">
            {value.title}
          </span>
          <span className="truncate text-(--fr-text-muted)">
            {kindLabel(value.kind)}
            {own ? ` · ${own} on its own` : ""}
          </span>
        </span>
        {!disabled && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={`Stop offering ${value.title}`}
            onClick={() => onChange(null)}
          >
            <X />
            Remove
          </Button>
        )}
      </div>
      {value.issue && (
        <Alert tone="warning" title="Checkout doesn't offer it now">
          {value.issue}
        </Alert>
      )}
      <Field
        label="Bump price"
        htmlFor={priceId}
        hint={
          own
            ? `Empty sells it at its own price, ${own}.`
            : "Empty sells it at its own price."
        }
        error={priceError}
      >
        <MoneyInput
          id={priceId}
          currency={currency}
          value={value.price}
          disabled={disabled}
          placeholder={own ?? ""}
          onChange={(price) => onChange({ ...value, price })}
          onValidity={onValidity}
        />
      </Field>
      <Field
        label="Tick box line"
        htmlFor={textId}
        hint="What the buyer ticks at checkout, beside its price."
        error={textError}
      >
        <Input
          id={textId}
          value={value.text}
          disabled={disabled}
          maxLength={storeLimits.bumpText}
          placeholder={bumpDefaultText(value.title)}
          onChange={(event) => onChange({ ...value, text: event.target.value })}
        />
      </Field>
    </div>
  );
}
