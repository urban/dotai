import { Config, Context, Effect, Layer, Option, Schema } from "effect";

export interface RuntimeDirectoryConfig {
  readonly currentWorkingDirectory: string;
  readonly homeDirectory: string;
}

export class MissingHomeDirectoryError extends Schema.TaggedError<MissingHomeDirectoryError>()(
  "MissingHomeDirectoryError",
  {
    message: Schema.String,
  },
) {}

export class RuntimeDirectories extends Context.Service<
  RuntimeDirectories,
  {
    readonly getDirectories: Effect.Effect<RuntimeDirectoryConfig, MissingHomeDirectoryError>;
  }
>()("@urban/dotai/runtime/RuntimeDirectories") {
  static readonly layer = Layer.effect(
    RuntimeDirectories,
    Effect.sync(() =>
      RuntimeDirectories.of({
        getDirectories: Effect.gen(function* () {
          const environment = yield* Config.all({
            home: Config.option(Config.string("HOME")),
            userProfile: Config.option(Config.string("USERPROFILE")),
          });
          const homeDirectory = Option.getOrElse(environment.home, () =>
            Option.getOrUndefined(environment.userProfile),
          );

          if (homeDirectory === undefined) {
            return yield* MissingHomeDirectoryError.make({
              message: "Could not resolve the user home directory.",
            });
          }

          return {
            currentWorkingDirectory: process.cwd(),
            homeDirectory,
          };
        }).pipe(
          Effect.mapError(() =>
            MissingHomeDirectoryError.make({
              message: "Could not resolve the user home directory.",
            }),
          ),
        ),
      }),
    ),
  );

  static layerForPaths = (config: RuntimeDirectoryConfig): Layer.Layer<RuntimeDirectories> =>
    Layer.succeed(
      RuntimeDirectories,
      RuntimeDirectories.of({
        getDirectories: Effect.succeed(config),
      }),
    );
}
