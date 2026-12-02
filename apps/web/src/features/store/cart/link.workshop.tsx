/*
 * A link in the cart and checkout, in the workshop (PRD 108, part C1): as
 * the site's button and as the cart's text link. The frame keeps links
 * where they are.
 */
import { workshop } from "@repo/ui/workshop";
import { onSiteInset } from "../../design/feature-frames";
import { CartLink } from "./link";
import "./cart.css";

const button = {
  href: "/shop",
  className: "site-btn",
  "data-variant": "dark",
  children: "Shop now",
};

export default {
  CartLink: workshop(CartLink, {
    frame: onSiteInset,
    states: {
      default: button,
      link: { href: "/cart", className: "ct-link", children: "Edit cart" },
      hover: button,
    },
  }),
};
