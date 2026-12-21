import { Option, Schema } from "effect";

const TRANSIENT_TRANSPORT_CODES = new Set([
  "EAI_AGAIN",
  "ECONNREFUSED",
  "ENETUNREACH",
  "UND_ERR_CONNECT_TIMEOUT",
  "ECONNABORTED",
  "ECONNRESET",
  "ETIMEDOUT",
  "UND_ERR_BODY_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_SOCKET",
]);
const DEFAULT_CAUSE_DEPTH = 2;
const NO_CAUSE_DEPTH_REMAINING = 0;
const NEXT_CAUSE_DEPTH = 1;

const decodeCodedError = Schema.decodeUnknownOption(
  Schema.Struct({ code: Schema.String })
);
const decodeCausedError = Schema.decodeUnknownOption(
  Schema.Struct({ cause: Schema.Unknown })
);

const hasErrorCode = (
  cause: unknown,
  codes: ReadonlySet<string>,
  remainingCauseDepth: number
): boolean => {
  const coded = decodeCodedError(cause);
  if (Option.isSome(coded) && codes.has(coded.value.code)) {
    return true;
  }

  const caused = decodeCausedError(cause);
  return Option.isNone(caused) ||
    remainingCauseDepth === NO_CAUSE_DEPTH_REMAINING
    ? false
    : hasErrorCode(
        caused.value.cause,
        codes,
        remainingCauseDepth - NEXT_CAUSE_DEPTH
      );
};

/**
 * Detects positive, code-level evidence of a transient transport failure.
 * Error classes such as `TypeError` are deliberately insufficient because
 * application bugs and invalid configuration can throw the same class.
 */
export const hasTransientTransportCode = (
  cause: unknown,
  additionalCodes: readonly string[] = [],
  remainingCauseDepth = DEFAULT_CAUSE_DEPTH
) =>
  hasErrorCode(
    cause,
    new Set([...TRANSIENT_TRANSPORT_CODES, ...additionalCodes]),
    remainingCauseDepth
  );
