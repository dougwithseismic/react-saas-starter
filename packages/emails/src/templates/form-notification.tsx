/** @jsxRuntime automatic */
/** @jsxImportSource react */
import { Action, Layout, Note, Title, Words } from "../layout.js";
import { previewBrand, type TemplateProps } from "../template.js";

export const subject = ({ data }: TemplateProps) =>
  data.subject || "New form submission";

export default function FormNotification(props: TemplateProps) {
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
        <Note>Reply to this email to answer {data.replyTo}.</Note>
      ) : null}
      <Action href={data.url}>Open in the inbox</Action>
    </Layout>
  );
}

FormNotification.PreviewProps = {
  data: {
    url: "https://starter.example.com/admin/forms/frm_1/inbox",
    name: "",
    subject: "New demo request",
    body: "Name: Jo Patel\nCompany: Acme\nTeam size: 20",
    replyTo: "jo@acme.test",
  },
  brand: previewBrand,
} satisfies TemplateProps;
