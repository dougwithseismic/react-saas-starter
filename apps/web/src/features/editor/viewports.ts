import { Monitor, Smartphone, Tablet } from "lucide-react";

// The site template's breakpoints: desktop from 1280, tablet from 810, phone
// below. The editor's canvas and a page's history show pages at these widths.
export const viewports = [
  { id: "desktop", label: "Desktop", width: 1440, icon: Monitor },
  { id: "tablet", label: "Tablet", width: 810, icon: Tablet },
  { id: "phone", label: "Phone", width: 390, icon: Smartphone },
] as const;
export type Viewport = (typeof viewports)[number];
export type ViewportId = Viewport["id"];
