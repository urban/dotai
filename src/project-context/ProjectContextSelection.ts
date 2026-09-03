import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Terminal from "effect/Terminal";
import { Context, Effect, Layer } from "effect";
import { Prompt } from "effect/unstable/cli";

import { makeProvidePromptEnvironment } from "../cli/PromptEnvironment";

type PreparedProjectContextSync = import("./ProjectContextSync").PreparedProjectContextSync;

const selectionTitle = (skill: PreparedProjectContextSync["currentSkills"][number]): string => {
  const labels = [
    skill.category,
    ...(skill.draft ? ["draft"] : []),
    ...(skill.retired && skill.category !== "retired" ? ["retired"] : []),
  ];

  return `${skill.name} [${labels.join(", ")}]`;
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
        const managedNames = new Set(prepared.registry.skills.map((skill) => skill.name));
        const choices = [...prepared.currentSkills, ...prepared.retiredSkills].map((skill) => ({
          description: skill.description,
          selected: managedNames.has(skill.name),
          title: selectionTitle(skill),
          value: skill.name,
        }));

        return providePromptEnvironment(
          Prompt.multiSelect({
            choices,
            message:
              "Select every project skill to keep.\nUnselected managed skills will be deleted.",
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
            message: input.desiredSetIsEmpty
              ? `Apply synchronization and delete all ${input.deletionCount} managed project skills?`
              : "Apply this project context synchronization?",
          }).pipe(Prompt.run),
        );

      return ProjectContextSelection.of({ chooseDesiredSkills, confirmSynchronization });
    }),
  );
}
