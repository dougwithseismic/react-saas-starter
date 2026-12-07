/** @jsxRuntime automatic */
/** @jsxImportSource react */
import {
  Action,
  greeting,
  Layout,
  Paragraph,
  Title,
  Words,
} from "../layout.js";
import { previewBrand, type TemplateProps } from "../template.js";

export const subject = ({ data, brand }: TemplateProps) =>
  data.subject || `How was it? Leave a review on ${brand.name}`;

// Verified reviews (PRD 129): the ask after an order or a finished course,
// with a link that stops these requests, and the note to a reviewer whose
// review a moderator hid, with none (it's about their own words).
export default function Review(props: TemplateProps) {
  const { data, brand } = props;
  return (
    <Layout
      brand={brand}
      preview={data.body?.split("\n")[0] ?? subject(props)}
      reason="You bought something, finished a course or wrote a review at"
      unsubscribeUrl={data.unsubscribeUrl}
      unsubscribeLabel="Stop review requests"
    >
      <Title>{subject(props)}</Title>
      <Paragraph>{greeting(data.name)}</Paragraph>
      <Words body={data.body} />
      <Action href={data.url}>Go to your reviews</Action>
    </Layout>
  );
}

Review.PreviewProps = {
  data: {
    url: "https://starter.example.com/account/reviews?of=product%3Aprd_1",
    name: "Sam",
    subject: "How is the Field notebook?",
    body: 'You bought the Field notebook a little while ago. Would you rate it and say a few words?\n\nYour review is marked "Bought this", so people deciding whether to buy know it\'s from someone who did.',
    unsubscribeUrl:
      "https://starter.example.com/email/review-requests?token=example",
  },
  brand: previewBrand,
} satisfies TemplateProps;
