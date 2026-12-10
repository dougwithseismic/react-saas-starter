/*
 * A ticket's QR code (PRD 147, part B), as an SVG for its page and a GIF
 * for its email. Here on its own so the email editor can draw the sample
 * ticket's code without the events service.
 */
import encodeQR from "qr";

export function ticketQrSvg(content: string) {
  return encodeQR(content, "svg", { ecc: "medium", border: 2 });
}
export function ticketQrGif(content: string) {
  return encodeQR(content, "gif", { ecc: "medium", border: 2, scale: 6 });
}
