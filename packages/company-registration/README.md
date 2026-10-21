# @repo/company-registration

Company access requests, approval/rejection, invitation lifecycle and company onboarding. This package was previously named `@repo/registration`; the narrower name makes its company-specific workflow explicit. Personal registration belongs to `@repo/commerce-b2c`.

The package owns company registration fields, validation, form UI, review and provisioning programs. Its `registration` entry point supplies `CompanyRegistrationPage` and the form/schema types used by an application. Authentication and commerce implementations remain application-selected Layers.

The `commerce-registration-company-web` recipe installs the company route, approval receipt and application action/HTTP wiring. Its route is rendered from the Commerce Core-owned shared registration template, binding the package page directly to the existing application submit action. The `commerce-registration-blended-web` recipe combines company and personal registration and supplies links between them. Templates contain route wiring; they do not define required fields or approval policy.

Public `/register`, `/register/awaiting-approval` and `/registrations` locations and registration payloads retain their existing behavior.

```sh
pnpm --filter @repo/company-registration test
pnpm --filter @repo/company-registration typecheck
```
