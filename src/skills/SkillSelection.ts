import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
type PlatformError = import("effect/PlatformError").PlatformError;
import * as Terminal from "effect/Terminal";
import { Context, Effect, Layer, Option } from "effect";
import { Prompt } from "effect/unstable/cli";

type InstallWorkflowInput = import("./SkillWorkflow").InstallWorkflowInput;
import {
  DiscoveryRootNotFoundError,
  InvalidSourceLocatorError,
  SkillManifestInvalidError,
  SourceMaterializationFailedError,
} from "../source/SourceErrors";
import { LockfileParseError } from "./Lockfile";
import { LockfileStore } from "./LockfileStore";
type MissingHomeDirectoryError = import("../runtime/RuntimeDirectories").MissingHomeDirectoryError;
import { SkillCatalog } from "./SkillCatalog";
import { SourceWorkspace } from "../source/SourceWorkspace";
import { TargetPaths } from "./TargetPaths";

export type SkillSelectionAction = "install" | "uninstall" | "update";

interface SkillSelectionChoice {
  readonly description?: string;
  readonly skillName: string;
}

export const toRequestedSkillNames = (
  skillNames: ReadonlyArray<string>,
): Option.Option<InstallWorkflowInput["requestedSkillNames"]> => {
  const [firstSkillName, ...remainingSkillNames] = skillNames;

  return firstSkillName === undefined
    ? Option.none()
    : Option.some([firstSkillName, ...remainingSkillNames]);
};

const toPromptChoices = (skillChoices: ReadonlyArray<SkillSelectionChoice>) =>
  skillChoices.map((skillChoice) => ({
    ...(skillChoice.description === undefined
      ? {}
      : {
          description: skillChoice.description,
        }),
    title: skillChoice.skillName,
    value: skillChoice.skillName,
  }));

const promptForSingleSkillSelection = (
  action: Exclude<SkillSelectionAction, "install">,
  skillChoices: ReadonlyArray<SkillSelectionChoice>,
): Effect.Effect<Option.Option<string>, Terminal.QuitError, Prompt.Environment> =>
  skillChoices.length === 0
    ? Effect.succeed(Option.none<string>())
    : Prompt.select({
        choices: toPromptChoices(skillChoices),
        message: `Select a skill to ${action}:`,
      }).pipe(Prompt.run, Effect.asSome);

export class SkillSelection extends Context.Service<
  SkillSelection,
  {
    readonly chooseInstallSkills: (input: {
      readonly source: string;
    }) => Effect.Effect<
      Option.Option<InstallWorkflowInput["requestedSkillNames"]>,
      | PlatformError
      | MissingHomeDirectoryError
      | DiscoveryRootNotFoundError
      | InvalidSourceLocatorError
      | SkillManifestInvalidError
      | SourceMaterializationFailedError
      | Terminal.QuitError
    >;
    readonly chooseInstalledSkill: (input: {
      readonly action: "uninstall" | "update";
      readonly global: boolean;
    }) => Effect.Effect<
      Option.Option<string>,
      | PlatformError
      | MissingHomeDirectoryError
      | DiscoveryRootNotFoundError
      | SkillManifestInvalidError
      | LockfileParseError
      | Terminal.QuitError
    >;
  }
>()("@urban/dotai/skills/SkillSelection") {
  static readonly layer = Layer.effect(
    SkillSelection,
    Effect.gen(function* () {
      const sourceWorkspace = yield* SourceWorkspace;
      const skillCatalog = yield* SkillCatalog;
      const targetPaths = yield* TargetPaths;
      const lockfileStore = yield* LockfileStore;
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const terminal = yield* Terminal.Terminal;

      const providePromptEnvironment = <A, E>(effect: Effect.Effect<A, E, Prompt.Environment>) =>
        effect.pipe(
          Effect.provideService(FileSystem.FileSystem, fileSystem),
          Effect.provideService(Path.Path, path),
          Effect.provideService(Terminal.Terminal, terminal),
        );

      const chooseInstallSkills = Effect.fnUntraced(function* (input: {
        readonly source: string;
      }): Effect.fn.Return<
        Option.Option<InstallWorkflowInput["requestedSkillNames"]>,
        | PlatformError
        | MissingHomeDirectoryError
        | DiscoveryRootNotFoundError
        | InvalidSourceLocatorError
        | SkillManifestInvalidError
        | SourceMaterializationFailedError
        | Terminal.QuitError
      > {
        return yield* Effect.scoped(
          Effect.gen(function* () {
            const stagedSource = yield* sourceWorkspace.stage(input.source);
            const inventory = yield* skillCatalog.discoverSourceSkills(
              stagedSource.selectionPath,
              stagedSource.normalizedSource,
            );
            const skillChoices = inventory.visibleSkills.map((skill) => ({
              description: skill.manifest.description,
              skillName: skill.skillName,
            }));

            if (skillChoices.length === 0) {
              return Option.none<InstallWorkflowInput["requestedSkillNames"]>();
            }

            const selectedSkillNames = yield* providePromptEnvironment(
              Prompt.multiSelect({
                choices: toPromptChoices(skillChoices),
                message: "Select skills to install:",
                min: 1,
              }).pipe(Prompt.run),
            );

            return toRequestedSkillNames(selectedSkillNames);
          }),
        );
      });

      const chooseInstalledSkill = Effect.fnUntraced(function* (input: {
        readonly action: "uninstall" | "update";
        readonly global: boolean;
      }): Effect.fn.Return<
        Option.Option<string>,
        | PlatformError
        | MissingHomeDirectoryError
        | DiscoveryRootNotFoundError
        | SkillManifestInvalidError
        | LockfileParseError
        | Terminal.QuitError
      > {
        return yield* Effect.scoped(
          Effect.gen(function* () {
            const target = yield* targetPaths.resolve({
              global: input.global,
            });
            const installedSkills = yield* skillCatalog.discoverInstalledSkills(target.skillsPath);
            const currentLockfile = yield* lockfileStore.read(target.lockfilePath);
            const selectableSkills = installedSkills
              .filter((skill) => !skill.manifest.metadata.internal)
              .filter((skill) =>
                input.action === "uninstall"
                  ? true
                  : currentLockfile.skills[skill.skillName]?.implicit !== true,
              )
              .map((skill) => ({
                description: skill.manifest.description,
                skillName: skill.skillName,
              }));

            return yield* providePromptEnvironment(
              promptForSingleSkillSelection(input.action, selectableSkills),
            );
          }),
        );
      });

      return SkillSelection.of({
        chooseInstallSkills,
        chooseInstalledSkill,
      });
    }),
  );
}
