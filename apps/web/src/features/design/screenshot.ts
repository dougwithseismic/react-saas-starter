/**
 * A screenshot of an element as drawn: WebP at its own width, cut to
 * `maxHeight` when it's taller. The library loads only when one's asked
 * for; one that fails is null. Design tasks (PRD 109) and review boards
 * (PRD 112) take theirs with it.
 */
export async function screenshot(
  element: HTMLElement | null,
  { quality, maxHeight }: { quality: number; maxHeight?: number },
): Promise<Blob | null> {
  if (!element) return null;
  const cut = maxHeight !== undefined && element.scrollHeight > maxHeight;
  try {
    if (cut) {
      element.style.maxHeight = `${maxHeight}px`;
      element.style.overflow = "hidden";
    }
    const { domToBlob } = await import("modern-screenshot");
    return await domToBlob(element, {
      type: "image/webp",
      quality,
      scale: 1,
      timeout: 8000,
    });
  } catch {
    return null;
  } finally {
    if (cut) {
      element.style.removeProperty("max-height");
      element.style.removeProperty("overflow");
    }
  }
}
