export const reposAgentsGuidance = [
  "## External Libraries",
  "",
  "This project vendors external repositories under `.dotai/repos/`",
  "",
  "- Use vendored repositories as read-only reference material when working with related libraries",
  "- Distrust your built-in knowledge for external libraries, frameworks, and tools.",
  "- Prefer library source and tests over docs.",
  "- Prefer examples and patterns from the vendored source code over generated guesses or web search results",
  "- Before using a third party API, check the source code in `.dotai/repos/<library>` first.",
  "- If `.dotai/repos/<library>` does not exist, shallow clone the library with `git clone --depth 1 <library_url>`.",
  "- Do not edit files under `.dotai/repos/`",
  "- Do not import from `.dotai/repos/` - application code should continue importing from normal package dependencies",
].join("\n");

import { renderPlatformFailureReason } from "./Output";

type PlatformError = import("effect/PlatformError").PlatformError;
type GitCommandFailedError = import("@urban/dotai-core/Repos").GitCommandFailedError;
type InvalidManagedRepoNameError = import("@urban/dotai-core/Repos").InvalidManagedRepoNameError;
type LocalRepoAlreadyExistsError = import("@urban/dotai-core/Repos").LocalRepoAlreadyExistsError;
type LocalRepoAlreadyLinkedElsewhereError =
  import("@urban/dotai-core/Repos").LocalRepoAlreadyLinkedElsewhereError;
type LocalReposPathNotDirectoryError =
  import("@urban/dotai-core/Repos").LocalReposPathNotDirectoryError;
type ManagedRepoNotFoundError = import("@urban/dotai-core/Repos").ManagedRepoNotFoundError;
type ManagedRepoInvalidTargetError =
  import("@urban/dotai-core/Repos").ManagedRepoInvalidTargetError;
type ManagedRepoDirtyError = import("@urban/dotai-core/Repos").ManagedRepoDirtyError;
type ManagedRepoStatusUnavailableError =
  import("@urban/dotai-core/Repos").ManagedRepoStatusUnavailableError;
type ReposDirectoryMissingError = import("@urban/dotai-core/Repos").ReposDirectoryMissingError;
type ReposDeleteResult = import("@urban/dotai-core/Repos").ReposDeleteResult;
type ReposInitResult = import("@urban/dotai-core/Repos").ReposInitResult;
type ReposLinkResult = import("@urban/dotai-core/Repos").ReposLinkResult;
type ReposUnlinkResult = import("@urban/dotai-core/Repos").ReposUnlinkResult;
type ReposUpdateResult = import("@urban/dotai-core/Repos").ReposUpdateResult;
type MissingHomeDirectoryError = import("@urban/dotai-core/CoreConfig").MissingHomeDirectoryError;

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
  | import("@urban/dotai-core/Repos").RepoTrackingError;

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
    case "RepoTrackingError":
      return `error: ${error.reason}`;
    default: {
      const _exhaustive: never = error;

      return _exhaustive;
    }
  }
};

export const renderReposInit = (result: ReposInitResult): string =>
  [
    result.created ? "~/.dotai/repos created" : "~/.dotai/repos already exists",
    "Add the following to your AGENTS.md file:",
    "",
    reposAgentsGuidance,
    "",
  ].join("\n");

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
    ...(result.gitignoreUpdated ? ["added /.dotai/repos/ to .gitignore"] : []),
    result.linked
      ? `linked .dotai/repos/${result.repoName} -> ${result.repoPath}`
      : `.dotai/repos/${result.repoName} already linked`,
  ].join("\n");

export const renderReposUnlink = (result: ReposUnlinkResult): string =>
  result.removed
    ? `unlinked .dotai/repos/${result.repoName}`
    : `.dotai/repos/${result.repoName} already unlinked`;

export const renderReposDelete = (result: ReposDeleteResult): string =>
  [
    `deleted ${result.repoPath}`,
    ...result.failedLinkPaths.map(
      (failedPath) => `warning: could not remove registered link ${failedPath}; remove it manually`,
    ),
  ].join("\n");
