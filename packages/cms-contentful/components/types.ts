import type { Locale } from "@repo/i18n";
import type { ReactNode } from "react";

import type { Body } from "../lib/content";
import type { LivePreviewHelper } from "../lib/utils/live-preview-helper";

export interface ComponentBaseProps<T> {
  data: T;
  locale: Locale;
  localize: (href: string) => string;
  livePreviewHelper?: LivePreviewHelper;
  renderRichText: (body: Body) => ReactNode;
}
