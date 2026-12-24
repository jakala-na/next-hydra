import type { AuthContext } from "@repo/auth-contract/e2e/auth-context";
import { CatalogDriver } from "@repo/commerce-checkout/e2e/drivers/catalog.driver";
import { CartDriver } from "@repo/commerce-core/e2e/drivers/cart.driver";
import type { ShippingOptionExpectation } from "@repo/commerce-core/e2e/shipping-options-test-control";
import { Given, Then, When } from "@repo/e2e-testing";
import type { DataTable } from "@repo/e2e-testing";

// oxlint-disable-next-line import/no-empty-named-blocks, unicorn/require-module-specifiers -- Adds these fixtures to the step types.
import type {} from "../drivers/checkout.driver";

const keyValueTable = (
  dataTable: DataTable,
  expectedHeaders: readonly [string, string]
): ReadonlyMap<string, string> => {
  const [headers, ...rows] = dataTable.raw();
  if (
    headers?.length !== 2 ||
    headers[0] !== expectedHeaders[0] ||
    headers[1] !== expectedHeaders[1]
  ) {
    throw new Error(
      `Expected table headers "${expectedHeaders[0]}" and "${expectedHeaders[1]}"`
    );
  }

  const entries = rows.map((row) => {
    const [key, value, ...unexpectedValues] = row;
    if (
      key === undefined ||
      value === undefined ||
      unexpectedValues.length > 0
    ) {
      throw new Error("Each table row must contain exactly two values");
    }
    return [key, value] as const;
  });
  const values = new Map(entries);

  if (values.size !== entries.length) {
    throw new Error(`Table values for ${expectedHeaders[0]} must be unique`);
  }
  return values;
};

const expectKeys = (
  values: ReadonlyMap<string, string>,
  expectedKeys: readonly string[]
) => {
  const actualKeys = [...values.keys()];
  const unexpected = actualKeys.filter((key) => !expectedKeys.includes(key));
  const missing = expectedKeys.filter((key) => !values.has(key));

  if (unexpected.length > 0 || missing.length > 0) {
    throw new Error(
      `Expected fields ${expectedKeys.join(", ")}; missing: ${missing.join(", ") || "none"}; unexpected: ${unexpected.join(", ") || "none"}`
    );
  }
};

const expectSameValues = (
  actual: ReadonlyMap<string, string>,
  expected: ReadonlyMap<string, string>,
  label: string
) => {
  if (
    actual.size !== expected.size ||
    [...expected].some(([key, value]) => actual.get(key) !== value)
  ) {
    throw new Error(
      `${label} did not match the Product Variant defined by the scenario`
    );
  }
};

const rowsWithHeaders = (
  dataTable: DataTable,
  expectedHeaders: readonly string[]
): readonly ReadonlyMap<string, string>[] => {
  const [headers, ...rows] = dataTable.raw();
  if (
    headers?.length !== expectedHeaders.length ||
    expectedHeaders.some((header, index) => headers[index] !== header)
  ) {
    throw new Error(`Expected table headers ${expectedHeaders.join(", ")}`);
  }

  return rows.map((row) => {
    if (row.length !== expectedHeaders.length) {
      throw new Error(
        `Each table row must contain ${expectedHeaders.length} values`
      );
    }
    return new Map(
      expectedHeaders.map((header, index) => [header, row[index] ?? ""])
    );
  });
};

const shippingOptionsFrom = (
  dataTable: DataTable
): readonly ShippingOptionExpectation[] =>
  rowsWithHeaders(dataTable, ["Shipping Option", "Price", "Currency"]).map(
    (row) => ({
      currency: row.get("Currency") ?? "",
      name: row.get("Shipping Option") ?? "",
      price: row.get("Price") ?? "",
    })
  );

const expectCustomer = (auth: AuthContext, customerName: string): void => {
  if (auth.identityFor(customerName) === undefined) {
    throw new Error(
      `The scenario does not have a Customer named ${customerName}`
    );
  }
};

const SHIPPING_ADDRESS_FIELDS = [
  "Address line 1",
  "Address line 2",
  "City",
  "Postal code",
  "Region",
  "Country",
] as const;

Given(
  "Store {string} serves locale {string} in currency {string}",
  async (
    { checkoutScenario, page },
    storeKey: string,
    locale: string,
    currency: string
  ) => {
    const store = { currency, key: storeKey, locale };
    checkoutScenario.defineStore(store);
    await new CatalogDriver(page).switchStore(store);
  }
);

Given(
  "deliveries to {string} have Shipping Options:",
  async ({ checkoutScenario }, country: string, dataTable: DataTable) => {
    await checkoutScenario.expectShippingOptions(
      country,
      shippingOptionsFrom(dataTable)
    );
  }
);

