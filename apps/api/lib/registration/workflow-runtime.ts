import {
  resumeRegistrationInvitationForInvitation as resumeRegistrationInvitationForInvitationProgram,
  resumeRegistrationInvitationForRegistration as resumeRegistrationInvitationForRegistrationProgram,
} from "@repo/company-registration";
import type {
  InvitationId,
  RegistrationId,
} from "@repo/company-registration/domain/identity";
import type { RegistrationInvitationEvent } from "@repo/company-registration/services/registration-workflow";
import { Layer, ManagedRuntime } from "effect";
import { start } from "workflow/api";
import { HookConflictError } from "workflow/errors";

import {
  registerCompanyWorkflow,
  registrationApprovalToken,
  resumeRegistrationApprovalHook,
  resumeRegistrationInvitationHook,
} from "@/workflows/register-company";

import { registrationRepositoryLayer } from "./repository-runtime";
import { isRegistrationWorkflowHookPayloadValidationError } from "./workflow-hook-validation";
import { registrationWorkflowLayerFrom } from "./workflow-runtime-api";

export type { RegistrationWorkflowAdapters } from "./workflow-runtime-api";
export { registrationWorkflowLayerFrom } from "./workflow-runtime-api";

export const registrationWorkflowLayer = registrationWorkflowLayerFrom({
  isHookPayloadValidationError:
    isRegistrationWorkflowHookPayloadValidationError,
  resumeApproval: resumeRegistrationApprovalHook,
  resumeInvitation: resumeRegistrationInvitationHook,
  start: async (registrationId) => {
    try {
      return await start(registerCompanyWorkflow, [{ registrationId }], {
        experimental_hook: { token: registrationApprovalToken(registrationId) },
      });
    } catch (error) {
      if (HookConflictError.is(error) && error.conflictingRunId !== undefined) {
        return { runId: error.conflictingRunId };
      }
      throw error;
    }
  },
});

export const registrationInvitationLayer = Layer.mergeAll(
  registrationWorkflowLayer,
  registrationRepositoryLayer
);

const registrationInvitationRuntime = ManagedRuntime.make(
  registrationInvitationLayer
);

export const resumeRegistrationInvitation = async (input: {
  readonly event: RegistrationInvitationEvent;
  readonly invitationId: InvitationId;
}): Promise<void> => {
  await registrationInvitationRuntime.runPromise(
    resumeRegistrationInvitationForInvitationProgram(input)
  );
};

export const resumeRegistrationInvitationForRegistration = async (input: {
  readonly event: RegistrationInvitationEvent;
  readonly registrationId: RegistrationId;
}): Promise<void> => {
  await registrationInvitationRuntime.runPromise(
    resumeRegistrationInvitationForRegistrationProgram(input)
  );
};
