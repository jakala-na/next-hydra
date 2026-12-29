import { draftMode } from "next/headers";

import { previewPaths } from "../extensions";

export async function GET(request: Request) {
  const draft = await draftMode();
  const enabled = draft.isEnabled;
  draft.disable();
  const location = previewPaths[0]
    ? await previewPaths[0].exit(request, enabled)
    : new URL("/", request.url).href;
  return new Response(null, {
    headers: { "Cache-Control": "private, no-store", Location: location },
    status: 307,
  });
}
