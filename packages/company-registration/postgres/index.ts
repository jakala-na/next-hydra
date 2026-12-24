import { Database } from "@repo/db";
import { Layer } from "effect";

import { invitationsPostgresLayer } from "./invitations";
import { registrationsPostgresLayer } from "./registrations";

export { invitationsPostgresLayer } from "./invitations";
export { registrationsPostgresLayer } from "./registrations";

/** Provider-neutral persistence selected independently from commerce and auth. */
export const registrationPersistenceLayer = Layer.merge(
  registrationsPostgresLayer,
  invitationsPostgresLayer
).pipe(Layer.provide(Database.layer));
export const companyInvitationsLayer = invitationsPostgresLayer.pipe(
  Layer.provide(Database.layer)
);
