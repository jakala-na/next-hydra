import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

import type { Store } from "@repo/commerce-core/store";
import { Effect, Layer, Option, Schema } from "effect";

import { ShopifyCartPersistence } from "../cart/persistence";
import { CartCookie } from "../cart/schema";

export const CART_SESSION_HEADER = "x-commerce-cart-session";
const sessionSchema = Schema.fromJsonString(
  Schema.Struct({
    cart: Schema.NullOr(CartCookie),
    expiresAt: Schema.Finite,
  })
);
const MAX_SESSION_LENGTH = 4096;
const SESSION_AGE = 7 * 24 * 60 * 60 * 1000;

export class InvalidCartHttpSession extends Schema.TaggedError<InvalidCartHttpSession>()(
  "InvalidCartHttpSession",
  {}
) {}

/** Only the API can open this credential. Native clients retain and echo the opaque value. */
export const openCartHttpSession = ({
  encoded,
  scope,
  secret,
  store,
  companyLocationId,
  now = Date.now(),
}: {
  readonly encoded: string | undefined;
  readonly scope: string;
  readonly secret: string;
  readonly store: Store;
  readonly companyLocationId?: string;
  readonly now?: number;
}) =>
  Effect.try({
    catch: () => new InvalidCartHttpSession({}),
    try: () => {
      if (secret.length < 32) {
        throw new Error(
          "A session secret of at least 32 characters is required"
        );
      }
      const key = createHash("sha256").update(secret).digest();
      const aad = Buffer.from(
        `shopify-http-cart:v2:${JSON.stringify([scope, store.storeKey, store.locale, companyLocationId ?? null])}`
      );
      let state: typeof sessionSchema.Type = {
        cart: null,
        expiresAt: now + SESSION_AGE,
      };
      if (encoded !== undefined) {
        if (
          !encoded ||
          encoded.length > MAX_SESSION_LENGTH ||
          !/^[\w-]+$/u.test(encoded)
        ) {
          throw new Error("Invalid cart session");
        }
        const bytes = Buffer.from(encoded, "base64url");
        const decipher = createDecipheriv(
          "aes-256-gcm",
          key,
          bytes.subarray(0, 12)
        );
        decipher.setAAD(aad);
        decipher.setAuthTag(bytes.subarray(12, 28));
        const value = Buffer.concat([
          decipher.update(bytes.subarray(28)),
          decipher.final(),
        ]).toString("utf-8");
        const parsed = Schema.decodeOption(sessionSchema)(value);
        if (Option.isNone(parsed) || parsed.value.expiresAt <= now) {
          throw new Error("Invalid or expired cart session");
        }
        state = parsed.value;
      }
      let { cart } = state;
      return {
        encode: () => {
          const iv = randomBytes(12);
          const cipher = createCipheriv("aes-256-gcm", key, iv);
          cipher.setAAD(aad);
          const plaintext = Schema.encodeSync(sessionSchema)({
            ...state,
            cart,
          });
          const ciphertext = Buffer.concat([
            cipher.update(plaintext, "utf-8"),
            cipher.final(),
          ]);
          const result = Buffer.concat([
            iv,
            cipher.getAuthTag(),
            ciphertext,
          ]).toString("base64url");
          if (result.length > MAX_SESSION_LENGTH) {
            throw new Error("Cart session capacity exceeded");
          }
          return result;
        },
        layer: Layer.succeed(ShopifyCartPersistence, {
          clear: () =>
            Effect.sync(() => {
              cart = null;
            }),
          read: () => Effect.sync(() => Option.fromNullOr(cart)),
          write: (_name, value) =>
            Effect.sync(() => {
              cart = value;
            }),
        }),
      };
    },
  });
