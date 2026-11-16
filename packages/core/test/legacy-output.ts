import { dual } from "effect/Function";
import * as Predicate from "effect/Predicate";

import { renderPlatformFailureReason } from "./legacy-output-base";
import {
  DependencyCycleDetectedError,
  DependencySkillNotFoundError,
  DependencySourceResolutionError,
  RequestedSkillNotFoundError,
  UpdateProvenanceNotFoundError,
  UpdateSourceRefreshError,
} from "../src/internal/skills/DependencyPlan";
import {
  DiscoveryRootNotFoundError,
  InvalidSourceLocatorError,
  SkillManifestInvalidError,
  SourceMaterializationFailedError,
} from "../src/internal/source/SourceErrors";
import { LockfileParseError, LockfileWriteError } from "../src/internal/skills/Lockfile";
import { MutationExecutionError } from "../src/internal/skills/Mutation";
import {
  UninstallRollbackError,
  UpdateLockfileRollbackError,
  UpdateMutationRollbackError,
} from "../src/internal/skills/SkillWorkflow";
type DiscoverWorkflowInput = import("../src/internal/skills/SkillWorkflow").DiscoverWorkflowInput;
type DiscoverWorkflowResult = import("../src/internal/skills/SkillWorkflow").DiscoverWorkflowResult;
type InstallWorkflowInput = import("../src/internal/skills/SkillWorkflow").InstallWorkflowInput;
type InstallWorkflowResult = import("../src/internal/skills/SkillWorkflow").InstallWorkflowResult;
type ListWorkflowResult = import("../src/internal/skills/SkillWorkflow").ListWorkflowResult;
type ResolvedTarget = import("../src/internal/skills/SkillTarget").ResolvedTarget;
type UninstallWorkflowResult =
  import("../src/internal/skills/SkillWorkflow").UninstallWorkflowResult;
type UpdateWorkflowInput = import("../src/internal/skills/SkillWorkflow").UpdateWorkflowInput;
type UpdateWorkflowResult = import("../src/internal/skills/SkillWorkflow").UpdateWorkflowResult;
type MissingHomeDirectoryError = import("../src/CoreConfig").MissingHomeDirectoryError;
type PlatformError = import("effect/PlatformError").PlatformError;

type Action = "install" | "uninstall" | "update";
type SelectionTarget = {
  readonly lockfilePath: string;
  readonly rootPath: string;
  readonly targetKind: "local" | "global";
};

const formatActionLabel = (action: Action): string =>
  `${action.slice(0, 1).toUpperCase()}${action.slice(1)}`;

interface RenderTargetContext {
  readonly rootPath: string;
  readonly targetKind: "local" | "global";
}

interface FailureContext {
  readonly source?: string | undefined;
  readonly target?: RenderTargetContext | undefined;
}

interface RenderSection {
  readonly heading: string;
  readonly lines: ReadonlyArray<string>;
}

interface RenderResult {
  readonly headline: string;
  readonly contextLines?: ReadonlyArray<string>;
  readonly primarySection?: RenderSection;
  readonly secondarySections?: ReadonlyArray<RenderSection>;
  readonly footer?: string;
}

const renderSection = (section: RenderSection): ReadonlyArray<string> => [
  section.heading,
  ...section.lines.map((line) => `- ${line}`),
];

const renderResult = ({
  headline,
  contextLines = [],
  primarySection,
  secondarySections = [],
  footer,
}: RenderResult): string =>
  [
    headline,
    ...contextLines,
    ...(primarySection === undefined ? [] : renderSection(primarySection)),
    ...secondarySections.flatMap(renderSection),
    ...(footer === undefined ? [] : [footer]),
  ].join("\n");

