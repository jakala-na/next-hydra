import { routing } from "@repo/i18n/routing";
import { describe, expect, it } from "vitest";

import {
  isDrupalLangcode,
  toCanvasPreviewPath,
  toDrupalLangcode,
  toDrupalPath,
} from "./locale";

describe("Drupal locale mapping", () => {
  it("preserves installed language IDs and distinguishes regional variants", () => {
    expect(toDrupalLangcode("en-US")).toBe("en");
    expect(toDrupalLangcode("en-GB")).toBe("en-gb");
    expect(toDrupalLangcode("fr-FR")).toBe("fr");
    expect(toDrupalLangcode("fr-CA")).toBe("fr-ca");
  });

  it("uses the workspace default for unprefixed paths", () => {
    expect(toDrupalPath("/resources", routing.defaultLocale)).toBe(
      "/resources"
    );
    const prefixed = routing.locales.filter(
      (locale) => locale !== routing.defaultLocale
    );
    expect(prefixed.map((locale) => toDrupalPath("/", locale))).toEqual(
      prefixed.map((locale: string) => `/${locale}`)
    );
    for (const locale of routing.locales) {
      expect(isDrupalLangcode(toDrupalLangcode(locale))).toBeTruthy();
    }
    expect(isDrupalLangcode(undefined)).toBeFalsy();
  });
});

describe("Canvas preview locale URLs", () => {
  it("maps the installed language and preserves the query and fragment", () => {
    for (const locale of routing.locales) {
      const suffix = "?view=full#main";
      expect(
        toCanvasPreviewPath(
          `/${routing.defaultLocale}/canvas-homepage${suffix}`,
          toDrupalLangcode(locale)
        )
      ).toBe(toDrupalPath("/canvas-homepage", locale) + suffix);
    }
  });

  it("leaves preview URLs alone if Drupal did not supply an active language", () => {
    expect(toCanvasPreviewPath("/canvas-homepage")).toBe("/canvas-homepage");
    expect(toCanvasPreviewPath("/canvas-homepage", "unknown")).toBe(
      "/canvas-homepage"
    );
  });
});
