import { Runtime, Schema } from "effect";

type DiscoveredSkill = import("./Skill").DiscoveredSkill;
type ResolvedTarget = import("./SkillTarget").ResolvedTarget;
type StagedSource = import("../source/Source").StagedSource;

export const ListWorkflowInput = Schema.Struct({
  global: Schema.Boolean,
});

export type ListWorkflowInput = typeof ListWorkflowInput.Type;

export const DiscoverWorkflowInput = Schema.Struct({
  global: Schema.Boolean,
  source: Schema.String,
});

export type DiscoverWorkflowInput = typeof DiscoverWorkflowInput.Type;

export const InstallWorkflowInput = Schema.Struct({
  global: Schema.Boolean,
  requestedSkillNames: Schema.NonEmptyArray(Schema.String),
  source: Schema.String,
});

export type InstallWorkflowInput = typeof InstallWorkflowInput.Type;

export const UninstallWorkflowInput = Schema.Struct({
  global: Schema.Boolean,
  requestedSkillName: Schema.String,
});

export type UninstallWorkflowInput = typeof UninstallWorkflowInput.Type;

export const UpdateWorkflowInput = Schema.Struct({
  global: Schema.Boolean,
  requestedSkillName: Schema.optional(Schema.String),
});

export type UpdateWorkflowInput = typeof UpdateWorkflowInput.Type;

export interface ListWorkflowResult {
  readonly _tag: "ListWorkflowResult";
  readonly target: ResolvedTarget;
  readonly installedSkills: ReadonlyArray<string>;
}

export interface DiscoverWorkflowResult {
  readonly _tag: "DiscoverWorkflowResult";
  readonly target: ResolvedTarget;
  readonly source: StagedSource;
  readonly visibleSkills: ReadonlyArray<DiscoveredSkill>;
  readonly allSkills: ReadonlyArray<DiscoveredSkill>;
}

export interface InstallWorkflowSuccessResult {
  readonly _tag: "InstallWorkflowResult";
  readonly alreadyDirectSkills: ReadonlyArray<string>;
  readonly dependencySkillsInstalled: ReadonlyArray<string>;
  readonly directSkillsInstalled: ReadonlyArray<string>;
  readonly lockfilePath: string;
  readonly source: StagedSource;
  readonly target: ResolvedTarget;
}

export interface InstallWorkflowNoopResult {
  readonly _tag: "InstallWorkflowNoopResult";
  readonly lockfilePath: string;
  readonly reason: string;
  readonly requestedSkills: ReadonlyArray<string>;
  readonly source: StagedSource;
  readonly target: ResolvedTarget;
}

export type InstallWorkflowResult = InstallWorkflowSuccessResult | InstallWorkflowNoopResult;

export interface UninstallWorkflowBlockedResult {
  readonly _tag: "UninstallWorkflowBlockedResult";
  readonly blockingSkills: ReadonlyArray<string>;
  readonly lockfilePath: string;
  readonly requestedSkill: string;
  readonly target: ResolvedTarget;
}

export interface UninstallWorkflowSuccessResult {
  readonly _tag: "UninstallWorkflowResult";
  readonly lockfilePath: string;
  readonly pruneCandidates: ReadonlyArray<string>;
  readonly removedSkill: string;
  readonly target: ResolvedTarget;
}

export interface UninstallWorkflowNoopResult {
  readonly _tag: "UninstallWorkflowNoopResult";
  readonly lockfilePath: string;
  readonly reason: string;
  readonly requestedSkill: string;
  readonly target: ResolvedTarget;
}

export type UninstallWorkflowResult =
  | UninstallWorkflowBlockedResult
  | UninstallWorkflowSuccessResult
  | UninstallWorkflowNoopResult;

export interface UpdateWorkflowSuccessResult {
  readonly _tag: "UpdateWorkflowResult";
  readonly dependencySkillsUpdated: ReadonlyArray<string>;
  readonly lockfilePath: string;
  readonly target: ResolvedTarget;
  readonly updatedSkills: ReadonlyArray<string>;
}

export interface UpdateWorkflowNoopResult {
  readonly _tag: "UpdateWorkflowNoopResult";
  readonly lockfilePath: string;
  readonly reason: string;
  readonly requestedSkillName?: string;
  readonly target: ResolvedTarget;
}

export type UpdateWorkflowResult = UpdateWorkflowSuccessResult | UpdateWorkflowNoopResult;

export class UninstallRollbackError extends Schema.TaggedError<UninstallRollbackError>()(
  "UninstallRollbackError",
  {
    lockfilePath: Schema.String,
    reason: Schema.String,
  },
) {
  override readonly [Runtime.errorExitCode] = 1;
}

export class UpdateMutationRollbackError extends Schema.TaggedError<UpdateMutationRollbackError>()(
  "UpdateMutationRollbackError",
  {
    path: Schema.optional(Schema.String),
    reason: Schema.String,
  },
) {
  override readonly [Runtime.errorExitCode] = 1;
}

export class UpdateLockfileRollbackError extends Schema.TaggedError<UpdateLockfileRollbackError>()(
  "UpdateLockfileRollbackError",
  {
    lockfilePath: Schema.String,
    reason: Schema.String,
  },
) {
  override readonly [Runtime.errorExitCode] = 1;
}
