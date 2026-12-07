// The sample store the site template installs (PRD 98): guides, templates
// and a little merch for founders and operators, led by Fit for Business.
// Every row has a fixed id starting `sample_`, the sample-content
// convention, so Admin → Store can tell samples from the admin's own
// products and remove the ones nobody has edited. Prices are in minor units
// of the store's currency (GBP by default). The copy claims nothing the
// store couldn't back up: no reviews, ratings, sales counts or testimonials.
// Two of them show what PRD 126 added: Investor Update Templates can be paid
// for in three monthly payments, and The Pricing Playbook offers The
// Retention Field Manual as checkout's order bump.
import type { z } from "zod";
import { sampleCourseId } from "../courses.js";
import type {
  CategoryInput,
  ProductInput,
  productVariantInputSchema,
} from "../store.js";
import { sampleCourse } from "./course.js";

type VariantInput = z.input<typeof productVariantInputSchema>;

export type SampleProduct = {
  id: string;
  /** How long before the install it was added, so "newest" reads well. */
  daysAgo: number;
  /** The course a product of kind `course` sells (PRD 99, part C1). */
  courseId?: string;
  input: Omit<
    ProductInput,
    "variants" | "categoryIds" | "baseUpdatedAt" | "options" | "media"
  > & {
    options: { name: string; values: string[] }[];
    media: { src: string; alt: string }[];
    /** One per combination of the options, in their order. */
    variants: (VariantInput & { id: string })[];
    /** The categories it's in, worked out from theirs. */
    categoryIds: string[];
  };
};

export type SampleCategory = {
  id: string;
  /** Its place among the categories at its level. */
  position: number;
  input: Omit<CategoryInput, "productIds" | "baseUpdatedAt" | "parentId"> & {
    parentId: string | null;
    /** Its products, in the order a hand-ordered category shows them. */
    productIds: string[];
  };
};

const productId = (key: string) => `sample_product_${key}`;
const variantId = (key: string, n: number) => `sample_variant_${key}_${n}`;
const categoryId = (key: string) => `sample_category_${key}`;
const art = (name: string) => `/site/store/${name}.webp`;

/** The template's store images, for the image pickers. */
export const storeImages = [
  "fit-for-business-cover",
  "fit-for-business-opener",
  "fit-for-business-numbers",
  "fit-for-business-worksheet",
  "fit-for-business-workbook",
  "fit-for-business-share",
  "pricing-playbook-cover",
  "pricing-playbook-spread",
  "retention-field-manual-cover",
  "retention-field-manual-spread",
  "launch-week-checklist-cover",
  "launch-week-checklist-page",
  "90-day-growth-plan-cover",
  "90-day-growth-plan-board",
  "unit-economics-model-cover",
  "unit-economics-model-sheet",
  "investor-update-templates-cover",
  "investor-update-templates-email",
  "hiring-handbook-cover",
  "hiring-handbook-spread",
  "fit-for-business-hardback",
  "fit-for-business-hardback-spine",
  "fit-for-business-hardback-desk",
  "default-alive-tee-black",
  "default-alive-tee-bone",
  "default-alive-tee-print",
  "founders-notebook",
  "founders-notebook-dot",
  "founders-notebook-lined",
  "ship-it-mug",
  "ship-it-mug-desk",
  "category-guides",
  "category-templates-and-tools",
  "category-merch",
  "category-apparel",
  "category-desk",
].map(art);

/** Fit for Business's chapters, fixed by PRD 98 for part B to write to. */
export const fitForBusinessChapters = [
  "What value is: to a customer, and to a buyer of your company",
  "Know your numbers: margin, CAC, LTV, payback and cash",
  "Price for value: the value metric, packaging and raising prices",
  "A market you can win: positioning and the customer you serve best",
  "Growth that compounds: content and search, partners and affiliates, paid and outbound",
  "The first week: activation and time to value",
  "Keep and grow customers: churn, expansion and net revenue retention",
  "An operating rhythm: the weekly numbers, goals and a team that runs without you",
  "Cash, runway and how to fund growth",
  "Built to sell: recurring revenue, documented processes and diligence readiness",
];

