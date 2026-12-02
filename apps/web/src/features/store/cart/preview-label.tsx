/*
 * The label every view of the checkout preview carries (PRD 104, part B):
 * under a product's buttons, in the drawer, on the cart and on checkout.
 * Its own file so a product's blocks load it without checkout's form.
 */
import { checkoutPreviewLabel } from "@repo/contracts";
import { Eye } from "lucide-react";
import "./buttons.css";

export function PreviewLabel({ id }: { id?: string }) {
  return (
    <p id={id} className="st-preview">
      <Eye size={15} aria-hidden="true" />
      <span>{checkoutPreviewLabel}</span>
    </p>
  );
}
