/** @jsxRuntime automatic */
/** @jsxImportSource react */
import { Layout, Words } from "../layout.js";
import { previewBrand, type TemplateProps } from "../template.js";

export const subject = ({ data, brand }: TemplateProps) =>
  data.subject || `Thanks from ${brand.name}`;

export default function FormReply({ data, brand }: TemplateProps) {
  return (
    <Layout
      brand={brand}
      preview={data.body?.slice(0, 120) ?? ""}
      reason="You filled in a form at"
    >
      <Words body={data.body} html={data.html} />
    </Layout>
  );
}

FormReply.PreviewProps = {
  data: {
    url: "https://starter.example.com",
    name: "Jo",
    subject: "Thanks, Jo",
    body: "Thanks for getting in touch. We'll reply within a working day.",
  },
  brand: previewBrand,
} satisfies TemplateProps;