const ffbDescription = `For founders and operators of a company that already has paying customers, and wants each year’s work to leave it worth more, not just bigger.

Most growth advice is about getting more: more traffic, more sign-ups, more revenue. This guide is about the kind of growth that lasts. It covers the numbers that show whether a company is getting stronger, the prices and channels that compound, and the habits that let a business run without its founder in every decision.

## When you’ve worked through it, you’ll be able to

- say what makes your company valuable today, to customers and to a buyer, and which numbers move it;
- set prices from the value customers get, and raise them without losing the customers you want;
- choose the two or three growth channels that compound for a company like yours, and drop the rest;
- run the business on a weekly rhythm that doesn’t depend on you;
- get ready for diligence long before anyone asks for it.

## Contents

${fitForBusinessChapters.map((chapter, index) => `${index + 1}. ${chapter}`).join("\n")}

**Appendix: the worksheets.** A 90-day plan, a metrics dashboard and a value scorecard.

## Editions

- **Guide**: the guide as a PDF.
- **Guide + workbook**: the guide, plus a fillable workbook with every worksheet and the exercises from each chapter.
- **Team licence, up to 10 people**: the guide and the workbook, to share with up to ten people in your company.

## Format

A PDF of about 60 pages, set for reading on screen or printing at A4. The workbook is a fillable PDF that works in any PDF reader. Prefer paper? The guide is also a [hardback](/products/fit-for-business-hardback).`;

