// The contact page, the two legal pages and the not-found page. The legal
// text is a template: it says so on the page, and the operator replaces it
// with terms written for their product.
import type { TemplatePage } from "../build.js";
import { homeProps } from "../home.js";
import { sitemap } from "../sitemap.js";
import { email, img } from "./common.js";

/**
 * The form's labels, topics and messages, as the home page's form has them
 * (without its heading: the reference's contact form has none).
 */
function formProps() {
  const consult = homeProps("ConsultForm");
  const keys = [
    "nameLabel",
    "namePlaceholder",
    "emailLabel",
    "emailPlaceholder",
    "companyLabel",
    "companyPlaceholder",
    "projectLabel",
    "projectPlaceholder",
    "topicLabel",
    "topics",
    "messageLabel",
    "messagePlaceholder",
    "consent",
    "termsHref",
    "submit",
    "successTitle",
    "successText",
  ];
  return Object.fromEntries(
    keys.filter((key) => key in consult).map((key) => [key, consult[key]]),
  );
}

export const contactPage: TemplatePage = {
  slug: "contact",
  title: "Contact",
  description:
    "Ask about WithSeismic Starter: setup, billing, the affiliate programme or the page editor.",
  nav: "transparent",
  sections: [
    {
      block: "PageHero",
      props: {
        title: "Ask us\nanything",
        text: "Questions about a module, a setting or a plan? Write to the people who build WithSeismic Starter.",
      },
    },
    {
      block: "ContactIntro",
      props: {
        image: img("desk", "A laptop, a notebook and a plant on a desk"),
        contacts: [
          { title: "Say hello", label: email, href: `mailto:${email}` },
          {
            title: "Find answers",
            label: "Read the guides",
            href: sitemap.guides,
          },
          {
            title: "Common questions",
            label: "See the FAQs",
            href: "#faqs",
          },
        ],
        ...formProps(),
      },
    },
    {
      // Tool pages show this section too, with the tool's result as notes.
      block: "BookCall",
      props: {
        kicker: "Book a call",
        title: "Rather talk it through?",
        text: "Pick a time for a 30-minute call. We'll look at your numbers with you and point you at the parts of WithSeismic Starter that move them.",
        // A Cal.com booking link, such as https://cal.com/your-team/30min.
        href: "",
        button: "Pick a time",
        fallback: { label: "Write to us", href: `mailto:${email}` },
        note: "Free, 30 minutes, no slides.",
      },
    },
    {
      block: "FaqList",
      props: { ...homeProps("FaqList"), anchor: "faqs" },
    },
    { block: "LetsTalk", props: homeProps("LetsTalk") },
  ],
};

const notice =
  "This is template text, not legal advice. Replace it with terms written for your product, and have them reviewed, before you launch.";
const texts = (...items: string[]) => items.map((text) => ({ text }));

export const termsPage: TemplatePage = {
  slug: "legal/terms",
  title: "Terms",
  description: "The terms of use for this site and the app. Template text.",
  nav: "transparent",
  sections: [
    {
      block: "LegalText",
      props: {
        title: "Terms",
        updated: "Last updated: Nov 2026",
        notice,
        intro: texts(
          "By using this site and the app, you agree to these terms. If you don't agree, please don't use them. We may update these terms, and we will change the date above when we do.",
        ),
        sections: [
          {
            title: "Your account",
            paragraphs: texts(
              "You need an account to use the app. Keep your password safe and tell us straight away if you think someone else has used your account.",
            ),
            bullets: [],
            after: [],
          },
          {
            title: "Acceptable use",
            paragraphs: texts("Use the app for lawful purposes only. Don't:"),
            bullets: texts(
              "Break any law or regulation",
              "Infringe anyone else's rights",
              "Upload harmful, abusive or illegal content",
              "Try to reach accounts or systems you have no access to",
              "Interfere with the app or other people's use of it",
            ),
            after: [],
          },
          {
            title: "Plans and billing",
            paragraphs: texts(
              "Paid plans are billed per organisation through Stripe, monthly, until you cancel. You can change or cancel a plan from your organisation's billing page.",
            ),
            bullets: [],
            after: [],
          },
          {
            title: "Affiliate programme",
            paragraphs: texts(
              "If you join the affiliate programme, its terms (the commission rate, how long a referral counts and when commissions are paid) are shown on your affiliate page and form part of these terms.",
            ),
            bullets: [],
            after: [],
          },
          {
            title: "Your content",
            paragraphs: texts(
              "You keep the rights to what you put into the app. You give us permission to store and process it only to run the app for you.",
            ),
            bullets: [],
            after: [],
          },
          {
            title: "Disclaimers and liability",
            paragraphs: texts(
              "The app is provided as it is, without warranties of any kind. To the extent the law allows, we are not liable for indirect or consequential losses arising from your use of it.",
            ),
            bullets: [],
            after: [],
          },
          {
            title: "Ending your use",
            paragraphs: texts(
              "You can delete your account at any time from your account settings. We may suspend or end access for anyone who breaks these terms.",
            ),
            bullets: [],
            after: [],
          },
          {
            title: "Contact",
            paragraphs: texts(
              `Questions about these terms? Write to ${email}.`,
            ),
            bullets: [],
            after: [],
          },
        ],
      },
    },
  ],
};

