import { captureException as captureSentryException } from "@sentry/nextjs";
import { z } from "zod";

import { log } from "./log";

export const captureException = (error: unknown): void => {
  captureSentryException(error);
};

const errorWithMessage = z.object({ message: z.string() });

export const parseError = (error: unknown): string => {
  const parsed = errorWithMessage.safeParse(error);
  const message = parsed.success ? parsed.data.message : String(error);

  try {
    captureException(error);
    log.error(`Parsing error: ${message}`);
    // Shadows parseError's `error` param; catch bindings stay named `error`.
    // oxlint-disable-next-line eslint/no-shadow
  } catch (error) {
    // oxlint-disable-next-line no-console -- This fallback must report through the console.
    console.error("Error parsing error:", error);
  }

  return message;
};
