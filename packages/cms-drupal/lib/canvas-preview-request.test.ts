// @vitest-environment node
import { parsePreviewRequest } from "@drupal-canvas/headless";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { cmsProxy } from "../proxy";
import { toCanvasPreviewPath } from "./locale";

describe("Canvas editor URL", () => {
  it("replaces client-supplied context with the URL of the actual request", () => {
    const request = new NextRequest(
      "https://web.example/fr-FR/guide?_canvas_pattern=header",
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

  it("uses the verified entry path language and preserves the template", () => {
    const path = "/guide?_canvas_language=fr&_canvas_pageVariant=site";
    expect(toCanvasPreviewPath(path, parsePreviewRequest(path).language)).toBe(
      `/fr-FR${path}`
    );
  });
});
