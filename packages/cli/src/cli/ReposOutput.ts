import { Option } from "effect";

import { renderPlatformFailureReason } from "./Output";

type PlatformError = import("effect/PlatformError").PlatformError;
type RepoLinkRegistryParseError = import("../repos/RepoLinkRegistry").RepoLinkRegistryParseError;
type RepoLinkRegistryWriteError = import("../repos/RepoLinkRegistry").RepoLinkRegistryWriteError;
type GitCommandFailedError = import("../repos/Repos").GitCommandFailedError;
type InvalidManagedRepoNameError = import("../repos/Repos").InvalidManagedRepoNameError;
type LocalRepoAlreadyExistsError = import("../repos/Repos").LocalRepoAlreadyExistsError;
type LocalRepoAlreadyLinkedElsewhereError =
  import("../repos/Repos").LocalRepoAlreadyLinkedElsewhereError;
type LocalReposPathNotDirectoryError = import("../repos/Repos").LocalReposPathNotDirectoryError;
type ManagedRepoNotFoundError = import("../repos/Repos").ManagedRepoNotFoundError;
type ManagedRepoInvalidTargetError = import("../repos/Repos").ManagedRepoInvalidTargetError;
type ManagedRepoDirtyError = import("../repos/Repos").ManagedRepoDirtyError;
type ManagedRepoStatusUnavailableError = import("../repos/Repos").ManagedRepoStatusUnavailableError;
type ReposDirectoryMissingError = import("../repos/Repos").ReposDirectoryMissingError;
type ReposDeleteResult = import("../repos/Repos").ReposDeleteResult;
type ReposInitResult = import("../repos/Repos").ReposInitResult;
type ReposLinkResult = import("../repos/Repos").ReposLinkResult;
type ReposUnlinkResult = import("../repos/Repos").ReposUnlinkResult;
type ReposUpdateResult = import("../repos/Repos").ReposUpdateResult;
type MissingHomeDirectoryError = import("../runtime/RuntimeDirectories").MissingHomeDirectoryError;

type ReposCommandError =
  | PlatformError
  | MissingHomeDirectoryError
  | ReposDirectoryMissingError
  | InvalidManagedRepoNameError
  | ManagedRepoNotFoundError
  | ManagedRepoInvalidTargetError
  | ManagedRepoDirtyError
  | ManagedRepoStatusUnavailableError
  | LocalReposPathNotDirectoryError
  | LocalRepoAlreadyLinkedElsewhereError
  | LocalRepoAlreadyExistsError
  | GitCommandFailedError
  | RepoLinkRegistryParseError
  | RepoLinkRegistryWriteError;

export const renderReposError = (error: ReposCommandError): string => {
  switch (error._tag) {
    case "PlatformError":
      return `error: ${renderPlatformFailureReason(error)}`;
    case "MissingHomeDirectoryError":
      return `error: ${error.message}`;
    case "ReposDirectoryMissingError":
      return `error: ${error.path} does not exist`;
    case "InvalidManagedRepoNameError":
      return "error: repo name must be a single directory name";
    case "ManagedRepoNotFoundError":
      return `error: ${error.path} does not exist`;
    case "ManagedRepoInvalidTargetError":
      return `error: ${error.path} is not a managed Git checkout`;
    case "ManagedRepoDirtyError":
      return `error: ${error.path} has uncommitted changes; use --force to delete it`;
    case "ManagedRepoStatusUnavailableError":
      return `error: could not determine Git status for ${error.path}; use --force to delete it`;
    case "LocalReposPathNotDirectoryError":
      return `error: ${error.path} exists and is not a directory`;
    case "LocalRepoAlreadyLinkedElsewhereError":
      return `error: ${error.path} already links to ${error.target}`;
    case "LocalRepoAlreadyExistsError":
      return `error: ${error.path} already exists and is not a symlink`;
    case "GitCommandFailedError":
      return `error: git ${error.command.toLowerCase()} failed for ${error.path}`;
    case "RepoLinkRegistryParseError":
      return `error: ${error.path} is malformed: ${error.reason}`;
    case "RepoLinkRegistryWriteError":
      return `error: could not update ${error.path}: ${error.reason}`;
    default: {
      const _exhaustive: never = error;

      return _exhaustive;
    }
  }
};

export const renderReposInit = (result: ReposInitResult): string =>
  [result.message, "Add the following to your AGENTS.md file:", "", result.guidance, ""].join("\n");

export const renderReposList = (repoNames: ReadonlyArray<string>): string =>
  repoNames.length === 0 ? "no repos found" : repoNames.join("\n");

export const renderReposUpdate = (results: ReadonlyArray<ReposUpdateResult>): string | undefined =>
  results.length === 0
    ? undefined
    : results
        .map((result) =>
          result.status === "Ok"
            ? `ok ${result.name}`
            : `SKIP ${result.name} (not ff or no remote)`,
        )
        .join("\n");

export const renderReposLink = (result: ReposLinkResult): string =>
  [
    ...(Option.isSome(result.gitignoreMessage) ? [result.gitignoreMessage.value] : []),
    result.message,
  ].join("\n");

export const renderReposUnlink = (result: ReposUnlinkResult): string => result.message;

export const renderReposDelete = (result: ReposDeleteResult): string =>
  [
    result.message,
    ...result.failedLinkPaths.map(
      (failedPath) => `warning: could not remove registered link ${failedPath}; remove it manually`,
    ),
  ].join("\n");
