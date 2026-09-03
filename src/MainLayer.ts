import { Layer } from "effect";
import { dual } from "effect/Function";

import { DependencyPlanner } from "./skills/DependencyPlanner";
import { LockfileStore } from "./skills/LockfileStore";
import { MutationExecutor } from "./skills/MutationExecutor";
import { RepoLinkRegistry } from "./repos/RepoLinkRegistry";
import { Repos } from "./repos/Repos";
import { RuntimeDirectories } from "./runtime/RuntimeDirectories";
import { SkillCatalog } from "./skills/SkillCatalog";
import { SkillWorkflows } from "./skills/SkillWorkflows";
import { SourceWorkspace } from "./source/SourceWorkspace";
import { TargetPaths } from "./skills/TargetPaths";
import { WorkIndicator } from "./runtime/WorkIndicator";

export type MainLayerServices =
  | DependencyPlanner
  | LockfileStore
  | MutationExecutor
  | RepoLinkRegistry
  | Repos
  | SkillCatalog
  | SkillWorkflows
  | SourceWorkspace
  | TargetPaths
  | WorkIndicator;

export type MainLayerOptions<WorkIndicatorRequirements = never> = {
  readonly lockfileStoreLayer?: Layer.Layer<LockfileStore, never>;
  readonly mutationExecutorLayer?: Layer.Layer<MutationExecutor, never>;
  readonly workIndicatorLayer?: Layer.Layer<WorkIndicator, never, WorkIndicatorRequirements>;
};

type ChildProcessSpawner =
  import("effect/unstable/process/ChildProcessSpawner").ChildProcessSpawner;
type FileSystem = import("effect/FileSystem").FileSystem;
type Path = import("effect/Path").Path;
type MainLayerResult<WorkIndicatorRequirements> = Layer.Layer<
  MainLayerServices,
  never,
  WorkIndicatorRequirements | ChildProcessSpawner | FileSystem | Path
>;

const makeServiceLayer = <WorkIndicatorRequirements = never>(
  runtimeDirectoriesLayer: Layer.Layer<RuntimeDirectories, never>,
  options?: MainLayerOptions<WorkIndicatorRequirements>,
) => {
  const workIndicatorLayer = options?.workIndicatorLayer ?? WorkIndicator.layerNoop;
  const repoLinkRegistryLayer = RepoLinkRegistry.layer.pipe(Layer.provide(runtimeDirectoriesLayer));
  const reposDependencyLayer = Layer.mergeAll(
    runtimeDirectoriesLayer,
    repoLinkRegistryLayer,
    workIndicatorLayer,
  );
  const baseLayer = Layer.mergeAll(
    TargetPaths.layer.pipe(Layer.provide(runtimeDirectoriesLayer)),
    SourceWorkspace.layer.pipe(Layer.provide(runtimeDirectoriesLayer)),
    SkillCatalog.layer,
    options?.mutationExecutorLayer ?? MutationExecutor.layer,
    options?.lockfileStoreLayer ?? LockfileStore.layer,
    repoLinkRegistryLayer,
    workIndicatorLayer,
    Repos.layer.pipe(Layer.provide(reposDependencyLayer)),
  );

  return Layer.mergeAll(baseLayer, DependencyPlanner.layer.pipe(Layer.provide(baseLayer)));
};

const makeMainLayerImpl = <WorkIndicatorRequirements = never>(
  runtimeDirectoriesLayer: Layer.Layer<RuntimeDirectories, never>,
  options?: MainLayerOptions<WorkIndicatorRequirements>,
): MainLayerResult<WorkIndicatorRequirements> => {
  const serviceLayer = makeServiceLayer(runtimeDirectoriesLayer, options);

  return Layer.mergeAll(serviceLayer, SkillWorkflows.layer.pipe(Layer.provide(serviceLayer)));
};

export const makeMainLayer: {
  <WorkIndicatorRequirements = never>(
    options?: MainLayerOptions<WorkIndicatorRequirements>,
  ): (
    runtimeDirectoriesLayer: Layer.Layer<RuntimeDirectories, never>,
  ) => MainLayerResult<WorkIndicatorRequirements>;
  <WorkIndicatorRequirements = never>(
    runtimeDirectoriesLayer: Layer.Layer<RuntimeDirectories, never>,
    options?: MainLayerOptions<WorkIndicatorRequirements>,
  ): MainLayerResult<WorkIndicatorRequirements>;
} = dual((args) => Layer.isLayer(args[0]), makeMainLayerImpl);

const mainLayer = makeMainLayer(RuntimeDirectories.layer, {
  workIndicatorLayer: WorkIndicator.layer,
});

export const MainLayer: Layer.Layer<
  MainLayerServices,
  never,
  Layer.Services<typeof mainLayer>
> = mainLayer;
