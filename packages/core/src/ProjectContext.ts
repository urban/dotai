import { Context, Schema } from "effect";

type Effect<A, E = never, R = never> = import("effect/Effect").Effect<A, E, R>;

export class ProjectContextPreflightError extends Schema.TaggedError<
  ProjectContextPreflightError,
  { readonly brand: unique symbol }
>()("ProjectContextPreflightError", {
  operation: Schema.String,
  path: Schema.String,
  reason: Schema.String,
}) {}
export class ProjectContextDesiredSetInvalidError extends Schema.TaggedError<
  ProjectContextDesiredSetInvalidError,
  { readonly brand: unique symbol }
>()("ProjectContextDesiredSetInvalidError", {
  reason: Schema.String,
  skillName: Schema.optional(Schema.String),
}) {}
export class ProjectContextApplicationError extends Schema.TaggedError<
  ProjectContextApplicationError,
  { readonly brand: unique symbol }
>()("ProjectContextApplicationError", {
  operation: Schema.String,
  partialState: Schema.Boolean,
  path: Schema.String,
  reason: Schema.String,
}) {}

export class ProjectContextStatusInspectionError extends Schema.TaggedError<
  ProjectContextStatusInspectionError,
  { readonly brand: unique symbol }
>()("ProjectContextStatusInspectionError", {
  operation: Schema.String,
  path: Schema.String,
  reason: Schema.String,
}) {}

type Scope = import("effect/Scope").Scope;
type SkillVersion = import("./Registry.js").SkillVersion;
export type ContextCatalog =
  | { readonly kind: "source"; readonly source: string }
  | { readonly kind: "registry" };
export type ContextInput = { readonly target?: string } & (
  | { readonly mode: "add" | "sync"; readonly catalog: ContextCatalog }
  | { readonly mode: "remove" }
);
export interface ContextTarget {
  readonly rootPath: string;
}
export interface ContextChanges {
  readonly added: ReadonlyArray<string>;
  readonly updated: ReadonlyArray<string>;
  readonly removed: ReadonlyArray<string>;
  readonly catalogChanged: boolean;
}
export interface ContextSkillChoice {
  readonly name: string;
  readonly description: string;
  readonly category: string;
  readonly draft: boolean;
  readonly sourceLabel: string;
  readonly snapshot: SkillVersion;
  readonly comparison:
    | { readonly kind: "new" | "remove" }
    | { readonly kind: "update"; readonly current: SkillVersion };
}
export interface ContextPreview {
  readonly noOp: boolean;
  readonly changes: ContextChanges;
}
export interface ContextReceipt {
  readonly changes: ContextChanges;
  readonly target: ContextTarget;
}
/** Keep this value inside the caller's Scope; apply rechecks current ownership and mutable source content. */
interface PreparedContextOperation {
  readonly target: ContextTarget;
  readonly currentSkills: ReadonlyArray<ContextSkillChoice>;
  readonly diagnostics: ReadonlyArray<{ readonly name: string; readonly reason: string }>;
  readonly preview: (
    names: ReadonlyArray<string>,
  ) => Effect<ContextPreview, ProjectContextDesiredSetInvalidError>;
  readonly apply: (
    names: ReadonlyArray<string>,
  ) => Effect<
    ContextReceipt,
    ProjectContextApplicationError | ProjectContextDesiredSetInvalidError
  >;
}
export type PreparedContext = PreparedContextOperation &
  (
    | { readonly mode: "add" | "sync"; readonly source: ContextCatalog }
    | { readonly mode: "remove"; readonly source: { readonly kind: "installed" } }
  );
export type ContextToolboxStatus =
  | { readonly _tag: "Current"; readonly name: string }
  | { readonly _tag: "Drifted"; readonly actualDigest: string; readonly name: string }
  | { readonly _tag: "Invalid"; readonly name: string; readonly reason: string }
  | { readonly _tag: "Missing"; readonly name: string };
export type ContextGitAdvisory =
  | { readonly state: "unavailable" }
  | {
      readonly state: "repository";
      readonly ignoredPaths: ReadonlyArray<string>;
      readonly untrackedPaths: ReadonlyArray<string>;
    };

export type ContextSourceStatus = {
  readonly name: string;
  readonly catalog: "source" | "registry";
  readonly snapshot: SkillVersion;
  readonly sourceLabel: string;
} & (
  | { readonly state: "current" | "update-available"; readonly available: SkillVersion }
  | {
      readonly state: "retired" | "unavailable" | "identity-conflict" | "unverified";
      readonly reason: string;
    }
);
export interface ContextStatus {
  readonly hasContext: boolean;
  readonly target: ContextTarget;
  readonly toolboxes: ReadonlyArray<ContextToolboxStatus>;
  readonly sources: ReadonlyArray<ContextSourceStatus>;
  readonly conflicts: ReadonlyArray<string>;
  readonly git: ContextGitAdvisory;
  readonly synchronization:
    | { readonly state: "current" | "changes" }
    | { readonly state: "unknown"; readonly reason: string };
}

type MissingHomeDirectoryError = import("./CoreConfig.js").MissingHomeDirectoryError;
export class ProjectContext extends Context.Service<
  ProjectContext,
  {
    readonly prepare: (
      input: ContextInput,
    ) => Effect<PreparedContext, ProjectContextPreflightError | MissingHomeDirectoryError, Scope>;
    readonly status: (input: {
      readonly target?: string;
    }) => Effect<
      ContextStatus,
      ProjectContextStatusInspectionError | MissingHomeDirectoryError,
      Scope
    >;
  }
>()("@urban/dotai-core/ProjectContext") {}
