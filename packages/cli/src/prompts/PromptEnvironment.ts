import { FileSystem, Path, Terminal, Context, Effect } from "effect";

type PromptEnvironment = import("effect/cli/Prompt").Environment;

export class InteractiveInput extends Context.Reference<boolean>(
  "@urban/dotai/cli/InteractiveInput",
  { defaultValue: () => process.stdin.isTTY === true },
) {}

export interface PromptEnvironmentServices {
  readonly fileSystem: FileSystem.FileSystem;
  readonly path: Path.Path;
  readonly terminal: Terminal.Terminal;
}

export const makeProvidePromptEnvironment =
  (services: PromptEnvironmentServices) =>
  <A, E>(effect: Effect.Effect<A, E, PromptEnvironment>): Effect.Effect<A, E> =>
    effect.pipe(
      Effect.provideService(FileSystem.FileSystem, services.fileSystem),
      Effect.provideService(Path.Path, services.path),
      Effect.provideService(Terminal.Terminal, services.terminal),
    );
