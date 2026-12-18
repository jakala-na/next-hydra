import {
  ErrorIssue,
  InputInvalid,
  makeInputInvalid,
  makeSchemaErrorIssues,
} from "@repo/errors";
import { toError } from "@repo/errors/boundary";
import { Effect, Result, Schema } from "effect";
import type { Layer, ManagedRuntime } from "effect";

type ActionInputSchema = Schema.Codec<unknown, unknown, never, unknown>;
type ActionOutputSchema = Schema.Codec<unknown, unknown, unknown>;
type ActionErrorSchema = Schema.Codec<unknown, unknown>;

export type EmptyActionContext = Readonly<Record<never, never>>;

export type ActionFailure<Error extends Schema.Top> =
  | InputInvalid
  | Error["Type"];

type ActionErrorSchemaWithInput<Error extends Schema.Top> = Schema.Union<
  readonly [typeof InputInvalid, Error]
>;

const makeActionErrorSchema = <Error extends ActionErrorSchema>(error: Error) =>
  Schema.Union([InputInvalid, error]);

export type EncodedActionResult<
  Output extends Schema.Top,
  Error extends Schema.Top,
> = Schema.ResultIso<Output, ActionErrorSchemaWithInput<Error>>;

type DisplayActionFailureSchema<Error extends Schema.Top> = Schema.Struct<{
  readonly displayMessage: typeof Schema.String;
  readonly error: Error;
}>;

export type DisplayActionResult<
  Output extends Schema.Top,
  Error extends Schema.Top,
> = Schema.ResultIso<
  Output,
  DisplayActionFailureSchema<ActionErrorSchemaWithInput<Error>>
>;

export const makeActionResultSchema = <
  Output extends ActionOutputSchema,
  Error extends ActionErrorSchema,
>(
  output: Output,
  error: Error
) => Schema.toCodecIso(Schema.Result(output, makeActionErrorSchema(error)));

export const makeDisplayActionResultSchema = <
  Output extends ActionOutputSchema,
  Error extends ActionErrorSchema,
>(
  output: Output,
  error: Error
) =>
  Schema.toCodecIso(
    Schema.Result(
      output,
      Schema.Struct({
        displayMessage: Schema.String,
        error: makeActionErrorSchema(error),
      })
    )
  );

/**
 * Reconstructs the Effect success and error channels after an action result
 * crosses React Flight or another serialized boundary.
 *
 * A rejected action Promise and an invalid wire result are boundary defects;
 * declared action failures return through the Effect error channel.
 */
export const actionToEffect =
  <Input, Output, Error, Encoded, DecodingServices>(
    resultSchema: Schema.Codec<
      Result.Result<Output, Error>,
      Encoded,
      DecodingServices
    >,
    action: (input: Input) => Promise<Encoded>
  ) =>
  (input: Input): Effect.Effect<Output, Error, DecodingServices> =>
    Effect.promise(async () => await action(input)).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(resultSchema)),
      Effect.orDie,
      Effect.flatMap(Effect.fromResult)
    );

export type ActionSchemaIssuePath = readonly (
  | PropertyKey
  | { readonly key: PropertyKey }
)[];

const isKeyedActionSchemaIssuePathSegment = Schema.is(
  Schema.Struct({ key: Schema.PropertyKey })
);
const isSymbol = Schema.is(Schema.Symbol);

const actionSchemaIssuePathKeys = (
  path: ActionSchemaIssuePath | undefined
): readonly string[] => {
  if (path === undefined) {
    return [];
  }

  const keys = path.map((segment) =>
    isKeyedActionSchemaIssuePathSegment(segment) ? segment.key : segment
  );

  return keys.some(isSymbol) ? [] : keys.map(String);
};

const ensureActionInputIssues = (
  issues: readonly ErrorIssue[]
): readonly [ErrorIssue, ...ErrorIssue[]] => {
  const [first, ...remaining] = issues;
  return first === undefined
    ? [new ErrorIssue({ message: "Invalid input.", path: [] })]
    : [first, ...remaining];
};

export const makeActionInputIssues = (
  error: Schema.SchemaError
): readonly ErrorIssue[] => makeSchemaErrorIssues(error, "Invalid input.");

