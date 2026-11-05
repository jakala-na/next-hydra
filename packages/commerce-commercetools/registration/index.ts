import { Invitations } from "@repo/company-registration/services/company-invitations";
import { Config, Effect, Layer } from "effect";

import {
  DEFAULT_COMPANY_MEMBER_INVITATION_CONTAINER,
  DEFAULT_REGISTRATION_CONTAINER,
  versionedKeyValueStoreLayer,
} from "../versioned-store";
import { registrationsLayer } from "./registrations";

export { withCompanyMemberIdentityProjection } from "../company/identity-projection";
export { registrationsLayer, registrationsLayerFrom } from "./registrations";

export const companyInvitationsLayer = Layer.unwrap(
  Config.String("COMPANY_MEMBER_INVITATION_CONTAINER").pipe(
    Config.withDefault(DEFAULT_COMPANY_MEMBER_INVITATION_CONTAINER),
    Effect.map((container) =>
      Invitations.layerStorage.pipe(
        Layer.provide(versionedKeyValueStoreLayer({ container }))
      )
    )
  )
);
export const registrationPersistenceLayer = Layer.unwrap(
  Config.String("REGISTRATION_CONTAINER").pipe(
    Config.withDefault(DEFAULT_REGISTRATION_CONTAINER),
    Effect.map((container) =>
      Layer.merge(registrationsLayer({ container }), companyInvitationsLayer)
    )
  )
);
