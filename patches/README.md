# Dependency patches

## NEMO 3.0.1

`@zanreal__nemo@3.0.1.patch` extends the terminal-response cookie handling from [upstream #184](https://github.com/zanreal-labs/nemo/issues/184) to explicit response headers. Each chain records those headers alongside NEMO's existing request carrier; request forwarding and header visibility to later middleware remain unchanged.

Rewrites, redirects, and other terminal middleware responses retain earlier response headers. Later explicit response values win, including for `Vary`, and upstream cookie handling is retained. Request overrides and `x-middleware-*` controls are excluded from the added response-header collection. Normal completion and custom error-handler behavior are unchanged.

The published entry point is minified. The patch adds a readable internal helper and connects it to `executeMiddlewareChain`; it adds no public API. The web app's `lib/proxy-chain.test.ts` covers the patch with the actual next-intl middleware. Remove the patch when an upstream release passes those regression tests without it.

## T3 Env

Import `createEnv` from `@t3-oss/env-nextjs` and list each input by name in `runtimeEnv`. The web baseline patches both T3 Env packages at 0.13.10. The Next.js wrapper requires named inputs and the core library throws if no runtime environment is supplied. Neither reads the entire process environment as a fallback.

Next.js needs to identify the environment variables a cached function reads to reuse its result across builds. Reuse also requires a cache that survives deployment. Keep the catalog version and both patch selectors in sync until upstream supports this behavior.

## Canvas Headless

Drupal compositions select a matching set of SDK patches. Remove each patch when the corresponding upstream release supports the behavior and its regression checks pass.

- Headless 0.13.1 accepts the provider's fetch implementation for metadata assertion redemption and supports draft pattern selection and saved pattern previews. Keep the draft protocol aligned with the PHP patterns patch.
- Headless Next 0.10.1 resolves the generated Turbopack registry relative to the web application while scanning components from the provider root.
- Headless React 0.7.1 provides a server entry point for the component registry. Its client providers receive context and rendered children only.
- Workbench 0.12.0 supports component discovery and mock selection. Nested entity keys keep their original Drupal spelling for JSON render.

## Payload Sharp transformer 4.0.0-beta.15

With `fit: "cover"` and `withoutEnlargement: true`, the transformer skips its focal point calculation when a source dimension is smaller than the requested size. The patch fits the target rectangle inside the oriented source before selecting the resize path. It accounts for EXIF orientation once. Remove the patch when the upstream transformer passes the small portrait and focal point test in the Payload provider.
