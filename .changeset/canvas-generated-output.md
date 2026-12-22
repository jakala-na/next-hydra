---
"create-next-hydra": patch
---

Exclude generated Canvas files from composition and Turbo source inputs. New projects also ignore `.canvas/` and `next-env.d.ts` in Git.

Use T3 Env with explicitly named inputs so Next.js can reuse cached reads across deployments with shared storage. Allow patched dependencies to use an exact version from the default pnpm catalog.

Upgrade the Drupal Canvas editor, Translate, Headless SDKs and Next.js together. Include pattern previews, per-article slots, translation forks and shared CMS metadata and sitemap support. Existing Drupal installations should follow the Drupal upgrade notes before deploying the new frontend.

Use automatic persisted queries for published Drupal reads. The base recipe grants anonymous users access to persisted queries. Existing sites can enable APQ through the Drupal upgrade instructions. Shared HTTP caching is optional.

Use authenticated persisted GETs for published Contentful queries and private POSTs for Live Preview. Share reads between metadata and rendering, and allow independent invalidation of pages, linked entries, assets, menus, announcements and the sitemap.

Include a project-owned Contentstack Admin app and a Contentful webhook CLI. Contentstack verifies the regional signature. Contentful uses one signing key per space, checks request timestamps and suppresses duplicate signatures on each running instance. Both providers can invalidate linked pages directly on publication. The shared CMS profile defaults to 15-minute revalidation. After verifying webhook delivery, projects can choose a 24-hour fallback per frontend with `CMS_CACHE_MODE=webhook`. Drupal’s shorter cache limits still apply.
