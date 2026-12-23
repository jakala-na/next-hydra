// @vitest-environment node
import { parsePreviewRequest } from "@drupal-canvas/headless";
import { routing } from "@repo/i18n/routing";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { cmsProxy } from "../proxy";
import { toCanvasPreviewPath, toDrupalLangcode } from "./locale";

describe("Canvas editor URL", () => {
  it("replaces client-supplied context with the URL of the actual request", () => {
    const request = new NextRequest(
      "https://web.example/guide?_canvas_pattern=header",
      {
        headers: {
          "x-canvas-preview-request-url":
            "https://other.example/?_canvas_pageVariant=other",
        },
      }
    );
    const response = cmsProxy(request);
    const url = response.headers.get(
      "x-middleware-request-x-canvas-preview-request-url"
    );
    expect(url).toBe(request.url);
    expect(parsePreviewRequest(url ?? "")).toMatchObject({ pattern: "header" });
    expect(response.headers.has("x-canvas-preview-request-url")).toBeFalsy();
  });

  it("preserves the requested page and template when changing preview language", () => {
    const path = "/guide?_canvas_pageVariant=site";
    for (const locale of routing.locales) {
      const preview = toCanvasPreviewPath(path, toDrupalLangcode(locale));
      expect(parsePreviewRequest(preview)).toMatchObject({
        pageVariant: "site",
      });
      expect(
        toCanvasPreviewPath(preview, toDrupalLangcode(routing.defaultLocale))
      ).toBe(path);
    }
  });
});