const drafts: SampleProduct[] = [
  {
    id: productId("fit_for_business"),
    daysAgo: 1,
    input: {
      title: "Fit for Business: grow a company that’s worth more every year",
      slug: "fit-for-business",
      description: ffbDescription,
      status: "active",
      kind: "digital",
      media: [
        {
          src: art("fit-for-business-cover"),
          alt: "Fit for Business standing against a wall: a deep teal cover with the title in large type, over a path winding up a hillside towards a lime-green sun.",
        },
        {
          src: art("fit-for-business-opener"),
          alt: "A spread from the guide: the opening page of chapter 1, What value is, beside a full-page illustration of a balance scale.",
        },
        {
          src: art("fit-for-business-numbers"),
          alt: "A spread from the chapter on numbers: a worked example of a customer’s lifetime value and payback, with a small table and a line chart.",
        },
        {
          src: art("fit-for-business-worksheet"),
          alt: "A worksheet from the appendix: the value scorecard, eight statements to score from one to five, with a total out of 40.",
        },
        {
          src: art("fit-for-business-workbook"),
          alt: "The workbook in the Guide + workbook edition: a stack of printed worksheets beside the guide’s cover.",
        },
      ],
      price: 2900,
      compareAtPrice: null,
      seoTitle: "Fit for Business: a guide to growing a company worth more",
      seoDescription:
        "A practical guide for founders and operators: know your numbers, price for value, choose growth that compounds and build a company a buyer would pay more for. PDF, about 60 pages.",
      shareImage: art("fit-for-business-share"),
      tags: ["growth", "value", "guide"],
      options: [
        {
          name: "Edition",
          values: [
            "Guide",
            "Guide + workbook",
            "Team licence, up to 10 people",
          ],
        },
      ],
      variants: [
        {
          id: variantId("fit_for_business", 1),
          options: ["Guide"],
          sku: "FFB-GUIDE",
          price: null,
        },
        {
          id: variantId("fit_for_business", 2),
          options: ["Guide + workbook"],
          sku: "FFB-WORKBOOK",
          price: 4900,
          compareAtPrice: 5800,
          image: art("fit-for-business-workbook"),
        },
        {
          id: variantId("fit_for_business", 3),
          options: ["Team licence, up to 10 people"],
          sku: "FFB-TEAM",
          price: 14900,
        },
      ],
      trackStock: false,
      sellWhenOut: false,
      categoryIds: [],
    },
  },
  {
    id: productId("pricing_playbook"),
    daysAgo: 3,
    input: {
      title: "The Pricing Playbook",
      slug: "pricing-playbook",
      description: `A short, practical guide to setting your prices and changing them: choosing what to charge for, building plans people can tell apart, and raising prices for the customers you already have.

## Inside

- Finding the value metric your customers already think in
- Three plans, and what goes in each
- Annual plans, discounts, and when not to offer them
- A price rise, step by step, with the emails to send

## Format

A PDF of about 30 pages.`,
      status: "active",
      kind: "digital",
      media: [
        {
          src: art("pricing-playbook-cover"),
          alt: "The cover of The Pricing Playbook: the title over an illustration of three stepped blocks of rising height.",
        },
        {
          src: art("pricing-playbook-spread"),
          alt: "A spread from The Pricing Playbook comparing three plans side by side, with notes on what each one includes.",
        },
      ],
      price: 1900,
      compareAtPrice: null,
      seoTitle: "",
      seoDescription:
        "A short guide to setting and raising your prices: the value metric, three plans people can tell apart, and a price rise with the emails to send. PDF, about 30 pages.",
      shareImage: "",
      tags: ["pricing", "guide"],
      options: [],
      variants: [
        {
          id: variantId("pricing_playbook", 1),
          options: [],
          sku: "PRICING-PDF",
        },
      ],
      trackStock: false,
      sellWhenOut: false,
      categoryIds: [],
      // Checkout's order bump (PRD 126): the guide beside it in Guides, for
      // less than it costs on its own.
      bump: {
        productId: productId("retention_field_manual"),
        price: 1200,
        text: "Add The Retention Field Manual: why customers leave, and what to do before they do",
      },
    },
  },
  {
    id: productId("retention_field_manual"),
    daysAgo: 5,
    input: {
      title: "The Retention Field Manual",
      slug: "retention-field-manual",
      description: `Why customers leave, and what to do about it before they do. A field manual for the first week, the first month and every renewal after.

## Inside

- Reading churn: the numbers to track and what each one tells you
- The first week: getting new customers to the moment the product pays off
- Cancellation flows that listen, and offers that don’t beg
- Expansion: growing the accounts you already have

## Format

A PDF of about 35 pages.`,
      status: "active",
      kind: "digital",
      media: [
        {
          src: art("retention-field-manual-cover"),
          alt: "The cover of The Retention Field Manual: the title over an illustration of a compass resting on a folded map.",
        },
        {
          src: art("retention-field-manual-spread"),
          alt: "A spread from The Retention Field Manual: a new customer’s first week drawn as a timeline, with what to send on each day.",
        },
      ],
      price: 1900,
      compareAtPrice: null,
      seoTitle: "",
      seoDescription:
        "Why customers leave and what to do about it: the churn numbers to track, a first week that pays off, fair cancellation flows and expansion. PDF, about 35 pages.",
      shareImage: "",
      tags: ["retention", "guide"],
      options: [],
      variants: [
        {
          id: variantId("retention_field_manual", 1),
          options: [],
          sku: "RETENTION-PDF",
        },
      ],
      trackStock: false,
      sellWhenOut: false,
      categoryIds: [],
    },
  },
  {
    id: productId("launch_week_checklist"),
    daysAgo: 10,
    input: {
      title: "Launch Week Checklist",
      slug: "launch-week-checklist",
      description: `Everything to do in the week you launch, a day at a time: the pages to check, the emails to schedule, who to tell, and what to measure once it’s out.

Print it and tick it off, or copy it into the tool you already use.

## Format

A PDF of 12 pages.`,
      status: "active",
      kind: "digital",
      media: [
        {
          src: art("launch-week-checklist-cover"),
          alt: "The cover of the Launch Week Checklist: the title over an illustration of a paper plane climbing away on a dotted lime-green trail.",
        },
        {
          src: art("launch-week-checklist-page"),
          alt: "A page from the Launch Week Checklist: Monday’s tasks as a list of tick boxes, some already ticked.",
        },
      ],
      price: 900,
      compareAtPrice: null,
      seoTitle: "",
      seoDescription:
        "Everything to do in the week you launch, a day at a time: pages to check, emails to schedule, who to tell and what to measure. PDF, 12 pages.",
      shareImage: "",
      tags: ["launch", "checklist"],
      options: [],
      variants: [
        {
          id: variantId("launch_week_checklist", 1),
          options: [],
          sku: "LAUNCH-PDF",
        },
      ],
      trackStock: false,
      sellWhenOut: false,
      categoryIds: [],
    },
  },
  {
    id: productId("growth_plan"),
    daysAgo: 6,
    input: {
      title: "90-Day Growth Plan",
      slug: "90-day-growth-plan",
      description: `The next quarter on one page: one goal, the three bets that should move it, the weekly numbers that tell you whether they are, and a review at the end of each month.

It’s the plan from the appendix of Fit for Business, set up to use on its own.

## Formats

- **Notion**: a template to duplicate into your workspace, with a board for the bets and a table for the weekly numbers.
- **PDF**: to print and fill in by hand, or in any PDF reader.

Both formats are the same price.`,
      status: "active",
      kind: "digital",
      media: [
        {
          src: art("90-day-growth-plan-cover"),
          alt: "The cover of the 90-Day Growth Plan: the title over an illustration of a calendar page with three days marked in lime green.",
        },
        {
          src: art("90-day-growth-plan-board"),
          alt: "The 90-Day Growth Plan as a board: one goal at the top, three bets in columns and a row of weekly numbers beneath.",
        },
      ],
      price: 1200,
      compareAtPrice: null,
      seoTitle: "",
      seoDescription:
        "The next quarter on one page: one goal, three bets, the weekly numbers and a monthly review. As a Notion template or a PDF.",
      shareImage: "",
      tags: ["growth", "template"],
      options: [{ name: "Format", values: ["Notion", "PDF"] }],
      variants: [
        {
          id: variantId("growth_plan", 1),
          options: ["Notion"],
          sku: "PLAN90-NOTION",
        },
        {
          id: variantId("growth_plan", 2),
          options: ["PDF"],
          sku: "PLAN90-PDF",
        },
      ],
      trackStock: false,
      sellWhenOut: false,
      categoryIds: [],
    },
  },
  {
    id: productId("unit_economics_model"),
    daysAgo: 8,
    input: {
      title: "Unit Economics Model",
      slug: "unit-economics-model",
      description: `A spreadsheet that works out your gross margin, customer acquisition cost, lifetime value, payback period and runway from numbers you already have.

Fill in the yellow cells from your billing and your bank statements; everything else is worked out for you, with a note on each formula saying what it does.

## Formats

- **Google Sheets**: a copy made in your own Drive.
- **Excel**: an .xlsx file for Excel 2016 or later, or Numbers.`,
      status: "active",
      kind: "digital",
      media: [
        {
          src: art("unit-economics-model-cover"),
          alt: "The cover of the Unit Economics Model: the title over an illustration of a calculator and a folded receipt.",
        },
        {
          src: art("unit-economics-model-sheet"),
          alt: "The Unit Economics Model’s summary sheet: margin, acquisition cost, lifetime value, payback and runway in a table, with a bar chart of cash over the next twelve months.",
        },
      ],
      price: 1500,
      compareAtPrice: null,
      seoTitle: "",
      seoDescription:
        "A spreadsheet that works out gross margin, CAC, LTV, payback and runway from numbers you already have. For Google Sheets or Excel.",
      shareImage: "",
      tags: ["finance", "template"],
      options: [{ name: "Format", values: ["Google Sheets", "Excel"] }],
      variants: [
        {
          id: variantId("unit_economics_model", 1),
          options: ["Google Sheets"],
          sku: "UNITS-SHEETS",
        },
        {
          id: variantId("unit_economics_model", 2),
          options: ["Excel"],
          sku: "UNITS-XLSX",
        },
      ],
      trackStock: false,
      sellWhenOut: false,
      categoryIds: [],
    },
  },
  {
    id: productId("investor_update_templates"),
    daysAgo: 11,
    input: {
      title: "Investor Update Templates",
      slug: "investor-update-templates",
      description: `Five templates for the update you send investors: monthly, quarterly, a good month, a hard month, and the one where you ask for help.

Each has a short note on what to put in it and what to leave out. They come as one Google Doc and as plain text you can paste into any email.`,
      status: "active",
      kind: "digital",
      media: [
        {
          src: art("investor-update-templates-cover"),
          alt: "The cover of the Investor Update Templates: the title over an illustration of an envelope with a lime-green seal.",
        },
        {
          src: art("investor-update-templates-email"),
          alt: "One of the Investor Update Templates laid out as an email, with sections for highlights, numbers, lowlights and asks.",
        },
      ],
      price: 900,
      compareAtPrice: null,
      seoTitle: "",
      seoDescription:
        "Five investor update templates: monthly, quarterly, a good month, a hard month and asking for help. A Google Doc and plain text.",
      shareImage: "",
      tags: ["fundraising", "template"],
      options: [],
      variants: [
        {
          id: variantId("investor_update_templates", 1),
          options: [],
          sku: "UPDATES-DOC",
        },
      ],
      trackStock: false,
      sellWhenOut: false,
      categoryIds: [],
      // A payment plan (PRD 126): three monthly payments that add up to
      // its price.
      instalments: { payments: 3, price: 300 },
    },
  },
  {
    id: productId("hiring_handbook"),
    daysAgo: 12,
    input: {
      title: "The Hiring Handbook",
      slug: "hiring-handbook",
      description: `How to hire your first ten people: writing the role, finding people who aren’t looking, interviews that test the work, and the first month after they join.

Still being written.`,
      status: "draft",
      kind: "digital",
      media: [
        {
          src: art("hiring-handbook-cover"),
          alt: "The cover of The Hiring Handbook: the title over an illustration of an empty chair beside a desk.",
        },
        {
          src: art("hiring-handbook-spread"),
          alt: "A spread from The Hiring Handbook: an interview plan as a table of stages, with what each one tests.",
        },
      ],
      price: 1900,
      compareAtPrice: null,
      seoTitle: "",
      seoDescription: "",
      shareImage: "",
      tags: ["hiring", "guide"],
      options: [],
      variants: [
        {
          id: variantId("hiring_handbook", 1),
          options: [],
          sku: "HIRING-PDF",
        },
      ],
      trackStock: false,
      sellWhenOut: false,
      categoryIds: [],
    },
  },
  {
    id: productId("fit_for_business_hardback"),
    daysAgo: 7,
    input: {
      title: "Fit for Business, hardback",
      slug: "fit-for-business-hardback",
      description: `The whole of Fit for Business as a cloth-bound hardback for the shelf behind your desk: the same ten chapters and appendix of worksheets as the PDF.

## Details

- Royal octavo, 234 × 156 mm, about 140 pages
- Cloth-bound, with a printed jacket and a ribbon marker
- Printed on uncoated paper you can write on
- 620 g

The fillable workbook comes with the [PDF edition](/products/fit-for-business).`,
      status: "active",
      kind: "physical",
      media: [
        {
          src: art("fit-for-business-hardback"),
          alt: "The Fit for Business hardback standing upright, turned to show its spine, its teal jacket showing the title and the path-and-sun illustration.",
        },
        {
          src: art("fit-for-business-hardback-spine"),
          alt: "The hardback lying on two other books, seen from the spine: the title along it and a lime-green ribbon marker hanging down.",
        },
        {
          src: art("fit-for-business-hardback-desk"),
          alt: "The hardback lying on a desk in window light, beside a mug and a pencil.",
        },
      ],
      price: 3900,
      compareAtPrice: null,
      seoTitle: "",
      seoDescription:
        "Fit for Business as a cloth-bound hardback: the same ten chapters and worksheets as the PDF, about 140 pages, with a ribbon marker.",
      shareImage: "",
      tags: ["growth", "book"],
      options: [],
      variants: [
        {
          id: variantId("fit_for_business_hardback", 1),
          options: [],
          sku: "FFB-HB",
          stock: 24,
          weight: 620,
        },
      ],
      trackStock: true,
      sellWhenOut: false,
      categoryIds: [],
    },
  },
  {
    id: productId("default_alive_tee"),
    daysAgo: 2,
    input: {
      title: "‘Default alive’ tee",
      slug: "default-alive-tee",
      description: `A heavyweight tee with *default alive* printed small on the chest. The phrase is Paul Graham’s, from his 2015 essay: a company is default alive if, on its current costs and growth, it reaches profit on the money it already has.

## Details

- 180 gsm organic cotton, in a relaxed fit
- Printed in water-based ink
- Machine wash at 30°C, inside out

Between sizes? Take the smaller one for a closer fit.`,
      status: "active",
      kind: "physical",
      media: [
        {
          src: art("default-alive-tee-black"),
          alt: "The ‘Default alive’ tee in black, laid flat, with the words default alive printed small on the chest.",
        },
        {
          src: art("default-alive-tee-bone"),
          alt: "The ‘Default alive’ tee in bone, an off-white, laid flat, with the words default alive printed small on the chest.",
        },
        {
          src: art("default-alive-tee-print"),
          alt: "A close-up of the chest print: the words default alive in a tall condensed typeface on cotton.",
        },
      ],
      price: 2800,
      compareAtPrice: null,
      seoTitle: "",
      seoDescription:
        "A heavyweight organic cotton tee with ‘default alive’ printed small on the chest. In black or bone, sizes XS to XXL.",
      shareImage: "",
      tags: ["apparel"],
      options: [
        { name: "Colour", values: ["Black", "Bone"] },
        { name: "Size", values: ["XS", "S", "M", "L", "XL", "XXL"] },
      ],
      // Bone in XXL has sold out.
      variants: (
        [
          ["Black", "BLK", [12, 20, 24, 18, 10, 6]],
          ["Bone", "BON", [8, 14, 16, 12, 7, 0]],
        ] as const
      ).flatMap(([colour, code, stock], c) =>
        (["XS", "S", "M", "L", "XL", "XXL"] as const).map((size, s) => ({
          id: variantId("default_alive_tee", c * 6 + s + 1),
          options: [colour, size],
          sku: `TEE-DA-${code}-${size}`,
          stock: stock[s] ?? 0,
          weight: 180,
          image: art(`default-alive-tee-${colour.toLowerCase()}`),
        })),
      ),
      trackStock: true,
      sellWhenOut: false,
      categoryIds: [],
    },
  },
  {
    id: productId("founders_notebook"),
    daysAgo: 4,
    input: {
      title: "Founder’s notebook",
      slug: "founders-notebook",
      description: `An A5 notebook for the weekly review: numbered pages, a contents page to index them, and paper that takes a fountain pen.

## Details

- A5, 192 numbered pages
- 100 gsm paper, with a lay-flat binding
- Dot or lined ruling
- 380 g`,
      status: "active",
      kind: "physical",
      media: [
        {
          src: art("founders-notebook"),
          alt: "The Founder’s notebook closed on a desk: a deep teal cloth cover with an elastic band and a lime-green page marker.",
        },
        {
          src: art("founders-notebook-dot"),
          alt: "The Founder’s notebook open flat on dot-ruled pages, with a pencil resting in the fold.",
        },
        {
          src: art("founders-notebook-lined"),
          alt: "The Founder’s notebook open flat on lined pages.",
        },
      ],
      price: 1600,
      compareAtPrice: null,
      seoTitle: "",
      seoDescription:
        "An A5 notebook for the weekly review: 192 numbered pages of 100 gsm paper, lay-flat, with dot or lined ruling.",
      shareImage: "",
      tags: ["desk"],
      options: [{ name: "Ruling", values: ["Dot", "Lined"] }],
      // Three left of the lined one.
      variants: [
        {
          id: variantId("founders_notebook", 1),
          options: ["Dot"],
          sku: "NOTEBOOK-A5-DOT",
          stock: 40,
          weight: 380,
          image: art("founders-notebook-dot"),
        },
        {
          id: variantId("founders_notebook", 2),
          options: ["Lined"],
          sku: "NOTEBOOK-A5-LINED",
          stock: 3,
          weight: 380,
          image: art("founders-notebook-lined"),
        },
      ],
      trackStock: true,
      sellWhenOut: false,
      categoryIds: [],
    },
  },
  {
    id: productId("ship_it_mug"),
    daysAgo: 9,
    input: {
      title: "‘Ship it’ mug",
      slug: "ship-it-mug",
      description: `A stoneware mug with *ship it* on one side, for the morning you finally press the button.

## Details

- Matte stoneware, 350 ml
- Dishwasher and microwave safe
- 350 g`,
      status: "active",
      kind: "physical",
      media: [
        {
          src: art("ship-it-mug"),
          alt: "The ‘Ship it’ mug from the side: off-white matte stoneware with the words ship it in teal.",
        },
        {
          src: art("ship-it-mug-desk"),
          alt: "The ‘Ship it’ mug on a desk in morning light, beside a closed notebook.",
        },
      ],
      price: 1400,
      compareAtPrice: null,
      seoTitle: "",
      seoDescription:
        "A matte stoneware mug with ‘ship it’ on one side. 350 ml, dishwasher and microwave safe.",
      shareImage: "",
      tags: ["desk"],
      options: [],
      // Sold out, and not sold once it's out.
      variants: [
        {
          id: variantId("ship_it_mug", 1),
          options: [],
          sku: "MUG-SHIP-IT",
          stock: 0,
          weight: 350,
        },
      ],
      trackStock: true,
      sellWhenOut: false,
      categoryIds: [],
    },
  },
];