export const normalizeActionSchemaIssuePath = <Path extends string>(
  schema: Schema.Schema<Path>,
  path: ActionSchemaIssuePath | undefined,
  fallback: Path
): Path => {
  if (path === undefined) {
    return fallback;
  }

  const keys = actionSchemaIssuePathKeys(path);
  if (keys.length === 0) {
    return fallback;
  }

  const candidate = keys.join(".");
  return Schema.is(schema)(candidate) ? candidate : fallback;
};

export interface ActionFailureMessage<Error extends Schema.Top, Context> {
  readonly getFailureMessage: (
    error: ActionFailure<Error>,
    context: Context
  ) => string | PromiseLike<string>;
}

export interface ActionSuccessHandler<Output extends Schema.Top, Context> {
  /**
   * Runs after Effect execution so framework control flow such as Next redirect
   * crosses the Server Action boundary unchanged.
   */
  readonly onSuccess: (
    output: Output["Type"],
    context: Context
  ) => void | PromiseLike<void>;
}

export interface ActionFailureHandler<Error extends Schema.Top, Context> {
  /** Runs after Effect execution for a declared domain or input failure. */
  readonly onFailure: (
    error: ActionFailure<Error>,
    context: Context
  ) => void | PromiseLike<void>;
}

export interface ActionResultHandler<
  Output extends Schema.Top,
  Error extends Schema.Top,
  Context,
> {
  /**
   * Runs after Effect execution and before the branch-specific lifecycle hook.
   * This allows common work to complete before an onSuccess redirect or other
   * terminal framework signal.
   */
  readonly onResult: (
    result: Result.Result<Output["Type"], ActionFailure<Error>>,
    context: Context
  ) => void | PromiseLike<void>;
}

export type ActionLifecycleAdapter<
  Output extends Schema.Top,
  Error extends Schema.Top,
  Context,
> = Partial<
  ActionSuccessHandler<Output, Context> &
    ActionFailureHandler<Error, Context> &
    ActionResultHandler<Output, Error, Context>
>;

export type ActionPresentationAdapter<
  Output extends Schema.Top,
  Error extends Schema.Top,
  Context,
> = ActionFailureMessage<Error, Context> &
  ActionLifecycleAdapter<Output, Error, Context>;

interface ActionExecution<
  Output extends Schema.Top,
  Error extends Schema.Top,
  Context,
> {
  readonly context: Context;
  readonly result: Result.Result<Output["Type"], ActionFailure<Error>>;
}

const runActionLifecycle = async <
  Output extends Schema.Top,
  Error extends Schema.Top,
  Context,
>(
  lifecycle: ActionLifecycleAdapter<Output, Error, Context>,
  execution: ActionExecution<Output, Error, Context>
) => {
  await lifecycle.onResult?.(execution.result, execution.context);

  return Result.isSuccess(execution.result)
    ? await lifecycle.onSuccess?.(execution.result.success, execution.context)
    : await lifecycle.onFailure?.(execution.result.failure, execution.context);
};

interface ActionStateFactory<
  Input extends ActionInputSchema,
  Output extends ActionOutputSchema,
  Error extends ActionErrorSchema,
  Context,
> {
  (
    options: ActionPresentationAdapter<Output, Error, Context>
  ): (
    previousResult: DisplayActionResult<Output, Error> | null,
    input: Input["Encoded"]
  ) => Promise<DisplayActionResult<Output, Error>>;
  (
    options?: ActionLifecycleAdapter<Output, Error, Context>
  ): (
    previousResult: EncodedActionResult<Output, Error> | null,
    input: Input["Encoded"]
  ) => Promise<EncodedActionResult<Output, Error>>;
}

type ContextMiddlewareOperation<ContextIn, ContextOut, Requires> = {
  readonly _tag: "Context";
  readonly resolve: (
    context: ContextIn
  ) => Effect.Effect<ContextOut, never, Requires>;
};

/**
 * Per-execution action context. Register all Context middleware before calling
 * ActionClient.provide so every failure sees one complete Context.
 */
export interface ActionContextMiddleware<
  ContextIn extends object,
  ContextOut extends object,
  Requires = never,
> {
  readonly operation: ContextMiddlewareOperation<
    ContextIn,
    ContextOut,
    Requires
  >;
}

export type ActionMiddleware<
  ContextIn extends object,
  ContextOut extends object,
  Requires = never,
> = ActionContextMiddleware<ContextIn, ContextOut, Requires>;

