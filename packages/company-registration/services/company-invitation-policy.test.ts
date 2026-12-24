import {
  PermissionAdapter,
  PermissionCheckFailure,
} from "@repo/auth-contract/permissions";
import type { PermissionContext } from "@repo/auth-contract/permissions";
import type { CompanyPermission } from "@repo/commerce-b2b/permissions";
import { Effect, Layer, Redacted } from "effect";
import { describe, expect, it } from "vitest";

import { CompanyActor } from "../domain/actors";
import { AuthUserId, CommerceBusinessUnitId, Email } from "../domain/identity";
import { CompanyInvitationPolicy } from "./company-invitation-policy";

const makeActor = (
  overrides: Partial<
    Pick<CompanyActor, "authUserId" | "businessUnitId" | "roles">
  > = {}
) =>
  new CompanyActor({
    actorType: "company",
    authUserId: AuthUserId.make("buyer-1"),
    businessUnitId: CommerceBusinessUnitId.make("company-1"),
    email: Redacted.make(Email.make("buyer@example.com"), { label: "email" }),
    roles: ["buyer"],
    ...overrides,
  });
const actor = makeActor();
const invite = (current = actor) =>
  CompanyInvitationPolicy.pipe(
    Effect.flatMap((policy) =>
      policy.authorizeIssueInvite({
        actor: current,
        inviteeEmail: Redacted.make(Email.make("colleague@example.com"), {
          label: "email",
        }),
        roles: ["buyer"],
      })
    )
  );
const manage = CompanyInvitationPolicy.pipe(
  Effect.flatMap((policy) =>
    policy.authorizeManageCompany({
      actor,
      businessUnitId: actor.businessUnitId,
    })
  )
);
const layer = (
  granted: readonly CompanyPermission[],
  checks: PermissionContext[] = []
) =>
  CompanyInvitationPolicy.layer.pipe(
    Layer.provide(
      Layer.succeed(PermissionAdapter, {
        has: (context, permission) =>
          Effect.sync(() => {
            checks.push(context);
            return (
              context.authUserId === actor.authUserId &&
              context.scope.type === "business-unit" &&
              context.scope.id === actor.businessUnitId &&
              granted.some((value) => value === permission)
            );
          }),
      })
    )
  );

describe(CompanyInvitationPolicy, () => {
  it("authorizes a buyer by permission and binds the verified company actor", async () => {
    const checks: PermissionContext[] = [];
    await Effect.runPromise(
      invite().pipe(Effect.provide(layer(["company.members.invite"], checks)))
    );
    expect(checks).toEqual([
      {
        authUserId: actor.authUserId,
        scope: { id: actor.businessUnitId, type: "business-unit" },
      },
    ]);
  });

  it("does not grant an administrator authority from their role name", async () => {
    const admin = makeActor({ roles: ["admin", "buyer"] });
    const error = await Effect.runPromise(
      invite(admin).pipe(Effect.flip, Effect.provide(layer([])))
    );
    expect(error._tag).toBe("InvitationPolicyError");
  });

  it.each([
    makeActor({ authUserId: AuthUserId.make("buyer-2") }),
    makeActor({
      businessUnitId: CommerceBusinessUnitId.make("company-2"),
    }),
  ])("does not reuse another buyer or company's grant", async (other) => {
    const error = await Effect.runPromise(
      invite(other).pipe(
        Effect.flip,
        Effect.provide(layer(["company.members.invite"]))
      )
    );
    expect(error._tag).toBe("InvitationPolicyError");
  });

  it("keeps inviting and managing invitations as separate permissions", async () => {
    const management = layer(["company.invitations.manage"]);
    await Effect.runPromise(manage.pipe(Effect.provide(management)));
    const cannotInvite = await Effect.runPromise(
      invite().pipe(Effect.flip, Effect.provide(management))
    );
    const cannotManage = await Effect.runPromise(
      manage.pipe(
        Effect.flip,
        Effect.provide(layer(["company.members.invite"]))
      )
    );
    expect(cannotInvite._tag).toBe("InvitationPolicyError");
    expect(cannotManage._tag).toBe("InvitationPolicyError");
  });

  it("propagates unavailable permission checks without granting access", async () => {
    const failure = new PermissionCheckFailure({
      message: "Session unavailable",
      reason: "unavailable",
    });
    const error = await Effect.runPromise(
      invite().pipe(
        Effect.flip,
        Effect.provide(
          CompanyInvitationPolicy.layer.pipe(
            Layer.provide(
              Layer.succeed(PermissionAdapter, {
                has: () => Effect.fail(failure),
              })
            )
          )
        )
      )
    );
    expect(error).toBe(failure);
  });
});