const categories: SampleCategory[] = [
  {
    id: categoryId("guides"),
    position: 0,
    input: {
      title: "Guides",
      slug: "guides",
      description:
        "Practical guides for founders and operators, on growth, pricing, retention and launching. Each is short enough to finish and specific enough to use the same week.",
      image: art("category-guides"),
      parentId: null,
      status: "active",
      sort: "manual",
      seoTitle: "",
      seoDescription:
        "Practical guides for founders and operators: growth and value, pricing, retention and launching.",
      productIds: [
        productId("fit_for_business"),
        productId("pricing_playbook"),
        productId("retention_field_manual"),
        productId("launch_week_checklist"),
        productId("fit_for_business_hardback"),
      ],
    },
  },
  {
    id: categoryId("templates_and_tools"),
    position: 1,
    input: {
      title: "Templates and tools",
      slug: "templates-and-tools",
      description:
        "Plans, models and templates to copy and fill in, each with a short note on how to use it.",
      image: art("category-templates-and-tools"),
      parentId: null,
      status: "active",
      sort: "manual",
      seoTitle: "",
      seoDescription:
        "Plans, spreadsheets and templates for founders: a 90-day growth plan, a unit economics model and investor updates.",
      productIds: [
        productId("growth_plan"),
        productId("unit_economics_model"),
        productId("investor_update_templates"),
        productId("hiring_handbook"),
      ],
    },
  },
  {
    id: categoryId("merch"),
    position: 2,
    input: {
      title: "Merch",
      slug: "merch",
      description:
        "A few things to wear and to keep on the desk, for people who build companies.",
      image: art("category-merch"),
      parentId: null,
      status: "active",
      sort: "newest",
      seoTitle: "",
      seoDescription:
        "A tee, a notebook, a mug and the Fit for Business hardback.",
      productIds: [],
    },
  },
  {
    id: categoryId("apparel"),
    position: 0,
    input: {
      title: "Apparel",
      slug: "apparel",
      description: "Heavyweight organic cotton, printed small.",
      image: art("category-apparel"),
      parentId: categoryId("merch"),
      status: "active",
      sort: "newest",
      seoTitle: "",
      seoDescription: "",
      productIds: [productId("default_alive_tee")],
    },
  },
  {
    id: categoryId("desk"),
    position: 1,
    input: {
      title: "Desk",
      slug: "desk",
      description:
        "For the desk where the work gets done: a notebook, a mug and the hardback.",
      image: art("category-desk"),
      parentId: categoryId("merch"),
      status: "active",
      sort: "newest",
      seoTitle: "",
      seoDescription: "",
      productIds: [
        productId("founders_notebook"),
        productId("fit_for_business_hardback"),
        productId("ship_it_mug"),
      ],
    },
  },
];

