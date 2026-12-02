/*
 * Admin → Store's shared pieces in the workshop (PRD 108, part C1): the
 * tabs between its pages, the field an amount is typed in and a label for
 * a group of controls.
 */
import { CheckboxField, Segmented, SegmentedItem } from "@repo/ui";
import { workshop } from "@repo/ui/workshop";
import type { ReactNode } from "react";
import { GroupField, MoneyInput, StoreTabs } from "./shared";

const keep = () => {};
const field = (children: ReactNode) => (
  <div className="grid max-w-60">{children}</div>
);

export default {
  StoreTabs: workshop(StoreTabs, {
    states: {
      default: { current: "/admin/store" },
      orders: { current: "/admin/store/orders" },
      settings: { current: "/admin/store/settings" },
    },
  }),
  MoneyInput: workshop(MoneyInput, {
    frame: field,
    states: {
      default: {
        value: 1250,
        currency: "GBP",
        onChange: keep,
        "aria-label": "Price",
      },
      empty: {
        value: null,
        currency: "GBP",
        onChange: keep,
        placeholder: "0.00",
        "aria-label": "Price",
      },
      euros: {
        value: 999,
        currency: "EUR",
        onChange: keep,
        "aria-label": "Price",
      },
      disabled: {
        value: 1250,
        currency: "GBP",
        onChange: keep,
        disabled: true,
        "aria-label": "Price",
      },
    },
  }),
  GroupField: workshop(GroupField, {
    frame: field,
    states: {
      default: {
        label: "Status",
        children: (
          <Segmented type="single" aria-label="Status" defaultValue="active">
            <SegmentedItem value="active">Active</SegmentedItem>
            <SegmentedItem value="draft">Draft</SegmentedItem>
          </Segmented>
        ),
      },
      hint: {
        label: "Shipping",
        hint: "Customers pick one at checkout.",
        children: (
          <>
            <CheckboxField label="Standard delivery" defaultChecked />
            <CheckboxField label="Next-day delivery" />
            <CheckboxField label="Collect in store" />
          </>
        ),
      },
    },
  }),
};
