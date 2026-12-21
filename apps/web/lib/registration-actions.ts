"use server";

import { ActionMiddleware } from "@repo/actions";
import type {
  RegistrationFormResult,
  RegistrationFormTranslator,
  RegistrationFormValues,
} from "@repo/company-registration";
import {
  RegistrationFormInputSchema,
  RegistrationFormSuccess,
} from "@repo/company-registration";
import { RegistrationSubmissionPublicError } from "@repo/company-registration/public-errors";
import { getTranslations } from "@repo/i18n";
import { redirect } from "@repo/i18n/navigation";
import { Effect, Redacted } from "effect";

import type { RegistrationActionContext } from "./registration-procedures";
import {
  submitRegistrationProgram,
  toRegistrationInputIssues,
} from "./registration-procedures";
import { registrationClientLayer } from "./registration-rest-client";
import { SessionActions } from "./session-actions";
import type { WebSessionActionContext } from "./session-actions";

const AWAITING_APPROVAL_HREF = "/register/awaiting-approval";

const registrationTranslations = ActionMiddleware.context<
  WebSessionActionContext,
  { readonly t: RegistrationFormTranslator }
>(({ locale }) =>
  Effect.promise(async () => {
    const translate = await getTranslations({
      locale,
      namespace: "web.registration.form",
    });

    return {
      t: (key) => translate(key),
    };
  })
);

// oxlint-disable-next-line react-hooks/rules-of-hooks -- ActionClient.use composes action middleware; it is not a React Hook.
const RegistrationActions = SessionActions.use(
  registrationTranslations
).provide((context: RegistrationActionContext & WebSessionActionContext) =>
  registrationClientLayer(
    context.session.accessToken === undefined
      ? undefined
      : Redacted.value(context.session.accessToken)
  )
);

const submitRegistrationProcedure = RegistrationActions.procedure(
  "RegistrationForm.submit"
)
  .input(RegistrationFormInputSchema)
  .output(RegistrationFormSuccess)
  .error(RegistrationSubmissionPublicError)
  // oxlint-disable-next-line promise/prefer-await-to-callbacks -- This is an Effect action input mapper, not Promise control flow.
  .mapInputIssues((error, { t }) => toRegistrationInputIssues(error, t))
  .handle((decoded, { locale }) =>
    submitRegistrationProgram(decoded, locale).pipe(
      // oxlint-disable-next-line promise/prefer-await-to-callbacks -- This is an Effect combinator, not Promise control flow.
      Effect.tapDefect((defect) =>
        Effect.logError("Registration submission defect", defect).pipe(
          Effect.withLogSpan("registration.form.submit.failure")
        )
      ),
      Effect.annotateSpans({
        "registration.operation": "form.submit",
      }),
      Effect.annotateLogs({
        operation: "registration.form.submit",
        service: "web",
      })
    )
  );

const submitRegistrationAction = submitRegistrationProcedure.toAction({
  onSuccess: (_registration, { locale }) =>
    redirect({ href: AWAITING_APPROVAL_HREF, locale }),
});

export const submitRegistration = async (
  input: RegistrationFormValues
): Promise<RegistrationFormResult> => await submitRegistrationAction(input);
