import { Config, Effect, Layer, Option } from "effect";
import { CoreConfig, MissingHomeDirectoryError } from "@urban/dotai-core/CoreConfig";

/** Resolve invocation configuration only in the process adapter. */
export const runtimeConfigLayer = Layer.succeed(
  CoreConfig,
  CoreConfig.of({
    platform: process.platform,
    getDirectories: Effect.gen(function* () {
      const environment = yield* Config.all({
        home: Config.option(Config.String("HOME")),
        userProfile: Config.option(Config.String("USERPROFILE")),
      });
      const homeDirectory = Option.getOrElse(environment.home, () =>
        Option.getOrUndefined(environment.userProfile),
      );
      if (homeDirectory === undefined) {
        return yield* MissingHomeDirectoryError.make({
          message: "Could not resolve the user home directory.",
        });
      }
      return { currentWorkingDirectory: process.cwd(), homeDirectory };
    }).pipe(
      Effect.mapError(() =>
        MissingHomeDirectoryError.make({ message: "Could not resolve the user home directory." }),
      ),
    ),
  }),
);
