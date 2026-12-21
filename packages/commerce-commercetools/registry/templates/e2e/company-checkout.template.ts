import { createHash, randomUUID } from "node:crypto";

import { AuthContext } from "@repo/auth-contract/e2e/auth-context";
import { createAuthScenario } from "@repo/auth-contract/e2e/auth-scenario";
import type { AuthScenario } from "@repo/auth-contract/e2e/auth-scenario";
import { AuthTestControl } from "@repo/auth-contract/e2e/auth-test-control";
import type { companyMemberIdentityProjectionLayer as CompanyMemberIdentityProjectionLayer } from "@repo/auth/invitations";
import type { storefrontPermissionAdapterLayer as StorefrontPermissionAdapterLayer } from "@repo/auth/permissions-server";
import type {
  adminAuthTestControlLayer as AdminAuthTestControlLayer,
  authTestControlLayer as AuthTestControlLayer,
} from "@repo/auth/testing";
import type { BusinessUnitLookup } from "@repo/commerce-b2b/e2e/business-unit-lookup";
import type { CardPaymentEntryDriver } from "@repo/commerce-checkout/e2e/card-payment-entry-driver";
import { CheckoutScenario } from "@repo/commerce-checkout/e2e/checkout-scenario";
import type { CheckoutScenarioOptions } from "@repo/commerce-checkout/e2e/checkout-scenario";
import { CheckoutDriver } from "@repo/commerce-checkout/e2e/drivers/checkout.driver";
import { ProductDriver } from "@repo/commerce-core/e2e/drivers/product.driver";
import { ShippingOptionsTestControl } from "@repo/commerce-core/e2e/shipping-options-test-control";
import type { commerceAccountsLayer as CommerceAccountsLayer } from "@repo/commerce-provider/commerce-accounts";
import type { commercetoolsClientsLayer as CommercetoolsClientsLayer } from "@repo/commerce-provider/provider";
/*{% echo imports %}*/
import type { registrationPersistenceLayer as RegistrationPersistenceLayer } from "@repo/commerce-provider/registration";
import type {
  CommercetoolsRestClient,
  makeCommercetoolsJanitorFromApiRoot as MakeCommercetoolsJanitorFromApiRoot,
  makeCommercetoolsNetTermsTestControl as MakeCommercetoolsNetTermsTestControl,
  makeCommercetoolsOrderTestControl as MakeCommercetoolsOrderTestControl,
  makeCommercetoolsPaymentTestControl as MakeCommercetoolsPaymentTestControl,
  shippingOptionsTestControlLayer as ShippingOptionsTestControlLayer,
} from "@repo/commerce-provider/testing";
import { CompanyMemberInvitationsDriver } from "@repo/company-registration/e2e/drivers/company-member-invitations.driver";
import type { RegistrationApiDriver as RegistrationDriver } from "@repo/company-registration/e2e/drivers/registration-api.driver";
import type { RegistrationTestData } from "@repo/company-registration/e2e/fixtures";
import {
  provisionScenarioCompany,
  provisionScenarioCompanyMember,
} from "@repo/company-registration/e2e/provisioning";
import { RegistrationContext } from "@repo/company-registration/e2e/registration-context";
import type { RegistrationContextOptions } from "@repo/company-registration/e2e/registration-context";
import { createRegistrationScenario } from "@repo/company-registration/e2e/registration-scenario";
import type { RegistrationScenario } from "@repo/company-registration/e2e/registration-scenario";
import { CompanyInvitationPolicy } from "@repo/company-registration/services/company-invitation-policy";
import { Registrations } from "@repo/company-registration/services/registrations";
import {
  e2eApplicationUrlsFromEnvironment,
  test as base,
} from "@repo/e2e-testing";
import type { APIRequestContext, Page } from "@repo/e2e-testing";
import type {
  makeStripeCardPaymentsTestControl as MakeStripeCardPaymentsTestControl,
  StripeCardPaymentEntryDriver as StripeCardPaymentEntryDriverType,
} from "@repo/payments-stripe/testing";
import {
  Effect,
  Layer,
  ManagedRuntime,
  Option,
  Redacted,
  Schema,
} from "effect";
import { createJiti } from "jiti";

interface AuthInvitationsModule {
  readonly companyMemberIdentityProjectionLayer: typeof CompanyMemberIdentityProjectionLayer;
}

