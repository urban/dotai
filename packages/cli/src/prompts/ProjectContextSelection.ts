import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Terminal from "effect/Terminal";
import { Context, Effect, Layer } from "effect";
import { Prompt } from "effect/unstable/cli";

import { renderProjectContextVersion } from "../output/ProjectContextOutput";
import { makeProvidePromptEnvironment } from "./PromptEnvironment";
import { SkillSelection } from "./SkillSelection";

type PreparedProjectContextSync = import("@urban/dotai-core/ProjectContext").PreparedContext;

const selectionChoice = (skill: PreparedProjectContextSync["currentSkills"][number]) => {
  const labels = [skill.category, ...(skill.draft ? ["draft"] : [])];

  const versions =
    skill.comparison.kind === "update"
      ? "current " +
        renderProjectContextVersion(skill.comparison.current) +
        " -> available " +
        renderProjectContextVersion(skill.snapshot)
      : (skill.comparison.kind === "remove" ? "installed " : "available ") +
        renderProjectContextVersion(skill.snapshot);
  return {
    title: skill.name + " [" + labels.join(", ") + "]",
    description: [skill.description, skill.sourceLabel, versions].join("\n"),
    selected: false,
    value: skill.name,
  };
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
>()("@urban/dotai/prompts/ProjectContextSelection") {
  static readonly layer = Layer.effect(
    ProjectContextSelection,
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const terminal = yield* Terminal.Terminal;
      const selection = yield* SkillSelection;
      const providePromptEnvironment = makeProvidePromptEnvironment({ fileSystem, path, terminal });

      const chooseDesiredSkills = (
        prepared: PreparedProjectContextSync,
      ): Effect.Effect<ReadonlyArray<string>, Terminal.QuitError> => {
        const choices = [
          ...prepared.currentSkills.map(selectionChoice),
          ...prepared.diagnostics
            .filter(
              (diagnostic) =>
                !prepared.currentSkills.some((skill) => skill.name === diagnostic.name),
            )
            .map((diagnostic) => ({
              title: diagnostic.name,
              description: "",
              selected: false,
              disabled: true,
              issue: { label: "blocked", detail: diagnostic.reason },
              value: diagnostic.name,
            })),
        ];
        return selection.choose({
          choices,
          message: `Select project skills to ${prepared.mode}. Unselected entries remain unchanged.`,
        });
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
  ).pipe(Layer.provide(SkillSelection.layer));
}