const renderContext = (
  context: FailureContext & {
    readonly lockfilePath?: string;
    readonly sourceRoot?: string;
    readonly skillsDirectory?: string;
  },
): ReadonlyArray<string> => [
  ...(context.target === undefined
    ? []
    : [
        `Target: ${context.target.targetKind}`,
        `Target root: ${context.target.rootPath}`,
        ...(context.skillsDirectory === undefined
          ? []
          : [`Skills directory: ${context.skillsDirectory}`]),
      ]),
  ...(context.source === undefined ? [] : [`Source: ${context.source}`]),
  ...(context.sourceRoot === undefined ? [] : [`Source root: ${context.sourceRoot}`]),
  ...(context.lockfilePath === undefined ? [] : [`Lock file: ${context.lockfilePath}`]),
];

type NoMutationContext = FailureContext & { readonly lockfilePath: string };

export const renderNoMutationNoop: {
  (context: NoMutationContext): (reason: string) => string;
  (reason: string, context: NoMutationContext): string;
} = dual(2, (reason: string, context: NoMutationContext): string =>
  renderResult({
    headline: "No changes",
    contextLines: renderContext(context),
    primarySection: {
      heading: "Reason:",
      lines: [reason],
    },
    footer: "No files or lock file were changed.",
  }),
);

const renderSelectionCancelledImpl = (
  action: Action,
  target: SelectionTarget,
  source?: string,
): string =>
  renderNoMutationNoop(`${formatActionLabel(action)} selection was cancelled.`, {
    lockfilePath: target.lockfilePath,
    source,
    target,
  });

export const renderSelectionCancelled: {
  (target: SelectionTarget, source?: string): (action: Action) => string;
  (action: Action, target: SelectionTarget, source?: string): string;
} = dual((args) => typeof args[0] === "string", renderSelectionCancelledImpl);

const renderNoEligibleSelectionImpl = (
  action: Action,
  target: SelectionTarget,
  source?: string,
): string =>
  renderNoMutationNoop(`No operator-visible skills are available to ${action}.`, {
    lockfilePath: target.lockfilePath,
    source,
    target,
  });

export const renderNoEligibleSelection: {
  (target: SelectionTarget, source?: string): (action: Action) => string;
  (action: Action, target: SelectionTarget, source?: string): string;
} = dual((args) => typeof args[0] === "string", renderNoEligibleSelectionImpl);

export const renderListWorkflowResult = (result: ListWorkflowResult): string =>
  renderResult({
    headline: "Installed skills",
    contextLines: renderContext({
      skillsDirectory: result.target.skillsPath,
      target: result.target,
    }),
    primarySection: {
      heading: "Skills:",
      lines:
        result.installedSkills.length === 0
          ? ["(none)"]
          : result.installedSkills.map((skillName) => skillName),
    },
  });

export const renderDiscoverWorkflowResult = (result: DiscoverWorkflowResult): string =>
  renderResult({
    headline: "Discovered skills",
    contextLines: renderContext({
      source: result.source.sourceLocator,
      sourceRoot: result.source.selectionPath,
      target: result.target,
    }),
    primarySection: {
      heading: "Skills:",
      lines:
        result.visibleSkills.length === 0
          ? ["(none)"]
          : result.visibleSkills.map((skill) => skill.skillName),
    },
  });

export const renderInstallWorkflowResult = (result: InstallWorkflowResult): string => {
  switch (result._tag) {
    case "InstallWorkflowResult":
      return renderResult({
        headline: "Installed skills",
        contextLines: renderContext({
          lockfilePath: result.lockfilePath,
          source: result.source.sourceLocator,
          target: result.target,
        }),
        primarySection: {
          heading: "Directly installed:",
          lines: result.directSkillsInstalled,
        },
        secondarySections: [
          ...(result.alreadyDirectSkills.length === 0
            ? []
            : [
                {
                  heading: "Already direct:",
                  lines: result.alreadyDirectSkills,
                },
              ]),
          ...(result.dependencySkillsInstalled.length === 0
            ? []
            : [
                {
                  heading: "Dependencies installed:",
                  lines: result.dependencySkillsInstalled,
                },
              ]),
        ],
        footer: "Lock file updated.",
      });
    case "InstallWorkflowNoopResult":
      return renderNoMutationNoop(result.reason, {
        lockfilePath: result.lockfilePath,
        source: result.source.sourceLocator,
        target: result.target,
      });
    default: {
      const _exhaustive: never = result;

      return _exhaustive;
    }
  }
};