interface AuthPermissionsModule {
  readonly storefrontPermissionAdapterLayer: typeof StorefrontPermissionAdapterLayer;
}

interface AuthTestingModule {
  readonly adminAuthTestControlLayer: typeof AdminAuthTestControlLayer;
  readonly authTestControlLayer: typeof AuthTestControlLayer;
}

interface CommerceProviderAccountsModule {
  readonly commerceAccountsLayer: typeof CommerceAccountsLayer;
}

interface CommerceProviderModule {
  readonly commercetoolsClientsLayer: typeof CommercetoolsClientsLayer;
}

interface CommerceProviderTestingModule {
  readonly CommercetoolsRestClient: typeof CommercetoolsRestClient;
  readonly makeCommercetoolsJanitorFromApiRoot: typeof MakeCommercetoolsJanitorFromApiRoot;
  readonly makeCommercetoolsNetTermsTestControl: typeof MakeCommercetoolsNetTermsTestControl;
  readonly makeCommercetoolsOrderTestControl: typeof MakeCommercetoolsOrderTestControl;
  readonly makeCommercetoolsPaymentTestControl: typeof MakeCommercetoolsPaymentTestControl;
  readonly shippingOptionsTestControlLayer: typeof ShippingOptionsTestControlLayer;
}

interface PaymentsStripeTestingModule {
  readonly makeStripeCardPaymentsTestControl: typeof MakeStripeCardPaymentsTestControl;
  readonly StripeCardPaymentEntryDriver: typeof StripeCardPaymentEntryDriverType;
}

interface E2EServices {
  readonly customerAuth: AuthTestControl["Service"];
  readonly deleteCart: CheckoutScenarioOptions["deleteCart"];
  readonly deleteOrder: NonNullable<CheckoutScenarioOptions["deleteOrder"]>;
  readonly deletePayments: NonNullable<
    CheckoutScenarioOptions["deletePayments"]
  >;
  readonly expectShippingOptions: NonNullable<
    CheckoutScenarioOptions["expectShippingOptions"]
  >;
  readonly expectCardNotAuthorized: NonNullable<
    CheckoutScenarioOptions["expectCardNotAuthorized"]
  >;
  readonly expectCardCaptured: NonNullable<
    CheckoutScenarioOptions["expectCardCaptured"]
  >;
  readonly getOrder: NonNullable<CheckoutScenarioOptions["getOrder"]>;
  readonly getPayment: NonNullable<CheckoutScenarioOptions["getPayment"]>;
  readonly getNetTerms: NonNullable<CheckoutScenarioOptions["getNetTerms"]>;
  readonly deleteNetTerms: NonNullable<
    CheckoutScenarioOptions["deleteNetTerms"]
  >;
  readonly setNetTerms: NonNullable<CheckoutScenarioOptions["setNetTerms"]>;
  readonly deleteCommerceAccount: RegistrationContextOptions["deleteCommerceAccount"];
  readonly deleteRegistration: RegistrationContextOptions["deleteRegistration"];
  readonly findRegistrationIds: RegistrationContextOptions["findRegistrationIds"];
  readonly provisionCompany: RegistrationContextOptions["provisionCompany"];
  readonly provisionCompanyMember: RegistrationContextOptions["provisionCompanyMember"];
  readonly prepareCardCaptureFailure: NonNullable<
    CheckoutScenarioOptions["prepareCardCaptureFailure"]
  >;
  readonly prepareOrderRejection: NonNullable<
    CheckoutScenarioOptions["prepareOrderRejection"]
  >;
}

interface RegistrationFixtures {
  readonly registration: RegistrationContext;
  readonly registrationScenario: RegistrationScenario;
  readonly registrationTestData: RegistrationTestData;
}

export interface E2EFixtures extends RegistrationFixtures {
  readonly adminPage: Page;
  readonly apiRequest: APIRequestContext;
  readonly auth: AuthContext;
  readonly authScenario: AuthScenario;
  readonly businessUnits: BusinessUnitLookup;
  readonly cardPaymentEntry: CardPaymentEntryDriver;
  readonly checkoutScenario: CheckoutScenario;
}

export interface E2EWorkerFixtures {
  readonly e2eServices: E2EServices;
}

const liveModuleLoader = createJiti(import.meta.url);
const importLiveModule = async <Module>(specifier: string) =>
  await liveModuleLoader.import<Module>(specifier);

