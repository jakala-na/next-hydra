import type { HomeIcon } from "@commercetools-uikit/icons";

import type { ApplicationConfiguration } from "./config";
import { impersonationFeature } from "./impersonation-feature";
import { registrationFeature } from "./registration-feature";

interface MerchantCenterFeature {
  readonly navigation: readonly {
    readonly screen: string;
    readonly label: string;
    readonly icon: typeof HomeIcon;
  }[];
  readonly additionalOAuthScopes: NonNullable<
    ApplicationConfiguration["additionalOAuthScopes"]
  >;
}

export const features: readonly MerchantCenterFeature[] = [
  impersonationFeature,
  registrationFeature,
];
