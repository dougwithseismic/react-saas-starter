/*
 * /book (PRD 153, part A): every session that can be booked, each with
 * its length and price, opening its page to choose a time.
 */
import { bookingLengthWords, formatPrice } from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Clock } from "lucide-react";
import { StoreFrame } from "../store/cart/frame";
import { bookingTypesOptions } from "./queries";
import "./bookings.css";

export default function BookListPage() {
  const list = useQuery(bookingTypesOptions);
  return (
    <StoreFrame>
      <div className="ck-page bk-page">
        <h1 className="ck-title">Book a session</h1>
        {list.isPending ? (
          <div className="ck-state" role="status">
            <span className="ck-spinner" aria-hidden="true" />
            <p className="t-lg">Finding the sessions…</p>
          </div>
        ) : !list.data ? (
          <div className="ck-state" role="alert">
            <p className="t-lg">The sessions didn't load.</p>
            <button
              type="button"
              className="site-btn"
              data-variant="outline-dark"
              onClick={() => list.refetch()}
            >
              Try again
            </button>
          </div>
        ) : list.data.types.length === 0 ? (
          <div className="ck-state">
            <p className="t-lg">There's nothing to book just now.</p>
            <p className="bk-muted">Check back soon.</p>
          </div>
        ) : (
          <>
            <p className="ck-lede">
              Choose a session, then a time that suits you.
            </p>
            <ul className="bk-types">
              {list.data.types.map((type) => (
                <li key={type.slug} className="bk-type">
                  <h2 className="bk-type-title t-h5">
                    <Link to="/book/$slug" params={{ slug: type.slug }}>
                      {type.title}
                    </Link>
                  </h2>
                  <p className="bk-type-facts">
                    <Clock size={16} aria-hidden="true" />
                    {bookingLengthWords(type.minutes)}
                    <span aria-hidden="true">·</span>
                    {type.price > 0
                      ? formatPrice(type.price, list.data.currency)
                      : "Free"}
                  </p>
                  {type.description && (
                    <p className="bk-type-text">{type.description}</p>
                  )}
                  <Link
                    to="/book/$slug"
                    params={{ slug: type.slug }}
                    className="site-btn bk-type-go"
                    aria-label={`Choose a time for ${type.title}`}
                  >
                    Choose a time
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </StoreFrame>
  );
}
