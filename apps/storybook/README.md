# Storybook

Storybook documents the `@repo/design-system` components. Stories live in `stories/` and import components through the `@repo` alias configured in `.storybook/main.ts`.

## Development

```bash
pnpm --filter storybook dev
```

Open [https://storybook.next-hydra.localhost](https://storybook.next-hydra.localhost). Portless assigns the port; outside Portless, `pnpm --filter storybook dev:app` serves Storybook on `PORT` or 6006.

## Build

```bash
pnpm --filter storybook build
```

The static site is written to `storybook-static/`. `vercel.json` skips Vercel builds for commits whose message contains `[skip ci]`.
