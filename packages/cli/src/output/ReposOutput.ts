import { styleText } from "node:util";
import { renderCompletedBatch } from "./ProgressOutput.js";
import {
  heading,
  nameText,
  warn,
  indent,
  detail,
  printableName,
  problem,
  renderPlatformFailureReason,
} from "./Output.js";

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
type ReposAddResult = import("@urban/dotai-core/Repos").ReposAddResult;
type ReposDeleteResult = import("@urban/dotai-core/Repos").ReposDeleteResult;
type ReposInitResult = import("@urban/dotai-core/Repos").ReposInitResult;
type ReposLinkResult = import("@urban/dotai-core/Repos").ReposLinkResult;
type ReposUnlinkResult = import("@urban/dotai-core/Repos").ReposUnlinkResult;
type MissingHomeDirectoryError = import("@urban/dotai-core/CoreConfig").MissingHomeDirectoryError;
type CompletedEntry = import("./ProgressOutput.js").CompletedEntry;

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
      return error.pipe(renderPlatformFailureReason, problem);
    case "MissingHomeDirectoryError":
      return problem(error.message);
    case "ReposDirectoryMissingError":
      return problem({
        reason: `Repository store missing at ${error.path}.`,
        retry: "dotai repos init",
      });
    case "InvalidManagedRepoNameError":
      return problem("Use a single directory name for the repository.");
    case "ManagedRepoNotFoundError":
      return problem({ reason: `Checkout missing at ${error.path}.`, retry: "dotai repos list" });
    case "ManagedRepoInvalidTargetError":
      return problem(`${error.path} is not a managed Git checkout.`);
    case "ManagedRepoDirtyError":
      return problem(
        `${error.path} has uncommitted changes. Save them before deleting this checkout. Use --force only to discard them.`,
      );
    case "ManagedRepoStatusUnavailableError":
      return problem(
        `Could not determine Git status for ${error.path}. Check for local edits before using --force.`,
      );
    case "LocalReposPathNotDirectoryError":
      return problem(`${error.path} exists and is not a directory.`);
    case "LocalRepoAlreadyLinkedElsewhereError":
      return problem(`${error.path} already links to ${error.target}.`);
    case "LocalRepoAlreadyExistsError":
      return problem(
        `${error.path} exists and is not a link. Inspect it before moving or renaming it.`,
      );
    case "GitCommandFailedError":
      return problem(
        [
          `Git ${error.command.toLowerCase()} failed for ${error.path}.`,
          error.stderr.trim(),
          error.stdout.trim(),
        ]
          .filter(Boolean)
          .join("\n"),
      );
    case "RepoTrackingError":
      return problem(error.reason);
  }
};

export const renderGitAdvisory = (message: string): string => {
  const stream = process.stderr;
  return (
    "\n" +
    indent({
      text: styleText("yellow", message.trimEnd(), { stream }),
      spaces: 2,
      columns: stream.columns || 0,
    })
  );
};

const singleResult = (scope: string, entry: CompletedEntry) =>
  [heading({ label: scope, count: 1 }), renderCompletedBatch({ entries: [entry] })].join("\n");

export const renderReposAdd = (result: ReposAddResult): string => {
  const action =
    result.action === "Cloned"
      ? "Cloned"
      : result.changed === undefined
        ? "Pull completed"
        : result.changed
          ? "Updated"
          : "Already up to date";
  const changed = result.action === "Cloned" || result.changed === true;
  return singleResult("Shared checkout", {
    name: result.repoName,
    changed,
    label: action,
    details: [detail(printableName(result.repoPath))],
  });
};

export const renderReposInit = (result: ReposInitResult): string =>
  [
    singleResult("Repository store", {
      name: "~/.dotai/repos",
      changed: result.created,
      label: result.created ? "Created" : "Already exists",
    }),
    "",
    heading("Next step"),
    indent("Add this guidance to AGENTS.md if needed."),
    "",
    reposAgentsGuidance,
  ].join("\n");

export const renderReposList = (repoNames: ReadonlyArray<string>): string =>
  [
    heading({ label: "Repositories", count: repoNames.length }),
    repoNames.length > 0
      ? renderCompletedBatch({
          entries: repoNames.map((name) => ({ name, changed: false, label: "Found" })),
        })
      : indent("Clone a repository with " + nameText("dotai repos add REPO") + "."),
  ].join("\n");

export const renderReposLink = (result: ReposLinkResult): string =>
  singleResult("Project link", {
    name: ".dotai/repos/" + result.repoName,
    changed: result.linked,
    label: result.linked ? "Linked" : "Already linked",
    details: [
      detail("Source  " + printableName(result.repoPath)),
      ...(result.gitignoreUpdated ? [detail("Added /.dotai/repos/ to .gitignore.")] : []),
    ],
  });

export const renderReposUnlink = (result: ReposUnlinkResult): string =>
  singleResult("Project link", {
    name: ".dotai/repos/" + result.repoName,
    changed: result.removed,
    label: result.removed ? "Unlinked" : "Already absent",
    details: [detail("The shared checkout is unchanged.")],
  });

export const renderReposDelete = (result: ReposDeleteResult): string =>
  [
    singleResult("Shared checkout", { name: result.repoPath, changed: true, label: "Deleted" }),
    ...(result.failedLinkPaths.length > 0
      ? [
          "",
          warn(heading("Link cleanup required")),
          indent(
            result.failedLinkPaths.length === 1
              ? "Dotai could not remove this project link."
              : "Dotai could not remove these project links.",
          ),
          ...result.failedLinkPaths.map((path) => detail(nameText(printableName(path)))),
          "",
          indent(
            result.failedLinkPaths.length === 1
              ? "If this link still points to the deleted checkout, remove it manually."
              : "Verify each link still points to the deleted checkout, then remove it manually.",
          ),
        ]
      : []),
  ].join("\n");
