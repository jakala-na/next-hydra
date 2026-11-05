import type { SessionClaimDefinition } from "./session-claims-provisioning";
/*{% echo imports %}*/

export const storefrontSessionClaims: readonly SessionClaimDefinition[] = [
  ...[{/*{{ slots.definitions }}*/}].flat(),
];
