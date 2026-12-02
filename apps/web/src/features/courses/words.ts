import { courseWords } from "@repo/contracts";
import { useMemo } from "react";
import { useSite } from "../site/kit/editable";

/**
 * The course pages' fixed words (PRD 99, part C2) in the page's language:
 * the server sends a language's translations with the course, and English
 * fills any it hasn't got.
 */
export function useCourseWords() {
  const words = useSite().course?.words;
  return useMemo(() => courseWords(words), [words]);
}
