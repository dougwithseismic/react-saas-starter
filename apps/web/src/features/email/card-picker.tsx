/*
 * A card's post or product (PRD 145 part B): the newsletter's published
 * posts on the web and the store's products on sale, searched by name. The
 * email draws the card from what it is when it's sent.
 */
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  SearchField,
  Segmented,
  SegmentedItem,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Newspaper, ShoppingBag } from "lucide-react";
import { useState } from "react";
import type { CardPickerProps, RichTextCard } from "../../components/rich-text";
import { useSettled } from "../newsletter/admin/shared";
import { adminPostsOptions } from "../newsletter/queries";
import { adminProductsOptions } from "../store/queries";

export function CardPicker({ open, onOpenChange, onPick }: CardPickerProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(520px,calc(100%-32px))]">
        <div className="grid gap-1 pr-8">
          <DialogTitle>Add a card</DialogTitle>
          <DialogDescription>
            A post or a product with its picture, name and summary or price,
            drawn when the email is sent.
          </DialogDescription>
        </div>
        {open && (
          <CardChoices
            onPick={(card) => {
              onPick(card);
              onOpenChange(false);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function CardChoices({ onPick }: { onPick: (card: RichTextCard) => void }) {
  const [kind, setKind] = useState<RichTextCard["kind"]>("post");
  const [text, setText] = useState("");
  const q = useSettled(text.trim(), 200) || undefined;
  const posts = useQuery({
    ...adminPostsOptions({ q, status: "published" }),
    enabled: kind === "post",
  });
  const products = useQuery({
    ...adminProductsOptions({ q, status: "active" }),
    enabled: kind === "product",
  });
  const items: { ref: string; label: string }[] =
    kind === "post"
      ? (posts.data?.posts ?? [])
          // An email-only post has no page for the card to go to.
          .filter((post) => post.delivery !== "email")
          .map((post) => ({ ref: post.slug, label: post.title }))
      : (products.data?.items ?? []).map((product) => ({
          ref: product.slug,
          label: product.title,
        }));
  const pending = kind === "post" ? posts.isPending : products.isPending;
  return (
    <div className="grid gap-3">
      <Segmented
        type="single"
        value={kind}
        onValueChange={(value) => {
          if (value === "post" || value === "product") setKind(value);
        }}
        aria-label="Card of"
      >
        <SegmentedItem value="post" className="text-[12px]">
          <Newspaper aria-hidden />
          Post
        </SegmentedItem>
        <SegmentedItem value="product" className="text-[12px]">
          <ShoppingBag aria-hidden />
          Product
        </SegmentedItem>
      </Segmented>
      <SearchField
        aria-label={kind === "post" ? "Search posts" : "Search products"}
        placeholder={kind === "post" ? "Search posts" : "Search products"}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <ul className="grid max-h-[min(360px,50vh)] gap-px overflow-y-auto">
        {items.map((item) => (
          <li key={item.ref}>
            <Button
              type="button"
              variant="ghost"
              className="h-auto w-full justify-start px-2 py-1.5 text-left"
              onClick={() => onPick({ kind, ref: item.ref, label: item.label })}
            >
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
            </Button>
          </li>
        ))}
        {!items.length && (
          <li className="px-2 py-3 text-(--fr-text-muted) text-[12px]">
            {pending
              ? "Loading…"
              : q
                ? `No ${kind === "post" ? "post" : "product"} matches.`
                : kind === "post"
                  ? "No posts published on the web yet."
                  : "No products on sale yet. Add them in Admin → Store."}
          </li>
        )}
      </ul>
    </div>
  );
}
