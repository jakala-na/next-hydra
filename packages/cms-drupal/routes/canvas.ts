import { parsePreviewRequest } from "@drupal-canvas/headless";
import {
  createComponentMetadataHandler,
  nextDraftAdapter,
} from "@drupal-canvas/headless-next";
import { createDraftServer } from "@drupal-canvas/headless/server";

import { canvasPreviewKeys } from "../canvas-keys";
import { fetchDrupal } from "../fetch-drupal";
import { canvasServer } from "../lib/canvas-server";
import { scanComponents } from "../lib/component-manifest";
import { toCanvasPreviewPath } from "../lib/locale";

const componentMetadata = createComponentMetadataHandler({
  fetchImpl: fetchDrupal,
  scanComponents:
    canvasPreviewKeys().NODE_ENV === "development" ? scanComponents : undefined,
});

export async function enableCanvasDraft(request: Request): Promise<Response> {
  // Let upstream redeem and validate the assertion before interpreting language.
  const server = createDraftServer({
    adapter: {
      ...nextDraftAdapter,
      redirect: (path) =>
        new Response(null, { headers: { Location: path }, status: 307 }),
    },
    fetchImpl: fetchDrupal,
  });
  const response = await server.enableDraftMode(request);
  const location = response.headers.get("location");
  if (response.status === 307 && location) {
    // The signed entry path carries the preview language.
    response.headers.set(
      "location",
      toCanvasPreviewPath(location, parsePreviewRequest(location).language)
    );
  }
  return response;
}
export async function renewCanvasDraft(request: Request) {
  return await canvasServer.renewDraftSession(request);
}
export async function disableCanvasDraft() {
  return await canvasServer.disableDraftMode();
}
export const getCanvasComponents = componentMetadata.GET;
export const optionsCanvasComponents = componentMetadata.OPTIONS;
