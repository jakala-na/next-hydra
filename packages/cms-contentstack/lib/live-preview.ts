import { draftMode, headers } from "next/headers";

export async function getLivePreviewHash(
  readDraft: () => Promise<{ isEnabled: boolean }> = draftMode,
  readHeaders: () => Promise<Pick<Headers, "get">> = headers
) {
  const draft = await readDraft();
  if (!draft.isEnabled) {
    return;
  }
  const request = await readHeaders();
  const token = request.get("x-live-preview");
  return token === "" ? undefined : (token ?? undefined);
}
