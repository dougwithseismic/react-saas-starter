/*
 * A community member's picture in the workshop (PRD 108, part C1), inside
 * the site's scope as the feed, threads, events, the directory and the
 * leaderboard draw it; their name; their team, moderator and level
 * badges (PRD 118, part C's live room brought these to five pages); and
 * the two-step button that removes, declines or blocks (PRD 118, part A
 * brought these to five pages each).
 */
import { workshop } from "@repo/ui/workshop";
import { onSiteInset } from "../design/feature-frames";
import { AuthorBadge, AuthorName, Avatar, ConfirmButton } from "./body";
import "./community.css";

const photo = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72"><rect width="72" height="72" fill="#c9a29f"/><circle cx="36" cy="28" r="13" fill="#f4e9e1"/><ellipse cx="36" cy="64" rx="24" ry="18" fill="#f4e9e1"/></svg>',
)}`;

const keep = () => {};

export default {
  Avatar: workshop(Avatar, {
    frame: onSiteInset,
    states: {
      default: { author: { name: "Priya Shah", image: null } },
      photo: { author: { name: "Priya Shah", image: photo } },
      large: { author: { name: "Tomás Ortega", image: null }, size: 56 },
      oneName: { author: { name: "Cher", image: null }, size: 28 },
    },
  }),
  // Without a profile: one with a page is the same name as a site link,
  // which needs the site's routes, so it isn't drawn here.
  AuthorName: workshop(AuthorName, {
    frame: onSiteInset,
    states: {
      default: { author: { name: "Priya Shah", path: null } },
      long: {
        author: { name: "Maximiliana Montgomery-Okonkwo", path: null },
      },
    },
  }),
  // A member with no level draws nothing, so each state has a badge.
  AuthorBadge: workshop(AuthorBadge, {
    frame: onSiteInset,
    states: {
      default: { role: "admin" },
      moderator: { role: "moderator" },
      level: { role: "member", level: 4 },
      moderatorAtLevel: { role: "moderator", level: 9 },
    },
  }),
  ConfirmButton: workshop(ConfirmButton, {
    frame: onSiteInset,
    states: {
      default: {
        label: "Remove",
        question: "Remove it for both of you?",
        onConfirm: keep,
      },
      block: {
        label: "Block",
        question:
          "Block Priya Shah? Their messages stop reaching you, and they aren't told.",
        onConfirm: keep,
      },
      disabled: {
        label: "Decline",
        question: "Decline it?",
        onConfirm: keep,
        disabled: true,
      },
    },
  }),
};
