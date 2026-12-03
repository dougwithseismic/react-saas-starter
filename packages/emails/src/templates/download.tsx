/** @jsxRuntime automatic */
/** @jsxImportSource react */
import { Action, Layout, Paragraph, Title } from "../layout.js";
import { previewBrand, type TemplateProps } from "../template.js";

export const subject = ({ data }: TemplateProps) =>
  data.title ? `Your download: ${data.title}` : "Your download";

export default function Download({ data, brand }: TemplateProps) {
  return (
    <Layout
      brand={brand}
      preview="Here's the download you asked for."
      reason="You asked for a download at"
      unsubscribeUrl={data.unsubscribeUrl}
    >
      <Title>{data.title || "Your download"}</Title>
      <Paragraph>Here's the download you asked for.</Paragraph>
      <Action href={data.url}>Download</Action>
    </Layout>
  );
}

Download.PreviewProps = {
  data: {
    url: "https://starter.example.com/email/download?token=abc",
    name: "",
    title: "The pricing page checklist",
    unsubscribeUrl: "https://starter.example.com/email/unsubscribe?token=abc",
  },
  brand: previewBrand,
} satisfies TemplateProps;