export const privacyPage: TemplatePage = {
  slug: "legal/privacy",
  title: "Privacy",
  description: "How this site and the app handle personal data. Template text.",
  nav: "transparent",
  sections: [
    {
      block: "LegalText",
      props: {
        title: "Privacy",
        updated: "Last updated: Nov 2026",
        notice,
        intro: texts(
          "This policy explains what personal data the app collects, why, and what you can do about it.",
        ),
        sections: [
          {
            title: "What we collect",
            paragraphs: texts("When you use the app we store:"),
            bullets: texts(
              "Your name, email address and password, which is stored only as a hash",
              "Your sessions, with the address and browser they came from",
              "The organisations you belong to and your role in each",
              "Billing records from Stripe, which holds your card details",
              "Referral records, if you join or use the affiliate programme",
            ),
            after: [],
          },
          {
            title: "How we use it",
            paragraphs: texts(
              "We use your data to run your account, send the emails you ask for (verification, password recovery and invitations), bill your organisation and keep the app secure.",
            ),
            bullets: [],
            after: [],
          },
          {
            title: "Cookies",
            paragraphs: texts(
              "The app uses a cookie to keep you signed in. A referral link sets a first-party cookie that records which affiliate sent you.",
            ),
            bullets: [],
            after: [],
          },
          {
            title: "Services we use",
            paragraphs: texts(
              "Depending on how the app is set up, we share data with services that run parts of it for us:",
            ),
            bullets: texts(
              "Stripe, for payments",
              "Resend or Amazon SES, for email",
              "PostHog, for product analytics",
            ),
            after: [],
          },
          {
            title: "Your rights",
            paragraphs: texts(
              "You can see and change your details in your account settings, and delete your account there at any time. For anything else, such as a copy of your data, write to us.",
            ),
            bullets: [],
            after: [],
          },
          {
            title: "Contact",
            paragraphs: texts(`Questions about your data? Write to ${email}.`),
            bullets: [],
            after: [],
          },
        ],
      },
    },
  ],
};

export const notFoundPage: TemplatePage = {
  slug: "not-found",
  title: "Page not found",
  description: "This page doesn't exist or has moved.",
  nav: "transparent",
  sections: [
    {
      block: "NotFound",
      props: {
        title: "404",
        text: "Nothing lives at this address: it may have moved, or the link may be wrong. Head back to the",
        link: { label: "homepage", href: sitemap.home },
        after: "or try one of these pages.",
        cards: [
          {
            image: {
              src: "/site/page-404-about.webp",
              alt: "Two people talking as they walk through a bright hall",
            },
            title: "About",
            href: sitemap.about,
          },
          {
            image: {
              src: "/site/page-404-features.webp",
              alt: "A person explaining something across a laptop",
            },
            title: "Features",
            href: sitemap.features,
          },
          {
            image: {
              src: "/site/page-404-blog.webp",
              alt: "A person writing on a laptop at a desk by a window",
            },
            title: "Blog",
            href: sitemap.blog,
          },
        ],
      },
    },
  ],
};