// A product is in the categories that list it.
const products: SampleProduct[] = drafts.map((product) => ({
  ...product,
  input: {
    ...product.input,
    categoryIds: categories
      .filter((category) => category.input.productIds.includes(product.id))
      .map((category) => category.id),
  },
}));

/** The ids sample rows start with. */
export const sampleIdPrefix = "sample_";

/**
 * The sample bundle (PRD 93, part D1): the guide, the pricing playbook and
 * the sample course, at less than the two guides cost separately. Its
 * course is left out where the sample course isn't there.
 */
const bundles: SampleProduct[] = [
  {
    id: productId("fit_for_business_bundle"),
    daysAgo: 1,
    input: {
      title: "The Fit for Business bundle",
      slug: "fit-for-business-bundle",
      description: `Fit for Business, The Pricing Playbook and the course Zero to One Growth for Challenger Brands, together.

## What's included

- **Fit for Business** (the guide as a PDF): know your numbers, price for value and build a company a buyer would pay more for.
- **The Pricing Playbook** (PDF): choose what to charge for, build plans people can tell apart and raise your prices.
- **Zero to One Growth for Challenger Brands**: the course, on your account for good once you've paid.

The guides download from your order as soon as it's paid, and the course opens on your account: sign in before you check out.`,
      status: "active",
      kind: "bundle",
      media: [
        {
          src: art("fit-for-business-cover"),
          alt: "Fit for Business standing against a wall: a deep teal cover with the title in large type, over a path winding up a hillside towards a lime-green sun.",
        },
        {
          src: art("pricing-playbook-cover"),
          alt: "The cover of The Pricing Playbook: the title over an illustration of three stepped blocks of rising height.",
        },
      ],
      price: 3900,
      compareAtPrice: null,
      seoTitle: "",
      seoDescription:
        "Fit for Business and The Pricing Playbook as PDFs, with the course Zero to One Growth for Challenger Brands, in one bundle.",
      shareImage: "",
      tags: ["bundle", "guide"],
      options: [],
      variants: [
        {
          id: variantId("fit_for_business_bundle", 1),
          options: [],
          sku: "FFB-BUNDLE",
        },
      ],
      trackStock: false,
      sellWhenOut: false,
      categoryIds: [],
      bundleItems: [
        {
          productId: productId("fit_for_business"),
          variantId: variantId("fit_for_business", 1),
          quantity: 1,
        },
        { productId: productId("pricing_playbook"), quantity: 1 },
        { courseId: sampleCourseId, quantity: 1 },
      ],
    },
  },
];