function contextMiddleware<AddedContext extends object>(
  resolve: () => Effect.Effect<AddedContext>
): ActionContextMiddleware<
  EmptyActionContext,
  EmptyActionContext & AddedContext
>;
function contextMiddleware<
  ContextIn extends object,
  AddedContext extends object,
  Requires = never,
>(
  resolve: (context: ContextIn) => Effect.Effect<AddedContext, never, Requires>
): ActionContextMiddleware<ContextIn, ContextIn & AddedContext, Requires>;
function contextMiddleware<
  ContextIn extends object,
  AddedContext extends object,
  Requires = never,
>(
  resolve: (context: ContextIn) => Effect.Effect<AddedContext, never, Requires>
): ActionContextMiddleware<ContextIn, ContextIn & AddedContext, Requires> {
  return {
    operation: {
      _tag: "Context",
      resolve: (context) =>
        resolve(context).pipe(
          Effect.map((added) => ({ ...context, ...added }))
        ),
    },
  };
}

export const ActionMiddleware = {
  context: contextMiddleware,
} as const;

export interface ActionProcedure<
  Name extends string,
  Input extends ActionInputSchema,
  Output extends ActionOutputSchema,
  Error extends ActionErrorSchema,
  RuntimeServices,
  Context,
> {
  readonly name: Name;
  readonly inputSchema: Input;
  readonly outputSchema: Output;
  readonly errorSchema: ActionErrorSchemaWithInput<Error>;
  readonly resultSchema: Schema.Codec<
    Result.Result<Output["Type"], ActionFailure<Error>>,
    EncodedActionResult<Output, Error>
  >;
  readonly effect: (
    input: Input["Encoded"]
  ) => Effect.Effect<
    EncodedActionResult<Output, Error>,
    never,
    RuntimeServices
  >;
  readonly execute: (
    input: Input["Encoded"]
  ) => Promise<EncodedActionResult<Output, Error>>;
  readonly toAction: {
    (
      options: ActionPresentationAdapter<Output, Error, Context>
    ): (input: Input["Encoded"]) => Promise<DisplayActionResult<Output, Error>>;
    (
      options?: ActionLifecycleAdapter<Output, Error, Context>
    ): (input: Input["Encoded"]) => Promise<EncodedActionResult<Output, Error>>;
  };
  /** Adapts a procedure to React's `useActionState` reducer signature. */
  readonly toActionState: ActionStateFactory<Input, Output, Error, Context>;
  /** Compatibility name for form-oriented action state. */
  readonly toFormAction: ActionStateFactory<Input, Output, Error, Context>;
}

interface ActionProcedureMappedHandlerBuilder<
  Name extends string,
  Services,
  RuntimeServices,
  Context,
  Input extends ActionInputSchema,
  Output extends ActionOutputSchema,
  Error extends ActionErrorSchema,
  ProgramFailure,
> {
  readonly handle: <HandlerServices extends Services>(
    handler: (
      input: Input["Type"],
      context: Context
    ) => Effect.Effect<Output["Type"], ProgramFailure, HandlerServices>
  ) => ActionProcedure<Name, Input, Output, Error, RuntimeServices, Context>;
}

interface ActionProcedureHandlerBuilder<
  Name extends string,
  Services,
  ClientFailure,
  RuntimeServices,
  Context,
  Input extends ActionInputSchema,
  Output extends ActionOutputSchema,
  Error extends ActionErrorSchema,
> {
  readonly mapInputIssues: (
    mapper: (
      error: Schema.SchemaError,
      context: Context,
      input: Input["Encoded"]
    ) => readonly ErrorIssue[]
  ) => ActionProcedureHandlerBuilder<
    Name,
    Services,
    ClientFailure,
    RuntimeServices,
    Context,
    Input,
    Output,
    Error
  >;
  readonly mapError: <ProgramFailure>(
    mapper: (
      error: ProgramFailure | ClientFailure,
      context: Context
    ) => Error["Type"]
  ) => ActionProcedureMappedHandlerBuilder<
    Name,
    Services,
    RuntimeServices,
    Context,
    Input,
    Output,
    Error,
    ProgramFailure
  >;
  readonly handle: <HandlerServices extends Services>(
    handler: (
      input: Input["Type"],
      context: Context
    ) => Effect.Effect<Output["Type"], Error["Type"], HandlerServices>,
    ...unmappedFailure: [ClientFailure] extends [Error["Type"]]
      ? readonly []
      : readonly [never]
  ) => ActionProcedure<Name, Input, Output, Error, RuntimeServices, Context>;
}

