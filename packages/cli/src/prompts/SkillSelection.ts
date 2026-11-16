import { Context, Effect, FileSystem, Layer, Path, Terminal } from "effect";
import { Prompt } from "effect/unstable/cli";
import { makeProvidePromptEnvironment } from "./PromptEnvironment";

export interface SkillChoice {
  readonly title: string;
  readonly description: string;
  readonly value: string;
  readonly selected: boolean;
}
/** Choices are supplied by core; the CLI owns terminal interaction only. */
export class SkillSelection extends Context.Service<
  SkillSelection,
  {
    readonly choose: (input: {
      readonly message: string;
      readonly choices: ReadonlyArray<SkillChoice>;
    }) => Effect.Effect<ReadonlyArray<string>, Terminal.QuitError>;
  }
>()("@urban/dotai/prompts/SkillSelection") {
  static readonly layer = Layer.effect(
    SkillSelection,
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const terminal = yield* Terminal.Terminal;
      const provide = makeProvidePromptEnvironment({ fileSystem, path, terminal });
      return SkillSelection.of({
        choose: (input) =>
          provide(
            Prompt.multiSelect({ message: input.message, choices: input.choices }).pipe(Prompt.run),
          ),
      });
    }),
  );
}
