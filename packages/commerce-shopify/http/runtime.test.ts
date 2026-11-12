import {
  AccessTokenInvalid,
  AccessTokenVerifier,
  AuthUserId as VerifiedAuthUserId,
  VerifiedAccessToken,
} from "@repo/auth-contract/access-token";
import { PermissionAdapter } from "@repo/auth-contract/permissions";
import { AuthUser } from "@repo/auth-contract/session";
import { AuthUsers } from "@repo/auth-contract/users";
import {
  CommerceBusinessUnitId,
  CommerceBusinessUnitKey,
  CommerceBusinessUnitLabel,
  CommerceBusinessUnitMembership,
} from "@repo/commerce-core/domain/commerce-account";
import type { ListOrdersInput } from "@repo/commerce-core/domain/order-history";
import {
  CommerceCustomerIdNotFound,
  CommerceCustomerProfileNotFound,
} from "@repo/commerce-core/services/commerce-accounts";
import { CommerceBuyerAccounts } from "@repo/commerce-core/services/commerce-buyer-accounts";
import { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import { OrderQueries } from "@repo/commerce-core/services/order-queries";
import { VersionedKeyValueStore } from "@repo/versioned-store";
import { Effect, Layer, Option, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { vi } from "vitest";

import { CART_SESSION_HEADER } from "./cart-session";
import { makeShopifyHttpHandler } from "./runtime";

vi.mock(
  "@repo/site-config/localization",
  () => import("@repo/site-config/test-localization")
);

const RawRequest = Schema.fromJsonString(
  Schema.Struct({
    query: Schema.String,
    variables: Schema.Record(Schema.String, Schema.Json),
  })
);
const NativeInput = Schema.Struct({
  buyerIdentity: Schema.Struct({
    companyLocationId: Schema.optional(Schema.String),
    countryCode: Schema.String,
    customerAccessToken: Schema.String,
  }),
});
const origin = "https://store.example";
const fixture = (mode: "b2b" | "b2c" = "b2c") => {
  let userId = "user-1";
  const orderReads: {
    input: ListOrdersInput;
    principal: string;
    companyPermission: boolean | undefined;
  }[] = [];
  const orderPrograms = {
    findOrderDetail: () => Effect.succeed(Option.none()),
    listOrders: (input: ListOrdersInput) =>
      Effect.gen(function* () {
        const { principal } = yield* CommerceContext;
        const adapter = yield* PermissionAdapter;
        const companyPermission =
          principal._tag === "CustomerCommercePrincipal"
            ? yield* adapter.has(
                {
                  authUserId: principal.authUserId,
                  scope: {
                    id: principal.businessUnitId,
                    type: "business-unit",
                  },
                },
                "company.orders.read"
              )
            : undefined;
        orderReads.push({
          companyPermission,
          input,
          principal: principal._tag,
        });
        return { items: [] };
      }),
  };
  let email = "buyer@example.com";
  let customerId = "gid://shopify/Customer/1";
  let sessionId = "session-1";
  let shopifyToken = "customer-token";
  let profileStatus = 200;
  let verifiedEmail = true;
  let failAdd = false;
  let failBuyerUpdate = false;
  let dropAdd = false;
  const carts = new Map<
    string,
    { quantity: number; companyId?: string; token: string }
  >();
  const requests: { query: string; variables: Record<string, Schema.Json> }[] =
    [];
  const nativeCart = (id: string) => {
    const value = carts.get(id);
    if (!value) {
      return null;
    }
    const money = { amount: "12.00", currencyCode: "USD" };
    return {
      buyerIdentity: {
        countryCode: "US",
        customer: value.token === shopifyToken ? { id: customerId } : null,
        purchasingCompany:
          value.token === shopifyToken && value.companyId
            ? {
                company: { id: "gid://shopify/Company/1" },
                location: { id: value.companyId },
              }
            : null,
      },
      checkoutUrl: `https://example.myshopify.com/checkouts/${carts.size}`,
      cost: { totalAmount: money },
      discountApplications: [],
      discountCodes: [],
      id,
      lines: {
        nodes: value.quantity
          ? [
              {
                cost: {
                  amountPerQuantity: money,
                  compareAtAmountPerQuantity: null,
                  subtotalAmount: money,
                  totalAmount: money,
                },
                discountAllocations: [],
                id: "line-1",
                merchandise: {
                  id: "variant-1",
                  image: null,
                  product: { id: "product-1", title: "Bottle" },
                  selectedOptions: [],
                  sku: "SKU",
                },
                quantity: value.quantity,
              },
            ]
          : [],
        pageInfo: { endCursor: null, hasNextPage: false },
      },
      storeAttribution: {
        type: "single_line_text_field",
        value: "default-store",
      },
      totalQuantity: value.quantity,
    };
  };
  const fetchApi: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(
      input instanceof Request ? input.url : input.toString()
    );
    const rawBody = await new Response(init?.body).text();
    const headers = new Headers(init?.headers);
    expect(headers.get("x-commerce-cart-session")).toBeNull();
    expect(headers.get("x-shopify-customer-token")).toBeNull();
    if (url.pathname.endsWith("/graphql")) {
      if (profileStatus !== 200) {
        return Response.json(
          { errors: [{ message: "Unauthenticated" }] },
          { status: profileStatus }
        );
      }
      return Response.json({
        data: {
          customer: {
            emailAddress: { emailAddress: email },
            firstName: "Buyer",
            id: customerId,
            lastName: "Example",
          },
        },
      });
    }
    if (url.pathname.endsWith("/graphql.json")) {
      expect(headers.get("shopify-storefront-buyer-ip")).toBe("192.0.2.1");
      expect(headers.get("authorization")).toBeNull();
      const request = Schema.decodeSync(RawRequest)(rawBody);
      requests.push(request);
      if (request.query.includes("cartMetafieldsSet(")) {
        expect(request.variables.metafields).toMatchObject([
          {
            key: "commerce.store_key",
            type: "single_line_text_field",
            value: "default-store",
          },
        ]);
        return Response.json({
          data: {
            cartMetafieldsSet: {
              metafields: [
                {
                  key: "store_key",
                  namespace: "commerce",
                  type: "single_line_text_field",
                  value: "default-store",
                },
              ],
              userErrors: [],
            },
          },
        });
      }
      if (request.query.includes("cartCreate(")) {
        const { buyerIdentity } = Schema.decodeUnknownSync(NativeInput)(
          request.variables.input
        );
        const id = `gid://shopify/Cart/${carts.size + 1}?key=private-cart-secret`;
        carts.set(id, {
          companyId: buyerIdentity.companyLocationId,
          quantity: 0,
          token: buyerIdentity.customerAccessToken,
        });
        return Response.json({
          data: {
            cartCreate: { cart: nativeCart(id), userErrors: [], warnings: [] },
          },
        });
      }
      if (request.query.includes("query Products(")) {
        return Response.json({
          data: {
            products: {
              nodes: [
                {
                  availableForSale: true,
                  description: "Reusable bottle",
                  featuredImage: null,
                  handle: "bottle",
                  id: "product-1",
                  priceRange: {
                    minVariantPrice: {
                      amount: "12.00",
                      currencyCode:
                        request.variables.country === "GB" ? "GBP" : "USD",
                    },
                  },
                  priceVariants: {
                    nodes: [
                      {
                        compareAtPrice: null,
                        price: {
                          amount: "12.00",
                          currencyCode:
                            request.variables.country === "GB" ? "GBP" : "USD",
                        },
                      },
                    ],
                    pageInfo: { endCursor: null, hasNextPage: false },
                  },
                  title: "Bottle",
                },
              ],
              pageInfo: { endCursor: null, hasNextPage: false },
            },
          },
        });
      }
      if (request.query.includes("query Product(")) {
        return Response.json({ data: { product: null } });
      }
      const id = Schema.decodeUnknownSync(Schema.String)(request.variables.id);
      const value = carts.get(id);
      if (request.query.includes("cartBuyerIdentityUpdate(")) {
        if (failBuyerUpdate) {
          return Response.json(
            { errors: [{ message: "Buyer update unavailable" }] },
            { status: 503 }
          );
        }
        const buyer = Schema.decodeUnknownSync(
          NativeInput.fields.buyerIdentity
        )(request.variables.buyerIdentity);
        if (value) {
          value.token = buyer.customerAccessToken;
          value.companyId = buyer.companyLocationId;
        }
        return Response.json({
          data: {
            cartBuyerIdentityUpdate: {
              cart: nativeCart(id),
              userErrors: [],
              warnings: [],
            },
          },
        });
      }
      let operation: string | undefined;
      if (request.query.includes("cartLinesAdd(")) {
        operation = "cartLinesAdd";
        if (value && !failAdd) {
          value.quantity +=
            Schema.decodeUnknownSync(
              Schema.Array(Schema.Struct({ quantity: Schema.Number }))
            )(request.variables.lines)[0]?.quantity ?? 0;
        }
        if (dropAdd) {
          throw new Error("Lost write response");
        }
      } else if (request.query.includes("cartLinesUpdate(")) {
        operation = "cartLinesUpdate";
        if (value) {
          value.quantity =
            Schema.decodeUnknownSync(
              Schema.Array(Schema.Struct({ quantity: Schema.Number }))
            )(request.variables.lines)[0]?.quantity ?? 0;
        }
      } else if (request.query.includes("cartLinesRemove(")) {
        operation = "cartLinesRemove";
        if (value) {
          value.quantity = 0;
        }
      }
      return Response.json({
        data: operation
          ? {
              [operation]: {
                cart: nativeCart(id),
                userErrors: failAdd
                  ? [
                      {
                        code: "INVALID",
                        field: null,
                        message: "Private native message",
                      },
                    ]
                  : [],
                warnings: [],
              },
            }
          : { cart: nativeCart(id) },
      });
    }
    throw new Error(`Unexpected fixture URL ${url.pathname}`);
  };
  let memberships = [1, 2].map(
    (id) =>
      new CommerceBusinessUnitMembership({
        businessUnitId: CommerceBusinessUnitId.make(
          `gid://shopify/CompanyLocation/${id}`
        ),
        businessUnitKey: CommerceBusinessUnitKey.make(
          `gid://shopify/CompanyLocation/${id}`
        ),
        businessUnitLabel: CommerceBusinessUnitLabel.make(
          `Company / Location ${id}`
        ),
        roles: ["buyer"],
      })
  );
  const transport = makeShopifyHttpHandler({
    authUsersLayer: Layer.succeed(AuthUsers, {
      getById: (id) =>
        Effect.succeed({
          emailVerified: verifiedEmail,
          user: new AuthUser({
            email: "buyer@example.com",
            firstName: "Buyer",
            id,
            lastName: "Example",
            profilePictureUrl: null,
          }),
        }),
    }),
    authenticationLayer: Layer.succeed(AccessTokenVerifier, {
      verify: (token) =>
        token === "site-token"
          ? Effect.succeed(
              new VerifiedAccessToken({
                authUserId: VerifiedAuthUserId.make(userId),
                permissionGrants: {
                  grants: [
                    {
                      permissions: ["company.orders.read"],
                      scope: {
                        id: "gid://shopify/CompanyLocation/1",
                        type: "business-unit",
                      },
                    },
                  ],
                  version: 1,
                },
                sessionId,
              })
            )
          : Effect.fail(
              new AccessTokenInvalid({
                message: "Invalid",
                reason: "invalidToken",
              })
            ),
    }),
    companyAccountsLayer: Layer.succeed(CommerceBuyerAccounts, {
      getCustomerIdByAuthUserId: (id) =>
        Effect.fail(
          new CommerceCustomerIdNotFound({ authUserId: id, message: "Unused" })
        ),
      getCustomerProfile: (id) =>
        Effect.fail(
          new CommerceCustomerProfileNotFound({
            customerId: id,
            message: "Unused",
          })
        ),
      listBusinessUnitMembershipsForCustomerInStore: () =>
        Effect.succeed(memberships),
    }),
    customerEnvironment: {
      SHOPIFY_CUSTOMER_ACCOUNT_CLIENT_ID: "client",
      SHOPIFY_CUSTOMER_SESSION_SECRET: "secret-at-least-thirty-two-characters",
      SHOPIFY_SHOP_ID: "123",
      SHOPIFY_STOREFRONT_ORIGIN: origin,
    },
    fetchApi,
    identityStoreLayer: VersionedKeyValueStore.layerMemory,
    mode,
    orderPrograms: { company: orderPrograms, personal: orderPrograms },
    ordersLayer: Layer.succeed(OrderQueries, {
      findById: () => Effect.die("Unused native Order fixture"),
      list: () => Effect.die("Unused native Order fixture"),
    }),
    storefrontEnvironment: {
      SHOPIFY_BUYER_IP_HEADER: "x-vercel-forwarded-for",
      SHOPIFY_STOREFRONT_API_VERSION: "2026-10",
      SHOPIFY_STOREFRONT_PRIVATE_TOKEN: "private",
      SHOPIFY_STORE_DOMAIN: "example.myshopify.com",
    },
  });
  let cartSession: string | undefined;
  const send = async (
    path: string,
    options: {
      method?: string;
      body?: unknown;
      headers?: Record<string, string>;
      session?: string | null;
      remember?: boolean;
    } = {}
  ) => {
    const headers = new Headers({
      authorization: "Bearer site-token",
      "content-type": "application/json",
      "x-context-locale": "en-US",
      "x-context-purchasing-context": mode === "b2b" ? "company" : "personal",
      "x-shopify-customer-token": shopifyToken,
      "x-vercel-forwarded-for": "192.0.2.1",
      ...options.headers,
    });
    const selectedCartSession =
      options.session === undefined ? cartSession : options.session;
    if (selectedCartSession) {
      headers.set(CART_SESSION_HEADER, selectedCartSession);
    }
    const response = await transport.handler(
      new Request(`${origin}/api/commerce${path}`, {
        body:
          options.body === undefined ? undefined : JSON.stringify(options.body),
        headers,
        method: options.method ?? "GET",
      })
    );
    if (options.remember !== false) {
      cartSession = response.headers.get(CART_SESSION_HEADER) ?? cartSession;
    }
    return response;
  };
  return {
    carts,
    dropAdd: () => {
      dropAdd = true;
    },
    failBuyerUpdate: () => {
      failBuyerUpdate = true;
    },
    orderReads,
    rejectAdd: () => {
      failAdd = true;
    },
    requests,
    revokeLocation: (id: number) => {
      memberships = memberships.filter(
        (entry) =>
          entry.businessUnitId !== `gid://shopify/CompanyLocation/${id}`
      );
    },
    send,
    session: () => cartSession,
    setCustomerId: (value: string) => {
      customerId = value;
    },
    setEmail: (value: string) => {
      email = value;
    },
    setProfileStatus: (value: number) => {
      profileStatus = value;
    },
    setSession: (value: string) => {
      sessionId = value;
    },
    setToken: (value: string) => {
      shopifyToken = value;
    },
    setUser: (value: string) => {
      userId = value;
    },
    setVerifiedEmail: (value: boolean) => {
      verifiedEmail = value;
    },
    transport,
  };
};
const add = { quantity: 1, variantId: "variant-1" };

const company = (id: number) => ({
  "x-context-business-unit-id": `gid://shopify/CompanyLocation/${id}`,
});
const statusOf = async (request: Promise<Response>) => {
  const response = await request;
  return response.status;
};
const bodyOf = async (request: Promise<Response>) => {
  const response = await request;
  return Schema.decodeSync(Schema.fromJsonString(Schema.Json))(
    await response.text()
  );
};

describe("Shopify mobile HTTP cart and checkout", () => {
  it.each(["b2c", "b2b"] as const)(
    "reads %s history without opening or synchronizing a cart",
    async (mode) => {
      const f = fixture(mode);
      try {
        const response = await f.send(
          "/orders?allStores=true&purchaseOrderNumber=PO-42",
          {
            headers: mode === "b2b" ? company(1) : {},
            session: "unrelated-cart-credential",
          }
        );
        expect(response.status).toBe(200);
        expect(f.orderReads[0]).toMatchObject({
          input: {
            filters: { purchaseOrderNumber: "PO-42" },
            stores: { _tag: "AllStores" },
          },
          principal:
            mode === "b2b"
              ? "CustomerCommercePrincipal"
              : "B2CPurchasingPrincipal",
        });
        expect(f.orderReads[0]?.companyPermission).toBe(
          mode === "b2b" ? true : undefined
        );
        expect(response.headers.get(CART_SESSION_HEADER)).toBeNull();
        expect(f.carts.size).toBe(0);
      } finally {
        await f.transport.dispose();
      }
    }
  );

  it("shops and starts authenticated B2C checkout without Next cookies", async () => {
    const f = fixture();
    try {
      await expect(bodyOf(f.send("/cart"))).resolves.toBeNull();
      await expect(
        bodyOf(f.send("/cart/items", { body: add, method: "POST" }))
      ).resolves.toMatchObject({ cart: { totalLineItemQuantity: 1 } });
      await expect(
        bodyOf(
          f.send("/cart/items", {
            body: { lineItemId: "line-1", quantity: 3 },
            method: "PATCH",
          })
        )
      ).resolves.toMatchObject({ cart: { totalLineItemQuantity: 3 } });
      const checkout = await f.send("/checkout/start", { method: "POST" });
      await expect(checkout.json()).resolves.toEqual({
        checkoutUrl: "https://example.myshopify.com/checkouts/1",
      });
      expect(checkout.headers.get("cache-control")).toBe("private, no-store");
    } finally {
      await f.transport.dispose();
    }
  });

  it("removes cart lines and rejects checkout of the resulting empty cart", async () => {
    const f = fixture();
    try {
      await f.send("/cart/items", { body: add, method: "POST" });
      await expect(
        statusOf(
          f.send("/cart/items", {
            body: { lineItemId: "line-1" },
            method: "DELETE",
          })
        )
      ).resolves.toBe(200);
      await expect(
        statusOf(f.send("/checkout/start", { method: "POST" }))
      ).resolves.toBe(409);
      await expect(bodyOf(f.send("/cart"))).resolves.toMatchObject({
        cart: { totalLineItemQuantity: 0 },
      });
    } finally {
      await f.transport.dispose();
    }
  });

  it("uses the client's cart credential for the selected company and verifies access", async () => {
    const f = fixture("b2b");
    try {
      await f.send("/cart/items", {
        body: add,
        headers: company(1),
        method: "POST",
      });
      const firstCompanyCart = f.session();
      await f.send("/cart/items", {
        body: add,
        headers: company(2),
        method: "POST",
        session: null,
      });
      expect(f.carts.size).toBe(2);
      await expect(
        bodyOf(
          f.send("/cart", { headers: company(1), session: firstCompanyCart })
        )
      ).resolves.toMatchObject({ cart: { totalLineItemQuantity: 1 } });
      await expect(
        statusOf(
          f.send("/cart/items", {
            body: add,
            headers: company(999),
            method: "POST",
          })
        )
      ).resolves.toBe(403);
      await expect(statusOf(f.send("/cart"))).resolves.toBe(403);
      expect(f.carts.size).toBe(2);
    } finally {
      await f.transport.dispose();
    }
  });

  it("rejects reuse of a cart credential under a different authorized company", async () => {
    const f = fixture("b2b");
    try {
      await f.send("/cart/items", {
        body: add,
        headers: company(1),
        method: "POST",
      });
      await expect(
        statusOf(
          f.send("/cart/items", {
            body: add,
            headers: company(2),
            method: "POST",
          })
        )
      ).resolves.toBe(409);
      expect(f.carts.size).toBe(1);
    } finally {
      await f.transport.dispose();
    }
  });

  it("retains the linked customer after an email change but rejects another customer ID", async () => {
    const f = fixture();
    try {
      await expect(
        statusOf(f.send("/cart/items", { body: add, method: "POST" }))
      ).resolves.toBe(200);
      f.setEmail("changed@example.com");
      f.setVerifiedEmail(false);
      await expect(statusOf(f.send("/cart"))).resolves.toBe(200);
      f.setEmail("buyer@example.com");
      f.setVerifiedEmail(true);
      f.setCustomerId("gid://shopify/Customer/2");
      await expect(statusOf(f.send("/cart"))).resolves.toBe(401);
      expect(f.carts.size).toBe(1);
    } finally {
      await f.transport.dispose();
    }
  });

  it("derives the Store from locale without accepting a Store override", async () => {
    const f = fixture();
    try {
      await expect(
        statusOf(
          f.send("/products", {
            headers: {
              "x-context-locale": "en-GB",
              "x-context-store-key": "unknown-store",
            },
          })
        )
      ).resolves.toBe(200);
      const query = f.requests.find((request) =>
        request.query.includes("query Products(")
      );
      expect(query?.variables).toMatchObject({ country: "GB", language: "EN" });
      expect(f.carts.size).toBe(0);
    } finally {
      await f.transport.dispose();
    }
  });

  it("rejects invalid site authentication and a mismatched native customer", async () => {
    const f = fixture();
    try {
      await expect(
        statusOf(
          f.send("/cart", { headers: { authorization: "Bearer invalid" } })
        )
      ).resolves.toBe(401);
      f.setEmail("another@example.com");
      await expect(
        statusOf(f.send("/cart/items", { body: add, method: "POST" }))
      ).resolves.toBe(401);
      expect(f.carts.size).toBe(0);
    } finally {
      await f.transport.dispose();
    }
  });

  it("keeps private cart credentials opaque and binds them to the authenticated session", async () => {
    const f = fixture();
    try {
      await f.send("/cart/items", { body: add, method: "POST" });
      const token = f.session() ?? "";
      expect(token).not.toContain("private-cart-secret");
      const current = await f.send("/cart");
      await expect(current.text()).resolves.not.toContain(
        "private-cart-secret"
      );
      await expect(
        statusOf(f.send("/cart", { session: `${token.slice(0, -2)}xx` }))
      ).resolves.toBe(409);
      f.setSession("another-session");
      await expect(statusOf(f.send("/cart", { session: token }))).resolves.toBe(
        409
      );
    } finally {
      await f.transport.dispose();
    }
  });

  it.each([false, true])(
    "retains a new cart after a rejected or uncertain native write (uncertain=%s)",
    async (uncertain) => {
      const f = fixture();
      try {
        if (uncertain) {
          f.dropAdd();
        } else {
          f.rejectAdd();
        }
        const response = await f.send("/cart/items", {
          body: add,
          method: "POST",
        });
        expect(response.status).toBe(uncertain ? 409 : 422);
        expect(response.headers.get(CART_SESSION_HEADER)).toBeTruthy();
        await expect(response.text()).resolves.not.toContain(
          "Private native message"
        );
        await expect(bodyOf(f.send("/cart"))).resolves.toMatchObject({
          cart: { totalLineItemQuantity: uncertain ? 1 : 0 },
        });
        expect(f.carts.size).toBe(1);
      } finally {
        await f.transport.dispose();
      }
    }
  );

  it("reconnects a refreshed Shopify token before returning a checkout URL", async () => {
    const f = fixture();
    try {
      await f.send("/cart/items", { body: add, method: "POST" });
      f.setToken("refreshed-customer-token");
      await expect(
        statusOf(f.send("/checkout/start", { method: "POST" }))
      ).resolves.toBe(200);
      expect(
        f.requests.some((request) =>
          request.query.includes("cartBuyerIdentityUpdate(")
        )
      ).toBeTruthy();
      expect(f.carts.size).toBe(1);
    } finally {
      await f.transport.dispose();
    }
  });

  it("lists company locations before requiring a selected company for shopping", async () => {
    const f = fixture("b2b");
    try {
      await expect(bodyOf(f.send("/companies"))).resolves.toMatchObject([
        { businessUnitId: "gid://shopify/CompanyLocation/1" },
        { businessUnitId: "gid://shopify/CompanyLocation/2" },
      ]);
      expect(f.carts.size).toBe(0);
    } finally {
      await f.transport.dispose();
    }
  });

  it("uses native buyer context for B2B catalog prices", async () => {
    const f = fixture("b2b");
    try {
      await expect(
        bodyOf(f.send("/products?limit=2", { headers: company(2) }))
      ).resolves.toMatchObject([
        {
          startingPrice: { centAmount: 1200, currencyCode: "USD" },
          title: "Bottle",
        },
      ]);
      expect(
        f.requests.find((request) => request.query.includes("query Products("))
          ?.variables.buyer
      ).toEqual({
        companyLocationId: "gid://shopify/CompanyLocation/2",
        customerAccessToken: "customer-token",
      });
    } finally {
      await f.transport.dispose();
    }
  });

  it("keeps catalog reads independent of cart buyer updates and supplied cart credentials", async () => {
    const f = fixture();
    try {
      await f.send("/cart/items", { body: add, method: "POST" });
      f.setToken("refreshed-token");
      f.failBuyerUpdate();
      const response = await f.send("/products", {
        session: "unrelated-cart-credential",
      });
      expect(response.status).toBe(200);
      expect(response.headers.get(CART_SESSION_HEADER)).toBeNull();
      expect(
        f.requests.filter((request) =>
          /cartBuyerIdentityUpdate\(/u.test(request.query)
        )
      ).toHaveLength(0);
      await expect(
        statusOf(f.send("/checkout/start", { method: "POST" }))
      ).resolves.toBe(503);
    } finally {
      await f.transport.dispose();
    }
  });

  it("reads an unchanged cart without repeatedly updating the native buyer", async () => {
    const f = fixture();
    try {
      await f.send("/cart/items", { body: add, method: "POST" });
      f.failBuyerUpdate();
      await expect(statusOf(f.send("/cart"))).resolves.toBe(200);
      await expect(
        statusOf(f.send("/checkout/start", { method: "POST" }))
      ).resolves.toBe(200);
      expect(
        f.requests.filter((request) =>
          /cartBuyerIdentityUpdate\(/u.test(request.query)
        )
      ).toHaveLength(0);
    } finally {
      await f.transport.dispose();
    }
  });

  it("rejects malformed quantities and limits before cart writes", async () => {
    const f = fixture();
    try {
      await expect(
        statusOf(
          f.send("/cart/items", {
            body: { ...add, quantity: -1 },
            method: "POST",
          })
        )
      ).resolves.toBe(400);
      await expect(statusOf(f.send("/products?limit=1000"))).resolves.toBe(400);
      expect(f.carts.size).toBe(0);
    } finally {
      await f.transport.dispose();
    }
  });

  it("rejects unverified identity emails and revoked tokens without falling back to guests", async () => {
    const f = fixture();
    try {
      f.setVerifiedEmail(false);
      await expect(statusOf(f.send("/cart"))).resolves.toBe(401);
      f.setVerifiedEmail(true);
      f.setProfileStatus(401);
      await expect(statusOf(f.send("/cart"))).resolves.toBe(401);
      f.setProfileStatus(503);
      await expect(statusOf(f.send("/cart"))).resolves.toBe(503);
      expect(f.carts.size).toBe(0);
    } finally {
      await f.transport.dispose();
    }
  });

  it("rechecks company access before checkout after a location is revoked", async () => {
    const f = fixture("b2b");
    try {
      await f.send("/cart/items", {
        body: add,
        headers: company(1),
        method: "POST",
      });
      f.revokeLocation(1);
      await expect(
        statusOf(
          f.send("/checkout/start", { headers: company(1), method: "POST" })
        )
      ).resolves.toBe(403);
      await expect(bodyOf(f.send("/companies"))).resolves.toMatchObject([
        { businessUnitId: "gid://shopify/CompanyLocation/2" },
      ]);
      expect(f.carts.size).toBe(1);
    } finally {
      await f.transport.dispose();
    }
  });
});