/**
 * The sample course sold on its own (PRD 99, part C1), at its cover and
 * summary. It goes in only where the site has the sample course, which is
 * also part of Pro.
 */
const courseProducts: SampleProduct[] = [
  {
    id: productId("zero_to_one_course"),
    daysAgo: 1,
    courseId: sampleCourseId,
    input: {
      title: sampleCourse.title,
      slug: sampleCourse.slug,
      description: `${sampleCourse.summary}

Three modules of short lessons: choose the customer you can win, give them a price and an offer worth switching for, and run growth loops a small team can keep up every week.

Buy it once and it opens on your account: sign in before you check out. It's also included with Pro.`,
      status: "active",
      kind: "course",
      media: [sampleCourse.cover],
      // Less than the sample bundle that includes it (PRD 93, part D1).
      price: 2900,
      compareAtPrice: null,
      seoTitle: "",
      seoDescription: sampleCourse.summary,
      shareImage: "",
      tags: ["course"],
      options: [],
      variants: [
        {
          id: variantId("zero_to_one_course", 1),
          options: [],
          sku: "",
        },
      ],
      trackStock: false,
      sellWhenOut: false,
      categoryIds: [],
    },
  },
];

export const templateStore = { products, categories, bundles, courseProducts };

// Alt text for the images no product lists: the categories' and the share
// image.
const otherAlts: Record<string, string> = {
  [art("fit-for-business-share")]:
    "Fit for Business: the title beside the guide’s deep teal cover, with a path winding towards a lime-green sun.",
  [art("category-guides")]:
    "Three guides fanned out on a teal desk: Fit for Business, The Pricing Playbook and The Retention Field Manual.",
  [art("category-templates-and-tools")]:
    "The 90-Day Growth Plan, the Unit Economics Model and the Investor Update Templates laid out on a grey desk, with a pencil.",
  [art("category-merch")]:
    "From above: a folded black ‘Default alive’ tee, the Founder’s notebook and a cup of coffee.",
  [art("category-apparel")]:
    "Two folded ‘Default alive’ tees, one black and one bone, on a teal surface.",
  [art("category-desk")]:
    "From above: the Fit for Business hardback, the Founder’s notebook, a pencil and a cup of coffee on a desk.",
};

/** The store's art with its alt text, offered in the store's image pickers. */
export const storeArt = storeImages.map((src) => ({
  src,
  alt:
    products
      .flatMap((product) => product.input.media)
      .find((item) => item.src === src)?.alt ??
    otherAlts[src] ??
    "",
}));
