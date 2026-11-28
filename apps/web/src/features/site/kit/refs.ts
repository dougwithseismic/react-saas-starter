import type { Ref } from "react";

/** One ref callback that hands the element to every ref given. */
export function mergeRefs<T>(...list: (Ref<T> | undefined)[]) {
  return (element: T | null) => {
    for (const ref of list) {
      if (typeof ref === "function") ref(element);
      else if (ref) ref.current = element;
    }
  };
}