Given(
  "Product {string} has an available Product Variant in Store {string} priced at {string} in currency {string} with attributes:",
  async (
    { checkoutScenario, page },
    productName: string,
    storeKey: string,
    price: string,
    currency: string,
    dataTable: DataTable
  ) => {
    const store = checkoutScenario.requireStore();
    if (store.key !== storeKey || store.currency !== currency) {
      throw new Error(
        `Product Variant Store ${storeKey}/${currency} does not match configured Store ${store.key}/${store.currency}`
      );
    }

    const product = {
      attributes: keyValueTable(dataTable, ["Attribute", "Value"]),
      currency,
      name: productName,
      price,
    };
    await new CatalogDriver(page).expectLiveProduct(product, store);
    checkoutScenario.defineProduct(product);
  }
);

When(
  "an anonymous buyer visits the PDP for Product {string}",
  async ({ checkoutScenario, page }, productName: string) => {
    const product = checkoutScenario.requireProduct();
    if (product.name !== productName) {
      throw new Error(
        `Expected the buyer to visit ${product.name}, received ${productName}`
      );
    }
    await new CatalogDriver(page).openProduct(productName);
  }
);

When(
  "Customer {string} visits the PDP for Product {string}",
  async (
    { auth, checkoutScenario, page },
    customerName: string,
    productName: string
  ) => {
    expectCustomer(auth, customerName);
    const product = checkoutScenario.requireProduct();
    if (product.name !== productName) {
      throw new Error(
        `Expected the buyer to visit ${product.name}, received ${productName}`
      );
    }
    await new CatalogDriver(page).openProduct(productName);
  }
);

When(
  "the buyer selects the Product Variant with attributes:",
  async ({ checkoutProduct, checkoutScenario }, dataTable: DataTable) => {
    const product = checkoutScenario.requireProduct();
    const attributes = keyValueTable(dataTable, ["Attribute", "Value"]);
    expectSameValues(attributes, product.attributes, "Selected attributes");
    await checkoutProduct.selectVariant(attributes);
  }
);

When(
  "the buyer adds {int} unit of the selected Product Variant to their Cart",
  async ({ checkoutProduct }, quantity: number) => {
    await checkoutProduct.addSelectedVariantToCart(quantity);
  }
);

Then(
  "the Cart is open with {int} unit of Product {string}",
  async ({ page }, quantity: number, productName: string) => {
    await new CartDriver(page).expectOpenWithProduct(quantity, productName);
  }
);

Then(
  "Product {string} is identified by {string} in the Cart",
  async ({ page }, productName: string, summary: string) => {
    await new CartDriver(page).expectProductSummary(productName, summary);
  }
);

Then(
  "the Cart subtotal is {string} in currency {string}",
  async ({ page }, amount: string, currency: string) => {
    await new CartDriver(page).expectSubtotal(amount, currency);
  }
);

When(
  "the buyer proceeds from the Cart to {string}",
  async ({ checkout }, destination: string) => {
    await checkout.proceedFromCart(destination);
  }
);

Then(
  "the {string} Cart summary contains {int} unit of Product {string}",
  async (
    { checkout },
    pageName: string,
    quantity: number,
    productName: string
  ) => {
    await checkout.expectCartSummary(pageName, quantity, productName);
  }
);

Then(
  "the {string} Cart subtotal is {string} in currency {string}",
  async ({ checkout }, pageName: string, amount: string, currency: string) => {
    await checkout.expectCartSubtotal(pageName, amount, currency);
  }
);

Then(
  "the Checkout Steps have statuses:",
  async ({ checkout }, dataTable: DataTable) => {
    await checkout.expectStepStatuses(
      keyValueTable(dataTable, ["Step", "Status"])
    );
  }
);

Then(
  "the {string} Step offers {string}",
  async ({ checkout }, stepName: string, actionName: string) => {
    await checkout.expectStepAction(stepName, actionName);
  }
);

When(
  "Customer {string} uses their Profile for {string}",
  async ({ auth, checkout }, customerName: string, stepName: string) => {
    expectCustomer(auth, customerName);
    await checkout.useCustomerProfile(stepName);
  }
);

Then(
  "{string} offers the default Shipping Address for Company {string}:",
  async (
    { checkout, checkoutScenario },
    stepName: string,
    companyName: string,
    dataTable: DataTable
  ) => {
    const fields = keyValueTable(dataTable, ["Field", "Value"]);
    expectKeys(fields, SHIPPING_ADDRESS_FIELDS);
    const shippingAddress = { companyName, fields };
    checkoutScenario.defineShippingAddress(shippingAddress);
    await checkout.expectDefaultShippingAddress(stepName, companyName, fields);
  }
);

