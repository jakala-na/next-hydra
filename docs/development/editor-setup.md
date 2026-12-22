# TypeScript and GraphQL editor setup

Open the repository root in your editor so it picks up the checked-in settings. With Node.js 24, run these commands from the root.

```sh
pnpm install
pnpm exec tsc --version
```

The version should match the [workspace catalog](../../pnpm-workspace.yaml). After the Effect patch, the compiler reports `7.1.2+effect-tsgo.0.79.0`. If you installed with `--ignore-scripts`, run `pnpm exec effect-tsgo patch --typescript --oxlint` and restart the language server.

## Zed

[Zed's project settings](../../.zed/settings.json) start `./node_modules/.bin/graphqlsp --stdio --no-persist` for TypeScript and JavaScript files. GraphQLSP launches the workspace TypeScript server. After installing dependencies, restart the language server if Zed was already open. Keep a single TypeScript server active to avoid duplicate diagnostics.

## Cursor and VS Code

1. Install [TypeScript Native Preview](https://marketplace.visualstudio.com/items?itemName=TypeScriptTeam.native-preview) and [GraphQLSP](https://marketplace.visualstudio.com/items?itemName=0no-co.vscode-graphqlsp) from the [workspace recommendations](../../.vscode/extensions.json). If your editor doesn't list an extension, use a compatible VSIX from its publisher.
2. Select the workspace TypeScript version when prompted. The [project settings](../../.vscode/settings.json) enable native TypeScript and point `js/ts.tsdk.path` at `./node_modules/typescript`.
3. Reload the editor window. The GraphQLSP extension connects to the native TypeScript server directly. Leave the Zed proxy command out of this setup.

## Check both kinds of completion

- **TypeScript inference.** In [article.tsx](../../packages/cms-drupal/components/pages/article.tsx), hover over `article.title` inside `toArticleTeaser`. It should be a `string`. Completion after `article.` should include the fields selected by the teaser fragment.
- **GraphQL editing.** In [article-page-fragment.ts](../../packages/cms-drupal/components/pages/article-page-fragment.ts), use Go to Definition on `...DrupalArticleTeaser`. It should open [article-teaser-fragment.ts](../../packages/cms-drupal/components/pages/article-teaser-fragment.ts). Hover over `title` in that document to see `NodeArticle.title: String!`.

If TypeScript inference works but GraphQL navigation does not, check that GraphQLSP is running and the file belongs to a project with a `gql.tada/ts-plugin` entry. GraphQLSP reads the schema paths from that entry. TypeScript 7 does not load the plugin itself. See the [Drupal configuration](../../packages/cms-drupal/tsconfig.json) for a local schema and the [Shopify configuration](../../packages/commerce-shopify/tsconfig.json) for Hydrogen's Storefront and Customer Account schemas.

## Check the Drupal example from the command line

The root `pnpm typecheck` checks the composition CLI. Drupal needs the generated component registry and queries in a [named workspace](../../workspaces/README.md). From the repository root, run the following after editing the source.

```sh
pnpm --filter create-next-hydra compose cms-drupal
pnpm --filter create-next-hydra compose cms-drupal --check
pnpm --dir workspaces/cms-drupal typecheck
```

The workspace typecheck runs both TypeScript and `gql.tada check --fail-on-warn` for Drupal. To inspect the generated types in your editor, open the corresponding files under `workspaces/cms-drupal/packages/cms-drupal/`. Make edits in the source package and compose again to refresh that copy.
