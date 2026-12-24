import { initGraphQLTada } from "gql.tada";

import type { introspection } from "../gql/mc-env";

export const merchantCenterGraphql = initGraphQLTada<{
  introspection: introspection;
}>();

export const applicationContextQuery = merchantCenterGraphql(`
  query AdministrationContext($projectKey: String!) {
    user: me { id firstName lastName language projects { results { key name } } }
    project(key: $projectKey) { key name allAppliedPermissions { name value } }
  }
`);