When(
  "Customer {string} selects that Shipping Address and saves {string}",
  async (
    { auth, checkout, checkoutScenario },
    customerName: string,
    stepName: string
  ) => {
    expectCustomer(auth, customerName);
    const shippingAddress = checkoutScenario.requireShippingAddress();
    await checkout.selectShippingAddress(
      stepName,
      shippingAddress.companyName,
      shippingAddress.fields
    );
  }
);

When(
  "the buyer enters and saves Contact details:",
  async ({ checkout }, dataTable: DataTable) => {
    const contact = keyValueTable(dataTable, ["Field", "Value"]);
    expectKeys(contact, ["Email", "First name", "Last name", "Phone"]);
    await checkout.enterContact(contact);
  }
);

When(
  "the buyer enters and saves Delivery Details:",
  async ({ checkout }, dataTable: DataTable) => {
    const address = keyValueTable(dataTable, ["Field", "Value"]);
    expectKeys(address, SHIPPING_ADDRESS_FIELDS);
    await checkout.enterDeliveryDetails(address);
  }
);

Then(
  "Shipping Options presents a Delivery Plan with targets:",
  async ({ checkout }, dataTable: DataTable) => {
    const targets = rowsWithHeaders(dataTable, [
      "Delivery Group",
      "Product",
      "Quantity",
    ]).map((row) => {
      const quantity = Number(row.get("Quantity"));
      if (!Number.isSafeInteger(quantity) || quantity <= 0) {
        throw new Error(
          `Invalid Delivery Target quantity: ${String(quantity)}`
        );
      }
      return {
        deliveryGroup: row.get("Delivery Group") ?? "",
        product: row.get("Product") ?? "",
        quantity,
      };
    });
    await checkout.expectDeliveryTargets(targets);
  }
);

Then(
  "Delivery Group {string} offers Shipping Options:",
  async ({ checkout }, deliveryGroup: string, dataTable: DataTable) => {
    await checkout.expectShippingOptions(
      deliveryGroup,
      shippingOptionsFrom(dataTable)
    );
  }
);

When(
  "the buyer selects Shipping Option {string} for Delivery Group {string}",
  async ({ checkout }, shippingOption: string, deliveryGroup: string) => {
    await checkout.selectShippingOption(deliveryGroup, shippingOption);
  }
);

When("the buyer saves Shipping Options", async ({ checkout }) => {
  await checkout.saveShippingOptions();
});

Then(
  "Payment Options offers Payment Methods:",
  async ({ checkout }, dataTable: DataTable) => {
    const methods = rowsWithHeaders(dataTable, [
      "Payment Method",
      "Availability",
    ]).map((row) => ({
      availability: row.get("Availability") ?? "",
      name: row.get("Payment Method") ?? "",
    }));
    await checkout.expectPaymentMethods(methods);
  }
);

Then(
  "Net 30 shows {string} available to spend in currency {string}",
  async ({ checkout }, amount: string, currency: string) => {
    await checkout.expectNetTermsBalance(amount, currency);
  }
);

When(
  "the buyer enters valid Card details and uses the Shipping Address for Billing",
  async ({ cardPaymentEntry }) => {
    await cardPaymentEntry.enterValidDetails();
  }
);

When(
  "the buyer selects Payment Method {string} and uses the Shipping Address for Billing",
  async ({ checkout }, method: string) => {
    await checkout.selectPaymentMethod(method);
  }
);

When("the buyer saves Payment Options", async ({ checkout }) => {
  await checkout.savePaymentOptions();
});

Then(
  "Review Order shows Payment Method {string} with planned amount {string} in currency {string}",
  async ({ checkout }, method: string, amount: string, currency: string) => {
    await checkout.expectReviewPayment(method, amount, currency);
  }
);

Then(
  "the Card Payment has not been authorized",
  async ({ checkoutScenario }) => {
    await checkoutScenario.expectCardNotAuthorized();
  }
);

Then(
  "the buyer cannot select Payment Method {string}",
  async ({ checkout }, method: string) => {
    await checkout.expectPaymentMethodCannotBeSelected(method);
  }
);

When(
  "the buyer edits the {string} step",
  async ({ checkout }, step: string) => {
    await checkout.editStep(step);
  }
);

Then("no selected Shipping Option is shown", async ({ checkout }) => {
  await checkout.expectNoSelectedShippingOption();
});

Then(
  "Delivery Group {string} has selected Shipping Option {string} priced at {string} in currency {string}",
  async (
    { checkout },
    deliveryGroup: string,
    shippingOption: string,
    price: string,
    currency: string
  ) => {
    await checkout.expectSelectedShippingOption(
      deliveryGroup,
      shippingOption,
      price,
      currency
    );
  }
);
