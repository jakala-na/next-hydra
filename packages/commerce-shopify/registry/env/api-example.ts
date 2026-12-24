export const shopifyAdmin = [
  "# Shopify Admin API",
  "SHOPIFY_STORE_DOMAIN=",
  "# Use an Admin API access token or a client ID and secret.",
  "SHOPIFY_ADMIN_ACCESS_TOKEN=",
  "SHOPIFY_ADMIN_CLIENT_ID=",
  "SHOPIFY_ADMIN_CLIENT_SECRET=",
] as const;

export const storefront = [
  "# Shopify Storefront and Customer Account APIs",
  "SHOPIFY_STOREFRONT_PRIVATE_TOKEN=",
  "SHOPIFY_CUSTOMER_ACCOUNT_CLIENT_ID=",
  "SHOPIFY_CUSTOMER_SESSION_SECRET=",
  "SHOPIFY_SHOP_ID=",
  "# HTTPS origin of the website, for example https://shop.example.com",
  "SHOPIFY_STOREFRONT_ORIGIN=",
] as const;
