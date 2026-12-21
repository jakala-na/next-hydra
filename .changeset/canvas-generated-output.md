---
"create-next-hydra": patch
---

Exclude generated Canvas files from composition and Turbo source inputs. New projects also ignore `.canvas/` and `next-env.d.ts` in Git.

Upgrade the Drupal Canvas editor, Translate, Headless SDKs and Next.js together. Include pattern previews, per-article slots, translation forks and shared CMS metadata and sitemap support. Existing Drupal installations should follow the Drupal upgrade notes before deploying the new frontend.

Use automatic persisted queries for published Drupal reads. The base recipe grants anonymous users access to persisted queries. Existing sites can enable APQ through the Drupal upgrade instructions. Shared HTTP caching is optional.

Use authenticated persisted GETs for published Contentful queries and private POSTs for Live Preview. Share reads between metadata and rendering, and allow independent invalidation of pages, linked entries, assets, menus, announcements and the sitemap.