export const renderUninstallWorkflowResult = (result: UninstallWorkflowResult): string => {
  switch (result._tag) {
    case "UninstallWorkflowResult":
      return renderResult({
        headline: "Removed skills",
        contextLines: renderContext({
          lockfilePath: result.lockfilePath,
          target: result.target,
        }),
        primarySection: {
          heading: "Removed:",
          lines: [result.removedSkill],
        },
        secondarySections:
          result.pruneCandidates.length === 0
            ? []
            : [
                {
                  heading: "Prune candidates:",
                  lines: result.pruneCandidates,
                },
              ],
        footer: "Lock file updated.",
      });
    case "UninstallWorkflowBlockedResult":
      return renderResult({
        headline: "Uninstall blocked",
        contextLines: renderContext({
          lockfilePath: result.lockfilePath,
          target: result.target,
        }),
        primarySection: {
          heading: "Requested skill:",
          lines: [result.requestedSkill],
        },
        secondarySections: [
          {
            heading: "Blocking skills:",
            lines: result.blockingSkills,
          },
        ],
        footer: "No files or lock file were changed.",
      });
    case "UninstallWorkflowNoopResult":
      return renderNoMutationNoop(result.reason, {
        lockfilePath: result.lockfilePath,
        target: result.target,
      });
    default: {
      const _exhaustive: never = result;

      return _exhaustive;
    }
  }
};

export const renderUpdateWorkflowResult = (result: UpdateWorkflowResult): string => {
  switch (result._tag) {
    case "UpdateWorkflowResult":
      return renderResult({
        headline: "Updated skills",
        contextLines: renderContext({
          lockfilePath: result.lockfilePath,
          target: result.target,
        }),
        primarySection: {
          heading: "Updated roots:",
          lines: result.updatedSkills,
        },
        secondarySections:
          result.dependencySkillsUpdated.length === 0
            ? []
            : [
                {
                  heading: "Dependencies updated:",
                  lines: result.dependencySkillsUpdated,
                },
              ],
        footer: "Lock file updated.",
      });
    case "UpdateWorkflowNoopResult":
      return renderNoMutationNoop(result.reason, {
        lockfilePath: result.lockfilePath,
        target: result.target,
      });
    default: {
      const _exhaustive: never = result;

      return _exhaustive;
    }
  }
};

const renderFailure = (
  headline: string,
  context: FailureContext,
  causeLines: ReadonlyArray<string>,
  footer = "No files or lock file were changed.",
): string =>
  renderResult({
    headline,
    contextLines: renderContext(context),
    primarySection: {
      heading: "Cause:",
      lines: causeLines,
    },
    footer,
  });

export const renderReadOnlyFailure: {
  (context: FailureContext, causeLines: ReadonlyArray<string>): (headline: string) => string;
  (headline: string, context: FailureContext, causeLines: ReadonlyArray<string>): string;
} = dual(
  3,
  (headline: string, context: FailureContext, causeLines: ReadonlyArray<string>): string =>
    renderFailure(headline, context, causeLines),
);

type ReadFailureContext = Parameters<typeof renderReadOnlyFailure>[1];

export const renderReadFailure: {
  (context: ReadFailureContext, error: PlatformError): (headline: string) => string;
  (headline: string, context: ReadFailureContext, error: PlatformError): string;
} = dual(3, (headline: string, context: ReadFailureContext, error: PlatformError): string =>
  renderReadOnlyFailure(headline, context, [renderPlatformFailureReason(error)]),
);

const renderMissingHomeDirectoryFailure = (
  error: MissingHomeDirectoryError,
  context: FailureContext,
): string => renderFailure("Error: missing home directory", context, [error.message]);

const renderDiscoveryRootNotFoundFailure = (
  error: DiscoveryRootNotFoundError,
  context: FailureContext,
): string => renderFailure("Error: missing discovery root", context, [`Path: ${error.path}`]);

