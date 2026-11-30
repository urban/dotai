import { Context, Effect, Option, Schema } from "effect";

import { MissingHomeDirectoryError } from "./CoreConfig";

type PlatformError = import("effect/PlatformError").PlatformError;

export class RepoTrackingError extends Schema.TaggedError<
  RepoTrackingError,
  { readonly brand: unique symbol }
>()("RepoTrackingError", {
  operation: Schema.Literals(["link", "unlink", "delete"]),
  reason: Schema.String,
}) {
  override get message(): string {
    return this.reason;
  }
}

export class ReposDirectoryMissingError extends Schema.TaggedError<
  ReposDirectoryMissingError,
  { readonly brand: unique symbol }
>()("ReposDirectoryMissingError", {
  path: Schema.String,
}) {}

export class InvalidManagedRepoNameError extends Schema.TaggedError<
  InvalidManagedRepoNameError,
  { readonly brand: unique symbol }
>()("InvalidManagedRepoNameError", {
  repoName: Schema.String,
}) {}

export class ManagedRepoNotFoundError extends Schema.TaggedError<
  ManagedRepoNotFoundError,
  { readonly brand: unique symbol }
>()("ManagedRepoNotFoundError", {
  path: Schema.String,
}) {}

export class LocalReposPathNotDirectoryError extends Schema.TaggedError<
  LocalReposPathNotDirectoryError,
  { readonly brand: unique symbol }
>()("LocalReposPathNotDirectoryError", {
  path: Schema.String,
}) {}

export class LocalRepoAlreadyLinkedElsewhereError extends Schema.TaggedError<
  LocalRepoAlreadyLinkedElsewhereError,
  { readonly brand: unique symbol }
>()("LocalRepoAlreadyLinkedElsewhereError", {
  path: Schema.String,
  target: Schema.String,
}) {}

export class LocalRepoAlreadyExistsError extends Schema.TaggedError<
  LocalRepoAlreadyExistsError,
  { readonly brand: unique symbol }
>()("LocalRepoAlreadyExistsError", {
  path: Schema.String,
}) {}

export class GitCommandFailedError extends Schema.TaggedError<
  GitCommandFailedError,
  { readonly brand: unique symbol }
>()("GitCommandFailedError", {
  command: Schema.Literals(["Clone", "Pull"]),
  path: Schema.String,
  stdout: Schema.String,
  stderr: Schema.String,
}) {}

export class ManagedRepoInvalidTargetError extends Schema.TaggedError<
  ManagedRepoInvalidTargetError,
  { readonly brand: unique symbol }
>()("ManagedRepoInvalidTargetError", {
  path: Schema.String,
}) {}

export class ManagedRepoDirtyError extends Schema.TaggedError<
  ManagedRepoDirtyError,
  { readonly brand: unique symbol }
>()("ManagedRepoDirtyError", {
  path: Schema.String,
}) {}

export class ManagedRepoStatusUnavailableError extends Schema.TaggedError<
  ManagedRepoStatusUnavailableError,
  { readonly brand: unique symbol }
>()("ManagedRepoStatusUnavailableError", {
  path: Schema.String,
}) {}

export interface ReposAddInput {
  readonly directoryName: Option.Option<string>;
  readonly repository: string;
}

export interface ReposLinkInput {
  readonly repoName: string;
}

export interface ReposUnlinkInput {
  readonly repoName: string;
}

export interface ReposDeleteInput {
  readonly force: boolean;
  readonly repoName: string;
}

export interface ReposInitResult {
  readonly created: boolean;
}

export interface ReposUpdateResult {
  readonly name: string;
  readonly status: "Ok" | "Skip";
}

export interface ReposAddResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly action: "Cloned" | "Updated";
  readonly repoName: string;
  readonly repoPath: string;
}

export interface ReposLinkResult {
  readonly repoName: string;
  readonly repoPath: string;
  readonly linked: boolean;
  readonly gitignoreUpdated: boolean;
}

export interface ReposUnlinkResult {
  readonly repoName: string;
  readonly removed: boolean;
}

export interface ReposDeleteResult {
  readonly failedLinkPaths: ReadonlyArray<string>;
  readonly repoPath: string;
}

export class Repos extends Context.Service<
  Repos,
  {
    readonly add: (
      input: ReposAddInput,
    ) => Effect.Effect<
      ReposAddResult,
      | PlatformError
      | MissingHomeDirectoryError
      | InvalidManagedRepoNameError
      | GitCommandFailedError
    >;
    readonly init: Effect.Effect<ReposInitResult, PlatformError | MissingHomeDirectoryError>;
    readonly delete: (
      input: ReposDeleteInput,
    ) => Effect.Effect<
      ReposDeleteResult,
      | PlatformError
      | MissingHomeDirectoryError
      | InvalidManagedRepoNameError
      | ManagedRepoNotFoundError
      | ManagedRepoInvalidTargetError
      | ManagedRepoDirtyError
      | ManagedRepoStatusUnavailableError
      | RepoTrackingError
    >;
    readonly link: (
      input: ReposLinkInput,
    ) => Effect.Effect<
      ReposLinkResult,
      | PlatformError
      | MissingHomeDirectoryError
      | InvalidManagedRepoNameError
      | ManagedRepoNotFoundError
      | LocalReposPathNotDirectoryError
      | LocalRepoAlreadyLinkedElsewhereError
      | LocalRepoAlreadyExistsError
      | RepoTrackingError
    >;
    readonly list: Effect.Effect<
      ReadonlyArray<string>,
      PlatformError | MissingHomeDirectoryError | ReposDirectoryMissingError
    >;
    readonly unlink: (
      input: ReposUnlinkInput,
    ) => Effect.Effect<
      ReposUnlinkResult,
      | PlatformError
      | MissingHomeDirectoryError
      | InvalidManagedRepoNameError
      | LocalRepoAlreadyExistsError
      | RepoTrackingError
    >;
    readonly update: Effect.Effect<
      ReadonlyArray<ReposUpdateResult>,
      PlatformError | MissingHomeDirectoryError | ReposDirectoryMissingError
    >;
  }
>()("@urban/dotai-core/Repos") {}
