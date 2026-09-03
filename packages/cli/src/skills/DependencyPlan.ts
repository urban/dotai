import { Runtime, Schema } from "effect";

type DiscoveredSkill = import("./Skill").DiscoveredSkill;
type DotaiLockfile = import("./Lockfile").DotaiLockfile;

export interface InstallPlanStep {
  readonly skill: DiscoveredSkill;
}

export interface InstallPlan {
  readonly alreadyDirectSkills: ReadonlyArray<string>;
  readonly dependencySkillsInstalled: ReadonlyArray<string>;
  readonly directSkillsInstalled: ReadonlyArray<string>;
  readonly skillsToInstall: ReadonlyArray<InstallPlanStep>;
  readonly nextLockfile: DotaiLockfile;
}

export interface UninstallPlanBlocked {
  readonly _tag: "UninstallPlanBlocked";
  readonly blockingSkills: ReadonlyArray<string>;
  readonly requestedSkillName: string;
}

export interface UninstallPlanReady {
  readonly _tag: "UninstallPlanReady";
  readonly nextLockfile: DotaiLockfile;
  readonly pruneCandidates: ReadonlyArray<string>;
  readonly requestedSkillName: string;
}

export interface UninstallPlanNoop {
  readonly _tag: "UninstallPlanNoop";
  readonly reason: string;
  readonly requestedSkillName: string;
}

export type UninstallPlan = UninstallPlanBlocked | UninstallPlanReady | UninstallPlanNoop;

export interface UpdatePlanReady {
  readonly _tag: "UpdatePlanReady";
  readonly dependencySkillsUpdated: ReadonlyArray<string>;
  readonly nextLockfile: DotaiLockfile;
  readonly skillsToRefresh: ReadonlyArray<DiscoveredSkill>;
  readonly updatedSkills: ReadonlyArray<string>;
}

export interface UpdatePlanNoop {
  readonly _tag: "UpdatePlanNoop";
  readonly reason: string;
  readonly requestedSkillName?: string;
}

export type UpdatePlan = UpdatePlanReady | UpdatePlanNoop;

export class RequestedSkillNotFoundError extends Schema.TaggedError<RequestedSkillNotFoundError>()(
  "RequestedSkillNotFoundError",
  {
    skillName: Schema.String,
    source: Schema.String,
  },
) {
  override readonly [Runtime.errorExitCode] = 1;
}

export class DependencySkillNotFoundError extends Schema.TaggedError<DependencySkillNotFoundError>()(
  "DependencySkillNotFoundError",
  {
    dependencyName: Schema.String,
    requiredBy: Schema.String,
    source: Schema.String,
  },
) {
  override readonly [Runtime.errorExitCode] = 1;
}

export class DependencySourceResolutionError extends Schema.TaggedError<DependencySourceResolutionError>()(
  "DependencySourceResolutionError",
  {
    dependencyLocator: Schema.String,
    reason: Schema.String,
    requiredBy: Schema.String,
  },
) {
  override readonly [Runtime.errorExitCode] = 1;
}

export class DependencyCycleDetectedError extends Schema.TaggedError<DependencyCycleDetectedError>()(
  "DependencyCycleDetectedError",
  {
    cyclePath: Schema.Array(Schema.String),
  },
) {
  override readonly [Runtime.errorExitCode] = 1;
}

export class UpdateProvenanceNotFoundError extends Schema.TaggedError<UpdateProvenanceNotFoundError>()(
  "UpdateProvenanceNotFoundError",
  {
    reason: Schema.String,
    skillName: Schema.String,
  },
) {
  override readonly [Runtime.errorExitCode] = 1;
}

export class UpdateSourceRefreshError extends Schema.TaggedError<UpdateSourceRefreshError>()(
  "UpdateSourceRefreshError",
  {
    reason: Schema.String,
    skillName: Schema.String,
    source: Schema.String,
  },
) {
  override readonly [Runtime.errorExitCode] = 1;
}