const renderInvalidManifestFailure = (
  error: SkillManifestInvalidError,
  context: FailureContext,
): string =>
  renderFailure("Error: invalid skill manifest", context, [
    `Manifest: ${error.manifestPath}`,
    error.reason,
  ]);

const renderInvalidSourceLocatorFailure = (
  error: InvalidSourceLocatorError,
  target?: ResolvedTarget,
): string =>
  renderFailure("Error: invalid source locator", { source: error.source, target }, [error.reason]);

const renderSourceMaterializationFailure = (
  error: SourceMaterializationFailedError,
  target?: ResolvedTarget,
): string =>
  renderFailure("Error: failed to stage source", { source: error.source, target }, [error.reason]);

const renderRequestedSkillNotFoundFailure = (
  error: RequestedSkillNotFoundError,
  target?: ResolvedTarget,
): string =>
  renderFailure("Error: requested skill not found", { source: error.source, target }, [
    `Skill: ${error.skillName}`,
  ]);

const renderDependencySkillNotFoundFailure = (
  error: DependencySkillNotFoundError,
  target?: ResolvedTarget,
): string =>
  renderFailure("Error: dependency not found", { source: error.source, target }, [
    `Dependency: ${error.dependencyName}`,
    `Required by: ${error.requiredBy}`,
  ]);

const renderDependencySourceResolutionFailure = (
  error: DependencySourceResolutionError,
  context: FailureContext,
): string =>
  renderFailure("Error: failed to resolve dependency source", context, [
    `Dependency: ${error.dependencyLocator}`,
    `Required by: ${error.requiredBy}`,
    error.reason,
  ]);

const renderDependencyCycleDetectedFailure = (
  error: DependencyCycleDetectedError,
  context: FailureContext,
): string =>
  renderFailure("Error: dependency cycle detected", context, [
    `Cycle: ${error.cyclePath.join(" -> ")}`,
  ]);

const renderLockfileParseFailure = (error: LockfileParseError, context: FailureContext): string =>
  renderFailure("Error: invalid lock file", context, [
    `Lock file: ${error.lockfilePath}`,
    error.reason,
  ]);

const renderLockfileWriteFailure = (error: LockfileWriteError, context: FailureContext): string =>
  renderFailure("Error: failed to write lock file", context, [
    `Lock file: ${error.lockfilePath}`,
    error.reason,
  ]);

const renderMutationExecutionFailure = (
  headline: string,
  error: MutationExecutionError,
  context: FailureContext,
): string => renderFailure(headline, context, [`Path: ${error.path}`, error.reason]);

type ListWorkflowFailure =
  | MissingHomeDirectoryError
  | DiscoveryRootNotFoundError
  | SkillManifestInvalidError;
type DiscoverWorkflowFailure =
  | ListWorkflowFailure
  | InvalidSourceLocatorError
  | SourceMaterializationFailedError;
type InstallWorkflowFailure =
  | DiscoverWorkflowFailure
  | RequestedSkillNotFoundError
  | DependencySkillNotFoundError
  | DependencySourceResolutionError
  | DependencyCycleDetectedError
  | MutationExecutionError
  | LockfileParseError
  | LockfileWriteError;
type UninstallWorkflowFailure =
  | ListWorkflowFailure
  | LockfileParseError
  | MutationExecutionError
  | UninstallRollbackError
  | LockfileWriteError;
type UpdateWorkflowFailure =
  | InstallWorkflowFailure
  | UpdateMutationRollbackError
  | UpdateLockfileRollbackError
  | UpdateProvenanceNotFoundError
  | UpdateSourceRefreshError;

