import { CommerceBusinessUnitId } from "@repo/commerce-core/domain/commerce-account";
import { CommerceCompanyMemberships } from "@repo/commerce-core/services/commerce-company-memberships";
import { Effect, Layer, Redacted } from "effect";

import { ShopifyCompanyAdmin } from "../../company/admin";
import { companyMembershipsLayer } from "../../company/memberships";
import { findCustomer } from "../../company/resources";

export const removeTestBuyerMemberships = async (email: string) => {
  await Effect.runPromise(
    Effect.gen(function* () {
      const customer = yield* findCustomer(email);
      if (!customer) {
        return;
      }

      const locations = new Set(
        customer.companyContactProfiles.flatMap(({ roleAssignments }) =>
          roleAssignments.nodes.map(({ companyLocation }) => companyLocation.id)
        )
      );
      const memberships = yield* CommerceCompanyMemberships;
      yield* Effect.forEach(locations, (location) =>
        Effect.gen(function* () {
          const businessUnitId = CommerceBusinessUnitId.make(location);
          const roster = yield* memberships.getRoster(businessUnitId);
          const member = roster.members.find(
            ({ customerId, email: memberEmail }) =>
              customerId === customer.id &&
              Redacted.value(memberEmail) === email
          );
          if (member) {
            yield* memberships.removeMember({
              businessUnitId,
              customerId: member.customerId,
              expectedRevision: roster.revision,
            });
          }
        })
      );
    }).pipe(
      Effect.provide(
        Layer.merge(ShopifyCompanyAdmin.layer, companyMembershipsLayer)
      )
    )
  );
};
