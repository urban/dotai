import { Context, Effect, Layer, Schema } from "effect";

export interface CoreDirectories {
  readonly currentWorkingDirectory: string;
  readonly homeDirectory: string;
}

export class MissingHomeDirectoryError extends Schema.TaggedError<
  MissingHomeDirectoryError,
  { readonly brand: unique symbol }
>()("MissingHomeDirectoryError", { message: Schema.String }) {}

/** The adapter resolves directories and supplies the host OS; core never reads the environment. */
export class CoreConfig extends Context.Service<
  CoreConfig,
  {
    readonly getDirectories: Effect.Effect<CoreDirectories, MissingHomeDirectoryError>;
    readonly platform: string;
  }
>()("@urban/dotai-core/CoreConfig") {
  static layerForPaths = (
    config: CoreDirectories & { readonly platform: string },
  ): Layer.Layer<CoreConfig> =>
    Layer.succeed(
      CoreConfig,
      CoreConfig.of({
        getDirectories: Effect.succeed({
          currentWorkingDirectory: config.currentWorkingDirectory,
          homeDirectory: config.homeDirectory,
        }),
        platform: config.platform,
      }),
    );
}

type RepositoryUpdateProgress = import("./Repos.js").RepositoryUpdateProgress;
type Scope = import("effect/Scope").Scope;

export type BatchItemState =
  | "Checking"
  | "Fetching"
  | "Preparing"
  | "Queued"
  | "Applying"
  | "Unchanged"
  | "Changed"
  | "Observed";

/** Observe one selection in its original order, without changing its write boundaries. */
export class BatchProgress extends Context.Reference<
  (
    names: ReadonlyArray<string>,
  ) => Effect.Effect<(name: string, state: BatchItemState) => Effect.Effect<void>>
>("@urban/dotai-core/CoreConfig/BatchProgress", {
  defaultValue: () => () => Effect.succeed(() => Effect.void),
}) {}

/** Optional operation decoration, supplied by adapters (for example terminal progress). */
export class OperationProgress extends Context.Service<
  OperationProgress,
  {
    readonly repositoryTransfer?: (
      name: string,
      action: "Clone" | "Pull",
    ) => Effect.Effect<void, never, Scope>;
    /** Open one observer per invocation. Its resources close before the results are returned. */
    readonly repositoryUpdates?: (
      names: ReadonlyArray<string>,
    ) => Effect.Effect<(row: RepositoryUpdateProgress) => Effect.Effect<void>, never, Scope>;
    readonly aroundRepositoryUpdate: <A, E, R>(
      effect: Effect.Effect<A, E, R>,
      repository: string,
    ) => Effect.Effect<A, E, R>;
  }
>()("@urban/dotai-core/CoreConfig/OperationProgress") {
  static readonly layerNoop = Layer.succeed(
    OperationProgress,
    OperationProgress.of({ aroundRepositoryUpdate: (effect) => effect }),
  );
}
