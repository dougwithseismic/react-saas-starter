// The site template's sample support conversation (PRD 140, part B2), so
// a new site's Admin → Support shows how a conversation reads before a
// customer writes. The site patch, site:reset and Install site template
// add it once; it's never added again after that, whatever happened to it.
//
// A visitor asked from the pricing page whether they get answered here;
// the team replied (as the site's first admin) and left a note; the
// visitor's latest question is still the team's to answer, so it sits in
// Open, unassigned. It has fixed UUIDs (the inbox's addresses need them),
// so the screens can label it Sample data and the read-only demo reads it whole.
// Nobody is emailed or pushed: the visitor read the reply, and has no
// account.

/** A message in the sample conversation, minutes before it's added. */
type SampleSupportMessage = {
  id: string;
  kind: "customer" | "team" | "note";
  body: string;
  minutesAgo: number;
};

const messages: SampleSupportMessage[] = [
  {
    id: "433ad557-1cdf-46d1-846e-c33df4451b6b",
    kind: "customer",
    body: "Hi! Do you answer here, or should I email you?",
    minutesAgo: 46,
  },
  {
    id: "9343ec58-11dc-426e-b7b0-98325760c6ef",
    kind: "team",
    body: "Right here. If you leave before we answer, we'll email the reply to you, with a link back to this conversation.",
    minutesAgo: 44,
  },
  {
    id: "40fc692f-e1e7-4e6f-8dc6-48fc5688b43f",
    kind: "note",
    body: "This is a sample conversation, so you can see how the inbox works before a customer writes. Only the team sees notes like this one. Resolve it when you're done.",
    minutesAgo: 43,
  },
  {
    id: "6ebf014f-9e2e-405f-812b-b2ec21ec0708",
    kind: "customer",
    body: "Great. Can I send you a screenshot here too?",
    minutesAgo: 4,
  },
];

export const templateSupport = {
  contact: {
    id: "e4880ec0-8c72-4b6e-b22e-6c5c19a6c0e5",
    name: "Sam Rivera",
    email: "sam@example.com",
  },
  conversation: {
    id: "05f11e1f-6b70-4efa-94a0-84879b5eecc8",
    surface: "site" as const,
    startedPath: "/pricing",
  },
  messages,
};

/** True for the sample conversation, which the screens label Sample data. */
export const isSampleConversation = (id: string | null | undefined) =>
  id === templateSupport.conversation.id;
