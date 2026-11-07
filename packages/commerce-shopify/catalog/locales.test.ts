import { describe, expect, it } from "@effect/vitest";
import { loadCatalog } from "@repo/commerce-core/catalog/files";
import { Effect, Schema } from "effect";

import { makeCatalogAdmin } from "./admin";
import { provisionCatalogLocales } from "./locales";

const catalog = loadCatalog("b2c");
const Request = Schema.fromJsonString(
  Schema.Struct({
    query: Schema.String,
    variables: Schema.Record(Schema.String, Schema.Json),
  })
);
const fixture = (
  locales = [{ locale: "en", primary: true, published: true }],
  supported = ["en", "fr", "de"]
) => {
  const writes: string[] = [];
  let rejectPublication = false;
  const fetchApi: typeof fetch = async (input, init) => {
    const request = new globalThis.Request(input, init);
    const { query, variables } = Schema.decodeSync(Request)(
      await request.text()
    );
    if (query.includes("query CatalogLocales")) {
      return Response.json({
        data: {
          availableLocales: supported.map((isoCode) => ({ isoCode })),
          shopLocales: locales,
        },
      });
    }
    const locale = Schema.decodeUnknownSync(Schema.String)(variables.locale);
    if (query.includes("shopLocaleEnable(")) {
      expect(locales.some((item) => item.locale === locale)).toBeFalsy();
      const enabled = { locale, primary: false, published: false };
      locales.push(enabled);
      writes.push(`enable:${locale}`);
      return Response.json({
        data: { shopLocaleEnable: { shopLocale: enabled, userErrors: [] } },
      });
    }
    if (query.includes("shopLocaleUpdate(")) {
      expect(variables.shopLocale).toEqual({ published: true });
      writes.push(`publish:${locale}`);
      const enabled = locales.find((item) => item.locale === locale);
      if (enabled === undefined) {
        throw new Error("Locale must be enabled before publishing");
      }
      if (rejectPublication) {
        rejectPublication = false;
        return Response.json({
          data: {
            shopLocaleUpdate: {
              shopLocale: null,
              userErrors: [{ message: "Publication rejected" }],
            },
          },
        });
      }
      enabled.published = true;
      return Response.json({
        data: { shopLocaleUpdate: { shopLocale: enabled, userErrors: [] } },
      });
    }
    throw new Error("Unexpected locale operation");
  };
  return {
    admin: makeCatalogAdmin(
      Effect.succeed({ domain: "example.myshopify.com", token: "test-token" }),
      fetchApi
    ),
    locales,
    rejectNextPublication: () => {
      rejectPublication = true;
    },
    writes,
  };
};

describe("Shopify catalog language provisioning", () => {
  it.effect(
    "enables and publishes French once, preserving unrelated languages and the primary locale",
    () =>
      Effect.gen(function* () {
        const target = fixture([
          { locale: "en", primary: true, published: true },
          { locale: "de", primary: false, published: false },
        ]);
        expect(yield* provisionCatalogLocales(target.admin, catalog)).toEqual([
          { action: "enable-and-publish", locale: "fr" },
        ]);
        expect(yield* provisionCatalogLocales(target.admin, catalog)).toEqual(
          []
        );
        expect(target.writes).toEqual(["enable:fr", "publish:fr"]);
        expect(target.locales).toContainEqual({
          locale: "en",
          primary: true,
          published: true,
        });
        expect(target.locales).toContainEqual({
          locale: "de",
          primary: false,
          published: false,
        });
      })
  );
  it.effect("shows changes without writing in dry-run mode", () =>
    Effect.gen(function* () {
      const target = fixture();
      expect(
        yield* provisionCatalogLocales(target.admin, catalog, { dryRun: true })
      ).toEqual([{ action: "enable-and-publish", locale: "fr" }]);
      expect(target.writes).toEqual([]);
      expect(target.locales).toHaveLength(1);
    })
  );
  it.effect(
    "resumes publication after a partial failure without enabling the locale again",
    () =>
      Effect.gen(function* () {
        const target = fixture();
        target.rejectNextPublication();
        const error = yield* provisionCatalogLocales(
          target.admin,
          catalog
        ).pipe(Effect.flip);
        expect(error.message).toContain("Publication rejected");
        yield* provisionCatalogLocales(target.admin, catalog, {
          canPublishExisting: true,
        });
        expect(target.writes).toEqual([
          "enable:fr",
          "publish:fr",
          "publish:fr",
        ]);
      })
  );
  it.effect("rejects unsupported languages before writing", () =>
    Effect.gen(function* () {
      const target = fixture(undefined, ["en"]);
      const error = yield* provisionCatalogLocales(target.admin, catalog).pipe(
        Effect.flip
      );
      expect(error.message).toContain("does not support catalog locale fr-FR");
      expect(target.writes).toEqual([]);
    })
  );
  it.effect("rejects a primary language mismatch before writing", () =>
    Effect.gen(function* () {
      const target = fixture([
        { locale: "fr", primary: true, published: true },
      ]);
      const error = yield* provisionCatalogLocales(target.admin, catalog).pipe(
        Effect.flip
      );
      expect(error.message).toContain(
        "must match the published Shopify primary locale"
      );
      expect(target.writes).toEqual([]);
    })
  );
  it.effect(
    "rejects regional translations that collapse onto one native locale before writing",
    () =>
      Effect.gen(function* () {
        const target = fixture();
        const conflicting = {
          ...catalog,
          categories: catalog.categories.map((category) => ({
            ...category,
            translations: {
              ...category.translations,
              "fr-BE": { description: "Description", title: "Catégorie" },
            },
          })),
        };
        const error = yield* provisionCatalogLocales(
          target.admin,
          conflicting
        ).pipe(Effect.flip);
        expect(error.message).toContain("locale collision");
        expect(target.writes).toEqual([]);
      })
  );
});
