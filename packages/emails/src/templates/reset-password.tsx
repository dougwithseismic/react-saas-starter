/** @jsxRuntime automatic */
/** @jsxImportSource react */
import { Action, greeting, Layout, Note, Paragraph, Title } from "../layout.js";
import { previewBrand, type TemplateProps } from "../template.js";

export const subject = ({ brand }: TemplateProps) =>
  `Reset your ${brand.name} password`;

export default function ResetPassword({ data, brand }: TemplateProps) {
  return (
    <Layout
      brand={brand}
      preview="Use the link inside to choose a new password."
      reason="Someone asked to reset this account's password at"
    >
      <Title>Reset your password</Title>
      <Paragraph>{greeting(data.name)}</Paragraph>
      <Paragraph>
        Someone, hopefully you, asked to reset the password for your{" "}
        {brand.name} account. Choose a new one with this link.
      </Paragraph>
      <Action href={data.url}>Choose a new password</Action>
      <Note>
        If you didn't ask, ignore this email: your password stays the same.
      </Note>
    </Layout>
  );
}

ResetPassword.PreviewProps = {
  data: {
    url: "https://starter.example.com/reset-password?token=abc",
    name: "Sam",
  },
  brand: previewBrand,
} satisfies TemplateProps;
