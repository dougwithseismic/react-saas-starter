/*
 * A ticket's own page (PRD 147, part B1), /tickets/<signed token>: the
 * link in its email and on the order. It shows who it's for, the tier, when
 * and where, its QR code and number for the door, the online link from 15
 * minutes before the start, and Add to calendar. No account needed: the
 * link is the ticket. One that's void says why.
 */
import {
  eventClock,
  eventWhenWords,
  formatPrice,
  type PublicTicket,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";
import { CalendarPlus, CircleCheck, MapPin, Video } from "lucide-react";
import { StoreFrame } from "../store/cart/frame";
import { ticketOptions } from "./queries";
import "./blocks/events.css";

function Where({ ticket }: { ticket: PublicTicket }) {
  const { venue, place } = ticket.event;
  const online = place === "online" || place === "hybrid";
  return (
    <>
      {venue && (venue.name || venue.address) && (
        <span className="block">
          {[venue.name, venue.address].filter(Boolean).join(", ")}
          {venue.mapUrl && (
            <>
              {" "}
              <a
                href={venue.mapUrl}
                className="ev-link"
                target="_blank"
                rel="noreferrer noopener"
              >
                Map
              </a>
            </>
          )}
        </span>
      )}
      {online && (
        <span className="block">{venue ? "Also online" : "Online"}</span>
      )}
    </>
  );
}

function Pass({ ticket }: { ticket: PublicTicket }) {
  const { event } = ticket;
  const live = ticket.status === "valid" && event.status !== "cancelled";
  const online = event.place === "online" || event.place === "hybrid";
  return (
    <div className="grid gap-6">
      {ticket.status === "void" ? (
        <p className="ev-banner" role="status">
          {ticket.voidReason}
        </p>
      ) : event.status === "cancelled" ? (
        <p className="ev-banner" role="status">
          This event is cancelled. Everyone with a ticket has been emailed.
        </p>
      ) : ticket.status === "held" ? (
        <p className="ev-banner" role="status">
          This ticket is waiting for its payment to go through.
        </p>
      ) : (
        <p className="ev-ticket-state" role="status">
          <CircleCheck
            size={18}
            aria-hidden="true"
            className="ev-ticket-icon"
          />
          {event.status === "ended"
            ? "This event has ended"
            : "Show this at the door"}
        </p>
      )}
      <article
        className="ev-pass"
        data-status={live ? "valid" : "void"}
        aria-label={`Ticket ${ticket.code}`}
      >
        <dl className="ev-pass-facts">
          <div>
            <dt>Name</dt>
            <dd>{ticket.name}</dd>
          </div>
          <div>
            <dt>Ticket</dt>
            <dd>
              {ticket.tier}
              {ticket.price > 0
                ? `, ${formatPrice(ticket.price, ticket.currency)}`
                : ", free"}
            </dd>
          </div>
          <div>
            <dt>When</dt>
            <dd>
              {eventWhenWords(event)}
              {event.doorsOpenAt && (
                <span className="block text-(--muted)">
                  Doors open at {eventClock(event.doorsOpenAt, event.timeZone)}
                </span>
              )}
            </dd>
          </div>
          <div>
            <dt>Where</dt>
            <dd>
              <Where ticket={ticket} />
            </dd>
          </div>
        </dl>
        <div className="ev-pass-code">
          <img
            className="ev-pass-qr"
            src={`data:image/svg+xml;utf8,${encodeURIComponent(ticket.qr)}`}
            alt={`QR code for ticket ${ticket.code}`}
            width={248}
            height={248}
          />
          <p className="ev-pass-number">{ticket.code}</p>
        </div>
      </article>
      <div className="ev-pass-actions">
        {ticket.join ? (
          <a
            href={ticket.join}
            className="site-btn"
            target="_blank"
            rel="noreferrer noopener"
          >
            <Video size={16} aria-hidden="true" />
            Join online
          </a>
        ) : null}
        {live && event.status !== "ended" && (
          <>
            <a
              href={event.calendar.ics}
              className="site-btn"
              data-variant="outline-dark"
              download
            >
              <CalendarPlus size={16} aria-hidden="true" />
              Calendar file
            </a>
            <a
              href={event.calendar.google}
              className="site-btn"
              data-variant="outline-dark"
              target="_blank"
              rel="noreferrer noopener"
            >
              Google
            </a>
          </>
        )}
        <a href={event.href} className="site-btn" data-variant="outline-dark">
          <MapPin size={16} aria-hidden="true" />
          The event's page
        </a>
      </div>
      {live && online && !ticket.join && event.status !== "ended" && (
        <p className="ev-fine">
          The link to join shows here from 15 minutes before it starts.
        </p>
      )}
      {event.refundPolicy && (
        <section className="grid gap-1" aria-labelledby="ev-pass-refunds">
          <h2 id="ev-pass-refunds" className="t-sm font-semibold">
            Refund policy
          </h2>
          <p className="ev-register-text whitespace-pre-line">
            {event.refundPolicy}
          </p>
        </section>
      )}
    </div>
  );
}

export default function TicketPage() {
  const { token } = useParams({ strict: false }) as { token?: string };
  const ticket = useQuery({
    ...ticketOptions(token ?? ""),
    enabled: !!token,
  });
  return (
    <StoreFrame>
      <div className="ck-page">
        <h1 className="ck-title">
          {ticket.data ? ticket.data.event.title : "Your ticket"}
        </h1>
        {ticket.isPending && token ? (
          <div className="ck-state" role="status">
            <span className="ck-spinner" aria-hidden="true" />
            <p className="t-lg">Finding your ticket…</p>
          </div>
        ) : !ticket.data ? (
          <div className="ck-state" role="alert">
            <p className="t-lg">This link isn't a ticket.</p>
            <p>
              Use the link in your ticket's email. If it still doesn't work,
              reply to that email.
            </p>
          </div>
        ) : (
          <Pass ticket={ticket.data} />
        )}
      </div>
    </StoreFrame>
  );
}
