import { Console, Context, Effect, FileSystem, Layer, Path, Terminal } from "effect";
import { Prompt } from "effect/cli";
import { makeProvidePromptEnvironment } from "./PromptEnvironment.js";
import { cancelled, indent } from "../output/Output.js";
import { styleText } from "node:util";
import { inspectableMultiSelect } from "./InspectableMultiSelect.js";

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
  readonly guidance: string;
  readonly submitLabel: string;
  readonly choices: ReadonlyArray<SkillChoice>;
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
          const offset =
            (pagingWidth === 0 ? 0 : pagingWidth + 1) +
            (checkboxWidth === 0 ? 0 : checkboxWidth + 1);
          const choices = input.choices.map((choice) => {
            const accent = (value: string) =>
              theme.colors
                ? styleText(choice.disabled === true ? "red" : "yellow", value, {
                    validateStream: false,
                  })
                : value;
            const detail = [
              choice.description,
              choice.issue !== undefined ? accent(choice.issue.detail) : "",
            ]
              .filter(Boolean)
              .join("\n");
            return {
              ...choice,
              title:
                choice.issue !== undefined
                  ? `${choice.title} (${accent(choice.issue.label)})`
                  : choice.title,
              description:
                detail.length > 0 ? indent({ text: detail, spaces: offset, columns }) : "",
            };
          });
          const provide = makeProvidePromptEnvironment({ fileSystem, path, terminal });
          return yield* provide(
            inspectableMultiSelect({
              message: input.message,
              guidance: input.guidance,
              submitLabel: input.submitLabel,
              choices,
              theme,
              columns,
            }).pipe(Prompt.run),
          );
        }),
      });
    }),
  );
}

// Context workflows own cancellation across both selection and confirmation.
// Immediate actions report cancellation here and preserve the interrupt exit.
export const chooseSkills = (input: SkillSelectionInput) =>
  Effect.gen(function* () {
    const selection = yield* SkillSelection;
    return yield* selection.choose(input);
  }).pipe(Effect.tapError(() => Console.log(cancelled)));