const emailPart = (value: string, maxLength: number) => {
  const normalized = value
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, "-")
    .replaceAll(/^-|-$/gu, "")
    .slice(0, maxLength);

  return normalized.length === 0 ? "test" : normalized;
};

export const test = base.extend<E2EFixtures, E2EWorkerFixtures>({
  adminPage: async ({ browser }, provide) => {
    const { admin } = e2eApplicationUrlsFromEnvironment();
    const context = await browser.newContext({
      baseURL: admin,
      ignoreHTTPSErrors: true,
    });
    const page = await context.newPage();

    try {
      await provide(page);
    } finally {
      await context.close();
    }
  },
  apiRequest: async ({ playwright }, provide) => {
    const { api } = e2eApplicationUrlsFromEnvironment();
    const request = await playwright.request.newContext({
      baseURL: api,
      ignoreHTTPSErrors: true,
    });

    try {
      await provide(request);
    } finally {
      await request.dispose();
    }
  },
  auth: async (
    { e2eServices, adminPage, authScenario, page },
    provide,
    testInfo
  ) => {
    const urls = e2eApplicationUrlsFromEnvironment();
    const metadata = Schema.decodeUnknownOption(
      Schema.Struct({
        applicationUrls: Schema.Struct({ admin: Schema.String }),
      })
    )(testInfo.config.metadata);
    const adminUrl = Option.getOrUndefined(metadata)?.applicationUrls.admin;
    const adminAuth =
      adminUrl === undefined
        ? undefined
        : await importLiveModule<AuthTestingModule>("@repo/auth/testing");
    const adminRuntime =
      adminAuth && ManagedRuntime.make(adminAuth.adminAuthTestControlLayer);
    let auth: AuthContext | undefined;
    try {
      auth = new AuthContext({
        applications: {
          ...(adminRuntime && adminUrl !== undefined
            ? {
                admin: {
                  auth: await adminRuntime.runPromise(AuthTestControl),
                  page: adminPage,
                  url: adminUrl,
                },
              }
            : {}),
          web: {
            auth: e2eServices.customerAuth,
            page,
            url: urls.web,
          },
        },
        scenario: authScenario,
      });

      await provide(auth);
    } finally {
      try {
        await auth?.dispose();
      } finally {
        await adminRuntime?.dispose();
      }
    }
  },
  authScenario: async ({ browserName: _browserName }, provide) => {
    await provide(createAuthScenario());
  },
  businessUnits: async ({ registrationScenario }, provide) => {
    await provide({
      idForCompany: (companyName) => {
        const company = registrationScenario.companies.get(companyName);
        if (company === undefined) {
          throw new Error(`The scenario does not have Company ${companyName}`);
        }
        return company.businessUnitId;
      },
    });
  },
  cardPaymentEntry: async ({ page }, provide) => {
    const { StripeCardPaymentEntryDriver } =
      await importLiveModule<PaymentsStripeTestingModule>(
        "@repo/payments-stripe/testing"
      );
    await provide(new StripeCardPaymentEntryDriver(page));
  },
  checkout: async ({ page, checkoutScenario }, provide) => {
    await provide(new CheckoutDriver(page, checkoutScenario));
  },
  checkoutProduct: async ({ page, checkoutScenario }, provide) => {
    await provide(
      new ProductDriver(page, async () => {
        await checkoutScenario.observeAnonymousCart();
      })
    );
  },
  checkoutScenario: async (
    { e2eServices, page, registration: _registration },
    provide
  ) => {
    const checkoutScenario = new CheckoutScenario({
      deleteCart: e2eServices.deleteCart,
      deleteNetTerms: e2eServices.deleteNetTerms,
      deleteOrder: e2eServices.deleteOrder,
      deletePayments: e2eServices.deletePayments,
      expectCardCaptured: e2eServices.expectCardCaptured,
      expectCardNotAuthorized: e2eServices.expectCardNotAuthorized,
      expectShippingOptions: e2eServices.expectShippingOptions,
      getNetTerms: e2eServices.getNetTerms,
      getOrder: e2eServices.getOrder,
      getPayment: e2eServices.getPayment,
      page,
      prepareCardCaptureFailure: e2eServices.prepareCardCaptureFailure,
      prepareOrderRejection: e2eServices.prepareOrderRejection,
      setNetTerms: e2eServices.setNetTerms,
    });

    try {
      await provide(checkoutScenario);
    } finally {
      await checkoutScenario.dispose();
    }
  },
  companyMemberInvitations: async ({ page, registration }, provide) => {
    await provide(
      new CompanyMemberInvitationsDriver(page, (email) => {
        registration.trackCompanyMemberInvitation(email);
      })
    );
  },
  e2eServices: [
    async ({ browserName: _browserName }, provide) => {
      const [
        { companyMemberIdentityProjectionLayer },
        { storefrontPermissionAdapterLayer },
        { authTestControlLayer },
        { commerceAccountsLayer },
        { commercetoolsClientsLayer },
        { registrationPersistenceLayer },
        {
          CommercetoolsRestClient,
          makeCommercetoolsJanitorFromApiRoot,
          makeCommercetoolsNetTermsTestControl,
          makeCommercetoolsOrderTestControl,
          makeCommercetoolsPaymentTestControl,
          shippingOptionsTestControlLayer,
        },
        { makeStripeCardPaymentsTestControl },
      ] = await Promise.all([
        importLiveModule<AuthInvitationsModule>("@repo/auth/invitations"),
        importLiveModule<AuthPermissionsModule>(
          "@repo/auth/permissions-server"
        ),
        importLiveModule<AuthTestingModule>("@repo/auth/testing"),
        importLiveModule<CommerceProviderAccountsModule>(
          "@repo/commerce-provider/commerce-accounts"
        ),
        importLiveModule<CommerceProviderModule>(
          "@repo/commerce-provider/provider"
        ),
        importLiveModule<{
          readonly registrationPersistenceLayer: typeof RegistrationPersistenceLayer;
        }>("@repo/commerce-provider/registration"),
        importLiveModule<CommerceProviderTestingModule>(
          "@repo/commerce-provider/testing"
        ),
        importLiveModule<PaymentsStripeTestingModule>(
          "@repo/payments-stripe/testing"
        ),
      ]);
      const commerceTestingLayer = shippingOptionsTestControlLayer.pipe(
        Layer.provideMerge(commercetoolsClientsLayer)
      );
      const liveRegistrationLayer = Layer.mergeAll(
        authTestControlLayer,
        commerceAccountsLayer,
        companyMemberIdentityProjectionLayer,
        commerceTestingLayer,
        registrationPersistenceLayer,
        CompanyInvitationPolicy.layer.pipe(
          Layer.provide(storefrontPermissionAdapterLayer)
        )
      );
      const runtime = ManagedRuntime.make(liveRegistrationLayer);
      try {
        const services = await runtime.runPromise(
          Effect.gen(function* () {
            return {
              auth: yield* AuthTestControl,
              restClient: yield* CommercetoolsRestClient,
              shippingOptions: yield* ShippingOptionsTestControl,
            };
          })
        );
        const janitor = makeCommercetoolsJanitorFromApiRoot(
          services.restClient.apiRoot
        );
        const netTerms = makeCommercetoolsNetTermsTestControl(
          services.restClient.apiRoot
        );
        const payments = makeCommercetoolsPaymentTestControl(
          services.restClient.apiRoot
        );
        const orders = makeCommercetoolsOrderTestControl(
          services.restClient.apiRoot
        );
        const stripePayments = () => {
          const secretKey = process.env.STRIPE_SECRET_KEY;
          if (secretKey === undefined || secretKey.length === 0) {
            throw new Error(
              "STRIPE_SECRET_KEY is required to inspect Card Payments"
            );
          }
          return makeStripeCardPaymentsTestControl(secretKey);
        };

        await provide({
          customerAuth: services.auth,
          deleteCart: janitor.deleteCart,
          deleteCommerceAccount: janitor.deleteCommerceAccount,
          deleteNetTerms: netTerms.delete,
          deleteOrder: orders.deleteForCheckout,
          deletePayments: async (cartId) => {
            const resources = await payments.getForCheckout(cartId);
            await Promise.all(
              resources
                .filter(({ provider }) => provider === "Stripe")
                .map(async ({ providerReference }) => {
                  await stripePayments().cancel(providerReference);
                })
            );
            await Promise.all(
              resources.map(async (payment) => {
                await payments.delete(payment);
              })
            );
          },
          deleteRegistration: janitor.deleteRegistration,
          expectCardCaptured: async (
            providerReference,
            expectedMinorAmount
          ) => {
            await stripePayments().expectCaptured(
              providerReference,
              expectedMinorAmount
            );
          },
          expectCardNotAuthorized: async (cartId) => {
            const selected = await payments.getSelectedProvider(cartId);
            if (selected.provider !== "Stripe") {
              throw new Error(
                `Expected Stripe Card Payment, received ${selected.provider}`
              );
            }
            await stripePayments().expectNotAuthorized(
              selected.providerReference
            );
          },
          expectShippingOptions: async (input) => {
            await runtime.runPromise(
              services.shippingOptions.expectShippingOptions(input)
            );
          },
          findRegistrationIds: async ({ companyName, email }) => {
            const registrations = await runtime.runPromise(Registrations);
            const ids: string[] = [];
            let cursor: string | undefined;
            for (;;) {
              // oxlint-disable-next-line no-await-in-loop -- The next page needs the current cursor.
              const page = await runtime.runPromise(
                registrations.list({ cursor, search: email })
              );
              for (const { registration } of page.items) {
                if (
                  Redacted.value(registration.details.email) === email &&
                  registration.details.companyName === companyName
                ) {
                  ids.push(registration.id);
                }
              }
              if (page.nextCursor === undefined) {
                return ids;
              }
              cursor = page.nextCursor;
            }
          },
          getNetTerms: netTerms.get,
          getOrder: orders.getForCheckout,
          getPayment: payments.getForCheckoutAssertion,
          prepareCardCaptureFailure: async (cartId) => {
            const payment =
              await payments.getCardCaptureFailurePreparation(cartId);
            const authorization = await stripePayments().authorizeThenCancel(
              payment.providerReference,
              payment.confirmationReference,
              `${payment.attemptReference}:e2e-capture-failure`
            );
            await payments.recordSuccessfulAuthorization(
              payment,
              authorization
            );
          },
          prepareOrderRejection: async (cartId) => {
            await orders.configureOutOfStockRejection(cartId);
          },
          provisionCompany: async (input) =>
            await runtime.runPromise(provisionScenarioCompany(input)),
          provisionCompanyMember: async (input) =>
            await runtime.runPromise(provisionScenarioCompanyMember(input)),
          setNetTerms: netTerms.set,
        });
      } finally {
        await runtime.dispose();
      }
    },
    { scope: "worker" },
  ],
  registration: async ({ e2eServices, registrationTestData }, provide) => {
    const { StoreKey } = await import("@repo/commerce-core/store");
    const registration = new RegistrationContext({
      auth: e2eServices.customerAuth,
      deleteCommerceAccount: e2eServices.deleteCommerceAccount,
      deleteRegistration: e2eServices.deleteRegistration,
      findRegistrationIds: e2eServices.findRegistrationIds,
      provisionCompany: e2eServices.provisionCompany,
      provisionCompanyMember: e2eServices.provisionCompanyMember,
      storeKey: StoreKey.make(process.env.E2E_STORE_KEY ?? "default-store"),
      uniqueEmail: registrationTestData.uniqueEmail,
      uniqueId: registrationTestData.uniqueId,
    });

    try {
      await provide(registration);
    } finally {
      await registration.dispose();
    }
  },
  registrationApi: async ({ apiRequest, registration }, provide) => {
    const { RegistrationApiDriver } = await importLiveModule<{
      readonly RegistrationApiDriver: typeof RegistrationDriver;
    }>("@repo/company-registration/e2e/drivers/registration-api.driver");
    await provide(
      new RegistrationApiDriver(apiRequest, (submission) =>
        registration.trackRegistrationAttempt(submission)
      )
    );
  },
  registrationScenario: async ({ browserName: _browserName }, provide) => {
    await provide(createRegistrationScenario());
  },
  registrationTestData: async ({ e2eServices }, provide, testInfo) => {
    const scenarioId = createHash("sha256")
      .update(testInfo.testId)
      .digest("hex")
      .slice(0, 8);
    const runId = emailPart(
      process.env.E2E_RUN_ID ??
        `${randomUUID()}-${testInfo.workerIndex}-${testInfo.retry}`,
      12
    );
    const uniqueSuffix = `${runId}-${scenarioId}`;

    await provide({
      uniqueEmail: (localPart) =>
        e2eServices.customerAuth.emailAddressFor(
          `${localPart}-${uniqueSuffix}`
        ),
      uniqueId: (prefix) => `${emailPart(prefix, 32)}-${uniqueSuffix}`,
    });
  },
});
