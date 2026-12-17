export const orderWorkflow = [
  "# Order workflow notifications",
  "COMMERCE_ORDER_ACCESS_SECRET=",
  "NEXT_PUBLIC_WEB_URL=",
] as const;

export const webhook = [
  "# commercetools event receiver",
  "COMMERCETOOLS_PROJECT_KEY=",
  "COMMERCETOOLS_WEBHOOK_SECRET=",
] as const;

export const cacheInvalidation = [
  "# Storefront catalog cache invalidation",
  "REVALIDATION_SECRET=",
  "# Optional when the API can reach the web application over WEB_INTERNAL_URL.",
  "REVALIDATION_ENDPOINT=",
] as const;

export const commerce = [
  "# commercetools project credentials",
  "COMMERCETOOLS_PROJECT_KEY=",
  "COMMERCETOOLS_CLIENT_ID=",
  "COMMERCETOOLS_CLIENT_SECRET=",
  "COMMERCETOOLS_SCOPE=",
  "COMMERCETOOLS_REGION=",
] as const;

export const merchantCenter = [
  "# Merchant Center review",
  "MERCHANT_CENTER_CLOUD=gcp-us",
  "MERCHANT_CENTER_ENTRY_POINT=admin",
  "NEXT_PUBLIC_API_URL=",
] as const;
