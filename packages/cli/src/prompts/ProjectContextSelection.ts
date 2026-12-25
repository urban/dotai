import { Context, Effect, Layer, FileSystem, Path, Terminal } from "effect";
import { Prompt } from "effect/cli";

import { makeProvidePromptEnvironment } from "./PromptEnvironment.js";
import { SkillSelection } from "./SkillSelection.js";

type PreparedProjectContextSync = import("@urban/dotai-core/ProjectContext").PreparedContext;

const selectionChoice = (skill: PreparedProjectContextSync["currentSkills"][number]) => {
  const labels = [
    ...(skill.category === "uncategorized" ? [] : [skill.category]),
    ...(skill.draft ? ["draft"] : []),
  ];

  const version =
    skill.comparison.kind === "update" &&
    skill.comparison.current.kind === "git" &&
    skill.snapshot.kind === "git"
      ? "Revision  " +
        skill.comparison.current.commit.slice(0, 8) +
        " → " +
        skill.snapshot.commit.slice(0, 8)
      : skill.snapshot.kind === "git"
        ? "Revision  " + skill.snapshot.commit.slice(0, 8)
        : skill.comparison.kind === "update"
          ? "Newer source content available."
          : "";
  return {
    title: skill.name + (labels.length > 0 ? " [" + labels.join(", ") + "]" : ""),
    description: [skill.description, skill.sourceLabel, version].filter(Boolean).join("\n"),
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
          submitLabel: "Preview",
          guidance: "Unselected skills stay unchanged. Review the plan before applying it.",
          message:
            prepared.mode === "add"
              ? "Add project guidance"
              : prepared.mode === "remove"
                ? "Remove project guidance"
                : "Update project guidance",
        });
      };

      const confirmSynchronization = (input: {
        readonly deletionCount: number;
      }): Effect.Effect<boolean, Terminal.QuitError> =>
        providePromptEnvironment(
          Prompt.Confirm({
            initial: false,
            message:
              input.deletionCount > 0
                ? input.deletionCount === 1
                  ? "Remove this project skill?"
                  : `Remove these ${input.deletionCount} project skills?`
                : "Apply these changes?",
          }).pipe(Prompt.run),
        );

      return ProjectContextSelection.of({ chooseDesiredSkills, confirmSynchronization });
    }),
  );
}