interface ActionProcedureErrorBuilder<
  Name extends string,
  Services,
  ClientFailure,
  RuntimeServices,
  Context,
  Input extends ActionInputSchema,
  Output extends ActionOutputSchema,
> {
  readonly error: <Error extends ActionErrorSchema>(
    schema: Error
  ) => ActionProcedureHandlerBuilder<
    Name,
    Services,
    ClientFailure,
    RuntimeServices,
    Context,
    Input,
    Output,
    Error
  >;
}

interface ActionProcedureOutputBuilder<
  Name extends string,
  Services,
  ClientFailure,
  RuntimeServices,
  Context,
  Input extends ActionInputSchema,
> {
  readonly output: <Output extends ActionOutputSchema>(
    schema: Output
  ) => ActionProcedureErrorBuilder<
    Name,
    Services,
    ClientFailure,
    RuntimeServices,
    Context,
    Input,
    Output
  >;
}

interface ActionProcedureInputBuilder<
  Name extends string,
  Services,
  ClientFailure,
  RuntimeServices,
  Context,
> {
  readonly input: <Input extends ActionInputSchema>(
    schema: Input
  ) => ActionProcedureOutputBuilder<
    Name,
    Services,
    ClientFailure,
    RuntimeServices,
    Context,
    Input
  >;
}

export interface ActionClient<
  Services,
  Failure,
  RuntimeServices,
  Context extends object = EmptyActionContext,
  Phase extends "Context" | "Provided" = "Context",
> {
  readonly procedure: <const Name extends string>(
    name: Name
  ) => ActionProcedureInputBuilder<
    Name,
    Services,
    Failure,
    RuntimeServices,
    Context
  >;
  // oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- Requires proves middleware dependencies are already available.
  readonly use: <AddedContext extends object, Requires extends Services>(
    middleware: Phase extends "Context"
      ? ActionContextMiddleware<Context, Context & AddedContext, Requires>
      : never
  ) => ActionClient<
    Services,
    Failure,
    RuntimeServices,
    Context & AddedContext,
    Phase
  >;
  // oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- Requires proves Layer dependencies are already available.
  readonly provide: <Provides, ProvisionFailure, Requires extends Services>(
    layer: (
      context: Context
    ) => Layer.Layer<Provides, ProvisionFailure, Requires>
  ) => ActionClient<
    Services | Provides,
    Failure | ProvisionFailure,
    RuntimeServices,
    Context,
    "Provided"
  >;
}

// Keep each middleware's input and each Layer's requirements in the closure
// where the client adds them. Preparing an action resolves its context, but
// Layer acquisition waits until the request has passed input validation.
type ActionSetup<Context, Services, Failure, RuntimeServices> = Effect.Effect<
  {
    readonly context: Context;
    readonly provide: <Value>(
      program: Effect.Effect<Value, never, Services>,
      recover: (failure: Failure) => Effect.Effect<Value>
    ) => Effect.Effect<Value, never, RuntimeServices>;
  },
  never,
  RuntimeServices
>;

const makeProcedure = <
  Name extends string,
  Services,
  ClientFailure,
  RuntimeServices,
  Context extends object,
  Input extends ActionInputSchema,
  Output extends ActionOutputSchema,
  Error extends ActionErrorSchema,
  ProgramFailure,
