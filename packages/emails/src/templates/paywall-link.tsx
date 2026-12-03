/** @jsxRuntime automatic */
/** @jsxImportSource react */
import { Action, Layout, Note, Paragraph, Title } from "../layout.js";
import { previewBrand, type TemplateProps } from "../template.js";

export const subject = ({ brand }: TemplateProps) =>
  `Your link to keep reading on ${brand.name}`;

export default function PaywallLink({ data, brand }: TemplateProps) {
  return (
    <Layout
      brand={brand}
      preview="Open it in the browser you asked from."
      reason="Someone asked to keep reading with this address at"
      unsubscribeUrl={data.unsubscribeUrl}
    >
      <Title>Keep reading</Title>
      <Paragraph>
        Open this link in the browser you asked from and{" "}
        {data.title ? `“${data.title}”` : "the page"} stays open for good.
      </Paragraph>
      <Action href={data.url}>Keep reading</Action>
      <Note>
        If this wasn't you, ignore this email: nothing opens without the link.
      </Note>
    </Layout>
  );
}

PaywallLink.PreviewProps = {
  data: {
    url: "https://starter.example.com/email/confirm?token=abc&open=xyz",
    name: "",
    title: "How we priced our first plan",
    unsubscribeUrl: "https://starter.example.com/email/unsubscribe?token=abc",
  },
  brand: previewBrand,
} satisfies TemplateProps;
