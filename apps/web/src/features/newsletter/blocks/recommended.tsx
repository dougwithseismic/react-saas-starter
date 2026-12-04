/*
 * A recommended newsletter as readers see it (PRD 100, part C2): its logo
 * or initial, name, host and why it's recommended, the whole card a link
 * through this site (which counts the click) in a new tab. Shared by the
 * recommendations block and the signup's done state.
 */
import type { PublicRecommendation } from "@repo/contracts";
import { recommendationLimits } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight } from "lucide-react";
import { useId } from "react";
import { recommendationsOptions } from "./data";

export function RecommendationCard({
  recommendation,
  still,
  sample,
}: {
  recommendation: PublicRecommendation;
  /** In the editor: drawn, not followed. */
  still?: boolean;
  /** A made-up one, marked so. */
  sample?: boolean;
}) {
  const { name, description, image, host, href } = recommendation;
  return (
    <li className="nl-rec">
      {image ? (
        <img
          src={image}
          alt=""
          width={48}
          height={48}
          loading="lazy"
          className="nl-rec-logo"
        />
      ) : (
        <span className="nl-rec-logo" aria-hidden="true">
          {name.trim().charAt(0).toUpperCase()}
        </span>
      )}
      <span className="nl-rec-text">
        <a
          href={href}
          target="_blank"
          rel="noopener"
          className="nl-rec-link t-lg"
          onClick={still ? (event) => event.preventDefault() : undefined}
        >
          {/* A no-break space keeps the arrow with the name's last word. */}
          {name}
          {"\u00a0"}
          <ArrowUpRight size={16} aria-hidden="true" className="nl-rec-go" />
          <span className="nl-sr"> (opens in a new tab)</span>
        </a>
        {host && <span className="nl-rec-host t-sm">{host}</span>}
        {description && (
          <span className="nl-rec-description t-sm">{description}</span>
        )}
        {sample && <span className="nl-rec-sample t-sm">Sample</span>}
      </span>
    </li>
  );
}

/**
 * Under the signup once someone has subscribed: the first few
 * recommendations, read only then. Nothing when there are none.
 */
export function AfterSignup() {
  const id = useId();
  const query = useQuery(recommendationsOptions);
  const shown = (query.data?.recommendations ?? []).slice(
    0,
    recommendationLimits.afterSignup,
  );
  if (!shown.length) return null;
  return (
    <section className="nl-after" aria-labelledby={id}>
      <p id={id} className="t-sm nl-after-title">
        While you wait, newsletters we read
      </p>
      <ul className="nl-recs" data-compact="">
        {shown.map((recommendation) => (
          <RecommendationCard
            key={recommendation.id}
            recommendation={recommendation}
          />
        ))}
      </ul>
    </section>
  );
}
