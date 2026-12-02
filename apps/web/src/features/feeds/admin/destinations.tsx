/*
 * Where a feed goes, in words for admins (PRD 103, part C1): each
 * platform's short name, where its address is pasted, and the plain steps
 * to set up the scheduled fetch, as each platform's help gave them on
 * 2026-12-02 (sources in docs/MARKET.md).
 */
import {
  type Feed,
  type FeedDestination,
  feedDestinationFormats,
  feedDestinationLabels,
  feedDestinations,
} from "@repo/contracts";

type DestinationCopy = {
  /** In sentences: "Google". */
  name: string;
  /** Where the address goes. */
  where: string;
  /** A line under its choice in a new feed. */
  pitch: string;
  /** What an archived product or a switched-off variant becomes. */
  stopped: string;
  /** Opted-in digital products: whether they go, and the honest caveat. */
  digital: string;
  steps: string[];
};

export const destinationCopy: Record<FeedDestination, DestinationCopy> = {
  meta: {
    name: "Meta",
    where: "Commerce Manager",
    pitch: "Facebook and Instagram ads and shops. XML or CSV.",
    stopped: "archived products go in as archived, so Meta stops showing them",
    digital:
      "Only those opted in on the product: Meta's catalogue ads are for things that ship, and may refuse the rest.",
    steps: [
      "In Commerce Manager, open your catalogue, then Data sources → Data feed → Scheduled feed.",
      "Paste the XML address (or the CSV), and choose how often Meta fetches it: hourly keeps prices and stock fresh.",
      "Save. Meta fetches it straight away, then on the schedule; each fetch shows below under Fetches.",
    ],
  },
  google: {
    name: "Google",
    where: "Merchant Center",
    pitch: "Shopping ads and free listings in Merchant Center. XML or TSV.",
    stopped:
      "archived products and switched-off variants drop out, so Google removes them at its next fetch",
    digital:
      "Never in a Google feed: Google's Shopping policy doesn't allow digital products.",
    steps: [
      "In Merchant Center, open Settings (the gear) → Data sources, then the Product sources tab.",
      "Choose Add product source → Add products from a file, and paste the XML address (or the TSV) as the file's link.",
      "Under Edit schedule, choose Daily and a time. Leave the login empty: the address is the key.",
      "Save. Set your shipping costs in Merchant Center's shipping settings: this feed doesn't carry them.",
    ],
  },
  pinterest: {
    name: "Pinterest",
    where: "Pinterest's catalogue",
    pitch: "Product Pins and shopping ads. CSV.",
    stopped:
      "archived products and switched-off variants drop out, so Pinterest removes them at its next fetch",
    digital:
      "Only those opted in on the product. Pinterest doesn't say whether its catalogue takes digital products, so check its diagnostics after the first fetch.",
    steps: [
      "In Pinterest Business, open the menu (top left) → Manage business → Catalogs and product groups.",
      "Choose Add data source → Provide URL link. Name it, paste the CSV address as the Feed URL, and choose CSV, your country or region, language and currency.",
      "Under Scheduled ingestions, pick a time: Pinterest fetches it once every 24 hours. Leave Feed login details empty.",
      "Test the data source if Pinterest offers to, then create Pins.",
    ],
  },
  tiktok: {
    name: "TikTok",
    where: "TikTok's catalogue",
    pitch: "Catalogue ads in TikTok Ads Manager. CSV.",
    stopped:
      "archived products and switched-off variants go in as discontinued, so TikTok stops showing them",
    digital:
      "Only those opted in on the product. TikTok doesn't say whether its catalogue takes digital products, so check its diagnostics after the first fetch.",
    steps: [
      "In TikTok Ads Manager, open Assets → Catalog, and open your catalogue (or create one with its currency and targeting location).",
      "Open Manage → Products → Add Products → Data Feed Schedule.",
      "Name it and paste the CSV address as the file URL. Leave the login empty: the address is the key.",
      "Choose how often TikTok fetches it and how it updates, then Import.",
    ],
  },
};

/** A new feed's name, until the admin types their own. */
export const defaultFeedName: Record<FeedDestination, string> = {
  meta: "Meta catalogue",
  google: "Google Merchant Center",
  pinterest: "Pinterest catalogue",
  tiktok: "TikTok catalogue",
};

/** The choices in a new feed. */
export const destinationOptions = feedDestinations.map((destination) => ({
  value: destination,
  label: feedDestinationLabels[destination],
  description: destinationCopy[destination].pitch,
}));

/** The address to paste first: the destination's first format. */
export const mainUrl = (feed: Feed) =>
  feed.urls[feedDestinationFormats[feed.destination][0] ?? "csv"];

/** The platform's own steps to fetch the feed on a schedule. */
export function SetupSteps({ destination }: { destination: FeedDestination }) {
  const copy = destinationCopy[destination];
  return (
    <div className="grid gap-1.5">
      <span className="font-[550] text-foreground">
        Set it up in {copy.where}
      </span>
      <ol className="grid list-decimal gap-1.5 pl-4.5 text-muted-foreground leading-[1.6] marker:text-(--fr-text-muted)">
        {copy.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </div>
  );
}
