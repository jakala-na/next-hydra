import { createSelectionResolver } from "../../../../packages/create-next-hydra/src/selection.ts";
import catalog from "../../.generated/stack.json" with { type: "json" };
import { createStackBuilder } from "./stack-builder.ts";

const resolve = createSelectionResolver({
  homepage: catalog.homepage,
  items: catalog.items.map(({ name, nextHydra, registryDependencies }) => ({
    meta: { nextHydra },
    name,
    registryDependencies,
    type: "registry:item",
  })),
  name: catalog.name,
});

export const slots = {
  auth: { label: "Auth", options: ["clerk", "workos", "none"] },
  cms: {
    label: "CMS",
    options: ["drupal", "contentstack", "contentful", "payload"],
  },
  commerce: {
    label: "Commerce",
    options: ["shopify", "commercetools", "none"],
  },
  search: { label: "Search", options: ["algolia", "none"] },
} as const;

const site = {
  cms: "drupal",
  commerce: "none",
  auth: "clerk",
  search: "algolia",
} as const;

// Marketing labels and the order in which we offer the choices.
const cards = [
  {
    hint: "Separate content by hostname or path.",
    id: "payload-brands",
    label: "Payload Brands",
  },
  {
    hint: "Save products for later.",
    id: "commerce-shopping-lists",
    label: "Shopping lists",
  },
  {
    hint: "Import sample products and customers.",
    id: "commerce-data",
    label: "Demo catalog",
  },
  {
    hint: "Handle new orders and send emails.",
    id: "commerce-order-workflow",
    label: "Order workflows",
  },
  {
    hint: "Let support staff sign in as a customer.",
    id: "customer-impersonation",
    label: "Impersonation",
  },
  {
    hint: "Give staff a home for internal tools.",
    id: "admin-app",
    label: "Admin app",
  },
  {
    hint: "Record packed items and tracking numbers.",
    id: "commerce-fulfillment-admin",
    label: "Fulfillment in Admin",
  },
  {
    hint: "Give mobile apps access to products, carts and orders.",
    id: "commerce-storefront-api",
    label: "Storefront API",
  },
  {
    hint: "Read orders and record shipments over HTTP.",
    id: "commerce-fulfillment-api",
    label: "Fulfillment API",
  },
  {
    hint: "Relay events through commercetools Connect.",
    id: "commercetools-connect-proxy",
    label: "Connect events",
  },
  {
    hint: "Refresh cached pages when products change.",
    id: "commercetools-catalog-events",
    label: "Catalog updates",
  },
  {
    hint: "Develop components in isolation.",
    id: "storybook",
    label: "Storybook",
  },
  {
    hint: "Preview emails before sending.",
    id: "email-preview",
    label: "Email preview",
  },
];

export { layers, projects, stackUrl } from "./stack-builder.ts";
export type { Slot } from "./stack-builder.ts";

export const {
  addOnChoices,
  configure,
  createCommand,
  readConfiguration,
  resolveStack,
  supportsSearch,
} = createStackBuilder({
  slots,
  cards,
  items: catalog.items,
  resolve({ project, providers, addOns }) {
    return resolve({
      providers,
      addOns,
      recipes: {
        "administration.host": ["admin"],
        "commerce.purchasing": [project],
      },
    });
  },
  normalizeAddOn(id) {
    return id === "commerce-api" || id === "commerce-commercetools-checkout-api"
      ? "commerce-storefront-api"
      : id.replace(/^commerce-commercetools-/u, "commercetools-");
  },
  defaults: {
    site,
    b2c: { ...site, commerce: "shopify" },
    b2b: { ...site, commerce: "commercetools", auth: "workos" },
  },
});

export type Configuration = ReturnType<typeof readConfiguration>;
