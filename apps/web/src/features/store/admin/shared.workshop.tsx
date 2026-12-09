/*
 * Admin → Store's shared pieces in the workshop (PRD 108, part C1): the
 * tabs between its pages, the field an amount is typed in, a label for a
 * group of controls, the image field (a product's, a recommended
 * newsletter's logo) with its library picker, and the chips field for tags
 * and options' values.
 */
import { storeArt } from "@repo/contracts";
import { CheckboxField, Segmented, SegmentedItem } from "@repo/ui";
import { workshop } from "@repo/ui/workshop";
import type { ReactNode } from "react";
import {
  GroupField,
  ImageField,
  MoneyInput,
  StoreTabs,
  TagInput,
} from "./shared";

const keep = () => {};
const field = (children: ReactNode) => (
  <div className="grid max-w-60">{children}</div>
);
const wide = (children: ReactNode) => (
  <div className="grid max-w-md">{children}</div>
);
const art = storeArt[0]?.src ?? "";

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
  ImageField: workshop(ImageField, {
    frame: wide,
    states: {
      default: { label: "Logo", value: "", onChange: keep },
      chosen: { label: "Image", value: art, onChange: keep },
      hint: {
        label: "Logo",
        hint: "A square image reads best.",
        value: "",
        onChange: keep,
      },
      disabled: { label: "Image", value: art, onChange: keep, disabled: true },
    },
  }),
  TagInput: workshop(TagInput, {
    frame: wide,
    states: {
      default: {
        values: ["Print", "Spring"],
        onChange: keep,
        label: "tag",
        placeholder: "Add a tag",
        max: 10,
      },
      empty: {
        values: [],
        onChange: keep,
        label: "tag",
        placeholder: "Add a tag",
        max: 10,
      },
      full: {
        values: ["Small", "Medium", "Large"],
        onChange: keep,
        label: "value",
        max: 3,
      },
      invalid: {
        values: ["Print"],
        onChange: keep,
        label: "tag",
        max: 10,
        invalid: true,
      },
      disabled: {
        values: ["Print", "Spring"],
        onChange: keep,
        label: "tag",
        max: 10,
        disabled: true,
      },
    },
  }),
};
