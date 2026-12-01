// Sell: the store and members-only content (PRD 104). The store's checkout comes with PRD 104 part B.
import { type Recipe, stub } from "./recipe";

export const sellRecipes: Recipe[] = [
  stub(
    "store",
    "Store",
    "The shop with its categories and filters, then the Fit for Business guide: its gallery, an edition picked and its price.",
    "the-store",
  ),
  stub(
    "paywalls",
    "Members-only content",
    "A page locked to Pro from Page settings, its paywall made from a starter, then a visitor choosing a plan and the page opening after checkout.",
    "members-only-content",
  ),
];
