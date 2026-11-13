import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Terminal from "effect/Terminal";
import { Context, Effect, Layer } from "effect";
import { Prompt } from "effect/unstable/cli";

import { renderProjectContextVersion } from "../cli/ProjectContextOutput";
import { makeProvidePromptEnvironment } from "../cli/PromptEnvironment";

type PreparedProjectContextSync = import("./ProjectContextSync").PreparedProjectContextSync;

const selectionTitle = (skill: PreparedProjectContextSync["currentSkills"][number]): string => {
  const labels = [skill.category, ...(skill.draft ? ["draft"] : []), skill.sourceLabel];

  const versions =
    skill.comparison.kind === "update"
      ? "current " +
        renderProjectContextVersion(skill.comparison.current) +
        " -> available " +
        renderProjectContextVersion(skill.snapshot)
      : (skill.comparison.kind === "remove" ? "installed " : "available ") +
        renderProjectContextVersion(skill.snapshot);
  return skill.name + " [" + labels.join(", ") + "]\n" + versions;
};

export class ProjectContextSelection extends Context.Service<
  ProjectContextSelection,
  {
    readonly chooseDesiredSkills: (
      prepared: PreparedProjectContextSync,
    ) => Effect.Effect<ReadonlyArray<string>, Terminal.QuitError>;
    readonly confirmSynchronization: (input: {
      readonly deletionCount: number;
      readonly desiredSetIsEmpty: boolean;
    }) => Effect.Effect<boolean, Terminal.QuitError>;
  }
>()("@urban/dotai/project-context/ProjectContextSelection") {
  static readonly layer = Layer.effect(
    ProjectContextSelection,
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const terminal = yield* Terminal.Terminal;
      const providePromptEnvironment = makeProvidePromptEnvironment({ fileSystem, path, terminal });

      const chooseDesiredSkills = (
        prepared: PreparedProjectContextSync,
      ): Effect.Effect<ReadonlyArray<string>, Terminal.QuitError> => {
        const choices = prepared.currentSkills.map((skill) => ({
          description: skill.description,
          selected: false,
          title: selectionTitle(skill),
          value: skill.name,
        }));

        return providePromptEnvironment(
          Prompt.multiSelect({
            choices,
            message: `Select project skills to ${prepared.mode}. Unselected entries remain unchanged.`,
            min: 0,
          }).pipe(Prompt.run),
        );
      };

      const confirmSynchronization = (input: {
        readonly deletionCount: number;
        readonly desiredSetIsEmpty: boolean;
      }): Effect.Effect<boolean, Terminal.QuitError> =>
        providePromptEnvironment(
          Prompt.confirm({
            initial: false,
            message:
              input.deletionCount > 0
                ? `Remove these ${input.deletionCount} selected project skills?`
                : "Apply these selected project context changes?",
          }).pipe(Prompt.run),
        );

      return ProjectContextSelection.of({ chooseDesiredSkills, confirmSynchronization });
    }),
  );
}
