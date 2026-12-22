import { isPageRedirect } from "@drupal-canvas/headless";
import type { Locale } from "@repo/i18n";
import { draftMode } from "next/headers";
import type { ReactNode } from "react";

import type { CanvasComponentProps } from "../generated/canvas-component-props";
import {
  getCanvasPage,
  readPublishedCanvasPage,
  SITE_SHELL_PATH,
} from "../lib/canvas-page";
import {
  findPageShell,
  withApplicationContent,
  withoutEmptySlotMarkup,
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

function templateTree(
  page: Awaited<ReturnType<typeof getCanvasPage>>,
  detached = false
) {
  if (page && !isPageRedirect(page) && page.content) {
    if (detached) {
      return {
        context: page.context,
        preview: page.isPreview,
        tree: page.content,
      };
    }
    const shell = page.content;
    if ("elements" in shell && findPageShell(shell)) {
      return {
        tree: withApplicationContent(
          page.isPreview ? withoutEmptySlotMarkup(shell) : shell
        ),
      };
    }
  }
  throw new Error(
    "The Canvas site page template is missing. Install the base recipe."
  );
}

async function publishedTemplate(locale: Locale) {
  "use cache";
  return templateTree(
    await readPublishedCanvasPage(toDrupalPath(SITE_SHELL_PATH, locale))
  );
}

async function previewTemplate(locale: Locale) {
  const [page, detached] = await Promise.all([
    getCanvasPage(toDrupalPath(SITE_SHELL_PATH, locale)),
    isDetachedPreview(),
  ]);
  return templateTree(page, detached);
}

function createPageComponents({ children, header, footer }: Props) {
  function SiteShell({
    preHeader,
    postHeader,
    content,
    preFooter,
    postFooter,
  }: CanvasComponentProps<"site-shell">) {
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
  return {
    "application-content": (): ReactNode => children,
    "site-shell": SiteShell,
  };
}

/** Cache the localized template, leaving the app slots and request-dependent
 * Canvas components free to stream outside its cache scope.
 */
export async function CmsPageLayout(props: Props) {
  const { isEnabled } = await draftMode();
  const template = isEnabled
    ? await previewTemplate(props.locale)
    : await publishedTemplate(props.locale);
  return (
    <CanvasComponentTree
      {...template}
      components={createPageComponents(props)}
    />
  );
}
