/*
 * Stars (PRD 129): a rating read out as "4.5 out of 5", and the five radio
 * buttons a review's rating is chosen with. The radios are real ones, so
 * the arrow keys move between them and a screen reader says "3 stars, 3 of
 * 5"; each star is its radio's label, 44px to press, with the radio laid
 * over it unseen.
 */
import { type ReviewRating, ratingText, reviewRatings } from "@repo/contracts";
import { Star } from "lucide-react";
import { useId, useState } from "react";

const row = (size: number) =>
  reviewRatings.map((n) => <Star key={n} size={size} aria-hidden="true" />);

/** A rating out of five, to a tenth of a star. */
export function Stars({ value, size = 16 }: { value: number; size?: number }) {
  const share = Math.min(1, Math.max(0, value / 5));
  return (
    <span
      className="rv-stars"
      role="img"
      aria-label={`${Number.isInteger(value) ? value : ratingText(value)} out of 5`}
    >
      {row(size)}
      <span className="rv-stars-on" style={{ width: `${share * 100}%` }}>
        {row(size)}
      </span>
    </span>
  );
}

export const ratingWords: Record<ReviewRating, string> = {
  1: "Poor",
  2: "Fair",
  3: "Good",
  4: "Very good",
  5: "Excellent",
};

/** Choosing a rating: 0 until one is picked. */
export function StarInput({
  value,
  onChange,
  disabled = false,
  invalid = false,
  describedBy,
}: {
  value: number;
  onChange: (rating: ReviewRating) => void;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
}) {
  const name = useId();
  const [hover, setHover] = useState(0);
  const lit = hover || value;
  return (
    <fieldset
      className="rv-rate"
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
    >
      <legend className="rv-label">Your rating</legend>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: only clears the hover preview; the radios take every input */}
      <span className="rv-rate-stars" onMouseLeave={() => setHover(0)}>
        {reviewRatings.map((n) => (
          <label
            key={n}
            className="rv-rate-star"
            data-on={n <= lit || undefined}
            onMouseEnter={() => !disabled && setHover(n)}
          >
            <input
              type="radio"
              name={name}
              value={n}
              checked={value === n}
              disabled={disabled}
              required
              onChange={() => onChange(n)}
            />
            <Star size={28} aria-hidden="true" />
            <span className="rv-sr">
              {n} {n === 1 ? "star" : "stars"}: {ratingWords[n]}
            </span>
          </label>
        ))}
      </span>
      <span className="rv-rate-word" aria-hidden="true">
        {lit ? ratingWords[lit as ReviewRating] : "Pick a rating"}
      </span>
    </fieldset>
  );
}
