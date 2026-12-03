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
    body: "Thanks for your order, Sam. Here's what you bought.\n\nPricing playbook: £29.00\nTotal: £29.00",
  },
  brand: previewBrand,
} satisfies TemplateProps;
