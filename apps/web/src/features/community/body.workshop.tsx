/*
 * A community member's picture in the workshop (PRD 108, part C1), inside
 * the site's scope as the feed, threads, events, the directory and the
 * leaderboard draw it.
 */
import { workshop } from "@repo/ui/workshop";
import { onSiteInset } from "../design/feature-frames";
import { Avatar } from "./body";
import "./community.css";

const photo = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72"><rect width="72" height="72" fill="#c9a29f"/><circle cx="36" cy="28" r="13" fill="#f4e9e1"/><ellipse cx="36" cy="64" rx="24" ry="18" fill="#f4e9e1"/></svg>',
)}`;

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
};
