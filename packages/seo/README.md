# @repo/seo

What a site needs to appear correctly in search engines. It knows nothing about the CMS or the commerce provider.

| File | What it does |
| --- | --- |
| `site-url.ts` | Public URLs |
| `alternates.ts` | A page's canonical link and the links to its translations |
| `robots.ts` | `/robots.txt`, and the `noindex` rules for drafts and private pages |
| `sitemap.ts` | The sitemap, from the pages each installed package lists |
| `json-ld.tsx` | A component for structured data, which product pages use |

## Public address

Links use `NEXT_PUBLIC_WEB_URL`, so set it to the site's public domain in production.

## Pages from the CMS

Each CMS package exports the same two functions:

- `getPageMetadata` from `@repo/cms/lib/page-metadata` returns a page's tags. `apps/web` calls it from the catch-all route.
- `getSitemapPages` from `@repo/cms/lib/sitemap` lists every published page in each language it is written in. Translations of a page share an `id`, so their paths can differ.

Both use the CMS's own paths. This package adds the language prefix and the public address, and shows the homepage at `/`.

A page that has no translation is shown in the fallback language. Its canonical link then points to the language it is written in, and no language link claims the missing translation exists.

## Add pages to the sitemap

Write a function that returns `SitemapPage[]` and add it to `pageLists` in `apps/web/app/[locale]/sitemap.ts`. Commerce does this for products and categories.

## Add structured data

```tsx
import { JsonLd } from "@repo/seo/json-ld";
import type { Organization, WithContext } from "@repo/seo/json-ld";

const organization: WithContext<Organization> = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "Example",
};

<JsonLd code={organization} />;
```
