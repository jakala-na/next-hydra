import { nextDraftAdapter } from "@drupal-canvas/headless-next";
import { createDraftServer } from "@drupal-canvas/headless/server";

import { fetchDrupal } from "../fetch-drupal";

/** Use the single-attempt transport when redeeming Canvas draft assertions. */
export const canvasServer = createDraftServer({
  adapter: nextDraftAdapter,
  fetchImpl: fetchDrupal,
});
