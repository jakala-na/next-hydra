import type { Route } from "next";
import { redirect } from "next/navigation";

import { disableDrupalPreview } from "../lib/preview-session";

export async function GET(): Promise<never> {
  await disableDrupalPreview();
  // SAFETY: The application always has a homepage.
  redirect("/" as Route);
}
