import { graphql } from "@repo/commerce-commercetools/graphql";

export const channelsQuery = graphql(`
  query AdministrationChannels {
    channels(limit: 5) {
      count
      results {
        id
        key
        roles
      }
    }
  }
`);
