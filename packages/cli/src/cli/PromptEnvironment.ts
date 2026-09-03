import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Terminal from "effect/Terminal";
import { Effect } from "effect";
import { Prompt } from "effect/unstable/cli";

export interface PromptEnvironmentServices {
  readonly fileSystem: FileSystem.FileSystem;
  readonly path: Path.Path;
  readonly terminal: Terminal.Terminal;
}

export const makeProvidePromptEnvironment =
  (services: PromptEnvironmentServices) =>
  <A, E>(effect: Effect.Effect<A, E, Prompt.Environment>): Effect.Effect<A, E> =>
    effect.pipe(
      Effect.provideService(FileSystem.FileSystem, services.fileSystem),
      Effect.provideService(Path.Path, services.path),
      Effect.provideService(Terminal.Terminal, services.terminal),
    );
