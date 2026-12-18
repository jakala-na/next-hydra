import { getDraftData, isPageRedirect } from "@drupal-canvas/headless-next";
import type { Locale } from "@repo/i18n";
import type { ReactNode } from "react";

import type { CanvasComponentProps } from "../generated/canvas-component-props";
import { getCanvasPage, SITE_SHELL_PATH } from "../lib/canvas-page";
import {
  findPageShell,
  withApplicationContent,
} from "../lib/canvas-page-template";
import { isDetachedPreview } from "../lib/canvas-preview-request";
import { toDrupalPath } from "../lib/locale";
import { CanvasComponentTree } from "./canvas-component-tree";

type Props = {
  children: ReactNode;
  header: ReactNode;
  footer: ReactNode;
  locale: Locale;
};

function SiteShell(
  { header, footer }: Pick<Props, "header" | "footer">,
  {
    preHeader,
    postHeader,
    content,
    preFooter,
    postFooter,
  }: CanvasComponentProps<"site-shell">
) {
  return (
    <>
      {preHeader}
      {header}
      {postHeader}
      {content}
      {preFooter}
      {footer}
      {postFooter}
    </>
  );
}

/** Shared native template around CMS and application routes.
 * Page editing marks only routed content; template editing marks shared slots.
 */
export async function CmsPageLayout({
  children,
  header,
  footer,
  locale,
}: Props) {
  // The published empty page exposes the shared native template through the
  // standard content API, including staged template edits during preview.
  const page = await getCanvasPage(toDrupalPath(SITE_SHELL_PATH, locale));
  if (!page || isPageRedirect(page) || !page.content) {
    throw new Error(
      "The Canvas site page template is missing. Install the base recipe."
    );
  }
  // Template and pattern previews carry the edited variant or pattern in the
  // request URL, and every content request inherits it, so this request
  // returns that variant or pattern instead of the shell; render it on its own.
  if ((await getDraftData()) && (await isDetachedPreview())) {
    return (
      <CanvasComponentTree
        context={page.context}
        tree={page.content}
        preview={page.isPreview}
      />
    );
  }
  const shell = "elements" in page.content ? page.content : null;
  if (!(shell && findPageShell(shell))) {
    throw new Error(
      "The Canvas site page template is missing. Install the base recipe."
    );
  }
  // Shared chrome renders outside editor mode while a page is edited.
  return (
    <CanvasComponentTree
      tree={withApplicationContent(shell)}
      components={{
        "application-content": (): ReactNode => children,
        "site-shell": SiteShell.bind(null, { footer, header }),
      }}
    />
  );
}
