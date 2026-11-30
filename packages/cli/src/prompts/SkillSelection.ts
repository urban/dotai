import { Context, Effect, FileSystem, Layer, Path, Terminal } from "effect";
import { Prompt } from "effect/unstable/cli";
import { makeProvidePromptEnvironment } from "./PromptEnvironment";
import wrapAnsi from "wrap-ansi";
import { styleText } from "node:util";
import { inspectableMultiSelect } from "./InspectableMultiSelect";

export interface SkillChoice {
  readonly title: string;
  readonly description: string;
  readonly value: string;
  readonly selected: boolean;
  readonly disabled?: boolean;
  readonly issue?: {
    readonly label: string;
    readonly detail: string;
  };
}
export interface SkillSelectionInput {
  readonly message: string;
  readonly choices: ReadonlyArray<SkillChoice>;
  readonly descriptionLayout?: "inline" | "below";
}
/** Choices are supplied by core; the CLI owns terminal interaction only. */
export class SkillSelection extends Context.Service<
  SkillSelection,
  {
    readonly choose: (
      input: SkillSelectionInput,
    ) => Effect.Effect<ReadonlyArray<string>, Terminal.QuitError>;
  }
>()("@urban/dotai/prompts/SkillSelection") {
  static readonly layer = Layer.effect(
    SkillSelection,
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const terminal = yield* Terminal.Terminal;
      return SkillSelection.of({
        choose: Effect.fnUntraced(function* (input: SkillSelectionInput) {
          const theme = yield* Prompt.Theme;
          const columns = yield* terminal.columns;
          const pagingWidth = Math.max(theme.arrowUp.length, theme.arrowDown.length);
          const checkboxWidth = Math.max(theme.checkboxOn.length, theme.checkboxOff.length);
          const indentation = " ".repeat(
            (pagingWidth === 0 ? 0 : pagingWidth + 1) +
              (checkboxWidth === 0 ? 0 : checkboxWidth + 1),
          );
          const below = input.descriptionLayout !== "inline";
          const choices = input.choices.map((choice) => ({
            ...choice,
            title:
              choice.issue === undefined
                ? choice.title
                : `${choice.title} (${styleText("red", choice.issue.label, { validateStream: false })})`,
            description: [
              choice.description,
              ...(choice.issue === undefined
                ? []
                : [styleText("red", choice.issue.detail, { validateStream: false })]),
            ]
              .filter((line) => line.length > 0)
              .join("\n"),
          }));
          const formatted = below
            ? choices.map((choice) => ({
                ...choice,
                description:
                  choice.description.length === 0
                    ? ""
                    : wrapAnsi(choice.description, Math.max(1, columns - indentation.length), {
                        hard: true,
                      })
                        .split("\n")
                        .map((line) => `${indentation}${line}`)
                        .join("\n"),
              }))
            : choices;
          const provide = makeProvidePromptEnvironment({ fileSystem, path, terminal });
          return yield* provide(
            inspectableMultiSelect({
              message: input.message,
              choices: formatted,
              theme,
              descriptionSeparator: below ? "\n" : theme.descriptionSeparator,
              columns,
            }).pipe(Prompt.run),
          );
        }),
      });
    }),
  );
}
