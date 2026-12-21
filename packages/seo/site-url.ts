import { keys } from "./keys";

/** A path's public URL, whichever host serves the request. */
export function siteUrl(path: string): string {
  return new URL(path, keys().NEXT_PUBLIC_WEB_URL).href;
}
