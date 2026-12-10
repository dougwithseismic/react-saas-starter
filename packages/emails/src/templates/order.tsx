/** @jsxRuntime automatic */
/** @jsxImportSource react */
import { Action, Layout, Words } from "../layout.js";
import { previewBrand, type TemplateProps } from "../template.js";

export const subject = ({ data, brand }: TemplateProps) =>
  data.subject || `Your ${brand.name} order`;

export default function Order({ data, brand }: TemplateProps) {
  return (
    <Layout
      brand={brand}
      preview="Thanks for your order. Here's what you bought."
      reason="You placed an order at"
    >
      <Words body={data.body} html={data.html} />
      <Action href={data.url}>View your order</Action>
    </Layout>
  );
}

Order.PreviewProps = {
  data: {
    url: "https://starter.example.com/store/complete?session=cs_123",
    name: "Sam",
    subject: "Your order is confirmed",
    // A license key's block (PRD 150) as the store writes it, after the
    // downloads.
    body: "Thanks for your order, Sam. Here's what you bought.\n\nUnit economics model: £29.00\nTotal: £29.00\n\nYour license key (your account's orders page always shows them):\nUnit economics model (on 3 devices): K7QF2-9XHMA-4D2RT-W8NPE-4FQ2K",
  },
  brand: previewBrand,
} satisfies TemplateProps;
