import { Schema } from "effect";

const ShopifyMarket = Schema.StructWithRest(
  Schema.Struct({
    countries: Schema.Array(Schema.String),
    countryCurrencyMapping: Schema.Record(Schema.String, Schema.String),
    locale: Schema.NonEmptyString,
  }),
  [Schema.Record(Schema.String, Schema.Json)]
);

/** The managed app's live payload is newer than the SDK's singular `market` type. */
export const ShopifyTaskInput = Schema.StructWithRest(
  Schema.Struct({
    markets: Schema.Array(ShopifyMarket),
    metafields: Schema.NullOr(
      Schema.Array(
        Schema.StructWithRest(
          Schema.Struct({
            key: Schema.String,
            namespace: Schema.String,
            type: Schema.String,
          }),
          [Schema.Record(Schema.String, Schema.Json)]
        )
      )
    ),
  }),
  [Schema.Record(Schema.String, Schema.Json)]
);

export const ShopifyTaskResponse = Schema.Struct({
  taskID: Schema.NonEmptyString,
});
