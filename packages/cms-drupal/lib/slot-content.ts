import type { ReactNode } from "react";

/** Canvas passes nothing or an empty list for a slot without components. */
export const hasSlotContent = (content: ReactNode): boolean =>
  Array.isArray(content)
    ? content.length > 0
    : content !== undefined && content !== null;
