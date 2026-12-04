/*
 * The store's overlay blocks in the editors (PRD 95, part C): Free
 * delivery's lines for each stage and its bar, and the code a Discount code
 * block shows, chosen from Store → Discounts. Editor-only, so the site
 * never downloads it; the blocks are store/blocks/promos.tsx.
 */
import { useNode } from "@craftjs/core";
import {
  type DiscountCodeProps,
  discountCodeDefaults,
  discountTerms,
  type FreeDeliveryProps,
  freeDeliveryDefaults,
} from "@repo/contracts";
import { PanelSection } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import {
  DiscountCode,
  discountProblem,
  FreeDelivery,
  shownDiscount,
} from "../store/blocks/promos";
import { adminDiscountsOptions, storeOverviewOptions } from "../store/queries";
import { Note } from "./effects-panel";
import { Pick, TextField, Toggle } from "./overlay-fields";

/** The block's props with its defaults, and a setter for some of them. */
function useBlockProps<T extends object>(defaults: T) {
  const {
    actions: { setProp },
    props,
  } = useNode((node) => ({
    props: { ...defaults, ...(node.data.props as Partial<T>) },
  }));
  const set = (change: Partial<T>) =>
    setProp((current: Record<string, unknown>) =>
      Object.assign(current, change),
    );
  return [props, set] as const;
}

function FreeDeliverySettings() {
  const [props, set] = useBlockProps<FreeDeliveryProps>(freeDeliveryDefaults);
  return (
    <PanelSection title="Free delivery">
      <div className="grid gap-0.5 pb-2">
        <TextField
          label="Before the cart"
          value={props.offer}
          placeholder="Nothing"
          onCommit={(offer) => set({ offer })}
        />
        <TextField
          label="On the way"
          value={props.away}
          placeholder="Nothing"
          onCommit={(away) => set({ away })}
        />
        <TextField
          label="Once it's there"
          value={props.reached}
          placeholder="Nothing"
          onCommit={(reached) => set({ reached })}
        />
        <Note>
          {"{amount}"} is the order total that ships free where the visitor is,
          from Store → Settings → Checkout, and {"{left}"} what's still to
          spend. Leave a line empty to show nothing then.
        </Note>
        <Toggle
          label="A bar that fills"
          checked={props.bar}
          onChange={(bar) => set({ bar })}
        />
      </div>
    </PanelSection>
  );
}

function DiscountCodeSettings() {
  const [props, set] = useBlockProps<DiscountCodeProps>(discountCodeDefaults);
  const list = useQuery(adminDiscountsOptions);
  const currency = useQuery(storeOverviewOptions).data?.settings.currency;
  const discounts = list.data?.discounts ?? [];
  const promotionCodes = list.data?.promotionCodes ?? true;
  const chosen = discounts.find((discount) => discount.code === props.code);
  return (
    <PanelSection title="Discount code">
      <div className="grid gap-0.5 pb-2">
        <Pick<string>
          label="Code"
          value={chosen ? props.code : ""}
          placeholder={list.isPending ? "Loading…" : "Choose a code"}
          options={discounts.map((discount) => [
            discount.code,
            `${discount.code} · ${discountTerms(shownDiscount(discount))}${
              discountProblem(discount, promotionCodes, currency)
                ? " (doesn't work now)"
                : ""
            }`,
          ])}
          onChange={(code) => set({ code })}
        />
        {list.isSuccess && !discounts.length ? (
          <Note>
            There are no codes yet. Make one in Store → Discounts, then choose
            it here.
          </Note>
        ) : (
          <Note>
            Visitors see the overlay only while its code works: switched on, not
            expired or used up, in the store's currency, with Discount codes on
            in Store → Settings → Checkout. Write {"{code}"} or {"{discount}"}{" "}
            in any layer and it's filled in.
          </Note>
        )}
        <TextField
          label="Button"
          value={props.copyLabel}
          placeholder={discountCodeDefaults.copyLabel}
          onCommit={(copyLabel) =>
            set({ copyLabel: copyLabel || discountCodeDefaults.copyLabel })
          }
        />
      </div>
    </PanelSection>
  );
}

// Their settings, attached here so the site never downloads them.
FreeDelivery.craft = {
  ...FreeDelivery.craft,
  related: { ...FreeDelivery.craft?.related, settings: FreeDeliverySettings },
};
DiscountCode.craft = {
  ...DiscountCode.craft,
  related: { ...DiscountCode.craft?.related, settings: DiscountCodeSettings },
};
