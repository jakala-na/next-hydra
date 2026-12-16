/*{% echo imports %}*/
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

import { test as base } from "@repo/e2e-testing";
import { createJiti } from "jiti";

import type * as Cleanup from "../../packages/commerce-shopify/e2e/@shopify-company/cleanup";
import { CompanyMemberInvitationsDriver } from "../../packages/company-registration/e2e/drivers/company-member-invitations.driver";
// oxlint-disable-next-line import/no-empty-named-blocks, unicorn/require-module-specifiers -- Adds these fixtures to the step types.
import type {} from "../../packages/company-registration/e2e/fixtures";
const shopifyRequire = createRequire(
  new URL("../../packages/commerce-shopify/package.json", import.meta.url)
);

export const test = base.extend({
  companyMemberInvitations: async ({ auth, page }, provide) => {
    const emails = new Set<string>();
    try {
      await provide(
        new CompanyMemberInvitationsDriver(page, (email) => {
          auth.trackPendingInvitation(email);
          emails.add(email);
        })
      );
    } finally {
      if (emails.size > 0) {
        const serverOnly = shopifyRequire.resolve("server-only");
        const loader = createJiti(import.meta.url, {
          alias: {
            "server-only": fileURLToPath(
              new URL("empty.js", pathToFileURL(serverOnly))
            ),
          },
        });
        const { removeTestBuyerMemberships } = await loader.import<
          typeof Cleanup
        >("../../packages/commerce-shopify/e2e/@shopify-company/cleanup");
        const results = await Promise.allSettled(
          [...emails].map(removeTestBuyerMemberships)
        );
        const failures = results.flatMap((result) =>
          result.status === "rejected" ? [result.reason] : []
        );
        if (failures.length > 0) {
          throw new AggregateError(
            failures,
            "Failed to remove Shopify test memberships"
          );
        }
      }
    }
  },
});
