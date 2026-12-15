/** Shopify publishes either the regional locale or its base language. */
export const shopifyLocale = (locale: string, available: readonly string[]) => {
  if (available.includes(locale)) {
    return locale;
  }
  const [language] = locale.split("-");
  if (language !== undefined && available.includes(language)) {
    return language;
  }
  throw new Error(
    `Enable and publish the Shopify locale for ${locale} before importing translations`
  );
};