>(options: {
  readonly name: Name;
  readonly input: Input;
  readonly output: Output;
  readonly error: Error;
  readonly mapInputIssues: (
    error: Schema.SchemaError,
    context: Context,
    input: Input["Encoded"]
  ) => readonly ErrorIssue[];
  readonly mapError: (
    error: ProgramFailure | ClientFailure,
    context: Context
  ) => Error["Type"];
  readonly handler: (
    input: Input["Type"],
    context: Context
  ) => Effect.Effect<Output["Type"], ProgramFailure, Services>;
  readonly setup: ActionSetup<
    Context,
    Services,
    ClientFailure,
    RuntimeServices
  >;
  readonly runtime: ManagedRuntime.ManagedRuntime<RuntimeServices, never>;
}): ActionProcedure<Name, Input, Output, Error, RuntimeServices, Context> => {
  const errorSchema = makeActionErrorSchema(options.error);
  const resultSchema = makeActionResultSchema(options.output, options.error);
  const displayResultSchema = makeDisplayActionResultSchema(
    options.output,
    options.error
  );

  const decodeInput = (input: Input["Encoded"], context: Context) =>
    Schema.decodeUnknownEffect(options.input)(input, {
      errors: "all",
    }).pipe(
      // oxlint-disable-next-line promise/prefer-await-to-callbacks -- This is an Effect combinator, not Promise control flow.
      Effect.tapError((error) =>
        Effect.logDebug("Action input validation failed", error).pipe(
          Effect.annotateLogs({ "action.name": options.name })
        )
      ),
      // oxlint-disable-next-line promise/prefer-await-to-callbacks -- This is an Effect combinator, not Promise control flow.
      Effect.mapError((error) =>
        makeInputInvalid({
          issues: ensureActionInputIssues(
            options.mapInputIssues(error, context, input)
          ),
          message: "Invalid input.",
        })
      ),
      Effect.result
    );

  const runBoundary = <Value>(
    input: Input["Encoded"],
    finalize: (
      result: Result.Result<Output["Type"], ActionFailure<Error>>,
      context: Context
    ) => Effect.Effect<Value>
  ): Effect.Effect<Value, never, RuntimeServices> =>
    options.setup.pipe(
      Effect.flatMap(({ context, provide }) =>
        decodeInput(input, context).pipe(
          Effect.flatMap((decoded) => {
            if (Result.isFailure(decoded)) {
              return finalize(Result.fail(decoded.failure), context);
            }

            const program = options.handler(decoded.success, context).pipe(
              Effect.result,
              Effect.map(
                (
                  result
                ): Result.Result<Output["Type"], ActionFailure<Error>> =>
                  Result.isSuccess(result)
                    ? Result.succeed(result.success)
                    : Result.fail(options.mapError(result.failure, context))
              ),
              Effect.flatMap((result) => finalize(result, context))
            );

            return provide(
              program,
              // oxlint-disable-next-line promise/prefer-await-to-callbacks -- Layer recovery is an Effect callback, not Promise control flow.
              (error) =>
                finalize(Result.fail(options.mapError(error, context)), context)
            );
          })
        )
      ),
      Effect.withSpan(options.name)
    );

  const encodeResult = (
    result: Result.Result<Output["Type"], ActionFailure<Error>>
  ) => Schema.encodeEffect(resultSchema)(result).pipe(Effect.orDie);

  const effect = (input: Input["Encoded"]) =>
    runBoundary(input, (result) => encodeResult(result));

  const encodedResultEffect = (input: Input["Encoded"]) =>
    runBoundary(input, (result, context) =>
      encodeResult(result).pipe(
        Effect.map((encoded) => ({ context, encoded, result }))
      )
    );

  const displayedResultEffect = (
    message: ActionFailureMessage<Error, Context>,
    input: Input["Encoded"]
  ) =>
    runBoundary(input, (result, context) => {
      const displayed: Effect.Effect<
        Result.Result<
          Output["Type"],
          {
            readonly error: ActionFailure<Error>;
            readonly displayMessage: string;
          }
        >
      > = Result.isSuccess(result)
        ? Effect.succeed(Result.succeed(result.success))
        : Effect.promise(async () =>
            Result.fail({
              displayMessage: await message.getFailureMessage(
                result.failure,
                context
              ),
              error: result.failure,
            })
          );

      return displayed.pipe(
        Effect.flatMap(Schema.encodeEffect(displayResultSchema)),
        Effect.orDie,
        Effect.map((encoded) => ({ context, encoded, result }))
      );
    });

  const runEffect = async <A>(
    program: Effect.Effect<A, never, RuntimeServices>
  ): Promise<A> =>
    await options.runtime.runPromise(
      program.pipe(
        Effect.catchDefect((defect) =>
          Effect.die(toError(defect, `Action ${options.name} failed.`))
        )
      )
    );

  const execute = async (input: Input["Encoded"]) =>
    await runEffect(effect(input));

  const executeLifecycle = async (
    lifecycle: ActionLifecycleAdapter<Output, Error, Context>,
    input: Input["Encoded"]
  ) => {
    const execution = await runEffect(encodedResultEffect(input));

    // Lifecycle hooks intentionally run after Effect execution so framework
    // control flow such as Next redirect is not captured as a runtime defect.
    await runActionLifecycle(lifecycle, execution);

    return execution.encoded;
  };

  const executeDisplayLifecycle = async (
    adapter: ActionPresentationAdapter<Output, Error, Context>,
    input: Input["Encoded"]
  ) => {
    const execution = await runEffect(displayedResultEffect(adapter, input));
    await runActionLifecycle(adapter, execution);
    return execution.encoded;
  };

  function toAction(): (
    input: Input["Encoded"]
  ) => Promise<EncodedActionResult<Output, Error>>;
  function toAction(
    adapter: ActionPresentationAdapter<Output, Error, Context>
  ): (input: Input["Encoded"]) => Promise<DisplayActionResult<Output, Error>>;
  function toAction(
    lifecycle: ActionLifecycleAdapter<Output, Error, Context>
  ): (input: Input["Encoded"]) => Promise<EncodedActionResult<Output, Error>>;
  function toAction(
    adapter?:
      | ActionPresentationAdapter<Output, Error, Context>
      | ActionLifecycleAdapter<Output, Error, Context>
  ) {
    if (adapter === undefined) {
      return execute;
    }

    if ("getFailureMessage" in adapter) {
      return async (input: Input["Encoded"]) =>
        await executeDisplayLifecycle(adapter, input);
    }
    return async (input: Input["Encoded"]) =>
      await executeLifecycle(adapter, input);
  }

  function toActionState(): (
    previousResult: EncodedActionResult<Output, Error> | null,
    input: Input["Encoded"]
  ) => Promise<EncodedActionResult<Output, Error>>;
  function toActionState(
    adapter: ActionPresentationAdapter<Output, Error, Context>
  ): (
    previousResult: DisplayActionResult<Output, Error> | null,
    input: Input["Encoded"]
  ) => Promise<DisplayActionResult<Output, Error>>;
  function toActionState(
    lifecycle: ActionLifecycleAdapter<Output, Error, Context>
  ): (
    previousResult: EncodedActionResult<Output, Error> | null,
    input: Input["Encoded"]
  ) => Promise<EncodedActionResult<Output, Error>>;
  function toActionState(
    adapter?:
      | ActionPresentationAdapter<Output, Error, Context>
      | ActionLifecycleAdapter<Output, Error, Context>
  ) {
    if (adapter === undefined) {
      return async (
        _previousResult: EncodedActionResult<Output, Error> | null,
        input: Input["Encoded"]
      ) => await execute(input);
    }

    if ("getFailureMessage" in adapter) {
      return async (
        _previousResult: DisplayActionResult<Output, Error> | null,
        input: Input["Encoded"]
      ) => await executeDisplayLifecycle(adapter, input);
    }
    return async (
      _previousResult: EncodedActionResult<Output, Error> | null,
      input: Input["Encoded"]
    ) => await executeLifecycle(adapter, input);
  }

  return {
    effect,
    errorSchema,
    execute,
    inputSchema: options.input,
    name: options.name,
    outputSchema: options.output,
    resultSchema,
    toAction,
    toActionState,
    toFormAction: toActionState,
  };
};
/* oxlint-enable typescript/no-unnecessary-type-parameters */