export const renderListWorkflowFailure: {
  (target?: ResolvedTarget): (error: ListWorkflowFailure) => string;
  (error: ListWorkflowFailure, target?: ResolvedTarget): string;
} = dual(
  (args) => Predicate.hasProperty(args[0], "_tag"),
  (error: ListWorkflowFailure, target?: ResolvedTarget): string => {
    switch (error._tag) {
      case "MissingHomeDirectoryError":
        return renderMissingHomeDirectoryFailure(error, { target });
      case "DiscoveryRootNotFoundError":
        return renderDiscoveryRootNotFoundFailure(error, { target });
      case "SkillManifestInvalidError":
        return renderInvalidManifestFailure(error, { target });
      default: {
        const _exhaustive: never = error;

        return _exhaustive;
      }
    }
  },
);

export const renderDiscoverWorkflowFailure: {
  (
    input: DiscoverWorkflowInput,
    target?: ResolvedTarget,
  ): (error: DiscoverWorkflowFailure) => string;
  (error: DiscoverWorkflowFailure, input: DiscoverWorkflowInput, target?: ResolvedTarget): string;
} = dual(
  (args) => Predicate.hasProperty(args[0], "_tag"),
  (
    error: DiscoverWorkflowFailure,
    input: DiscoverWorkflowInput,
    target?: ResolvedTarget,
  ): string => {
    switch (error._tag) {
      case "MissingHomeDirectoryError":
        return renderMissingHomeDirectoryFailure(error, { source: input.source, target });
      case "InvalidSourceLocatorError":
        return renderInvalidSourceLocatorFailure(error, target);
      case "SourceMaterializationFailedError":
        return renderSourceMaterializationFailure(error, target);
      case "DiscoveryRootNotFoundError":
        return renderDiscoveryRootNotFoundFailure(error, {
          source: error.source ?? input.source,
          target,
        });
      case "SkillManifestInvalidError":
        return renderInvalidManifestFailure(error, {
          source: error.source ?? input.source,
          target,
        });
      default: {
        const _exhaustive: never = error;

        return _exhaustive;
      }
    }
  },
);

export const renderInstallWorkflowFailure: {
  (input: InstallWorkflowInput, target?: ResolvedTarget): (error: InstallWorkflowFailure) => string;
  (error: InstallWorkflowFailure, input: InstallWorkflowInput, target?: ResolvedTarget): string;
} = dual(
  (args) => Predicate.hasProperty(args[0], "_tag"),
  (error: InstallWorkflowFailure, input: InstallWorkflowInput, target?: ResolvedTarget): string => {
    switch (error._tag) {
      case "MissingHomeDirectoryError":
        return renderMissingHomeDirectoryFailure(error, { source: input.source, target });
      case "InvalidSourceLocatorError":
        return renderInvalidSourceLocatorFailure(error, target);
      case "SourceMaterializationFailedError":
        return renderSourceMaterializationFailure(error, target);
      case "DiscoveryRootNotFoundError":
        return renderDiscoveryRootNotFoundFailure(error, {
          source: error.source ?? input.source,
          target,
        });
      case "SkillManifestInvalidError":
        return renderInvalidManifestFailure(error, {
          source: error.source ?? input.source,
          target,
        });
      case "RequestedSkillNotFoundError":
        return renderRequestedSkillNotFoundFailure(error, target);
      case "DependencySkillNotFoundError":
        return renderDependencySkillNotFoundFailure(error, target);
      case "DependencySourceResolutionError":
        return renderDependencySourceResolutionFailure(error, { source: input.source, target });
      case "DependencyCycleDetectedError":
        return renderDependencyCycleDetectedFailure(error, { source: input.source, target });
      case "MutationExecutionError":
        return renderMutationExecutionFailure("Error: failed to install skill", error, {
          source: input.source,
          target,
        });
      case "LockfileParseError":
        return renderLockfileParseFailure(error, { source: input.source, target });
      case "LockfileWriteError":
        return renderLockfileWriteFailure(error, { source: input.source, target });
      default: {
        const _exhaustive: never = error;

        return _exhaustive;
      }
    }
  },
);

