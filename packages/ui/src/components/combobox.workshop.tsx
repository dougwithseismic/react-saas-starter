import { workshop } from "../workshop";
import { Combobox, type ComboboxOption, MultiCombobox } from "./combobox";

const pageOptions: ComboboxOption[] = [
  { value: "home", label: "Home", description: "/", group: "Marketing" },
  {
    value: "pricing",
    label: "Pricing",
    description: "/pricing",
    group: "Marketing",
  },
  {
    value: "features",
    label: "Features",
    description: "/features",
    group: "Marketing",
    badge: "Draft",
  },
  {
    value: "product",
    label: "Product page",
    description: "/products/…",
    group: "Designs",
  },
];

const noop = () => {};

export default {
  Combobox: workshop(Combobox, {
    parts: [],
    states: {
      default: {
        options: pageOptions,
        value: "pricing",
        onValueChange: noop,
        placeholder: "Choose a page…",
        searchPlaceholder: "Search pages…",
        ariaLabel: "Page",
      },
      empty: {
        options: pageOptions,
        value: "",
        onValueChange: noop,
        placeholder: "Choose a page…",
        ariaLabel: "Page",
      },
      disabled: {
        options: pageOptions,
        value: "home",
        onValueChange: noop,
        disabled: true,
        ariaLabel: "Page",
      },
    },
  }),
  MultiCombobox: workshop(MultiCombobox, {
    parts: [],
    states: {
      default: {
        options: pageOptions,
        values: ["home", "pricing"],
        onValuesChange: noop,
        placeholder: "Choose pages…",
        searchPlaceholder: "Search pages…",
        ariaLabel: "Pages",
      },
      empty: {
        options: pageOptions,
        values: [],
        onValuesChange: noop,
        placeholder: "Choose pages…",
        ariaLabel: "Pages",
      },
    },
  }),
};
