import { useEffect, useState } from "react";
import { isTyping } from "../editor/autosave";

/** Inputs that take a click, not words. */
const notWords = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

/** Whether the focus is somewhere the visitor writes: a text field or text. */
export function writesIn(element: Element | null) {
  if (!isTyping(element)) return false;
  return !(element instanceof HTMLInputElement && notWords.has(element.type));
}

/**
 * Whether the admin is writing in the page: a live room's message, a reply,
 * a search. The admin's toolbar sits fixed at the bottom of the screen, so it
 * steps aside meanwhile rather than cover the field (on a phone, right above
 * the keyboard, where the field is).
 */
export function useWritingOnPage() {
  const [writing, setWriting] = useState(false);
  useEffect(() => {
    const check = () => setWriting(writesIn(document.activeElement));
    check();
    document.addEventListener("focusin", check);
    document.addEventListener("focusout", check);
    return () => {
      document.removeEventListener("focusin", check);
      document.removeEventListener("focusout", check);
    };
  }, []);
  return writing;
}