export const renderUninstallWorkflowFailure: {
  (target?: ResolvedTarget): (error: UninstallWorkflowFailure) => string;
  (error: UninstallWorkflowFailure, target?: ResolvedTarget): string;
} = dual(
  (args) => Predicate.hasProperty(args[0], "_tag"),
  (error: UninstallWorkflowFailure, target?: ResolvedTarget): string => {
    switch (error._tag) {
      case "MissingHomeDirectoryError":
        return renderMissingHomeDirectoryFailure(error, { target });
      case "DiscoveryRootNotFoundError":
        return renderDiscoveryRootNotFoundFailure(error, { target });
      case "SkillManifestInvalidError":
        return renderInvalidManifestFailure(error, { target });
      case "LockfileParseError":
        return renderLockfileParseFailure(error, { target });
      case "MutationExecutionError":
        return renderMutationExecutionFailure("Error: failed to uninstall skill", error, {
          target,
        });
      case "LockfileWriteError":
        return renderLockfileWriteFailure(error, { target });
      case "UninstallRollbackError":
        return renderFailure(
          "Error: failed to write lock file",
          { target },
          [`Lock file: ${error.lockfilePath}`, error.reason],
          "Staged filesystem changes were rolled back. The previously committed state was restored.",
        );
      default: {
        const _exhaustive: never = error;

        return _exhaustive;
      }
    }
  },
);

export const renderUpdateWorkflowFailure: {
  (input: UpdateWorkflowInput, target?: ResolvedTarget): (error: UpdateWorkflowFailure) => string;
  (error: UpdateWorkflowFailure, input: UpdateWorkflowInput, target?: ResolvedTarget): string;
} = dual(
  (args) => Predicate.hasProperty(args[0], "_tag"),
  (error: UpdateWorkflowFailure, _input: UpdateWorkflowInput, target?: ResolvedTarget): string => {
    switch (error._tag) {
      case "MissingHomeDirectoryError":
        return renderMissingHomeDirectoryFailure(error, { target });
      case "InvalidSourceLocatorError":
        return renderInvalidSourceLocatorFailure(error, target);
      case "SourceMaterializationFailedError":
        return renderSourceMaterializationFailure(error, target);
      case "DiscoveryRootNotFoundError":
        return renderDiscoveryRootNotFoundFailure(error, { source: error.source, target });
      case "SkillManifestInvalidError":
        return renderInvalidManifestFailure(error, { source: error.source, target });
      case "RequestedSkillNotFoundError":
        return renderRequestedSkillNotFoundFailure(error, target);
      case "DependencySkillNotFoundError":
        return renderDependencySkillNotFoundFailure(error, target);
      case "DependencySourceResolutionError":
        return renderDependencySourceResolutionFailure(error, { target });
      case "DependencyCycleDetectedError":
        return renderDependencyCycleDetectedFailure(error, { target });
      case "MutationExecutionError":
        return renderMutationExecutionFailure("Error: failed to refresh installed skill", error, {
          target,
        });
      case "LockfileParseError":
        return renderLockfileParseFailure(error, { target });
      case "LockfileWriteError":
        return renderLockfileWriteFailure(error, { target });
      case "UpdateMutationRollbackError":
        return renderFailure(
          "Error: failed to refresh installed skill",
          { target },
          [...(error.path === undefined ? [] : [`Path: ${error.path}`]), error.reason],
          "Staged filesystem changes were rolled back. The previously committed state was restored.",
        );
      case "UpdateLockfileRollbackError":
        return renderFailure(
          "Error: failed to write lock file",
          { target },
          [`Lock file: ${error.lockfilePath}`, error.reason],
          "Staged filesystem changes were rolled back. The previously committed state was restored.",
        );
      case "UpdateProvenanceNotFoundError":
        return renderFailure("Error: missing recorded provenance", { target }, [
          `Skill: ${error.skillName}`,
          error.reason,
        ]);
      case "UpdateSourceRefreshError":
        return renderFailure(
          "Error: failed to refresh recorded source",
          { source: error.source, target },
          [`Skill: ${error.skillName}`, error.reason],
        );
      default: {
        const _exhaustive: never = error;

        return _exhaustive;
      }
    }
  },
);