const makeClient = <
  Services,
  Failure,
  RuntimeServices,
  Context extends object,
  Phase extends "Context" | "Provided",
>(
  runtime: ManagedRuntime.ManagedRuntime<RuntimeServices, never>,
  setup: ActionSetup<Context, Services, Failure, RuntimeServices>,
  phase: Phase
): ActionClient<Services, Failure, RuntimeServices, Context, Phase> => {
  const procedure = <const Name extends string>(
    name: Name
  ): ActionProcedureInputBuilder<
    Name,
    Services,
    Failure,
    RuntimeServices,
    Context
  > => ({
    input: <Input extends ActionInputSchema>(input: Input) => ({
      output: <Output extends ActionOutputSchema>(output: Output) => ({
        error: <Error extends ActionErrorSchema>(error: Error) => {
          const makeHandlerBuilder = (
            mapInputIssues: (
              issue: Schema.SchemaError,
              context: Context,
              encodedInput: Input["Encoded"]
            ) => readonly ErrorIssue[] = makeActionInputIssues
          ): ActionProcedureHandlerBuilder<
            Name,
            Services,
            Failure,
            RuntimeServices,
            Context,
            Input,
            Output,
            Error
          > => {
            const handleWith = <ProgramFailure>(
              mapError: (
                failure: ProgramFailure | Failure,
                context: Context
              ) => Error["Type"]
            ): ActionProcedureMappedHandlerBuilder<
              Name,
              Services,
              RuntimeServices,
              Context,
              Input,
              Output,
              Error,
              ProgramFailure
            > => ({
              handle: <HandlerServices extends Services>(
                handler: (
                  decoded: Input["Type"],
                  context: Context
                ) => Effect.Effect<
                  Output["Type"],
                  ProgramFailure,
                  HandlerServices
                >
              ) =>
                makeProcedure({
                  error,
                  handler,
                  input,
                  mapError,
                  mapInputIssues,
                  name,
                  output,
                  runtime,
                  setup,
                }),
            });

            return {
              handle: <HandlerServices extends Services>(
                handler: (
                  decoded: Input["Type"],
                  context: Context
                ) => Effect.Effect<
                  Output["Type"],
                  Error["Type"],
                  HandlerServices
                >,
                ..._unmappedFailure: [Failure] extends [Error["Type"]]
                  ? readonly []
                  : readonly [never]
              ) =>
                makeProcedure({
                  error,
                  handler,
                  input,
                  mapError: (failure) =>
                    Schema.decodeUnknownSync(error)(failure),
                  mapInputIssues,
                  name,
                  output,
                  runtime,
                  setup,
                }),
              mapError: <ProgramFailure>(
                mapper: (
                  failure: ProgramFailure | Failure,
                  context: Context
                ) => Error["Type"]
              ) => handleWith(mapper),
              mapInputIssues: (mapper) => makeHandlerBuilder(mapper),
            };
          };

          return makeHandlerBuilder();
        },
      }),
    }),
  });

  /* oxlint-disable typescript/no-unnecessary-type-parameters -- Requires proves middleware dependencies are already available. */
  const use = <AddedContext extends object, Requires extends Services>(
    next: Phase extends "Context"
      ? ActionContextMiddleware<Context, Context & AddedContext, Requires>
      : never
  ): ActionClient<
    Services,
    Failure,
    RuntimeServices,
    Context & AddedContext,
    Phase
  > => {
    if (phase === "Provided") {
      throw new Error("Action context must be configured before provide");
    }

    // The context phase cannot contain any provisions.
    const extended = setup.pipe(
      Effect.flatMap(({ context, provide: run }) =>
        run(next.operation.resolve(context), Effect.die).pipe(
          Effect.map((resolved) => ({ context: resolved, provide: run }))
        )
      )
    );

    return makeClient<
      Services,
      Failure,
      RuntimeServices,
      Context & AddedContext,
      Phase
    >(runtime, extended, phase);
  };
  /* oxlint-enable typescript/no-unnecessary-type-parameters */

  const provide = <Provides, ProvisionFailure, Requires extends Services>(
    layer: (
      context: Context
    ) => Layer.Layer<Provides, ProvisionFailure, Requires>
  ): ActionClient<
    Services | Provides,
    Failure | ProvisionFailure,
    RuntimeServices,
    Context,
    "Provided"
  > => {
    const extended: ActionSetup<
      Context,
      Services | Provides,
      Failure | ProvisionFailure,
      RuntimeServices
    > = setup.pipe(
      Effect.map(({ context, provide: run }) => ({
        context,
        // Recover inside earlier Layers so the error presenter can use them.
        provide: (program, recover) =>
          run(
            program.pipe(
              Effect.provide(layer(context), { local: true }),
              Effect.catch(recover)
            ),
            recover
          ),
      }))
    );

    return makeClient<
      Services | Provides,
      Failure | ProvisionFailure,
      RuntimeServices,
      Context,
      "Provided"
    >(runtime, extended, "Provided");
  };

  return { procedure, provide, use };
};

const makeActionClient = <RuntimeServices>(
  runtime: ManagedRuntime.ManagedRuntime<RuntimeServices, never>
) =>
  makeClient<
    RuntimeServices,
    never,
    RuntimeServices,
    EmptyActionContext,
    "Context"
  >(
    runtime,
    Effect.succeed({ context: {}, provide: (program) => program }),
    "Context"
  );

export const ActionClient = {
  make: makeActionClient,
} as const;
