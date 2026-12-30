import { getPayload } from "payload";

import config from "./config";

// Keep transport ownership here so a remote API adapter can replace Local API
// without changing the page and shell contracts.
export const getCms = async () => await getPayload({ config });

// Offline imports and seeds have no Next.js request. Payload mutates request
// context, so each write needs a fresh object.
export const offlineWriteContext = () => ({ payloadCache: { skip: true } });
