import { Context, Effect } from "effect";

export {
  ProjectContextApplicationError,
  ProjectContextDesiredSetInvalidError,
  ProjectContextPreflightError,
} from "./internal/project-context/ProjectContextErrors";
export { ProjectContextStatusInspectionError } from "./internal/project-context/ProjectContextStatus";
type ProjectContextApplicationError =
  import("./internal/project-context/ProjectContextErrors").ProjectContextApplicationError;
type ProjectContextDesiredSetInvalidError =
  import("./internal/project-context/ProjectContextErrors").ProjectContextDesiredSetInvalidError;
type ProjectContextPreflightError =
  import("./internal/project-context/ProjectContextErrors").ProjectContextPreflightError;
type ProjectContextStatusInspectionError =
  import("./internal/project-context/ProjectContextStatus").ProjectContextStatusInspectionError;
type Scope = import("effect/Scope").Scope;
type SkillVersion = import("./Registry").SkillVersion;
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
  ) => Effect.Effect<ContextPreview, ProjectContextDesiredSetInvalidError>;
  readonly apply: (
    names: ReadonlyArray<string>,
  ) => Effect.Effect<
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
  import("./internal/project-context/ProjectContextStatus").ProjectContextToolboxStatus;
export type ContextGitAdvisory =
  import("./internal/project-context/ProjectContextStatus").ProjectContextGitAdvisory;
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

type MissingHomeDirectoryError = import("./CoreConfig").MissingHomeDirectoryError;
export class ProjectContext extends Context.Service<
  ProjectContext,
  {
    readonly prepare: (
      input: ContextInput,
    ) => Effect.Effect<
      PreparedContext,
      ProjectContextPreflightError | MissingHomeDirectoryError,
      Scope
    >;
    readonly status: (input: {
      readonly target?: string;
    }) => Effect.Effect<
      ContextStatus,
      ProjectContextStatusInspectionError | MissingHomeDirectoryError,
      Scope
    >;
  }
>()("@urban/dotai-core/ProjectContext") {}
