/** @jsxRuntime automatic */
/** @jsxImportSource react */
import { Action, Layout, Note, Title, Words } from "../layout.js";
import { previewBrand, type TemplateProps } from "../template.js";

export const subject = ({ data }: TemplateProps) =>
  data.subject || `New enquiry from ${data.name || "your site"}`;

export default function Enquiry(props: TemplateProps) {
  const { data, brand } = props;
  return (
    <Layout
      brand={brand}
      preview={data.body?.slice(0, 120) ?? ""}
      reason="Sent from"
    >
      <Title>{subject(props)}</Title>
      <Words body={data.body} />
      {data.replyTo ? (
        <Note>Reply to this email to answer {data.name || data.replyTo}.</Note>
      ) : null}
      <Action href={data.url}>Open in the admin</Action>
    </Layout>
  );
}

Enquiry.PreviewProps = {
  data: {
    url: "https://starter.example.com/admin/audience?tab=enquiries",
    name: "Jo Patel (Acme)",
    subject: "New enquiry from Jo Patel (Acme): Pricing",
    body: "Hi, do you offer annual billing for teams of 20?",
    replyTo: "jo@acme.test",
  },
  brand: previewBrand,
} satisfies TemplateProps;
